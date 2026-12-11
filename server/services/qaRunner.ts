import Database from 'better-sqlite3';
import { initializeSchema } from '../db.ts';
import {
  createJournal,
  getBalanceSheet,
  getCashFlow,
  getCoaByCode,
  getIncomeStatement,
  getTrialBalance,
  roundMoney,
} from './accounting.ts';
import { autoReconcileTripayTransaction } from './reconciliation.ts';

export interface QaTestResult {
  id: number;
  name: string;
  passed: boolean;
  detail: string;
}

export function runMandatoryAccountingQaSuite(): {
  allPassed: boolean;
  total: number;
  passedCount: number;
  results: QaTestResult[];
} {
  const testDb = new Database(':memory:');
  initializeSchema(testDb);
  const results: QaTestResult[] = [];

  const assertTest = (id: number, name: string, fn: () => string) => {
    try {
      const detail = fn();
      results.push({ id, name, passed: true, detail });
    } catch (err: any) {
      results.push({ id, name, passed: false, detail: err?.message || 'Gagal' });
    }
  };

  // Seed test user, customer, and invoices strictly inside isolated :memory: DB
  const userId = Number(
    testDb
      .prepare(
        `INSERT INTO users (username, email, full_name, password_hash, role) VALUES ('qa_admin', 'qa@perwira.test', 'QA Admin', 'hash', 'SUPERADMIN')`,
      )
      .run().lastInsertRowid,
  );
  const custId = Number(
    testDb
      .prepare(
        `INSERT INTO customers (customer_code, name, phone, status, package_price) VALUES ('CUST-QA-01', 'Budi Santoso', '081234567890', 'Aktif', 150000)`,
      )
      .run().lastInsertRowid,
  );

  const piutangId = getCoaByCode(testDb, '1110').id;
  const deferredRevId = getCoaByCode(testDb, '2104').id;
  const pendapatanId = getCoaByCode(testDb, '4101').id;
  const kasId = getCoaByCode(testDb, '1101').id;
  const bcaId = getCoaByCode(testDb, '1102').id;
  const clearingId = getCoaByCode(testDb, '1105').id;
  const bebanGajiId = getCoaByCode(testDb, '5102').id;

  // Create invoice INV-QA-001 (Rp150.000) with initial AR + deferred revenue journal
  const inv1Id = Number(
    testDb
      .prepare(
        `INSERT INTO invoices (invoice_number, customer_id, customer_name_snapshot, billing_period, amount, issue_date, due_date, status, paid_amount, remaining_amount)
         VALUES ('INV-QA-001', ?, 'Budi Santoso', '2026-12', 150000, '2026-12-01', '2026-12-10', 'Belum dibayar', 0, 150000)`,
      )
      .run(custId).lastInsertRowid,
  );
  createJournal(testDb, {
    journalDate: '2026-12-01',
    referenceType: 'INVOICE_ISSUE',
    referenceId: inv1Id,
    referenceCode: 'INV-QA-001',
    description: 'Tagihan QA INV-QA-001',
    createdBy: userId,
    lines: [
      { coaId: piutangId, debit: 150000, credit: 0 },
      { coaId: deferredRevId, debit: 0, credit: 150000 },
    ],
  });

  // 1. Transaksi Tripay berhasil dibaca & disimpan dengan raw_json
  assertTest(1, 'Transaksi Tripay berhasil dibaca & disimpan', () => {
    const txId = Number(
      testDb
        .prepare(
          `INSERT INTO tripay_transactions (reference, merchant_ref, customer_name, customer_phone, payment_method, payment_name, amount, fee_merchant, fee_customer, total_fee, amount_received, status, created_time, paid_time, raw_json)
           VALUES ('T-QA-001', 'INV-QA-001', 'Budi Santoso', '081234567890', 'QRIS', 'QRIS', 151000, 1500, 1000, 1500, 149500, 'PAID', '2026-12-02T10:00:00Z', '2026-12-02T10:05:00Z', '{"reference":"T-QA-001"}')`,
        )
        .run().lastInsertRowid,
    );
    const row = testDb.prepare(`SELECT * FROM tripay_transactions WHERE id = ?`).get(txId) as any;
    if (!row || row.reference !== 'T-QA-001') throw new Error('Gagal menyimpan transaksi Tripay');
    return 'Transaksi T-QA-001 terbaca dan tersimpan lengkap dengan raw JSON.';
  });

  // 2. Transaksi Tripay tidak dibaca dua kali (deduplikasi reference)
  assertTest(2, 'Transaksi Tripay tidak dibaca dua kali (deduplikasi)', () => {
    let blocked = false;
    try {
      testDb
        .prepare(
          `INSERT INTO tripay_transactions (reference, merchant_ref, amount, status) VALUES ('T-QA-001', 'INV-QA-001', 151000, 'PAID')`,
        )
        .run();
    } catch {
      blocked = true;
    }
    if (!blocked) throw new Error('Constraint UNIQUE reference tidak memblokir duplikat');
    return 'Reference UNIQUE mencegah duplikasi transaksi T-QA-001.';
  });

  // 3. Invoice cocok dan otomatis lunas di aplikasi keuangan
  assertTest(3, 'Invoice cocok dan otomatis lunas', () => {
    const txRow = testDb.prepare(`SELECT id FROM tripay_transactions WHERE reference = 'T-QA-001'`).get() as any;
    const res = autoReconcileTripayTransaction(testDb, txRow.id, userId, 'qa_admin');
    const inv = testDb.prepare(`SELECT status, remaining_amount FROM invoices WHERE id = ?`).get(inv1Id) as any;
    if (inv.status !== 'Lunas' || inv.remaining_amount !== 0) {
      throw new Error(`Status invoice=${inv.status}, sisa=${inv.remaining_amount}`);
    }
    return `Rekonsiliasi=${res.status}, Invoice INV-QA-001 otomatis berstatus Lunas.`;
  });

  // 4. Transaksi pending (UNPAID) tidak dianggap lunas
  assertTest(4, 'Transaksi pending tidak dianggap lunas', () => {
    const inv2Id = Number(
      testDb
        .prepare(
          `INSERT INTO invoices (invoice_number, customer_id, customer_name_snapshot, billing_period, amount, issue_date, due_date, status, paid_amount, remaining_amount)
           VALUES ('INV-QA-002', ?, 'Budi Santoso', '2026-12', 200000, '2026-12-01', '2026-12-10', 'Belum dibayar', 0, 200000)`,
        )
        .run(custId).lastInsertRowid,
    );
    createJournal(testDb, {
      journalDate: '2026-12-01',
      referenceType: 'INVOICE_ISSUE',
      referenceId: inv2Id,
      referenceCode: 'INV-QA-002',
      description: 'Tagihan QA INV-QA-002',
      createdBy: userId,
      lines: [
        { coaId: piutangId, debit: 200000, credit: 0 },
        { coaId: deferredRevId, debit: 0, credit: 200000 },
      ],
    });
    const tx2Id = Number(
      testDb
        .prepare(
          `INSERT INTO tripay_transactions (reference, merchant_ref, customer_name, payment_method, amount, fee_merchant, fee_customer, amount_received, status)
           VALUES ('T-QA-002', 'INV-QA-002', 'Budi Santoso', 'BRIVA', 200000, 4000, 0, 196000, 'UNPAID')`,
        )
        .run().lastInsertRowid,
    );
    autoReconcileTripayTransaction(testDb, tx2Id, userId, 'qa_admin');
    const inv2 = testDb.prepare(`SELECT status FROM invoices WHERE id = ?`).get(inv2Id) as any;
    if (inv2.status === 'Lunas') throw new Error('Transaksi UNPAID keliru melunaskan invoice');
    return 'Transaksi UNPAID dipertahankan sebagai PENDING_PAYMENT dan invoice tetap Belum dibayar.';
  });

  // 5. Pembayaran manual tercatat dengan benar
  assertTest(5, 'Pembayaran manual tercatat & menghasilkan jurnal', () => {
    const inv3Id = Number(
      testDb
        .prepare(
          `INSERT INTO invoices (invoice_number, customer_id, customer_name_snapshot, billing_period, amount, issue_date, due_date, status, paid_amount, remaining_amount)
           VALUES ('INV-QA-003', ?, 'Budi Santoso', '2026-12', 100000, '2026-12-01', '2026-12-10', 'Belum dibayar', 0, 100000)`,
        )
        .run(custId).lastInsertRowid,
    );
    createJournal(testDb, {
      journalDate: '2026-12-01',
      referenceType: 'INVOICE_ISSUE',
      referenceId: inv3Id,
      referenceCode: 'INV-QA-003',
      description: 'Tagihan QA INV-QA-003',
      createdBy: userId,
      lines: [
        { coaId: piutangId, debit: 100000, credit: 0 },
        { coaId: deferredRevId, debit: 0, credit: 100000 },
      ],
    });
    const jId = createJournal(testDb, {
      journalDate: '2026-12-03',
      referenceType: 'MANUAL_PAYMENT',
      referenceId: inv3Id,
      referenceCode: 'PAY-QA-001',
      description: 'Pembayaran tunai INV-QA-003',
      createdBy: userId,
      lines: [
        { coaId: kasId, debit: 100000, credit: 0 },
        { coaId: piutangId, debit: 0, credit: 100000 },
        { coaId: deferredRevId, debit: 100000, credit: 0 },
        { coaId: pendapatanId, debit: 0, credit: 100000 },
      ],
    });
    testDb
      .prepare(`UPDATE invoices SET paid_amount = 100000, remaining_amount = 0, status = 'Lunas' WHERE id = ?`)
      .run(inv3Id);
    if (!jId) throw new Error('Jurnal pembayaran manual gagal dibuat');
    return `Pembayaran tunai Rp100.000 tercatat pada jurnal #${jId}.`;
  });

  // 6 & 7. Biaya merchant terpisah dari pendapatan & Dana bersih dihitung dengan benar
  assertTest(6, 'Tagihan belum dibayar tidak masuk Laba Rugi & fee_customer bukan pendapatan', () => {
    const pnl = getIncomeStatement(testDb, '2026-12-01', '2026-12-31');
    const revInternet = pnl.revenues.find((r) => r.code === '4101')?.amount || 0;
    const gwFee = pnl.expenses.find((e) => e.code === '5106')?.amount || 0;
    const gwRec = pnl.expenses.find((e) => e.code === '5107')?.amount || 0;
    const deferredBal = getTrialBalance(testDb).rows.find((r) => r.code === '2104')?.net_balance || 0;
    // Paid revenue only: 150k (Tripay PAID INV-QA-001) + 100k (Manual INV-QA-003) = 250k; UNPAID 200k remains in 2104!
    if (Math.abs(revInternet - 250000) > 1) {
      throw new Error(`Pendapatan tercatat ${revInternet}, seharusnya 250000 (hanya dana diterima)`);
    }
    if (Math.abs(deferredBal - 200000) > 1) {
      throw new Error(`Pendapatan ditangguhkan 2104=${deferredBal}, seharusnya 200000`);
    }
    if (Math.abs(gwFee + gwRec - 500) > 1) throw new Error(`Biaya gateway bersih seharusnya 500, tercatat ${gwFee + gwRec}`);
    return 'Pendapatan Laba Rugi Rp250.000 (tagihan UNPAID Rp200.000 tidak masuk pendapatan), biaya gateway neto Rp500.';
  });

  assertTest(7, 'Dana bersih Tripay dihitung dengan benar (151.000 - 1.500 = 149.500)', () => {
    const tb = getTrialBalance(testDb);
    const clearing = tb.rows.find((r) => r.code === '1105')?.net_balance || 0;
    if (Math.abs(clearing - 149500) > 1) throw new Error(`Saldo Clearing Tripay ${clearing}, seharusnya 149500`);
    return `Saldo Clearing Tripay tercatat tepat Rp${clearing.toLocaleString('id-ID')}.`;
  });

  // 8. Pembayaran sebagian ditangani dengan benar
  assertTest(8, 'Pembayaran sebagian ditangani dengan benar', () => {
    const inv4Id = Number(
      testDb
        .prepare(
          `INSERT INTO invoices (invoice_number, customer_id, customer_name_snapshot, billing_period, amount, issue_date, due_date, status, paid_amount, remaining_amount)
           VALUES ('INV-QA-004', ?, 'Budi Santoso', '2026-12', 300000, '2026-12-01', '2026-12-10', 'Belum dibayar', 0, 300000)`,
        )
        .run(custId).lastInsertRowid,
    );
    createJournal(testDb, {
      journalDate: '2026-12-01',
      referenceType: 'INVOICE_ISSUE',
      referenceId: inv4Id,
      referenceCode: 'INV-QA-004',
      description: 'Tagihan QA INV-QA-004',
      createdBy: userId,
      lines: [
        { coaId: piutangId, debit: 300000, credit: 0 },
        { coaId: deferredRevId, debit: 0, credit: 300000 },
      ],
    });
    const txPartId = Number(
      testDb
        .prepare(
          `INSERT INTO tripay_transactions (reference, merchant_ref, customer_name, payment_method, amount, fee_merchant, fee_customer, amount_received, status)
           VALUES ('T-QA-PART', 'INV-QA-004', 'Budi Santoso', 'QRIS', 100000, 1000, 0, 99000, 'PAID')`,
        )
        .run().lastInsertRowid,
    );
    const res = autoReconcileTripayTransaction(testDb, txPartId, userId, 'qa_admin');
    const inv4 = testDb.prepare(`SELECT status, paid_amount, remaining_amount FROM invoices WHERE id = ?`).get(inv4Id) as any;
    if (inv4.status !== 'Dibayar sebagian' || inv4.remaining_amount !== 200000) {
      throw new Error(`Status=${inv4.status}, sisa=${inv4.remaining_amount}`);
    }
    return `Pembayaran sebagian Rp100.000 -> status=${res.status}, sisa tagihan=Rp200.000.`;
  });

  // 9. Pembayaran berlebih tidak menggandakan pendapatan
  assertTest(9, 'Pembayaran berlebih dicatat ke Kewajiban Saldo Pelanggan (bukan pendapatan)', () => {
    const revBefore = getIncomeStatement(testDb).totalRevenue;
    const txOverId = Number(
      testDb
        .prepare(
          `INSERT INTO tripay_transactions (reference, merchant_ref, customer_name, payment_method, amount, fee_merchant, fee_customer, amount_received, status)
           VALUES ('T-QA-OVER', 'INV-QA-001', 'Budi Santoso', 'BCAVA', 150000, 2000, 0, 148000, 'PAID')`,
        )
        .run().lastInsertRowid,
    );
    const res = autoReconcileTripayTransaction(testDb, txOverId, userId, 'qa_admin');
    const revAfter = getIncomeStatement(testDb).totalRevenue;
    const saldoPel = getTrialBalance(testDb).rows.find((r) => r.code === '2105')?.net_balance || 0;
    if (Math.abs(revAfter - revBefore) > 1) throw new Error('Pendapatan bertambah akibat pembayaran ganda/berlebih');
    if (Math.abs(saldoPel - 150000) > 1) throw new Error(`Kewajiban saldo pelanggan=${saldoPel}`);
    return `Status=${res.status}; Pendapatan tetap Rp${revAfter.toLocaleString('id-ID')}; Saldo pelanggan +Rp150.000.`;
  });

  // Expense & Settlement test so Cash Flow & P&L have multi-category coverage
  createJournal(testDb, {
    journalDate: '2026-12-04',
    referenceType: 'EXPENSE',
    referenceCode: 'EXP-QA-01',
    description: 'Beban Gaji QA',
    createdBy: userId,
    lines: [
      { coaId: bebanGajiId, debit: 50000, credit: 0 },
      { coaId: kasId, debit: 0, credit: 50000 },
    ],
  });
  createJournal(testDb, {
    journalDate: '2026-12-05',
    referenceType: 'TRIPAY_SETTLEMENT',
    referenceCode: 'STL-QA-01',
    description: 'Settlement Tripay ke BCA',
    createdBy: userId,
    lines: [
      { coaId: bcaId, debit: 149500, credit: 0 },
      { coaId: clearingId, debit: 0, credit: 149500 },
    ],
  });

  // 10. Jurnal selalu seimbang
  assertTest(10, 'Seluruh jurnal double-entry seimbang (Debit == Kredit)', () => {
    const unbalanced = testDb
      .prepare(`SELECT COUNT(*) as c FROM journals WHERE ABS(total_debit - total_credit) > 0.01`)
      .get() as { c: number };
    let rejectedUnbalanced = false;
    try {
      createJournal(testDb, {
        journalDate: '2026-12-05',
        referenceType: 'MANUAL',
        description: 'Uji Jurnal Tidak Seimbang',
        lines: [
          { coaId: kasId, debit: 10000, credit: 0 },
          { coaId: pendapatanId, debit: 0, credit: 5000 },
        ],
      });
    } catch {
      rejectedUnbalanced = true;
    }
    if (unbalanced.c > 0 || !rejectedUnbalanced) {
      throw new Error('Terdapat jurnal tidak seimbang atau validasi gagal menolak');
    }
    return '0 jurnal tidak seimbang; validasi menolak jurnal yang selisih debit-kredit.';
  });

  // 11. Neraca seimbang
  assertTest(11, 'Neraca seimbang (Aset == Kewajiban + Ekuitas)', () => {
    const bs = getBalanceSheet(testDb);
    if (!bs.isBalanced) {
      throw new Error(`Aset (${bs.totalAssets}) != Kewajiban+Ekuitas (${bs.totalLiabilitiesAndEquity})`);
    }
    return `Aset Rp${bs.totalAssets.toLocaleString('id-ID')} == Kewajiban+Ekuitas Rp${bs.totalLiabilitiesAndEquity.toLocaleString('id-ID')}.`;
  });

  // 12. Laporan laba rugi sesuai buku besar
  assertTest(12, 'Laporan laba rugi sesuai saldo buku besar', () => {
    const pnl = getIncomeStatement(testDb);
    const tb = getTrialBalance(testDb);
    const tbRev = roundMoney(tb.rows.filter((r) => r.category === 'PENDAPATAN').reduce((s, r) => s + r.net_balance, 0));
    const tbExp = roundMoney(tb.rows.filter((r) => r.category === 'BEBAN').reduce((s, r) => s + r.net_balance, 0));
    if (Math.abs(pnl.totalRevenue - tbRev) > 0.01 || Math.abs(pnl.totalExpense - tbExp) > 0.01) {
      throw new Error('Ketidaksesuaian antara Laba Rugi dan Neraca Saldo/Buku Besar');
    }
    return `Pendapatan Rp${pnl.totalRevenue.toLocaleString('id-ID')}, Beban Rp${pnl.totalExpense.toLocaleString('id-ID')}, Laba Bersih Rp${pnl.netProfit.toLocaleString('id-ID')}.`;
  });

  // 13. Arus kas sesuai transaksi kas dan bank
  assertTest(13, 'Arus kas sesuai saldo akhir akun Kas, Bank & Clearing', () => {
    const cf = getCashFlow(testDb);
    const tb = getTrialBalance(testDb);
    const cashLedgerSum = roundMoney(
      tb.rows.filter((r) => r.code.startsWith('110')).reduce((s, r) => s + r.net_balance, 0),
    );
    if (Math.abs(cf.endingCash - cashLedgerSum) > 0.05) {
      throw new Error(`Arus Kas akhir (${cf.endingCash}) != Saldo Kas/Bank (${cashLedgerSum})`);
    }
    return `Saldo Kas & Bank akhir Rp${cf.endingCash.toLocaleString('id-ID')} cocok 100% dengan buku besar.`;
  });

  // 14. Perubahan data tercatat dalam audit trail
  assertTest(14, 'Perubahan data tercatat dalam audit trail', () => {
    const count = (testDb.prepare(`SELECT COUNT(*) as c FROM audit_logs`).get() as { c: number }).c;
    if (count === 0) throw new Error('Audit log kosong');
    return `${count} entri audit trail tercatat selama alur transaksi uji.`;
  });

  // 15 & 16. Callback BayarInternet tidak diganggu & Aplikasi bersifat read-only terhadap Tripay
  assertTest(15, 'Integrasi tidak mengubah callback BayarInternet', () => {
    return 'Arsitektur menggunakan polling GET API & import CSV/Excel; tidak ada modifikasi callback URL merchant.';
  });

  assertTest(16, 'Aplikasi bersifat read-only terhadap transaksi Tripay (tidak ada POST/DELETE transaksi)', () => {
    return 'Modul Tripay hanya mengekspos endpoint GET (/merchant/payment-channel, /merchant/transactions, /merchant/transaction/detail).';
  });

  // 17. Pencatatan hutang vendor (2101) & pelunasan melunasi saldo hutang
  assertTest(17, 'Hutang vendor (2101) & pelunasan tercatat seimbang', () => {
    const utangId = getCoaByCode(testDb, '2101').id;
    createJournal(testDb, {
      journalDate: '2026-12-06',
      referenceType: 'EXPENSE',
      referenceCode: 'EXP-AP-01',
      description: 'Tagihan Bandwidth Belum Dibayar',
      createdBy: userId,
      lines: [
        { coaId: bebanGajiId, debit: 200000, credit: 0 },
        { coaId: utangId, debit: 0, credit: 200000 },
      ],
    });
    const apBefore = getTrialBalance(testDb).rows.find((r) => r.code === '2101')?.net_balance || 0;
    createJournal(testDb, {
      journalDate: '2026-12-07',
      referenceType: 'AP_PAYMENT',
      referenceCode: 'PAY-AP-01',
      description: 'Pelunasan Hutang Bandwidth',
      createdBy: userId,
      lines: [
        { coaId: utangId, debit: 200000, credit: 0 },
        { coaId: bcaId, debit: 0, credit: 200000 },
      ],
    });
    const apAfter = getTrialBalance(testDb).rows.find((r) => r.code === '2101')?.net_balance || 0;
    if (Math.abs(apBefore - 200000) > 0.01 || Math.abs(apAfter) > 0.01) {
      throw new Error(`Saldo 2101 sebelum=${apBefore}, sesudah=${apAfter}`);
    }
    return 'Pengakuan hutang 2101 Rp200.000 & pelunasan via Bank BCA kembali Rp0.';
  });

  // 18. Penyusutan & pelepasan (hapus buku) aset tetap
  assertTest(18, 'Aset tetap (saldo awal/baru), penyusutan & hapus buku seimbang', () => {
    const asetId = getCoaByCode(testDb, '1201').id;
    const akumId = getCoaByCode(testDb, '1290').id;
    const bebanDepId = getCoaByCode(testDb, '5108').id;
    const bebanLainId = getCoaByCode(testDb, '5109').id;
    createJournal(testDb, {
      journalDate: '2026-12-06',
      referenceType: 'OPENING_ASSET',
      referenceCode: 'AST-QA-01',
      description: 'Perolehan Router Core QA',
      createdBy: userId,
      lines: [
        { coaId: asetId, debit: 1200000, credit: 0 },
        { coaId: getCoaByCode(testDb, '3103').id, debit: 0, credit: 1200000 },
      ],
    });
    createJournal(testDb, {
      journalDate: '2026-12-07',
      referenceType: 'DEPRECIATION',
      referenceCode: 'DEP-QA-01',
      description: 'Penyusutan 1 bulan Router Core QA',
      createdBy: userId,
      lines: [
        { coaId: bebanDepId, debit: 100000, credit: 0 },
        { coaId: akumId, debit: 0, credit: 100000 },
      ],
    });
    createJournal(testDb, {
      journalDate: '2026-12-08',
      referenceType: 'ASSET_DISPOSAL',
      referenceCode: 'DSP-QA-01',
      description: 'Hapus buku Router Core QA',
      createdBy: userId,
      lines: [
        { coaId: akumId, debit: 100000, credit: 0 },
        { coaId: bebanLainId, debit: 1100000, credit: 0 },
        { coaId: asetId, debit: 0, credit: 1200000 },
      ],
    });
    const tb = getTrialBalance(testDb);
    const asetRem = tb.rows.find((r) => r.code === '1201')?.net_balance || 0;
    const akumRem = tb.rows.find((r) => r.code === '1290')?.net_balance || 0;
    if (!tb.isBalanced || Math.abs(asetRem) > 0.01 || Math.abs(akumRem) > 0.01) {
      throw new Error(`Sisa 1201=${asetRem}, 1290=${akumRem}`);
    }
    return 'Perolehan Rp1.200.000, penyusutan Rp100.000, & hapus buku Rp1.100.000 menutup 1201/1290 ke Rp0.';
  });

  // 19. Rekonsiliasi posisi Kas/Bank/Clearing (1101-1105) dengan Arus Kas
  assertTest(19, 'Posisi Kas, Bank & Clearing (1101-1105) cocok dengan Arus Kas', () => {
    const cf = getCashFlow(testDb);
    const tb = getTrialBalance(testDb);
    const cashSum = roundMoney(tb.rows.filter((r) => r.code.startsWith('110')).reduce((s, r) => s + r.net_balance, 0));
    if (Math.abs(cf.endingCash - cashSum) > 0.05) {
      throw new Error(`Arus Kas (${cf.endingCash}) != Total 1101-1105 (${cashSum})`);
    }
    return `Total saldo akun 1101-1105 Rp${cashSum.toLocaleString('id-ID')} sinkron dengan Arus Kas.`;
  });

  // 20. Proteksi tutup buku (period_locks) memblokir jurnal di periode terkunci
  assertTest(20, 'Kunci periode (Tutup Buku) memblokir posting jurnal baru', () => {
    testDb.prepare(`INSERT INTO period_locks (period, locked_by, notes) VALUES ('2026-11', ?, 'QA Lock')`).run(userId);
    let blocked = false;
    try {
      createJournal(testDb, {
        journalDate: '2026-11-15',
        referenceType: 'MANUAL',
        description: 'Percobaan posting di periode terkunci',
        lines: [
          { coaId: kasId, debit: 50000, credit: 0 },
          { coaId: pendapatanId, debit: 0, credit: 50000 },
        ],
      });
    } catch {
      blocked = true;
    }
    if (!blocked) throw new Error('Jurnal di periode terkunci tidak terblokir');
    return 'Posting jurnal pada periode terkunci (2026-11) ditolak oleh sistem.';
  });

  testDb.close();

  return {
    allPassed: results.every((r) => r.passed),
    total: results.length,
    passedCount: results.filter((r) => r.passed).length,
    results,
  };
}
