import type Database from 'better-sqlite3';
import { logAudit } from '../auth.ts';
import { createJournal, getCoaByCode, roundMoney } from './accounting.ts';

function normalizePhone(phone: string): string {
  const digits = (phone || '').replace(/\D/g, '');
  if (digits.startsWith('62')) return '0' + digits.slice(2);
  return digits;
}

export function postTripaySettlementJournal(
  db: Database.Database,
  params: {
    tx: {
      id: number;
      reference: string;
      merchant_ref: string;
      payment_method: string;
      payment_name: string;
      customer_name: string;
      amount: number;
      fee_merchant: number;
      fee_customer: number;
      amount_received: number;
      paid_time: string;
      created_time: string;
    };
    invoice: {
      id: number;
      invoice_number: string;
      customer_id: number;
      amount: number;
      paid_amount: number;
      remaining_amount: number;
      status: string;
    } | null;
    invoices?: Array<{
      id: number;
      invoice_number: string;
      customer_id: number;
      amount: number;
      paid_amount: number;
      remaining_amount: number;
      status: string;
    }>;
    customerId: number | null;
    matchMode: 'AUTO_MATCHED' | 'MANUAL_MATCHED';
    actorId: number | null;
    actorUsername: string;
    notes?: string;
  },
) {
  const { tx, invoice, invoices, customerId, matchMode, actorId, actorUsername } = params;
  const targetInvoices = invoices && invoices.length > 0 ? invoices : invoice ? [invoice] : [];
  const primaryInvoice = targetInvoices[0] || null;

  const totalPaidByCustomer = roundMoney(tx.amount);
  const feeCustomer = roundMoney(tx.fee_customer || 0);
  const netReceived =
    tx.amount_received > 0 ? roundMoney(tx.amount_received) : roundMoney(tx.amount - (tx.fee_merchant || 0));
  const grossGatewayFee = roundMoney(Math.max(0, totalPaidByCustomer - netReceived));
  const billPaymentAmount = roundMoney(Math.max(0, totalPaidByCustomer - feeCustomer));

  // Determine clearing & fee accounts from payment_methods or fallback to 1105 / 5106
  const pmRow = db
    .prepare(`SELECT default_coa_id, clearing_coa_id, fee_coa_id FROM payment_methods WHERE UPPER(code) = UPPER(?) LIMIT 1`)
    .get(tx.payment_method) as
    | { default_coa_id: number; clearing_coa_id: number | null; fee_coa_id: number | null }
    | undefined;

  const clearingCoaId = pmRow?.clearing_coa_id || pmRow?.default_coa_id || getCoaByCode(db, '1105').id;
  const feeCoaId = pmRow?.fee_coa_id || getCoaByCode(db, '5106').id;
  const feeRecoveryCoaId = getCoaByCode(db, '5107').id;
  const piutangCoaId = getCoaByCode(db, '1110').id;
  const deferredRevCoaId = getCoaByCode(db, '2104').id;
  const pendapatanInternetCoaId = getCoaByCode(db, '4101').id;
  const saldoPelangganCoaId = getCoaByCode(db, '2105').id;

  const txDate = (tx.paid_time || tx.created_time || new Date().toISOString()).slice(0, 10);

  const lines: Array<{ coaId: number; debit: number; credit: number; description: string }> = [];

  if (netReceived > 0) {
    lines.push({
      coaId: clearingCoaId,
      debit: netReceived,
      credit: 0,
      description: `Dana bersih Tripay ${tx.reference} (${tx.payment_name || tx.payment_method})`,
    });
  }

  if (grossGatewayFee > 0) {
    lines.push({
      coaId: feeCoaId,
      debit: grossGatewayFee,
      credit: 0,
      description: `Biaya payment gateway Tripay ${tx.reference}`,
    });
  }

  let newReconciliationStatus: string = matchMode;

  if (targetInvoices.length > 0) {
    let availableToAllocate = billPaymentAmount;
    let totalSettledToInvoices = 0;
    const totalRemainingBefore = roundMoney(
      targetInvoices.reduce((s, inv) => s + roundMoney(inv.remaining_amount), 0),
    );

    for (const inv of targetInvoices) {
      const remaining = roundMoney(inv.remaining_amount);
      const settledToInvoice = roundMoney(Math.min(availableToAllocate, remaining));
      if (settledToInvoice > 0) {
        lines.push({
          coaId: piutangCoaId,
          debit: 0,
          credit: settledToInvoice,
          description: `Pelunasan piutang invoice ${inv.invoice_number}`,
        });
        const updatedPaid = roundMoney(inv.paid_amount + settledToInvoice);
        const updatedRemaining = roundMoney(Math.max(0, inv.amount - updatedPaid));
        const newInvoiceStatus = updatedRemaining <= 0.01 ? 'Lunas' : 'Dibayar sebagian';
        db.prepare(
          `UPDATE invoices SET paid_amount = ?, remaining_amount = ?, status = ?, updated_at = datetime('now') WHERE id = ?`,
        ).run(updatedPaid, updatedRemaining, newInvoiceStatus, inv.id);
        availableToAllocate = roundMoney(availableToAllocate - settledToInvoice);
        totalSettledToInvoices = roundMoney(totalSettledToInvoices + settledToInvoice);
      }
    }

    if (totalSettledToInvoices > 0) {
      lines.push({
        coaId: deferredRevCoaId,
        debit: totalSettledToInvoices,
        credit: 0,
        description: `Pengakuan pendapatan ditangguhkan Tripay ${tx.reference}`,
      });
      lines.push({
        coaId: pendapatanInternetCoaId,
        debit: 0,
        credit: totalSettledToInvoices,
        description: `Pendapatan internet diterima (Tripay PAID ${tx.reference})`,
      });
    }

    const excess = roundMoney(availableToAllocate);

    if (excess > 0.01) {
      lines.push({
        coaId: saldoPelangganCoaId,
        debit: 0,
        credit: excess,
        description:
          totalRemainingBefore <= 0.01
            ? `Pembayaran ganda / saldo pelanggan invoice ${primaryInvoice.invoice_number}`
            : `Kelebihan pembayaran invoice ${primaryInvoice.invoice_number} (Kewajiban Saldo Pelanggan)`,
      });

      if (customerId) {
        db.prepare(
          `INSERT INTO customer_balances (customer_id, source_type, source_id, amount, remaining_credit, notes)
           VALUES (?, 'TRIPAY_OVERPAY', ?, ?, ?, ?)`,
        ).run(
          customerId,
          tx.id,
          excess,
          excess,
          `Kelebihan bayar / duplikat ref ${tx.reference} pada invoice ${primaryInvoice.invoice_number}`,
        );
      }

      if (totalRemainingBefore <= 0.01) {
        newReconciliationStatus = 'DUPLICATE';
      } else {
        newReconciliationStatus = 'OVERPAID';
      }
    } else if (billPaymentAmount < totalRemainingBefore - 1) {
      newReconciliationStatus = 'UNDERPAID';
    } else {
      newReconciliationStatus = matchMode;
    }
  } else {
    // Unlinked customer payment (no invoice): record as Customer Deposit Liability or Internet Revenue
    const targetCreditCoa = customerId ? saldoPelangganCoaId : pendapatanInternetCoaId;
    lines.push({
      coaId: targetCreditCoa,
      debit: 0,
      credit: billPaymentAmount,
      description: customerId
        ? `Penerimaan tanpa invoice ref ${tx.reference} (Saldo Pelanggan)`
        : `Penerimaan Tripay ref ${tx.reference}`,
    });
    if (customerId) {
      db.prepare(
        `INSERT INTO customer_balances (customer_id, source_type, source_id, amount, remaining_credit, notes)
         VALUES (?, 'TRIPAY_UNALLOCATED', ?, ?, ?, ?)`,
      ).run(customerId, tx.id, billPaymentAmount, billPaymentAmount, `Dana diterima tanpa invoice ref ${tx.reference}`);
    }
  }

  if (feeCustomer > 0) {
    lines.push({
      coaId: feeRecoveryCoaId,
      debit: 0,
      credit: feeCustomer,
      description: `Biaya admin ditanggung pelanggan (bukan pendapatan ISP) ref ${tx.reference}`,
    });
  }

  const invoiceSummaryLabel =
    targetInvoices.length > 1
      ? `${targetInvoices.map((i) => i.invoice_number).join(', ')}`
      : primaryInvoice?.invoice_number || '';

  const journalId = createJournal(db, {
    journalDate: txDate,
    referenceType: 'TRIPAY_PAYMENT',
    referenceId: tx.id,
    referenceCode: tx.reference,
    description: primaryInvoice
      ? `Penerimaan Tripay ${tx.reference} untuk ${invoiceSummaryLabel} (${tx.customer_name})`
      : `Penerimaan Tripay ${tx.reference} (${tx.customer_name})`,
    status: 'POSTED',
    createdBy: actorId,
    approvedBy: actorId,
    prefix: 'TRP',
    lines,
  });

  db.prepare(
    `UPDATE tripay_transactions
     SET reconciliation_status = ?, matched_invoice_id = ?, matched_customer_id = ?, journal_id = ?,
         reconciliation_notes = ?, reconciled_by = ?, reconciled_at = datetime('now'), updated_at = datetime('now')
     WHERE id = ?`,
  ).run(
    newReconciliationStatus,
    primaryInvoice?.id ?? null,
    customerId ?? primaryInvoice?.customer_id ?? null,
    journalId,
    params.notes ||
      (targetInvoices.length > 1
        ? `Rekonsiliasi gabungan ${targetInvoices.length} invoice (${invoiceSummaryLabel})`
        : `Rekonsiliasi ${newReconciliationStatus} selesai`),
    actorId,
    tx.id,
  );

  db.prepare(
    `INSERT INTO reconciliation_history (tripay_tx_id, invoice_id, customer_id, action, previous_status, new_status, notes, actor_id)
     VALUES (?, ?, ?, ?, 'UNPROCESSED', ?, ?, ?)`,
  ).run(
    tx.id,
    primaryInvoice?.id ?? null,
    customerId ?? primaryInvoice?.customer_id ?? null,
    matchMode === 'AUTO_MATCHED' ? 'AUTO_RECONCILE' : 'MANUAL_RECONCILE',
    newReconciliationStatus,
    params.notes || `Pembayaran dicatat ke jurnal #${journalId}`,
    actorId,
  );

  logAudit(db, {
    userId: actorId,
    username: actorUsername,
    action: 'RECONCILE_TRIPAY',
    entityType: 'tripay_transactions',
    entityId: tx.id,
    summary: `Rekonsiliasi Tripay ${tx.reference} -> ${newReconciliationStatus} (Jurnal #${journalId})`,
  });

  return { status: newReconciliationStatus, reconciliationStatus: newReconciliationStatus, journalId };
}

export function autoReconcileTripayTransaction(
  db: Database.Database,
  tripayTxId: number,
  actorId: number | null = null,
  actorUsername = 'SYSTEM',
) {
  const tx = db.prepare(`SELECT * FROM tripay_transactions WHERE id = ?`).get(tripayTxId) as any;
  if (!tx) throw new Error('Transaksi Tripay tidak ditemukan.');

  // Never double-record if journal already exists
  if (tx.journal_id) {
    return { status: tx.reconciliation_status, journalId: tx.journal_id };
  }

  // If not PAID, never mark invoice as Lunas
  if (tx.status !== 'PAID') {
    const targetStatus = tx.status === 'UNPAID' ? 'PENDING_PAYMENT' : 'NEEDS_VERIFICATION';
    db.prepare(
      `UPDATE tripay_transactions SET reconciliation_status = ?, reconciliation_notes = ?, updated_at = datetime('now') WHERE id = ?`,
    ).run(targetStatus, `Status Tripay masih ${tx.status} (belum dibayar/lunas)`, tx.id);
    return { status: targetStatus, journalId: null };
  }

  const billPortion = roundMoney(tx.amount - (tx.fee_customer || 0));

  // Priority 1: Exact merchant_ref match against invoice_number
  if (tx.merchant_ref) {
    const inv = db
      .prepare(`SELECT * FROM invoices WHERE UPPER(invoice_number) = UPPER(?) LIMIT 1`)
      .get(tx.merchant_ref.trim()) as any;
    if (inv) {
      // Check if invoice is cancelled
      if (inv.status === 'Dibatalkan') {
        db.prepare(
          `UPDATE tripay_transactions SET reconciliation_status = 'NEEDS_VERIFICATION', matched_invoice_id = ?, matched_customer_id = ?, reconciliation_notes = ?, updated_at = datetime('now') WHERE id = ?`,
        ).run(inv.id, inv.customer_id, `Invoice ${inv.invoice_number} berstatus Dibatalkan`, tx.id);
        return { status: 'NEEDS_VERIFICATION', journalId: null };
      }
      return postTripaySettlementJournal(db, {
        tx,
        invoice: inv,
        customerId: inv.customer_id,
        matchMode: 'AUTO_MATCHED',
        actorId,
        actorUsername,
        notes: `Cocok otomatis via merchant_ref (${inv.invoice_number})`,
      });
    }
  }

  // Priority 2: Phone match or unambiguous Customer Name match
  const normPhone = normalizePhone(tx.customer_phone || '');
  let matchedCustomer: any = null;
  let customerAmbiguous = false;

  if (normPhone.length >= 9) {
    const phoneCandidates = (db.prepare(`SELECT * FROM customers`).all() as any[]).filter(
      (c) => normalizePhone(c.phone) === normPhone,
    );
    if (phoneCandidates.length === 1) {
      matchedCustomer = phoneCandidates[0];
    } else if (phoneCandidates.length > 1) {
      customerAmbiguous = true;
    }
  }

  if (!matchedCustomer && !customerAmbiguous && tx.customer_name) {
    const nameMatches = db
      .prepare(`SELECT * FROM customers WHERE LOWER(TRIM(name)) = LOWER(TRIM(?))`)
      .all(tx.customer_name) as any[];
    if (nameMatches.length === 1) {
      matchedCustomer = nameMatches[0];
    } else if (nameMatches.length > 1) {
      customerAmbiguous = true;
    }
  }

  if (customerAmbiguous) {
    db.prepare(
      `UPDATE tripay_transactions SET reconciliation_status = 'NEEDS_VERIFICATION', reconciliation_notes = ?, updated_at = datetime('now') WHERE id = ?`,
    ).run('Nama/nomor telepon pelanggan cocok pada lebih dari 1 akun; memerlukan pemeriksaan manual.', tx.id);
    return { status: 'NEEDS_VERIFICATION', journalId: null };
  }

  if (matchedCustomer) {
    const openInvoices = db
      .prepare(
        `SELECT * FROM invoices WHERE customer_id = ? AND status IN ('Belum dibayar', 'Menunggu pembayaran', 'Dibayar sebagian', 'Terlambat') ORDER BY due_date ASC`,
      )
      .all(matchedCustomer.id) as any[];

    const exactAmountMatches = openInvoices.filter(
      (inv) => Math.abs(roundMoney(inv.remaining_amount) - billPortion) <= 1,
    );

    if (exactAmountMatches.length === 1 && openInvoices.length === 1) {
      const inv = exactAmountMatches[0];
      return postTripaySettlementJournal(db, {
        tx,
        invoice: inv,
        customerId: matchedCustomer.id,
        matchMode: 'AUTO_MATCHED',
        actorId,
        actorUsername,
        notes: `Cocok otomatis via identitas pelanggan & nominal tagihan (${inv.invoice_number})`,
      });
    }

    // Customer identified, but invoice or nominal is ambiguous/mismatch -> Manual verification queue
    db.prepare(
      `UPDATE tripay_transactions SET reconciliation_status = 'NEEDS_VERIFICATION', matched_customer_id = ?, reconciliation_notes = ?, updated_at = datetime('now') WHERE id = ?`,
    ).run(
      matchedCustomer.id,
      openInvoices.length === 0
        ? `Pelanggan ${matchedCustomer.name} ditemukan tetapi tidak ada tagihan aktif yang cocok.`
        : `Pelanggan ${matchedCustomer.name} ditemukan, namun nominal/nomor invoice perlu konfirmasi manual.`,
      tx.id,
    );
    return { status: 'NEEDS_VERIFICATION', journalId: null };
  }

  // Priority 3: Check if nominal matches a unique open invoice? No—without customer identity, mark UNIDENTIFIED!
  db.prepare(
    `UPDATE tripay_transactions SET reconciliation_status = 'UNIDENTIFIED', reconciliation_notes = ?, updated_at = datetime('now') WHERE id = ?`,
  ).run('Pelanggan dan invoice tidak ditemukan di database.', tx.id);
  return { status: 'UNIDENTIFIED', journalId: null };
}
