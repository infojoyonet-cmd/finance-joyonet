import type Database from 'better-sqlite3';
import { logAudit } from '../auth.ts';
import { createJournal, getCoaByCode, roundMoney } from './accounting.ts';

function extractPhoneTokens(phone: string): string[] {
  const parts = String(phone || '')
    .split(/[/,;|\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const tokens: string[] = [];
  for (const part of parts) {
    let digits = part.replace(/\D/g, '');
    if (!digits) continue;
    // Strip leading 62 country code if present (or 620 typo)
    if (digits.startsWith('62') && digits.length >= 10) {
      digits = digits.slice(2);
    }
    // Strip leading 0 so 0812..., 62812..., and 812... (Excel-stripped zero) all match identically
    digits = digits.replace(/^0+/, '');
    if (digits.length >= 8) {
      tokens.push(digits);
    }
  }
  return Array.from(new Set(tokens));
}

function normalizeCustomerName(name: string): string {
  return String(name || '')
    .toLowerCase()
    .replace(/[.,/#!$%^&*;:{}=\-_`~()'"]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeRefToken(value: string): string {
  return String(value || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

function extractCandidateRefsFromTx(tx: any): string[] {
  const refs: string[] = [];
  if (tx.merchant_ref && String(tx.merchant_ref).trim()) {
    refs.push(String(tx.merchant_ref).trim());
  }
  if (tx.raw_json) {
    try {
      const parsed = typeof tx.raw_json === 'string' ? JSON.parse(tx.raw_json) : tx.raw_json;
      if (parsed?.merchant_ref && String(parsed.merchant_ref).trim()) {
        refs.push(String(parsed.merchant_ref).trim());
      }
      if (Array.isArray(parsed?.order_items)) {
        for (const item of parsed.order_items) {
          if (item?.sku && String(item.sku).trim()) refs.push(String(item.sku).trim());
          if (item?.invoice_number && String(item.invoice_number).trim()) refs.push(String(item.invoice_number).trim());
        }
      }
    } catch {
      // ignore malformed raw_json
    }
  }
  return Array.from(new Set(refs));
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
  const candidateRefs = extractCandidateRefsFromTx(tx);

  // Priority 1: Match merchant_ref / order_items SKU against invoice_number
  if (candidateRefs.length > 0) {
    let matchedInv: any = null;

    // 1A: Exact case-insensitive invoice_number match
    for (const ref of candidateRefs) {
      const exactInv = db
        .prepare(`SELECT * FROM invoices WHERE UPPER(TRIM(invoice_number)) = UPPER(?) LIMIT 1`)
        .get(ref) as any;
      if (exactInv) {
        matchedInv = exactInv;
        break;
      }
    }

    // 1B: Normalized alphanumeric invoice_number match or embedded invoice_number inside merchant_ref
    if (!matchedInv) {
      const allActiveInvoices = db
        .prepare(`SELECT * FROM invoices WHERE status != 'Dibatalkan'`)
        .all() as any[];

      for (const ref of candidateRefs) {
        const refNorm = normalizeRefToken(ref);
        if (refNorm.length < 5) continue;
        const normMatches = allActiveInvoices.filter((inv) => {
          const invNorm = normalizeRefToken(inv.invoice_number);
          return invNorm.length >= 5 && (invNorm === refNorm || (invNorm.length >= 7 && refNorm.includes(invNorm)));
        });
        if (normMatches.length === 1) {
          matchedInv = normMatches[0];
          break;
        }
      }
    }

    if (matchedInv) {
      if (matchedInv.status === 'Dibatalkan') {
        db.prepare(
          `UPDATE tripay_transactions SET reconciliation_status = 'NEEDS_VERIFICATION', matched_invoice_id = ?, matched_customer_id = ?, reconciliation_notes = ?, updated_at = datetime('now') WHERE id = ?`,
        ).run(matchedInv.id, matchedInv.customer_id, `Invoice ${matchedInv.invoice_number} berstatus Dibatalkan`, tx.id);
        return { status: 'NEEDS_VERIFICATION', journalId: null };
      }
      return postTripaySettlementJournal(db, {
        tx,
        invoice: matchedInv,
        customerId: matchedInv.customer_id,
        matchMode: 'AUTO_MATCHED',
        actorId,
        actorUsername,
        notes: `Cocok otomatis via merchant_ref (${matchedInv.invoice_number})`,
      });
    }
  }

  // Priority 2: Identify Customer via merchant_ref customer_code, canonical phone, or normalized name
  const allCustomers = db.prepare(`SELECT * FROM customers`).all() as any[];
  let matchedCustomer: any = null;
  let customerAmbiguous = false;
  let matchReason = '';

  // 2A: customer_code in merchant_ref / order_items (ignoring AUTO- generated codes)
  if (candidateRefs.length > 0) {
    for (const ref of candidateRefs) {
      const refUpper = ref.toUpperCase();
      const codeMatches = allCustomers.filter((c) => {
        const code = String(c.customer_code || '').trim().toUpperCase();
        return code && !code.startsWith('AUTO-') && (code === refUpper || (code.length >= 4 && refUpper.includes(code)));
      });
      if (codeMatches.length === 1) {
        matchedCustomer = codeMatches[0];
        matchReason = `kode pelanggan ${matchedCustomer.customer_code}`;
        break;
      }
    }
  }

  // 2B: Canonical Indonesian phone match (handles 62..., 0..., and missing leading 0 from Excel)
  const txPhoneTokens = extractPhoneTokens(tx.customer_phone || '');
  if (!matchedCustomer && txPhoneTokens.length > 0) {
    const phoneCandidates = allCustomers.filter((c) => {
      const cTokens = extractPhoneTokens(c.phone || '');
      return cTokens.some((ct) => txPhoneTokens.includes(ct));
    });
    if (phoneCandidates.length === 1) {
      matchedCustomer = phoneCandidates[0];
      matchReason = 'nomor HP pelanggan';
    } else if (phoneCandidates.length > 1) {
      // If a real customer and an AUTO-UNVER placeholder share the phone, prefer the verified real customer
      const realMatches = phoneCandidates.filter((c) => !String(c.customer_code || '').startsWith('AUTO-UNVER-'));
      if (realMatches.length === 1) {
        matchedCustomer = realMatches[0];
        matchReason = 'nomor HP pelanggan';
      } else {
        customerAmbiguous = true;
      }
    }
  }

  // 2C: Normalized customer name match
  const txNormName = normalizeCustomerName(tx.customer_name || '');
  if (!matchedCustomer && !customerAmbiguous && txNormName.length >= 2) {
    const nameMatches = allCustomers.filter((c) => normalizeCustomerName(c.name || '') === txNormName);
    if (nameMatches.length === 1) {
      matchedCustomer = nameMatches[0];
      matchReason = 'nama pelanggan';
    } else if (nameMatches.length > 1) {
      // Disambiguate if only 1 candidate has an open invoice matching the exact bill amount
      const exactNominalCandidates = nameMatches.filter((c) => {
        const invs = db
          .prepare(
            `SELECT remaining_amount FROM invoices
             WHERE customer_id = ? AND status IN ('Belum dibayar', 'Menunggu pembayaran', 'Dibayar sebagian', 'Terlambat')
               AND remaining_amount > 0.01`,
          )
          .all(c.id) as Array<{ remaining_amount: number }>;
        return invs.some((inv) => Math.abs(roundMoney(inv.remaining_amount) - billPortion) <= 1);
      });
      if (exactNominalCandidates.length === 1) {
        matchedCustomer = exactNominalCandidates[0];
        matchReason = 'nama pelanggan & nominal tagihan';
      } else {
        customerAmbiguous = true;
      }
    }
  }

  if (customerAmbiguous) {
    db.prepare(
      `UPDATE tripay_transactions SET reconciliation_status = 'NEEDS_VERIFICATION', reconciliation_notes = ?, updated_at = datetime('now') WHERE id = ?`,
    ).run('Nama/nomor telepon pelanggan cocok pada lebih dari 1 akun; memerlukan pemeriksaan manual.', tx.id);
    return { status: 'NEEDS_VERIFICATION', journalId: null };
  }

  // Fallback 2D: Check if an open invoice snapshot/pending phone uniquely identifies customer
  if (!matchedCustomer && txPhoneTokens.length > 0) {
    const openPending = db
      .prepare(
        `SELECT DISTINCT customer_id, pending_customer_phone FROM invoices
         WHERE status IN ('Belum dibayar', 'Menunggu pembayaran', 'Dibayar sebagian', 'Terlambat')
           AND pending_customer_phone != ''`,
      )
      .all() as Array<{ customer_id: number; pending_customer_phone: string }>;
    const matchedCustIds = Array.from(
      new Set(
        openPending
          .filter((row) => extractPhoneTokens(row.pending_customer_phone).some((pt) => txPhoneTokens.includes(pt)))
          .map((r) => r.customer_id),
      ),
    );
    if (matchedCustIds.length === 1) {
      matchedCustomer = allCustomers.find((c) => c.id === matchedCustIds[0]) || null;
      if (matchedCustomer) matchReason = 'nomor HP pada tagihan pending';
    }
  }

  if (matchedCustomer) {
    const openInvoices = db
      .prepare(
        `SELECT * FROM invoices
         WHERE customer_id = ?
           AND status IN ('Belum dibayar', 'Menunggu pembayaran', 'Dibayar sebagian', 'Terlambat')
           AND remaining_amount > 0.01
         ORDER BY due_date ASC, billing_period ASC, id ASC`,
      )
      .all(matchedCustomer.id) as any[];

    const exactAmountMatches = openInvoices.filter(
      (inv) => Math.abs(roundMoney(inv.remaining_amount) - billPortion) <= 1,
    );

    // 3A: Exact single match (even when customer has other unpaid months!)
    if (exactAmountMatches.length === 1) {
      const inv = exactAmountMatches[0];
      return postTripaySettlementJournal(db, {
        tx,
        invoice: inv,
        customerId: matchedCustomer.id,
        matchMode: 'AUTO_MATCHED',
        actorId,
        actorUsername,
        notes: `Cocok otomatis via ${matchReason} & nominal tepat (${inv.invoice_number})`,
      });
    }

    // 3B: Customer has >1 unpaid invoices with identical nominal (e.g. arrears + current month)
    if (exactAmountMatches.length > 1) {
      // Check if merchant_ref mentions a specific billing period (YYYY-MM or YYYYMM)
      const normRefStr = candidateRefs.join(' ').toUpperCase();
      const periodHintMatch = exactAmountMatches.find((inv) => {
        const bp = String(inv.billing_period || '').toUpperCase();
        const bpCompact = bp.replace('-', '');
        return (bp && normRefStr.includes(bp)) || (bpCompact.length === 6 && normRefStr.includes(bpCompact));
      });
      const chosenInv = periodHintMatch || exactAmountMatches[0]; // FIFO oldest due invoice
      return postTripaySettlementJournal(db, {
        tx,
        invoice: chosenInv,
        customerId: matchedCustomer.id,
        matchMode: 'AUTO_MATCHED',
        actorId,
        actorUsername,
        notes: periodHintMatch
          ? `Cocok otomatis via ${matchReason} & periode (${chosenInv.invoice_number})`
          : `Cocok otomatis FIFO ke tagihan tertua via ${matchReason} (${chosenInv.invoice_number})`,
      });
    }

    // 3C: Combined payment covering multiple consecutive oldest open invoices (e.g. 2 months at once)
    if (openInvoices.length > 1) {
      let runningSum = 0;
      const prefixInvoices: any[] = [];
      for (const inv of openInvoices) {
        runningSum = roundMoney(runningSum + roundMoney(inv.remaining_amount));
        prefixInvoices.push(inv);
        if (prefixInvoices.length >= 2 && Math.abs(runningSum - billPortion) <= 1) {
          return postTripaySettlementJournal(db, {
            tx,
            invoice: prefixInvoices[0],
            invoices: prefixInvoices,
            customerId: matchedCustomer.id,
            matchMode: 'AUTO_MATCHED',
            actorId,
            actorUsername,
            notes: `Cocok otomatis gabungan ${prefixInvoices.length} tagihan via ${matchReason} (${prefixInvoices.map((i) => i.invoice_number).join(', ')})`,
          });
        }
        if (runningSum > billPortion + 1) break;
      }
    }

    // Customer identified, but invoice or nominal differs / no open invoice -> Manual verification queue
    db.prepare(
      `UPDATE tripay_transactions SET reconciliation_status = 'NEEDS_VERIFICATION', matched_customer_id = ?, reconciliation_notes = ?, updated_at = datetime('now') WHERE id = ?`,
    ).run(
      matchedCustomer.id,
      openInvoices.length === 0
        ? `Pelanggan ${matchedCustomer.name} ditemukan tetapi belum ada tagihan aktif (upload/buat tagihan agar otomatis cocok).`
        : `Pelanggan ${matchedCustomer.name} ditemukan (${openInvoices.length} tagihan aktif), nominal bayar Rp${billPortion.toLocaleString('id-ID')} berbeda dengan tagihan Rp${openInvoices.map((i) => Number(i.remaining_amount).toLocaleString('id-ID')).join(' / ')}.`,
      tx.id,
    );
    return { status: 'NEEDS_VERIFICATION', journalId: null };
  }

  db.prepare(
    `UPDATE tripay_transactions SET reconciliation_status = 'UNIDENTIFIED', reconciliation_notes = ?, updated_at = datetime('now') WHERE id = ?`,
  ).run('Pelanggan dan invoice tidak ditemukan di database.', tx.id);
  return { status: 'UNIDENTIFIED', journalId: null };
}

export function reconcilePendingPaidTripayTransactions(
  db: Database.Database,
  actorId: number | null = null,
  actorUsername = 'SYSTEM',
) {
  const candidates = db
    .prepare(
      `SELECT id FROM tripay_transactions
       WHERE status = 'PAID' AND journal_id IS NULL
       ORDER BY id ASC`,
    )
    .all() as Array<{ id: number }>;

  let matchedCount = 0;
  let stillPendingCount = 0;

  for (const row of candidates) {
    const outcome = autoReconcileTripayTransaction(db, row.id, actorId, actorUsername);
    if (outcome.journalId) {
      matchedCount++;
    } else {
      stillPendingCount++;
    }
  }

  return {
    processedCount: candidates.length,
    matchedCount,
    stillPendingCount,
  };
}
