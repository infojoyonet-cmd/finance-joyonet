import type Database from 'better-sqlite3';
import { logAudit } from '../auth.ts';

export interface JournalLineInput {
  coaId: number;
  debit: number;
  credit: number;
  description?: string;
}

export interface CreateJournalInput {
  journalDate: string;
  referenceType: string;
  referenceId?: number | null;
  referenceCode?: string;
  description: string;
  status?: 'POSTED' | 'DRAFT';
  createdBy?: number | null;
  approvedBy?: number | null;
  lines: JournalLineInput[];
  prefix?: string;
  sourceChannel?: string;
  sourceMeta?: string;
}

export function getJakartaTodayYmd(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export function getJakartaCurrentMonthYm(): string {
  return getJakartaTodayYmd().slice(0, 7);
}

export function roundMoney(val: number): number {
  return Math.round((Number(val) || 0) * 100) / 100;
}

export function getCoaByCode(db: Database.Database, code: string) {
  const row = db
    .prepare(`SELECT id, code, name, category, normal_balance, is_active FROM coa_accounts WHERE code = ?`)
    .get(code) as
    | { id: number; code: string; name: string; category: string; normal_balance: string; is_active: number }
    | undefined;
  if (!row) {
    throw new Error(`Akun COA dengan kode ${code} tidak ditemukan.`);
  }
  return row;
}

export function generateJournalNumber(db: Database.Database, journalDate: string, prefix = 'JRN'): string {
  const ym = (journalDate || getJakartaTodayYmd()).slice(0, 7).replace('-', '');
  const likePattern = `${prefix}-${ym}-%`;
  const row = db
    .prepare(`SELECT COUNT(*) as c FROM journals WHERE journal_number LIKE ?`)
    .get(likePattern) as { c: number };
  const seq = String(row.c + 1).padStart(4, '0');
  const candidate = `${prefix}-${ym}-${seq}`;
  const exists = db.prepare(`SELECT id FROM journals WHERE journal_number = ?`).get(candidate);
  if (exists) {
    return `${prefix}-${ym}-${Date.now().toString().slice(-6)}`;
  }
  return candidate;
}

export function createJournal(db: Database.Database, input: CreateJournalInput): number {
  if (!input.lines || input.lines.length < 2) {
    throw new Error('Jurnal double-entry minimal membutuhkan 2 baris (debit dan kredit).');
  }

  let totalDebit = 0;
  let totalCredit = 0;
  const normalizedLines: JournalLineInput[] = [];

  for (const line of input.lines) {
    const d = roundMoney(line.debit);
    const c = roundMoney(line.credit);
    if (d < 0 || c < 0) {
      throw new Error('Nominal debit dan kredit tidak boleh negatif.');
    }
    if (d === 0 && c === 0) continue;
    if (d > 0 && c > 0) {
      throw new Error('Satu baris jurnal tidak boleh memiliki debit dan kredit sekaligus.');
    }
    const coa = db.prepare(`SELECT id, is_active FROM coa_accounts WHERE id = ?`).get(line.coaId) as
      | { id: number; is_active: number }
      | undefined;
    if (!coa) {
      throw new Error(`Akun COA ID ${line.coaId} tidak ditemukan.`);
    }
    if (!coa.is_active) {
      throw new Error(`Akun COA ID ${line.coaId} sudah dinonaktifkan.`);
    }
    totalDebit = roundMoney(totalDebit + d);
    totalCredit = roundMoney(totalCredit + c);
    normalizedLines.push({ coaId: line.coaId, debit: d, credit: c, description: line.description || '' });
  }

  if (normalizedLines.length < 2 || totalDebit <= 0) {
    throw new Error('Jurnal harus memiliki nominal lebih dari 0.');
  }
  if (Math.abs(totalDebit - totalCredit) > 0.01) {
    throw new Error(
      `Jurnal tidak seimbang! Total Debit (${totalDebit}) != Total Kredit (${totalCredit}).`,
    );
  }

  const journalDate = input.journalDate || getJakartaTodayYmd();
  const periodYm = journalDate.slice(0, 7);
  const lockRow = db
    .prepare(`SELECT period FROM period_locks WHERE period = ?`)
    .get(periodYm) as { period: string } | undefined;
  if (lockRow) {
    throw new Error(`Periode pembukuan ${periodYm} sudah dikunci (Tutup Buku). Buka kunci periode terlebih dahulu.`);
  }
  const journalNumber = generateJournalNumber(db, journalDate, input.prefix || 'JRN');
  const status = input.status || 'POSTED';

  const info = db
    .prepare(
      `INSERT INTO journals (journal_number, journal_date, reference_type, reference_id, reference_code, description, source_channel, source_meta, status, total_debit, total_credit, created_by, approved_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      journalNumber,
      journalDate,
      input.referenceType,
      input.referenceId ?? null,
      input.referenceCode || '',
      input.description,
      input.sourceChannel || '',
      input.sourceMeta || '',
      status,
      totalDebit,
      totalCredit,
      input.createdBy ?? null,
      input.approvedBy ?? null,
    );

  const journalId = Number(info.lastInsertRowid);
  const insertLine = db.prepare(
    `INSERT INTO journal_lines (journal_id, coa_id, debit, credit, description) VALUES (?, ?, ?, ?, ?)`,
  );
  for (const line of normalizedLines) {
    insertLine.run(journalId, line.coaId, line.debit, line.credit, line.description || input.description);
  }

  return journalId;
}

export function reverseJournal(
  db: Database.Database,
  journalId: number,
  reason: string,
  actorId: number | null,
  actorUsername = 'SYSTEM',
  reversalDateOverride?: string,
): number {
  const original = db.prepare(`SELECT * FROM journals WHERE id = ?`).get(journalId) as
    | {
        id: number;
        journal_number: string;
        journal_date: string;
        reference_type: string;
        reference_id: number | null;
        reference_code: string;
        description: string;
        status: string;
      }
    | undefined;

  if (!original) throw new Error('Jurnal tidak ditemukan.');
  if (original.status === 'REVERSED') throw new Error('Jurnal sudah pernah dibalik.');
  if (original.status === 'DRAFT') throw new Error('Jurnal draft tidak perlu dibalik.');
  const origPeriod = original.journal_date.slice(0, 7);
  const origLocked = db.prepare(`SELECT period FROM period_locks WHERE period = ?`).get(origPeriod);
  if (origLocked) {
    throw new Error(`Periode ${origPeriod} dari jurnal asal sudah dikunci (Tutup Buku). Buka kunci terlebih dahulu.`);
  }

  const lines = db
    .prepare(`SELECT coa_id, debit, credit, description FROM journal_lines WHERE journal_id = ?`)
    .all(journalId) as Array<{ coa_id: number; debit: number; credit: number; description: string }>;

  const revDate =
    reversalDateOverride && /^\d{4}-\d{2}-\d{2}$/.test(reversalDateOverride)
      ? reversalDateOverride
      : getJakartaTodayYmd();

  const revId = createJournal(db, {
    journalDate: revDate,
    referenceType: 'REVERSAL',
    referenceId: original.id,
    referenceCode: original.journal_number,
    description: `Jurnal Pembalik ${original.journal_number}: ${reason}`,
    status: 'POSTED',
    createdBy: actorId,
    approvedBy: actorId,
    prefix: 'REV',
    lines: lines.map((l) => ({
      coaId: l.coa_id,
      debit: l.credit,
      credit: l.debit,
      description: `Pembalik: ${l.description}`,
    })),
  });

  db.prepare(`UPDATE journals SET status = 'REVERSED', reversed_by_journal_id = ?, updated_at = datetime('now') WHERE id = ?`).run(
    revId,
    journalId,
  );

  logAudit(db, {
    userId: actorId,
    username: actorUsername,
    action: 'REVERSE_JOURNAL',
    entityType: 'journals',
    entityId: journalId,
    summary: `Jurnal ${original.journal_number} dibalik dengan jurnal #${revId} (${reason})`,
  });

  return revId;
}

export interface TrialBalanceRow {
  coa_id: number;
  code: string;
  name: string;
  category: string;
  sub_category: string;
  normal_balance: 'DEBIT' | 'KREDIT';
  opening_balance: number;
  period_debit: number;
  period_credit: number;
  ending_debit: number;
  ending_credit: number;
  net_balance: number; // positive = natural normal balance direction
}

export function getTrialBalance(
  db: Database.Database,
  startDate?: string,
  endDate?: string,
  excludeReferenceTypes?: string[],
): { rows: TrialBalanceRow[]; totalDebit: number; totalCredit: number; isBalanced: boolean } {
  const accounts = db
    .prepare(`SELECT id, code, name, category, sub_category, normal_balance, opening_balance, is_active FROM coa_accounts ORDER BY code ASC`)
    .all() as Array<{
    id: number;
    code: string;
    name: string;
    category: string;
    sub_category: string;
    normal_balance: 'DEBIT' | 'KREDIT';
    opening_balance: number;
    is_active: number;
  }>;

  const dateFilters: string[] = [`j.status IN ('POSTED', 'REVERSED')`];
  const params: string[] = [];
  if (startDate) {
    dateFilters.push(`j.journal_date >= ?`);
    params.push(startDate);
  }
  if (endDate) {
    dateFilters.push(`j.journal_date <= ?`);
    params.push(endDate);
  }
  if (excludeReferenceTypes && excludeReferenceTypes.length > 0) {
    dateFilters.push(`j.reference_type NOT IN (${excludeReferenceTypes.map(() => '?').join(',')})`);
    params.push(...excludeReferenceTypes);
  }

  const sums = db
    .prepare(
      `SELECT jl.coa_id, COALESCE(SUM(jl.debit), 0) as sum_debit, COALESCE(SUM(jl.credit), 0) as sum_credit
       FROM journal_lines jl
       JOIN journals j ON j.id = jl.journal_id
       WHERE ${dateFilters.join(' AND ')}
       GROUP BY jl.coa_id`,
    )
    .all(...params) as Array<{ coa_id: number; sum_debit: number; sum_credit: number }>;

  const sumMap = new Map(sums.map((s) => [s.coa_id, s]));

  let totalDebit = 0;
  let totalCredit = 0;

  const rows: TrialBalanceRow[] = accounts.map((acc) => {
    const s = sumMap.get(acc.id);
    const periodDebit = roundMoney(s?.sum_debit || 0);
    const periodCredit = roundMoney(s?.sum_credit || 0);
    const openD = acc.normal_balance === 'DEBIT' ? acc.opening_balance : 0;
    const openC = acc.normal_balance === 'KREDIT' ? acc.opening_balance : 0;

    const rawNetDebit = roundMoney(openD + periodDebit - (openC + periodCredit));
    const endingDebit = rawNetDebit > 0 ? rawNetDebit : 0;
    const endingCredit = rawNetDebit < 0 ? Math.abs(rawNetDebit) : 0;

    totalDebit = roundMoney(totalDebit + endingDebit);
    totalCredit = roundMoney(totalCredit + endingCredit);

    const netBalance =
      acc.normal_balance === 'DEBIT'
        ? roundMoney(acc.opening_balance + periodDebit - periodCredit)
        : roundMoney(acc.opening_balance + periodCredit - periodDebit);

    return {
      coa_id: acc.id,
      code: acc.code,
      name: acc.name,
      category: acc.category,
      sub_category: acc.sub_category,
      normal_balance: acc.normal_balance,
      opening_balance: acc.opening_balance,
      period_debit: periodDebit,
      period_credit: periodCredit,
      ending_debit: endingDebit,
      ending_credit: endingCredit,
      net_balance: netBalance,
    };
  });

  return {
    rows,
    totalDebit,
    totalCredit,
    isBalanced: Math.abs(totalDebit - totalCredit) < 0.05,
  };
}

export function getIncomeStatement(db: Database.Database, startDate?: string, endDate?: string) {
  const tb = getTrialBalance(db, startDate, endDate, startDate ? ['YEAR_CLOSING'] : undefined);
  const revenues = tb.rows.filter((r) => r.category === 'PENDAPATAN');
  const expenses = tb.rows.filter((r) => r.category === 'BEBAN');

  const totalRevenue = roundMoney(revenues.reduce((acc, r) => acc + r.net_balance, 0));
  const totalExpense = roundMoney(expenses.reduce((acc, r) => acc + r.net_balance, 0));
  const netProfit = roundMoney(totalRevenue - totalExpense);

  return {
    startDate: startDate || null,
    endDate: endDate || null,
    revenues: revenues.map((r) => ({
      code: r.code,
      name: r.name,
      sub_category: r.sub_category,
      amount: r.net_balance,
    })),
    expenses: expenses.map((r) => ({
      code: r.code,
      name: r.name,
      sub_category: r.sub_category,
      amount: r.net_balance,
    })),
    totalRevenue,
    totalExpense,
    netProfit,
  };
}

export function getBalanceSheet(db: Database.Database, asOfDate?: string) {
  const tb = getTrialBalance(db, undefined, asOfDate);
  const assets = tb.rows.filter((r) => r.category === 'ASET');
  const liabilities = tb.rows.filter((r) => r.category === 'KEWAJIBAN');
  const equity = tb.rows.filter((r) => r.category === 'EKUITAS');

  // Assets: normal_balance DEBIT adds, normal_balance KREDIT (e.g. Akumulasi Penyusutan) subtracts
  const totalAssets = roundMoney(
    assets.reduce((acc, r) => acc + (r.normal_balance === 'DEBIT' ? r.net_balance : -r.net_balance), 0),
  );
  const currentAssets = assets
    .filter((a) => a.sub_category.toLowerCase().includes('lancar'))
    .map((a) => ({ code: a.code, name: a.name, amount: a.normal_balance === 'DEBIT' ? a.net_balance : -a.net_balance }));
  const fixedAssets = assets
    .filter((a) => !a.sub_category.toLowerCase().includes('lancar'))
    .map((a) => ({ code: a.code, name: a.name, amount: a.normal_balance === 'DEBIT' ? a.net_balance : -a.net_balance }));

  const totalLiabilities = roundMoney(
    liabilities.reduce((acc, r) => acc + (r.normal_balance === 'KREDIT' ? r.net_balance : -r.net_balance), 0),
  );
  const totalEquityAccounts = roundMoney(
    equity.reduce((acc, r) => acc + (r.normal_balance === 'KREDIT' ? r.net_balance : -r.net_balance), 0),
  );

  // Current period retained earnings from income statement up to asOfDate
  const pnl = getIncomeStatement(db, undefined, asOfDate);
  const currentYearEarnings = pnl.netProfit;
  const totalEquityWithEarnings = roundMoney(totalEquityAccounts + currentYearEarnings);
  const totalLiabilitiesAndEquity = roundMoney(totalLiabilities + totalEquityWithEarnings);

  return {
    asOfDate: asOfDate || getJakartaTodayYmd(),
    currentAssets,
    fixedAssets,
    totalCurrentAssets: roundMoney(currentAssets.reduce((s, a) => s + a.amount, 0)),
    totalFixedAssets: roundMoney(fixedAssets.reduce((s, a) => s + a.amount, 0)),
    totalAssets,
    liabilities: liabilities.map((l) => ({
      code: l.code,
      name: l.name,
      amount: l.normal_balance === 'KREDIT' ? l.net_balance : -l.net_balance,
    })),
    totalLiabilities,
    equity: [
      ...equity.map((e) => ({
        code: e.code,
        name: e.name,
        amount: e.normal_balance === 'KREDIT' ? e.net_balance : -e.net_balance,
      })),
      { code: '3999', name: 'Laba / (Rugi) Periode Berjalan', amount: currentYearEarnings },
    ],
    totalEquity: totalEquityWithEarnings,
    totalLiabilitiesAndEquity,
    isBalanced: Math.abs(totalAssets - totalLiabilitiesAndEquity) < 0.05,
  };
}

export function getCashFlow(db: Database.Database, startDate?: string, endDate?: string) {
  // Cash & Bank & Clearing codes: 1101, 1102, 1103, 1104, 1105 (or any ASET Lancar cash account 110x)
  const cashAccounts = db
    .prepare(`SELECT id, code, name, opening_balance FROM coa_accounts WHERE code LIKE '110%'`)
    .all() as Array<{ id: number; code: string; name: string; opening_balance: number }>;
  const cashIds = cashAccounts.map((c) => c.id);

  if (cashIds.length === 0) {
    return {
      openingCash: 0,
      operatingInflow: 0,
      operatingOutflow: 0,
      investingOutflow: 0,
      financingNet: 0,
      netCashChange: 0,
      endingCash: 0,
      items: [],
    };
  }

  const placeholders = cashIds.map(() => '?').join(',');
  // Opening cash before startDate
  let priorDelta = 0;
  if (startDate) {
    const prior = db
      .prepare(
        `SELECT COALESCE(SUM(jl.debit - jl.credit), 0) as delta
         FROM journal_lines jl
         JOIN journals j ON j.id = jl.journal_id
         WHERE jl.coa_id IN (${placeholders}) AND j.status IN ('POSTED', 'REVERSED') AND j.journal_date < ?`,
      )
      .get(...cashIds, startDate) as { delta: number };
    priorDelta = prior.delta;
  }
  const openingCash = roundMoney(
    cashAccounts.reduce((s, a) => s + a.opening_balance, 0) + priorDelta,
  );

  const filters: string[] = [`jl.coa_id IN (${placeholders})`, `j.status IN ('POSTED', 'REVERSED')`];
  const params: Array<string | number> = [...cashIds];
  if (startDate) {
    filters.push(`j.journal_date >= ?`);
    params.push(startDate);
  }
  if (endDate) {
    filters.push(`j.journal_date <= ?`);
    params.push(endDate);
  }

  const txRows = db
    .prepare(
      `SELECT j.id as journal_id, j.journal_number, j.journal_date, j.reference_type, j.description,
              SUM(jl.debit) as cash_in, SUM(jl.credit) as cash_out, c.code as coa_code, c.name as coa_name
       FROM journal_lines jl
       JOIN journals j ON j.id = jl.journal_id
       JOIN coa_accounts c ON c.id = jl.coa_id
       WHERE ${filters.join(' AND ')}
       GROUP BY j.id, c.id
       ORDER BY j.journal_date ASC, j.id ASC`,
    )
    .all(...params) as Array<{
    journal_id: number;
    journal_number: string;
    journal_date: string;
    reference_type: string;
    description: string;
    cash_in: number;
    cash_out: number;
    coa_code: string;
    coa_name: string;
  }>;

  let operatingInflow = 0;
  let operatingOutflow = 0;
  let investingInflow = 0;
  let investingOutflow = 0;
  let financingInflow = 0;
  let financingOutflow = 0;

  // Classify each journal by inspecting counterpart lines in the same journal
  const counterpartStmt = db.prepare(
    `SELECT c.category, c.code FROM journal_lines jl JOIN coa_accounts c ON c.id = jl.coa_id WHERE jl.journal_id = ? AND jl.coa_id NOT IN (${placeholders})`,
  );

  const items = txRows.map((row) => {
    const net = roundMoney(row.cash_in - row.cash_out);
    const counterparts = counterpartStmt.all(row.journal_id, ...cashIds) as Array<{
      category: string;
      code: string;
    }>;

    let activity: 'OPERASI' | 'INVESTASI' | 'PENDANAAN' = 'OPERASI';
    if (counterparts.some((cp) => cp.code.startsWith('12'))) {
      activity = 'INVESTASI';
    } else if (counterparts.some((cp) => cp.category === 'EKUITAS')) {
      activity = 'PENDANAAN';
    }

    if (activity === 'OPERASI') {
      if (net >= 0) operatingInflow = roundMoney(operatingInflow + net);
      else operatingOutflow = roundMoney(operatingOutflow + Math.abs(net));
    } else if (activity === 'INVESTASI') {
      if (net >= 0) investingInflow = roundMoney(investingInflow + net);
      else investingOutflow = roundMoney(investingOutflow + Math.abs(net));
    } else {
      if (net >= 0) financingInflow = roundMoney(financingInflow + net);
      else financingOutflow = roundMoney(financingOutflow + Math.abs(net));
    }

    return {
      ...row,
      activity,
      net_cash: net,
    };
  });

  const netOperating = roundMoney(operatingInflow - operatingOutflow);
  const netInvesting = roundMoney(investingInflow - investingOutflow);
  const netFinancing = roundMoney(financingInflow - financingOutflow);
  const netCashChange = roundMoney(netOperating + netInvesting + netFinancing);
  const endingCash = roundMoney(openingCash + netCashChange);

  return {
    openingCash,
    operatingInflow,
    operatingOutflow,
    netOperating,
    investingInflow,
    investingOutflow,
    netInvesting,
    financingInflow,
    financingOutflow,
    netFinancing,
    netCashChange,
    endingCash,
    items,
  };
}

export function getGeneralLedger(
  db: Database.Database,
  coaId: number,
  startDate?: string,
  endDate?: string,
  excludeReversed = false,
) {
  const account = db.prepare(`SELECT * FROM coa_accounts WHERE id = ?`).get(coaId) as
    | {
        id: number;
        code: string;
        name: string;
        category: string;
        normal_balance: 'DEBIT' | 'KREDIT';
        opening_balance: number;
      }
    | undefined;
  if (!account) throw new Error('Akun tidak ditemukan.');

  let priorDelta = 0;
  if (startDate) {
    const prior = db
      .prepare(
        `SELECT COALESCE(SUM(jl.debit), 0) as d, COALESCE(SUM(jl.credit), 0) as c
         FROM journal_lines jl
         JOIN journals j ON j.id = jl.journal_id
         WHERE jl.coa_id = ? AND j.status IN ('POSTED', 'REVERSED') AND j.journal_date < ?`,
      )
      .get(coaId, startDate) as { d: number; c: number };
    priorDelta = account.normal_balance === 'DEBIT' ? prior.d - prior.c : prior.c - prior.d;
  }

  let runningBalance = roundMoney(account.opening_balance + priorDelta);
  const openingBalancePeriod = runningBalance;

  const filters = [`jl.coa_id = ?`, `j.status IN ('POSTED', 'REVERSED')`];
  const params: Array<string | number> = [coaId];
  if (startDate) {
    filters.push(`j.journal_date >= ?`);
    params.push(startDate);
  }
  if (endDate) {
    filters.push(`j.journal_date <= ?`);
    params.push(endDate);
  }

  const lines = db
    .prepare(
      `SELECT j.id as journal_id, j.journal_number, j.journal_date, j.reference_type, j.reference_code,
              j.description as journal_description, j.status, j.reversed_by_journal_id,
              rev.journal_date as reversed_by_date,
              orig.journal_date as original_journal_date,
              jl.debit, jl.credit, jl.description as line_description
       FROM journal_lines jl
       JOIN journals j ON j.id = jl.journal_id
       LEFT JOIN journals rev ON rev.id = j.reversed_by_journal_id
       LEFT JOIN journals orig ON orig.id = j.reference_id AND j.reference_type = 'REVERSAL'
       WHERE ${filters.join(' AND ')}
       ORDER BY j.journal_date ASC, j.id ASC`,
    )
    .all(...params) as Array<{
    journal_id: number;
    journal_number: string;
    journal_date: string;
    reference_type: string;
    reference_code: string;
    journal_description: string;
    status: string;
    reversed_by_journal_id: number | null;
    reversed_by_date: string | null;
    original_journal_date: string | null;
    debit: number;
    credit: number;
    line_description: string;
  }>;

  const isWithinWindow = (d?: string | null) =>
    Boolean(d && (!startDate || d >= startDate) && (!endDate || d <= endDate));

  let hiddenReversedCount = 0;
  const visibleLines = excludeReversed
    ? lines.filter((l) => {
        const isReversedPairInWindow =
          (l.status === 'REVERSED' && isWithinWindow(l.reversed_by_date)) ||
          (l.reference_type === 'REVERSAL' && isWithinWindow(l.original_journal_date));
        if (isReversedPairInWindow) {
          hiddenReversedCount++;
          return false;
        }
        return true;
      })
    : lines;

  const entries = visibleLines.map((l) => {
    const delta = account.normal_balance === 'DEBIT' ? l.debit - l.credit : l.credit - l.debit;
    runningBalance = roundMoney(runningBalance + delta);
    return {
      ...l,
      running_balance: runningBalance,
    };
  });

  return {
    account,
    openingBalance: openingBalancePeriod,
    endingBalance: runningBalance,
    entries,
    hiddenReversedCount,
  };
}

export function previewYearEndClosing(db: Database.Database, year: string) {
  if (!/^\d{4}$/.test(year)) {
    throw new Error('Format tahun tutup buku harus 4 digit (YYYY).');
  }
  const existing = db
    .prepare(
      `SELECT id, journal_number, journal_date, status
       FROM journals
       WHERE reference_type = 'YEAR_CLOSING' AND reference_code = ? AND status = 'POSTED'
       LIMIT 1`,
    )
    .get(`CLOSE-${year}`) as
    | { id: number; journal_number: string; journal_date: string; status: string }
    | undefined;

  const startDate = `${year}-01-01`;
  const endDate = `${year}-12-31`;
  const tb = getTrialBalance(db, startDate, endDate, ['YEAR_CLOSING']);
  const revRows = tb.rows
    .filter((r) => r.category === 'PENDAPATAN' && Math.abs(r.net_balance) >= 0.01)
    .map((r) => ({ coa_id: r.coa_id, code: r.code, name: r.name, amount: r.net_balance }));
  const expRows = tb.rows
    .filter((r) => r.category === 'BEBAN' && Math.abs(r.net_balance) >= 0.01)
    .map((r) => ({ coa_id: r.coa_id, code: r.code, name: r.name, amount: r.net_balance }));

  const totalRevenue = roundMoney(revRows.reduce((s, r) => s + r.amount, 0));
  const totalExpense = roundMoney(expRows.reduce((s, r) => s + r.amount, 0));
  const netProfit = roundMoney(totalRevenue - totalExpense);
  const retainedAccount = getCoaByCode(db, '3103');

  return {
    year,
    closingDate: endDate,
    alreadyClosed: Boolean(existing),
    existingJournal: existing || null,
    revenues: revRows,
    expenses: expRows,
    totalRevenue,
    totalExpense,
    netProfit,
    retainedAccount: { id: retainedAccount.id, code: retainedAccount.code, name: retainedAccount.name },
  };
}

export function executeYearEndClosing(
  db: Database.Database,
  year: string,
  actorId: number | null,
  actorUsername: string,
) {
  const preview = previewYearEndClosing(db, year);
  if (preview.alreadyClosed) {
    throw new Error(`Tahun buku ${year} sudah ditutup (Jurnal ${preview.existingJournal?.journal_number}).`);
  }
  if (preview.revenues.length === 0 && preview.expenses.length === 0) {
    throw new Error(`Tidak ada saldo pendapatan maupun beban pada tahun ${year} untuk ditutup.`);
  }

  const lines: JournalLineInput[] = [];
  for (const r of preview.revenues) {
    if (r.amount > 0) {
      lines.push({ coaId: r.coa_id, debit: r.amount, credit: 0, description: `Tutup buku ${year}: ${r.code} ${r.name}` });
    } else if (r.amount < 0) {
      lines.push({
        coaId: r.coa_id,
        debit: 0,
        credit: Math.abs(r.amount),
        description: `Tutup buku ${year}: ${r.code} ${r.name}`,
      });
    }
  }
  for (const e of preview.expenses) {
    if (e.amount > 0) {
      lines.push({ coaId: e.coa_id, debit: 0, credit: e.amount, description: `Tutup buku ${year}: ${e.code} ${e.name}` });
    } else if (e.amount < 0) {
      lines.push({
        coaId: e.coa_id,
        debit: Math.abs(e.amount),
        credit: 0,
        description: `Tutup buku ${year}: ${e.code} ${e.name}`,
      });
    }
  }

  if (preview.netProfit > 0) {
    lines.push({
      coaId: preview.retainedAccount.id,
      debit: 0,
      credit: preview.netProfit,
      description: `Laba bersih tahun ${year} ke ${preview.retainedAccount.name}`,
    });
  } else if (preview.netProfit < 0) {
    lines.push({
      coaId: preview.retainedAccount.id,
      debit: Math.abs(preview.netProfit),
      credit: 0,
      description: `Rugi bersih tahun ${year} ke ${preview.retainedAccount.name}`,
    });
  }

  const journalId = createJournal(db, {
    journalDate: preview.closingDate,
    referenceType: 'YEAR_CLOSING',
    referenceCode: `CLOSE-${year}`,
    description: `Jurnal Penutup Akhir Tahun ${year} ke ${preview.retainedAccount.code} ${preview.retainedAccount.name}`,
    status: 'POSTED',
    createdBy: actorId,
    approvedBy: actorId,
    prefix: 'CLS',
    lines,
  });

  logAudit(db, {
    userId: actorId,
    username: actorUsername,
    action: 'YEAR_END_CLOSING',
    entityType: 'journals',
    entityId: journalId,
    summary: `Tutup tahun buku ${year}: Pendapatan ${preview.totalRevenue}, Beban ${preview.totalExpense}, Laba/Rugi Bersih ${preview.netProfit}`,
  });

  return {
    journalId,
    year,
    closingDate: preview.closingDate,
    totalRevenue: preview.totalRevenue,
    totalExpense: preview.totalExpense,
    netProfit: preview.netProfit,
  };
}
