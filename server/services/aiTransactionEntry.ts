import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type Database from 'better-sqlite3';
import { logAudit, type RolePermissions } from '../auth.ts';
import { getDb } from '../db.ts';
import { decryptSecret } from '../security.ts';
import { createJournal, getCoaByCode, getJakartaCurrentMonthYm, getJakartaTodayYmd, roundMoney } from './accounting.ts';
import { getAiConfig } from './ai.ts';

export type ParsedEntryType = 'PENGELUARAN' | 'PEMASUKAN_UMUM' | 'PEMBAYARAN_PELANGGAN';

export interface ParsedTransactionDraft {
  entry_type: ParsedEntryType;
  description: string;
  amount: number;
  transaction_date: string;
  payment_status: 'LUNAS' | 'BELUM_DIBAYAR';
  due_date: string;
  party_name: string;
  cash_coa_id: number | null;
  category_id: number | null;
  target_coa_id: number | null;
  customer_id: number | null;
  invoice_ids: number[];
  payment_method_id: number | null;
  reference_number: string;
  notes: string;
  confidence_note: string;
}

export interface CommitTransactionItem {
  entry_type: ParsedEntryType;
  description: string;
  amount: number;
  transaction_date?: string;
  payment_status?: 'LUNAS' | 'BELUM_DIBAYAR';
  due_date?: string;
  party_name?: string;
  cash_coa_id?: number | null;
  category_id?: number | null;
  target_coa_id?: number | null;
  customer_id?: number | null;
  invoice_ids?: number[];
  payment_method_id?: number | null;
  reference_number?: string;
  notes?: string;
  proof_filename?: string;
  proof_data_url?: string;
}

export interface CommittedTransactionResult {
  entry_type: ParsedEntryType;
  id: number;
  ref_number: string;
  journal_id?: number;
  journal_number?: string;
  amount: number;
  description: string;
  status: string;
}

function getSettingSecret(key: string): string {
  const db = getDb();
  const row = db
    .prepare(`SELECT value_encrypted FROM app_settings WHERE key = ?`)
    .get(key) as { value_encrypted: string | null } | undefined;
  return row?.value_encrypted ? decryptSecret(row.value_encrypted) : '';
}

function isValidYmd(v: unknown): v is string {
  return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v.trim());
}

function inferBankCoaId(
  textHint: string,
  cashCoas: Array<{ id: number; code: string; name: string }>,
): number | null {
  const q = textHint.toLowerCase();
  if (q.includes('bca')) {
    const bca = cashCoas.find((c) => c.code === '1102' || c.name.toLowerCase().includes('bca'));
    if (bca) return bca.id;
  }
  if (q.includes('mandiri')) {
    const m = cashCoas.find((c) => c.code === '1103' || c.name.toLowerCase().includes('mandiri'));
    if (m) return m.id;
  }
  if (q.includes('bri')) {
    const bri = cashCoas.find((c) => c.code === '1104' || c.name.toLowerCase().includes('bri'));
    if (bri) return bri.id;
  }
  if (q.includes('tunai') || q.includes('cash') || q.includes('kas')) {
    const kas = cashCoas.find((c) => c.code === '1101' || c.name.toLowerCase().includes('tunai'));
    if (kas) return kas.id;
  }
  const fallbackKas = cashCoas.find((c) => c.code === '1101') || cashCoas[0];
  return fallbackKas ? fallbackKas.id : null;
}

function inferManualPaymentMethodId(
  textHint: string,
  methods: Array<{ id: number; code: string; name: string }>,
): number | null {
  const q = textHint.toLowerCase();
  if (q.includes('bca')) {
    const m = methods.find((p) => p.code.includes('BCA') || p.name.toLowerCase().includes('bca'));
    if (m) return m.id;
  }
  if (q.includes('mandiri')) {
    const m = methods.find((p) => p.code.includes('MANDIRI') || p.name.toLowerCase().includes('mandiri'));
    if (m) return m.id;
  }
  if (q.includes('bri')) {
    const m = methods.find((p) => p.code.includes('BRI') || p.name.toLowerCase().includes('bri'));
    if (m) return m.id;
  }
  if (q.includes('transfer') || q.includes('tf') || q.includes('bank')) {
    const m = methods.find((p) => p.code !== 'CASH');
    if (m) return m.id;
  }
  const cash = methods.find((p) => p.code === 'CASH') || methods[0];
  return cash ? cash.id : null;
}

export type AiTopicMode = 'AUTO' | 'INCOME_ONLY' | 'EXPENSE_ONLY';

const AI_PRIMARY_TIMEOUT_MS = 18_000;
const AI_FALLBACK_TIMEOUT_MS = 22_000;
const AI_OPENAI_TIMEOUT_MS = 25_000;

async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_resolve, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`${label} timeout setelah ${Math.round(ms / 1000)} detik.`));
        }, ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function normalizeText(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function bigramDiceSimilarity(a: string, b: string): number {
  const s1 = normalizeText(a).replace(/\s+/g, '');
  const s2 = normalizeText(b).replace(/\s+/g, '');
  if (!s1 || !s2) return 0;
  if (s1 === s2) return 1;
  if (s1.length < 2 || s2.length < 2) return 0;
  const bigrams = new Map<string, number>();
  for (let i = 0; i < s1.length - 1; i++) {
    const bg = s1.slice(i, i + 2);
    bigrams.set(bg, (bigrams.get(bg) || 0) + 1);
  }
  let hits = 0;
  for (let i = 0; i < s2.length - 1; i++) {
    const bg = s2.slice(i, i + 2);
    const cnt = bigrams.get(bg) || 0;
    if (cnt > 0) {
      bigrams.set(bg, cnt - 1);
      hits++;
    }
  }
  return (2 * hits) / (s1.length - 1 + s2.length - 1);
}

const MATCH_STOPWORDS = new Set([
  'bayar',
  'pembayaran',
  'tagihan',
  'wifi',
  'internet',
  'langganan',
  'bulanan',
  'bulan',
  'via',
  'bca',
  'bri',
  'mandiri',
  'bni',
  'qris',
  'transfer',
  'tf',
  'tunai',
  'cash',
  'desember',
  'november',
  'oktober',
  'september',
  'agustus',
  'juli',
  'juni',
  'mei',
  'april',
  'maret',
  'februari',
  'januari',
  'lunas',
  'untuk',
  'dari',
  'an',
  'atas',
  'nama',
  'bpk',
  'pak',
  'ibu',
  'bu',
  'mas',
  'mba',
  'mbak',
  'kak',
  'kakak',
  'sdh',
  'sudah',
  'ke',
  'di',
  'yg',
  'yang',
  'tgl',
  'tanggal',
  'rp',
  'idr',
  'trf',
  'bank',
  'rekening',
  'berita',
  'ref',
  'referensi',
  'no',
  'trx',
  'transaksi',
]);

function extractMeaningfulTokens(raw: string): string[] {
  return normalizeText(raw)
    .split(' ')
    .filter((t) => t.length >= 3 && !MATCH_STOPWORDS.has(t));
}

function findBestMatchingCustomer<T extends { id: number; name: string; unpaid_total: number }>(
  hintText: string,
  allCustomers: T[],
): T | undefined {
  const normHint = normalizeText(hintText);
  if (!normHint || allCustomers.length === 0) return undefined;

  // 1) Exact normalized match
  const exact = allCustomers.find((c) => normalizeText(c.name) === normHint);
  if (exact) return exact;

  // 2) Full containment match (prefer longest customer name to avoid short false matches)
  const contained = allCustomers
    .filter((c) => {
      const nc = normalizeText(c.name);
      return nc.length >= 4 && (nc.includes(normHint) || (normHint.length >= 4 && normHint.includes(nc)));
    })
    .sort((a, b) => normalizeText(b.name).length - normalizeText(a.name).length || b.unpaid_total - a.unpaid_total);
  if (contained.length === 1) return contained[0];
  if (contained.length > 1) {
    const topNorm = normalizeText(contained[0].name);
    if (topNorm.length >= 6) return contained[0];
  }

  // 3) Token + fuzzy similarity match (handles typos like "Umaya Kusumawati (Oki)" vs "Umaya Kusumastuti (oki)")
  const hintTokens = extractMeaningfulTokens(hintText);
  if (hintTokens.length === 0) return undefined;

  let best: { cust: T; score: number } | null = null;
  let secondScore = 0;

  for (const cust of allCustomers) {
    const custTokens = extractMeaningfulTokens(cust.name);
    if (custTokens.length === 0) continue;

    let tokenHits = 0;
    let fuzzySum = 0;
    for (const ct of custTokens) {
      let bestTok = 0;
      for (const ht of hintTokens) {
        if (ct === ht) {
          bestTok = 1;
          break;
        }
        const sim = bigramDiceSimilarity(ct, ht);
        if (sim > bestTok) bestTok = sim;
      }
      if (bestTok >= 0.6) {
        tokenHits++;
        fuzzySum += bestTok;
      }
    }

    const wholeSim = bigramDiceSimilarity(hintTokens.join(' '), custTokens.join(' '));
    const coverage = tokenHits / custTokens.length;
    const avgTok = tokenHits > 0 ? fuzzySum / tokenHits : 0;
    let score = 0;

    if (tokenHits >= 2 && coverage >= 0.6) {
      score = wholeSim * 0.55 + avgTok * 0.35 + coverage * 0.1;
    } else if (wholeSim >= 0.74) {
      score = wholeSim;
    } else if (custTokens.length === 1 && tokenHits === 1 && avgTok >= 0.9 && custTokens[0].length >= 5) {
      score = avgTok * 0.85;
    }

    if (score > 0 && cust.unpaid_total > 0) score += 0.03;

    if (score > (best?.score || 0)) {
      secondScore = best?.score || 0;
      best = { cust, score };
    } else if (score > secondScore) {
      secondScore = score;
    }
  }

  if (best && best.score >= 0.72 && best.score - secondScore >= 0.06) {
    return best.cust;
  }

  // 4) Unique exact single-name token fallback (e.g., "Dony" -> "Dony Khristanto" only if unique in DB)
  for (const ht of hintTokens) {
    if (ht.length < 4) continue;
    const exactTokMatches = allCustomers.filter((c) => extractMeaningfulTokens(c.name).includes(ht));
    if (exactTokMatches.length === 1) {
      return exactTokMatches[0];
    }
  }

  return undefined;
}

function findAllMatchingCustomers<T extends { id: number; name: string; package_price: number; unpaid_total: number }>(
  text: string,
  allCustomers: T[],
): T[] {
  const raw = String(text || '').trim();
  if (!raw || allCustomers.length === 0) return [];
  // Split explicitly on multi-person separators ("dan", "&", "+", "/", ",")
  const segments = raw
    .split(/\s*(?:\bdan\b|&|\+|,|\/|\n|;)\s*/i)
    .map((s) => s.trim())
    .filter((s) => extractMeaningfulTokens(s).length > 0);

  const matched: T[] = [];
  const seenIds = new Set<number>();

  if (segments.length >= 2) {
    for (const seg of segments) {
      const m = findBestMatchingCustomer(seg, allCustomers);
      if (m && !seenIds.has(m.id)) {
        seenIds.add(m.id);
        matched.push(m);
      }
    }
  }

  // Fallback substring scan for full customer names inside the combined text
  if (matched.length < 2) {
    const normWhole = normalizeText(raw);
    const byLen = [...allCustomers].sort((a, b) => normalizeText(b.name).length - normalizeText(a.name).length);
    for (const c of byLen) {
      if (seenIds.has(c.id)) continue;
      const nc = normalizeText(c.name);
      if (nc.length >= 5 && normWhole.includes(nc)) {
        seenIds.add(c.id);
        matched.push(c);
      }
    }
  }

  return matched;
}

function itemsShareIdentity(a: ParsedTransactionDraft, b: ParsedTransactionDraft): boolean {
  // Two DIFFERENT resolved customers are NEVER duplicates (supports combined 1-transfer for 2+ customers!)
  if (a.customer_id && b.customer_id && a.customer_id !== b.customer_id) {
    return false;
  }
  if (Math.abs(Number(a.amount || 0) - Number(b.amount || 0)) > 0.01) return false;
  if (a.transaction_date !== b.transaction_date) return false;
  // Exact same customer & amount & date
  if (a.customer_id && b.customer_id && a.customer_id === b.customer_id) return true;
  // Same reference number ONLY when not two distinct customers
  if (a.reference_number && b.reference_number && a.reference_number.trim() === b.reference_number.trim()) {
    const isOneMatchedOneOther =
      (a.customer_id && !b.customer_id) || (!a.customer_id && b.customer_id);
    if (isOneMatchedOneOther) {
      const sim = bigramDiceSimilarity(
        `${a.party_name} ${a.description}`,
        `${b.party_name} ${b.description}`,
      );
      const toksA = new Set(extractMeaningfulTokens(`${a.party_name} ${a.description}`));
      const toksB = extractMeaningfulTokens(`${b.party_name} ${b.description}`);
      if (sim >= 0.4 || toksB.some((t) => toksA.has(t))) return true;
      return false;
    }
    return true;
  }
  // Classic photo+caption duplicate: one matched PEMBAYARAN_PELANGGAN and one fallback PEMASUKAN_UMUM
  const isCustVsOther =
    (a.entry_type === 'PEMBAYARAN_PELANGGAN' && b.entry_type === 'PEMASUKAN_UMUM') ||
    (a.entry_type === 'PEMASUKAN_UMUM' && b.entry_type === 'PEMBAYARAN_PELANGGAN');
  if (isCustVsOther) {
    const sim = bigramDiceSimilarity(
      `${a.party_name} ${a.description}`,
      `${b.party_name} ${b.description}`,
    );
    const toksA = new Set(extractMeaningfulTokens(`${a.party_name} ${a.description}`));
    const toksB = extractMeaningfulTokens(`${b.party_name} ${b.description}`);
    const overlap = toksB.filter((t) => toksA.has(t)).length;
    if (sim >= 0.45 || overlap >= 1) return true;
  }
  // Same type + same amount + same date + high text overlap
  if (a.entry_type === b.entry_type) {
    const sim = bigramDiceSimilarity(
      `${a.party_name} ${a.description}`,
      `${b.party_name} ${b.description}`,
    );
    if (sim >= 0.72) return true;
  }
  return false;
}

function rankDraftQuality(item: ParsedTransactionDraft): number {
  let score = 0;
  if (item.entry_type === 'PEMBAYARAN_PELANGGAN') score += 100;
  if (item.customer_id) score += 50;
  if (item.invoice_ids.length > 0) score += 25;
  if (item.payment_method_id) score += 15;
  if (item.reference_number) score += 10;
  if (item.description && !item.description.toLowerCase().includes('via ai')) score += 5;
  return score;
}

function dedupeParsedItems(items: ParsedTransactionDraft[], hasImage: boolean, cleanText: string): ParsedTransactionDraft[] {
  if (items.length <= 1) return items;

  const result: ParsedTransactionDraft[] = [];
  for (const cand of items) {
    const dupIdx = result.findIndex((existing) => itemsShareIdentity(existing, cand));
    if (dupIdx === -1) {
      result.push(cand);
      continue;
    }
    const existing = result[dupIdx];
    const keepCand = rankDraftQuality(cand) > rankDraftQuality(existing);
    const winner = keepCand ? { ...cand } : { ...existing };
    const loser = keepCand ? existing : cand;
    // Merge missing helpful metadata (reference number, notes, bank) from the discarded duplicate
    if (!winner.reference_number && loser.reference_number) {
      winner.reference_number = loser.reference_number;
    }
    if (!winner.notes && loser.notes) {
      winner.notes = loser.notes;
    }
    result[dupIdx] = winner;
  }

  // Final safeguard: 1 single receipt photo with same amount & date and NO distinct customers & NO multi-person hint
  if (hasImage && result.length > 1) {
    const distinctCustIds = new Set(result.map((it) => it.customer_id).filter((id): id is number => Boolean(id)));
    if (distinctCustIds.size >= 2) {
      return result;
    }
    const hasMultiHint = /(\bdan\b|&|\+|2\s*orang|dua\s*orang|\btotal\b.*\+)/i.test(cleanText);
    const allSameAmountAndDate = result.every(
      (it) =>
        Math.abs(Number(it.amount) - Number(result[0].amount)) <= 0.01 &&
        it.transaction_date === result[0].transaction_date,
    );
    const hasMatchedCust = result.some((it) => it.entry_type === 'PEMBAYARAN_PELANGGAN' && it.customer_id);
    if (!hasMultiHint && allSameAmountAndDate && hasMatchedCust) {
      const sorted = [...result].sort((a, b) => rankDraftQuality(b) - rankDraftQuality(a));
      return [sorted[0]];
    }
  }

  return result;
}

export async function parseTransactionsWithAi(params: {
  text: string;
  imageBase64?: string;
  imageMimeType?: string;
  topicMode?: AiTopicMode;
}): Promise<{
  items: ParsedTransactionDraft[];
  provider: string;
  model: string;
}> {
  const topicMode: AiTopicMode = params.topicMode || 'AUTO';
  const cleanText = String(params.text || '').trim();
  const hasImage = Boolean(params.imageBase64 && params.imageMimeType);
  if (!cleanText && !hasImage) {
    throw new Error('Masukkan teks transaksi atau lampirkan foto nota/bukti transfer terlebih dahulu.');
  }

  const cfg = getAiConfig();
  if (!cfg.enabled) {
    throw new Error('Modul AI sedang dinonaktifkan oleh Superadmin.');
  }

  const db = getDb();
  const todayYmd = getJakartaTodayYmd();

  const cashCoas = db
    .prepare(
      `SELECT id, code, name
       FROM coa_accounts
       WHERE is_active = 1 AND code LIKE '110%' AND code != '1105'
       ORDER BY code ASC`,
    )
    .all() as Array<{ id: number; code: string; name: string }>;

  const needRevenueData = topicMode !== 'EXPENSE_ONLY';
  const needExpenseData = topicMode !== 'INCOME_ONLY';

  const revenueCoas = needRevenueData
    ? (db
        .prepare(
          `SELECT id, code, name, category
           FROM coa_accounts
           WHERE is_active = 1 AND (category = 'PENDAPATAN' OR code IN ('3101', '3102'))
           ORDER BY code ASC`,
        )
        .all() as Array<{ id: number; code: string; name: string; category: string }>)
    : [];

  const expenseCategories = needExpenseData
    ? (db
        .prepare(
          `SELECT ec.id, ec.name, ec.default_coa_id, ec.is_fixed_asset, c.code as coa_code, c.name as coa_name
           FROM expense_categories ec
           JOIN coa_accounts c ON c.id = ec.default_coa_id
           WHERE ec.is_active = 1
           ORDER BY ec.name ASC`,
        )
        .all() as Array<{
        id: number;
        name: string;
        default_coa_id: number;
        is_fixed_asset: number;
        coa_code: string;
        coa_name: string;
      }>)
    : [];

  const manualMethods = needRevenueData
    ? (db
        .prepare(
          `SELECT id, code, name, default_coa_id
           FROM payment_methods
           WHERE channel_type = 'MANUAL' AND is_active = 1
           ORDER BY id ASC`,
        )
        .all() as Array<{ id: number; code: string; name: string; default_coa_id: number | null }>)
    : [];

  // Keep full list in memory for accurate local fuzzy matching, but send only compact ranked slice to AI
  let allCustomers: Array<{
    id: number;
    customer_code: string;
    name: string;
    package_price: number;
    unpaid_total: number;
  }> = [];
  let customers: typeof allCustomers = [];

  if (needRevenueData) {
    allCustomers = db
      .prepare(
        `SELECT c.id, c.customer_code, c.name, c.package_price,
                COALESCE(SUM(CASE WHEN i.status NOT IN ('Lunas', 'Dibatalkan') THEN i.remaining_amount ELSE 0 END), 0) as unpaid_total
         FROM customers c
         LEFT JOIN invoices i ON i.customer_id = c.id
         GROUP BY c.id
         ORDER BY unpaid_total DESC, c.name ASC`,
      )
      .all() as typeof allCustomers;

    const maxCustomers = topicMode === 'INCOME_ONLY' ? 140 : 120;
    if (allCustomers.length <= maxCustomers) {
      customers = allCustomers;
    } else {
      const hintTokens = extractMeaningfulTokens(cleanText);
      const scored = allCustomers.map((c) => {
        const lowerName = c.name.toLowerCase();
        const custTokens = extractMeaningfulTokens(c.name);
        let score = 0;
        for (const t of hintTokens) {
          if (lowerName.includes(t)) score += 10;
          else if (custTokens.some((ct) => bigramDiceSimilarity(ct, t) >= 0.7)) score += 7;
        }
        if (c.unpaid_total > 0) score += 2;
        return { c, score };
      });
      scored.sort((a, b) => b.score - a.score || b.c.unpaid_total - a.c.unpaid_total);
      customers = scored.slice(0, maxCustomers).map((s) => s.c);
    }
  }

  const refLines: string[] = [
    `  * Akun Kas/Bank (cash_coa_id): ${JSON.stringify(cashCoas)}`,
  ];
  if (needExpenseData) {
    refLines.push(
      `  * Kategori Pengeluaran (category_id, untuk PENGELUARAN): ${JSON.stringify(expenseCategories.map((c) => ({ id: c.id, name: c.name, coa: `${c.coa_code} ${c.coa_name}` })))}`,
    );
  }
  if (needRevenueData) {
    refLines.push(
      `  * Akun Pendapatan/Modal (target_coa_id, untuk PEMASUKAN_UMUM): ${JSON.stringify(revenueCoas.map((r) => ({ id: r.id, code: r.code, name: r.name })))}`,
    );
    refLines.push(
      `  * Metode Bayar Manual (payment_method_id, untuk PEMBAYARAN_PELANGGAN): ${JSON.stringify(manualMethods.map((m) => ({ id: m.id, code: m.code, name: m.name })))}`,
    );
    refLines.push(
      `  * Daftar Pelanggan (customer_id, untuk PEMBAYARAN_PELANGGAN): ${JSON.stringify(customers.map((c) => ({ id: c.id, n: c.name, u: c.unpaid_total })))}`,
    );
  }

  const systemInstruction = `Anda adalah asisten akuntansi ISP Perwira Media.
Ekstrak 1 atau beberapa transaksi keuangan dari teks Bahasa Indonesia dan/atau foto nota/struk/bukti transfer menjadi JSON terstruktur.

TANGGAL HARI INI (Asia/Jakarta): ${todayYmd}

KLASIFIKASI TIPE TRANSAKSI (entry_type):
1. "PENGELUARAN": Pembelian, pembayaran tagihan vendor, biaya operasional, atau hutang vendor.
2. "PEMBAYARAN_PELANGGAN": Pelanggan internet membayar tagihan bulanan/langganan WiFi mereka.
3. "PEMASUKAN_UMUM": Pemasukan di luar tagihan rutin (pasang baru, jual router, jasa setting, lain-lain, modal).

ATURAN PARSING:
- Angka Indonesia: "50rb"=50000, "1.5jt"=1500000, "250k"=250000, "IDR 150,000.00"=150000, "Rp 185.000"=185000. Isi angka positif bersih.
- SANGAT PENTING (TUNGGAL vs GABUNGAN):
  * Jika 1 foto bukti transfer + caption hanya untuk 1 pelanggan = TEPAT 1 item dalam array "items" (JANGAN pisahkan foto dan caption jadi 2 item!).
  * Jika 1 foto bukti transfer gabungan untuk 2 atau lebih pelanggan BERBEDA (misal Rp300.000 dengan berita/caption "Udin Susanto & Gunawan Prasetyo") = PECAH menjadi 1 item "PEMBAYARAN_PELANGGAN" per pelanggan, nominal sesuai tagihan masing-masing (atau dibagi rata bila tidak disebut), dengan reference_number yang sama dari struk!
- Gabungkan nominal/tanggal/bank/no.ref dari foto bukti transfer (BCA/BRI/Mandiri/QRIS/e-banking) dengan nama pelanggan dari caption.
- Cocokkan nama pelanggan secara fleksibel meski ada sedikit salah ketik/panggilan (contoh: "Umaya Kusumawati (Oki)" cocok dengan "Umaya Kusumastuti (oki)").
- Tanggal: default ${todayYmd}. "kemarin" = -1 hari. Format YYYY-MM-DD.
- Pilih ID dari referensi berikut (jangan mengarang ID):
${refLines.join('\n')}
- Untuk PENGELUARAN: default payment_status="LUNAS" kecuali eksplisit hutang/tempo/belum dibayar ("BELUM_DIBAYAR").
- Untuk PEMASUKAN_UMUM: isi target_coa_id (pasang baru->4102, jual perangkat->4103, lain-lain->4109).
- Jika bank tidak disebut, pilih 1101 Kas Tunai untuk tunai/cash atau tebak paling sesuai dan jelaskan singkat di confidence_note.${
    topicMode === 'INCOME_ONLY'
      ? '\n\nATURAN TOPIC PEMASUKAN: Semua item WAJIB "PEMBAYARAN_PELANGGAN" (jika cocok pelanggan/bayar tagihan/wifi) atau "PEMASUKAN_UMUM". DILARANG "PENGELUARAN".'
      : topicMode === 'EXPENSE_ONLY'
      ? '\n\nATURAN TOPIC PENGELUARAN: Semua item WAJIB "PENGELUARAN". DILARANG "PEMASUKAN_UMUM" atau "PEMBAYARAN_PELANGGAN".'
      : ''
  }`;

  const userPrompt = cleanText
    ? `Ekstrak transaksi dari input berikut:\n"""\n${cleanText}\n"""`
    : 'Ekstrak transaksi dari foto nota / struk / bukti transfer terlampir.';

  let rawJsonText = '';
  let usedModel = cfg.model;

  if (cfg.provider === 'GEMINI') {
    if (!process.env.GEMINI_API_KEY) {
      throw new Error('GEMINI_API_KEY belum tersedia di environment server.');
    }
    const ai = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    usedModel = cfg.model.startsWith('gemini-') ? cfg.model : 'gemini-4-hydrogen';

    const parts: any[] = [];
    if (hasImage) {
      parts.push({
        inlineData: {
          mimeType: params.imageMimeType!,
          data: params.imageBase64!,
        },
      });
    }
    parts.push({ text: userPrompt });

    const buildRequestConfig = (modelName: string) => ({
      systemInstruction,
      thinkingConfig: {
        thinkingLevel: modelName.includes('flash-lite') ? ThinkingLevel.MINIMAL : ThinkingLevel.LOW,
      },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          items: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                entry_type: {
                  type: Type.STRING,
                  description: 'One of PENGELUARAN, PEMASUKAN_UMUM, or PEMBAYARAN_PELANGGAN',
                },
                description: { type: Type.STRING },
                amount: { type: Type.NUMBER },
                transaction_date: { type: Type.STRING },
                payment_status: { type: Type.STRING, description: 'LUNAS or BELUM_DIBAYAR' },
                due_date: { type: Type.STRING },
                party_name: { type: Type.STRING },
                cash_coa_id: { type: Type.NUMBER },
                category_id: { type: Type.NUMBER },
                target_coa_id: { type: Type.NUMBER },
                customer_id: { type: Type.NUMBER },
                payment_method_id: { type: Type.NUMBER },
                reference_number: { type: Type.STRING },
                notes: { type: Type.STRING },
                confidence_note: { type: Type.STRING },
              },
              required: ['entry_type', 'description', 'amount'],
            },
          },
        },
        required: ['items'],
      },
    });

    const altModel = usedModel === 'gemini-3.5-flash-lite' ? 'gemini-4-hydrogen' : 'gemini-3.5-flash-lite';
    const attempts: Array<{ model: string; timeoutMs: number; delayBeforeMs: number }> = [
      { model: usedModel, timeoutMs: AI_PRIMARY_TIMEOUT_MS, delayBeforeMs: 0 },
      { model: altModel, timeoutMs: AI_FALLBACK_TIMEOUT_MS, delayBeforeMs: 300 },
      { model: usedModel, timeoutMs: AI_FALLBACK_TIMEOUT_MS, delayBeforeMs: 1200 },
    ];

    let response: any = null;
    let lastGemErr: any = null;
    for (let i = 0; i < attempts.length; i++) {
      const step = attempts[i];
      if (step.delayBeforeMs > 0) {
        await new Promise((r) => setTimeout(r, step.delayBeforeMs));
      }
      try {
        response = await withTimeout(
          ai.models.generateContent({
            model: step.model,
            contents: { parts },
            config: buildRequestConfig(step.model),
          }),
          step.timeoutMs,
          `Gemini (${step.model})`,
        );
        usedModel = step.model;
        break;
      } catch (gemErr: any) {
        lastGemErr = gemErr;
        const msg = String(gemErr?.message || '');
        const status = Number(gemErr?.status || 0);
        const retryable =
          status === 503 ||
          status === 429 ||
          status === 404 ||
          status === 500 ||
          status === 504 ||
          /UNAVAILABLE|high demand|overloaded|NOT_FOUND|timeout|DEADLINE_EXCEEDED|fetch failed/i.test(msg);
        if (!retryable) throw gemErr;
      }
    }

    if (!response) {
      const rawErr = String(lastGemErr?.message || '');
      if (/503|UNAVAILABLE|high demand|overloaded/i.test(rawErr)) {
        throw new Error('Server AI Gemini sedang penuh sementara (503). Silakan kirim ulang 10–30 detik lagi.');
      }
      if (/429|RESOURCE_EXHAUSTED|quota/i.test(rawErr)) {
        throw new Error('Batas permintaan AI sementara penuh (429). Tunggu sebentar lalu kirim ulang.');
      }
      throw lastGemErr || new Error('Gagal menghubungi server AI Gemini.');
    }
    rawJsonText = (response.text ?? '{"items":[]}').trim();
  } else {
    const openaiKey = process.env.OPENAI_API_KEY || getSettingSecret('openai_api_key');
    if (!openaiKey) {
      throw new Error('API Key OpenAI belum diisi di menu Pengaturan AI.');
    }
    if (/^(AIza|AQ\.)/i.test(openaiKey.trim())) {
      throw new Error(
        'API Key yang tersimpan di kolom OpenAI adalah key Google/Gemini (AIza.../AQ...). Ubah Provider AI ke "Google Gemini" dan pasang GEMINI_API_KEY di file .env server (lalu restart server).',
      );
    }
    usedModel = cfg.model.startsWith('gpt-') ? cfg.model : 'gpt-4o-mini';

    const contentParts: any[] = [{ type: 'text', text: userPrompt }];
    if (hasImage) {
      contentParts.push({
        type: 'image_url',
        image_url: { url: `data:${params.imageMimeType};base64,${params.imageBase64}` },
      });
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), AI_OPENAI_TIMEOUT_MS);
    try {
      const response = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${openaiKey}`,
          'Content-Type': 'application/json',
        },
        signal: controller.signal,
        body: JSON.stringify({
          model: usedModel,
          response_format: { type: 'json_object' },
          messages: [
            {
              role: 'system',
              content:
                systemInstruction +
                '\nBalas HANYA JSON object berbentuk {"items":[{entry_type,description,amount,transaction_date,payment_status,due_date,party_name,cash_coa_id,category_id,target_coa_id,customer_id,payment_method_id,reference_number,notes,confidence_note}]}.',
            },
            { role: 'user', content: contentParts },
          ],
        }),
      });
      const json = (await response.json()) as any;
      if (!response.ok) {
        throw new Error(json?.error?.message || `OpenAI API error (${response.status})`);
      }
      rawJsonText = String(json?.choices?.[0]?.message?.content || '{"items":[]}').trim();
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        throw new Error(`OpenAI (${usedModel}) timeout setelah ${Math.round(AI_OPENAI_TIMEOUT_MS / 1000)} detik.`);
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  let parsedPayload: any = { items: [] };
  try {
    parsedPayload = JSON.parse(rawJsonText);
  } catch {
    const match = rawJsonText.match(/\{[\s\S]*\}/);
    if (match) parsedPayload = JSON.parse(match[0]);
  }

  const rawItems: any[] = Array.isArray(parsedPayload?.items)
    ? parsedPayload.items
    : Array.isArray(parsedPayload)
    ? parsedPayload
    : [];

  if (rawItems.length === 0) {
    throw new Error('AI tidak menemukan transaksi yang dapat dicatat dari input tersebut. Coba sebutkan nominal & keterangan lebih jelas.');
  }

  const cashCoaSet = new Set(cashCoas.map((c) => c.id));
  const revCoaSet = new Set(revenueCoas.map((c) => c.id));
  const catMap = new Map(expenseCategories.map((c) => [c.id, c]));
  const methodSet = new Set(manualMethods.map((m) => m.id));
  const customerMap = new Map(allCustomers.map((c) => [c.id, c]));

  const defaultExpenseCat =
    expenseCategories.find((c) => c.name.toLowerCase().includes('operasional lainnya')) || expenseCategories[0];
  const defaultRevCoa =
    revenueCoas.find((c) => c.code === '4109') ||
    revenueCoas.find((c) => c.category === 'PENDAPATAN') ||
    revenueCoas[0];

  const items: ParsedTransactionDraft[] = [];

  for (const raw of rawItems) {
    let entryType: ParsedEntryType =
      raw.entry_type === 'PEMASUKAN_UMUM' || raw.entry_type === 'PEMBAYARAN_PELANGGAN'
        ? raw.entry_type
        : 'PENGELUARAN';

    if (topicMode === 'EXPENSE_ONLY') {
      entryType = 'PENGELUARAN';
    } else if (topicMode === 'INCOME_ONLY' && entryType === 'PENGELUARAN') {
      const hasCustHint =
        Boolean(raw.customer_id && customerMap.has(Number(raw.customer_id))) ||
        Boolean(findBestMatchingCustomer(`${raw.party_name || ''} ${raw.description || ''} ${cleanText}`, allCustomers));
      entryType = hasCustHint ? 'PEMBAYARAN_PELANGGAN' : 'PEMASUKAN_UMUM';
    }

    const amount = roundMoney(Number(raw.amount || 0));
    if (amount <= 0) continue;

    const txDate = isValidYmd(raw.transaction_date) ? raw.transaction_date.trim() : todayYmd;
    const dueDate = isValidYmd(raw.due_date) ? raw.due_date.trim() : '';
    const desc = String(raw.description || '').trim() || 'Transaksi via AI';
    const partyName = String(raw.party_name || '').trim();
    const combinedHint = `${cleanText} ${desc} ${partyName} ${raw.notes || ''}`;
    const looksLikeBillPayment =
      /(tagihan|bayar\s+wifi|bayar\s+internet|langganan|bulanan|iuran|wifi)/i.test(combinedHint);

    const resolvedCashCoaId =
      raw.cash_coa_id && cashCoaSet.has(Number(raw.cash_coa_id))
        ? Number(raw.cash_coa_id)
        : inferBankCoaId(combinedHint, cashCoas);

    // Local safety net: if AI returned 1 combined bill payment item mentioning 2+ distinct customers (e.g. "Udin Susanto & Gunawan Prasetyo" Rp300.000), split it cleanly!
    const multiCustCandidates =
      needRevenueData &&
      rawItems.length === 1 &&
      (entryType === 'PEMBAYARAN_PELANGGAN' || looksLikeBillPayment || /(\bdan\b|&|\+)/i.test(combinedHint))
        ? findAllMatchingCustomers(`${partyName} ${desc} ${cleanText}`, allCustomers)
        : [];
    if (multiCustCandidates.length >= 2) {
      const refNo = String(raw.reference_number || '').trim();
      const methodId =
        raw.payment_method_id && methodSet.has(Number(raw.payment_method_id))
          ? Number(raw.payment_method_id)
          : inferManualPaymentMethodId(combinedHint, manualMethods);
      const custAllocations = multiCustCandidates.map((cust) => {
        const unpaidInvoices = db
          .prepare(
            `SELECT id, remaining_amount
             FROM invoices
             WHERE customer_id = ? AND status NOT IN ('Lunas', 'Dibatalkan') AND remaining_amount > 0
             ORDER BY billing_period ASC, id ASC`,
          )
          .all(cust.id) as Array<{ id: number; remaining_amount: number }>;
        const unpaidSum = roundMoney(unpaidInvoices.reduce((s, r) => s + Number(r.remaining_amount || 0), 0));
        return { cust, unpaidInvoices, unpaidSum };
      });

      const sumUnpaid = roundMoney(custAllocations.reduce((s, x) => s + x.unpaidSum, 0));
      const sumPkg = roundMoney(custAllocations.reduce((s, x) => s + Number(x.cust.package_price || 0), 0));
      const equalShare = roundMoney(amount / custAllocations.length);

      custAllocations.forEach(({ cust, unpaidInvoices, unpaidSum }, idx) => {
        let allocAmount = equalShare;
        if (Math.abs(sumUnpaid - amount) <= 1 && unpaidSum > 0) {
          allocAmount = unpaidSum;
        } else if (Math.abs(sumPkg - amount) <= 1 && Number(cust.package_price || 0) > 0) {
          allocAmount = roundMoney(Number(cust.package_price));
        } else if (idx === custAllocations.length - 1) {
          const prevSum = roundMoney(equalShare * (custAllocations.length - 1));
          allocAmount = roundMoney(amount - prevSum);
        }
        const selectedInvIds: number[] = [];
        let accum = 0;
        for (const inv of unpaidInvoices) {
          if (accum >= allocAmount - 0.01) break;
          selectedInvIds.push(inv.id);
          accum = roundMoney(accum + Number(inv.remaining_amount || 0));
        }
        items.push({
          entry_type: 'PEMBAYARAN_PELANGGAN',
          description: `Pembayaran tagihan ${cust.name} (Transfer gabungan ${idx + 1}/${custAllocations.length})`,
          amount: allocAmount,
          transaction_date: txDate,
          payment_status: 'LUNAS',
          due_date: '',
          party_name: cust.name,
          cash_coa_id: resolvedCashCoaId,
          category_id: null,
          target_coa_id: null,
          customer_id: cust.id,
          invoice_ids: selectedInvIds,
          payment_method_id: methodId,
          reference_number: refNo,
          notes: `Transfer gabungan ${idx + 1}/${custAllocations.length} (total Rp${amount.toLocaleString('id-ID')})${refNo ? ` · Ref ${refNo}` : ''}`,
          confidence_note: `Otomatis dipecah dari 1 bukti transfer gabungan untuk ${custAllocations.length} pelanggan.`,
        });
      });
      continue;
    }

    // Local fuzzy customer promotion: fixes typos like "Umaya Kusumawati (Oki)" -> "Umaya Kusumastuti (oki)"
    let preMatchedCust = raw.customer_id ? customerMap.get(Number(raw.customer_id)) : undefined;
    if (!preMatchedCust && needRevenueData && (entryType === 'PEMBAYARAN_PELANGGAN' || looksLikeBillPayment)) {
      preMatchedCust =
        findBestMatchingCustomer(partyName, allCustomers) ||
        findBestMatchingCustomer(`${partyName} ${desc}`, allCustomers) ||
        findBestMatchingCustomer(cleanText, allCustomers);
      if (preMatchedCust && entryType === 'PEMASUKAN_UMUM') {
        entryType = 'PEMBAYARAN_PELANGGAN';
      }
    }

    if (entryType === 'PENGELUARAN') {
      const cat =
        (raw.category_id && catMap.get(Number(raw.category_id))) || defaultExpenseCat;
      const paymentStatus = raw.payment_status === 'BELUM_DIBAYAR' ? 'BELUM_DIBAYAR' : 'LUNAS';
      items.push({
        entry_type: 'PENGELUARAN',
        description: desc,
        amount,
        transaction_date: txDate,
        payment_status: paymentStatus,
        due_date: paymentStatus === 'BELUM_DIBAYAR' ? dueDate : '',
        party_name: partyName,
        cash_coa_id: resolvedCashCoaId,
        category_id: cat ? cat.id : null,
        target_coa_id: cat ? cat.default_coa_id : null,
        customer_id: null,
        invoice_ids: [],
        payment_method_id: null,
        reference_number: '',
        notes: String(raw.notes || '').trim(),
        confidence_note: String(raw.confidence_note || '').trim(),
      });
    } else if (entryType === 'PEMBAYARAN_PELANGGAN') {
      const matchedCust = preMatchedCust;

      if (!matchedCust) {
        // Fallback smoothly to PEMASUKAN_UMUM if customer cannot be resolved
        const fallbackRev =
          raw.target_coa_id && revCoaSet.has(Number(raw.target_coa_id))
            ? Number(raw.target_coa_id)
            : defaultRevCoa?.id ?? null;
        items.push({
          entry_type: 'PEMASUKAN_UMUM',
          description: desc,
          amount,
          transaction_date: txDate,
          payment_status: 'LUNAS',
          due_date: '',
          party_name: partyName,
          cash_coa_id: resolvedCashCoaId,
          category_id: null,
          target_coa_id: fallbackRev,
          customer_id: null,
          invoice_ids: [],
          payment_method_id: null,
          reference_number: String(raw.reference_number || '').trim(),
          notes: String(raw.notes || '').trim(),
          confidence_note:
            String(raw.confidence_note || '').trim() ||
            'Pelanggan tidak ditemukan di daftar, dialihkan ke Pemasukan Umum (bisa diubah manual).',
        });
        continue;
      }

      const unpaidInvoices = db
        .prepare(
          `SELECT id, remaining_amount
           FROM invoices
           WHERE customer_id = ? AND status NOT IN ('Lunas', 'Dibatalkan') AND remaining_amount > 0
           ORDER BY billing_period ASC, id ASC`,
        )
        .all(matchedCust.id) as Array<{ id: number; remaining_amount: number }>;

      const selectedInvIds: number[] = [];
      let accum = 0;
      for (const inv of unpaidInvoices) {
        if (accum >= amount - 0.01) break;
        selectedInvIds.push(inv.id);
        accum = roundMoney(accum + Number(inv.remaining_amount || 0));
      }

      const methodId =
        raw.payment_method_id && methodSet.has(Number(raw.payment_method_id))
          ? Number(raw.payment_method_id)
          : inferManualPaymentMethodId(combinedHint, manualMethods);

      items.push({
        entry_type: 'PEMBAYARAN_PELANGGAN',
        description: desc,
        amount,
        transaction_date: txDate,
        payment_status: 'LUNAS',
        due_date: '',
        party_name: matchedCust.name,
        cash_coa_id: resolvedCashCoaId,
        category_id: null,
        target_coa_id: null,
        customer_id: matchedCust.id,
        invoice_ids: selectedInvIds,
        payment_method_id: methodId,
        reference_number: String(raw.reference_number || '').trim(),
        notes: String(raw.notes || desc).trim(),
        confidence_note: String(raw.confidence_note || '').trim(),
      });
    } else {
      const targetRev =
        raw.target_coa_id && revCoaSet.has(Number(raw.target_coa_id))
          ? Number(raw.target_coa_id)
          : combinedHint.toLowerCase().includes('pasang') || combinedHint.toLowerCase().includes('instalasi')
          ? revenueCoas.find((c) => c.code === '4102')?.id ?? defaultRevCoa?.id ?? null
          : combinedHint.toLowerCase().includes('router') || combinedHint.toLowerCase().includes('perangkat')
          ? revenueCoas.find((c) => c.code === '4103')?.id ?? defaultRevCoa?.id ?? null
          : defaultRevCoa?.id ?? null;

      items.push({
        entry_type: 'PEMASUKAN_UMUM',
        description: desc,
        amount,
        transaction_date: txDate,
        payment_status: 'LUNAS',
        due_date: '',
        party_name: partyName,
        cash_coa_id: resolvedCashCoaId,
        category_id: null,
        target_coa_id: targetRev,
        customer_id: null,
        invoice_ids: [],
        payment_method_id: null,
        reference_number: String(raw.reference_number || '').trim(),
        notes: String(raw.notes || '').trim(),
        confidence_note: String(raw.confidence_note || '').trim(),
      });
    }
  }

  const dedupedItems = dedupeParsedItems(items, hasImage, cleanText);

  if (dedupedItems.length === 0) {
    throw new Error('Nominal transaksi harus lebih dari 0.');
  }

  return {
    items: dedupedItems,
    provider: cfg.provider,
    model: usedModel,
  };
}

export function commitParsedTransactions(params: {
  items: CommitTransactionItem[];
  actorId: number;
  actorUsername: string;
  actorRole: string;
  actorPermissions: Partial<RolePermissions> | Record<string, boolean>;
  sourceChannel: 'WEB_AI' | 'TELEGRAM' | 'MANUAL';
  telegramMeta?: string;
  inputSummary?: string;
  telegramChatId?: string;
  telegramUsername?: string;
  topicLabel?: string;
}): CommittedTransactionResult[] {
  const db = getDb();
  const isSuper = params.actorRole === 'SUPERADMIN';
  const perms = params.actorPermissions as Record<string, boolean | undefined>;
  const canExpenses = isSuper || Boolean(perms.manage_expenses);
  const canCash = isSuper || Boolean(perms.record_manual_cash);
  const canBank = isSuper || Boolean(perms.record_manual_bank);

  if (!Array.isArray(params.items) || params.items.length === 0) {
    throw new Error('Tidak ada item transaksi untuk disimpan.');
  }

  const actorRow = db.prepare(`SELECT full_name FROM users WHERE id = ?`).get(params.actorId) as
    | { full_name?: string }
    | undefined;
  const actorDisplayName = String(actorRow?.full_name || params.actorUsername || '');
  const journalSourceMeta =
    params.sourceChannel === 'TELEGRAM'
      ? params.telegramMeta || 'Bot Telegram'
      : params.sourceChannel === 'WEB_AI'
      ? 'Input AI Web'
      : '';
  const sourceLabelForDesc =
    params.sourceChannel === 'TELEGRAM'
      ? `Bot Telegram${params.topicLabel ? ` · ${params.topicLabel}` : ''}`
      : params.sourceChannel === 'WEB_AI'
      ? 'Input AI'
      : '';

  const insertAiEntryLogStmt = db.prepare(
    `INSERT INTO ai_entry_logs (
      source_channel, input_summary, entry_type, ref_number, journal_id, journal_number,
      amount, description, status, telegram_chat_id, telegram_username, topic_label,
      created_by, created_by_name
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );

  const getJournalNumById = (jId?: number): string => {
    if (!jId) return '';
    const row = db.prepare(`SELECT journal_number FROM journals WHERE id = ?`).get(jId) as
      | { journal_number?: string }
      | undefined;
    return String(row?.journal_number || '');
  };

  const results: CommittedTransactionResult[] = [];
  const todayYmd = getJakartaTodayYmd();

  db.transaction(() => {
    params.items.forEach((item, index) => {
      const amount = roundMoney(Number(item.amount));
      const desc = String(item.description || '').trim();
      const txDate = isValidYmd(item.transaction_date) ? item.transaction_date.trim() : todayYmd;
      const accPeriod = txDate.slice(0, 7);
      const uniqueSuffix = `${Date.now().toString().slice(-4)}${index}`;

      if (!desc || amount <= 0) {
        throw new Error(`Item #${index + 1}: deskripsi dan nominal > 0 wajib diisi.`);
      }

      if (item.entry_type === 'PENGELUARAN') {
        if (!canExpenses) {
          throw new Error('Anda tidak memiliki izin mencatat pengeluaran.');
        }
        const cat = db
          .prepare(`SELECT * FROM expense_categories WHERE id = ? AND is_active = 1`)
          .get(Number(item.category_id)) as any;
        if (!cat) {
          throw new Error(`Item #${index + 1}: kategori pengeluaran tidak valid.`);
        }

        const isUnpaidBill = item.payment_status === 'BELUM_DIBAYAR';
        const paymentStatus = isUnpaidBill ? 'BELUM_DIBAYAR' : 'LUNAS';
        const isFixedAsset = Boolean(cat.is_fixed_asset);
        let targetCoaId = Number(item.target_coa_id || cat.default_coa_id);
        if (isFixedAsset) {
          const targetCoa = db.prepare(`SELECT id, code, category FROM coa_accounts WHERE id = ?`).get(targetCoaId) as any;
          if (!targetCoa || (targetCoa.category !== 'ASET' && !String(targetCoa.code || '').startsWith('12'))) {
            targetCoaId = getCoaByCode(db, '1201').id;
          }
        }

        const sourceCoaId = isUnpaidBill
          ? getCoaByCode(db, '2101').id
          : Number(item.cash_coa_id || getCoaByCode(db, '1101').id);

        if (!isUnpaidBill) {
          const srcCoa = db.prepare(`SELECT id, code, is_active FROM coa_accounts WHERE id = ?`).get(sourceCoaId) as any;
          if (!srcCoa || !srcCoa.is_active || !String(srcCoa.code || '').startsWith('110')) {
            throw new Error(`Item #${index + 1}: rekening Kas/Bank sumber dana tidak valid.`);
          }
        }

        const vendorName = String(item.party_name || '').trim();
        const dueDate = isUnpaidBill && isValidYmd(item.due_date) ? item.due_date.trim() : '';

        // Pengeluaran dari Bot Telegram masuk antrean review dulu (belum dijurnal) agar admin bisa cek akun, nominal & jurnal di web
        if (params.sourceChannel === 'TELEGRAM') {
          const pexNumber = `PEX-${accPeriod.replace('-', '')}-${uniqueSuffix}`;
          const info = db
            .prepare(
              `INSERT INTO pending_expenses (
                ref_number, category_id, description, vendor_name, amount, transaction_date, accounting_period,
                source_coa_id, target_coa_id, is_fixed_asset, payment_status, due_date,
                proof_filename, proof_data_url, source_channel, source_meta, input_summary,
                telegram_chat_id, telegram_username, topic_label, status, created_by
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'TELEGRAM', ?, ?, ?, ?, ?, 'MENUNGGU_ACC', ?)`,
            )
            .run(
              pexNumber,
              cat.id,
              desc,
              vendorName,
              amount,
              txDate,
              accPeriod,
              sourceCoaId,
              targetCoaId,
              isFixedAsset ? 1 : 0,
              paymentStatus,
              dueDate,
              String(item.proof_filename || ''),
              String(item.proof_data_url || ''),
              journalSourceMeta,
              String(params.inputSummary || desc).slice(0, 500),
              params.telegramChatId || '',
              params.telegramUsername || '',
              params.topicLabel || '',
              params.actorId,
            );
          const pexId = Number(info.lastInsertRowid);

          logAudit(db, {
            userId: params.actorId,
            username: params.actorUsername,
            action: 'QUEUE_EXPENSE_REVIEW',
            entityType: 'pending_expenses',
            entityId: pexId,
            summary: `[TELEGRAM${params.telegramMeta ? ` ${params.telegramMeta}` : ''}] Mengirim pengeluaran ${pexNumber} Rp${amount.toLocaleString('id-ID')} (${desc}) ke antrean review jurnal`,
          });

          insertAiEntryLogStmt.run(
            params.sourceChannel,
            String(params.inputSummary || desc).slice(0, 500),
            'PENGELUARAN',
            pexNumber,
            null,
            '',
            amount,
            `${desc}${vendorName ? ` · ${vendorName}` : ''}`,
            'MENUNGGU_ACC',
            params.telegramChatId || '',
            params.telegramUsername || '',
            params.topicLabel || '',
            params.actorId,
            actorDisplayName,
          );

          results.push({
            entry_type: 'PENGELUARAN',
            id: pexId,
            ref_number: pexNumber,
            amount,
            description: desc,
            status: 'MENUNGGU_ACC',
          });
          return;
        }

        const expNumber = `EXP-${accPeriod.replace('-', '')}-${uniqueSuffix}`;

        const journalId = createJournal(db, {
          journalDate: txDate,
          referenceType: isFixedAsset ? 'ASSET_PURCHASE' : isUnpaidBill ? 'VENDOR_BILL' : 'EXPENSE',
          referenceCode: expNumber,
          description: `${isFixedAsset ? 'Pembelian Aset Tetap' : isUnpaidBill ? 'Tagihan Vendor (Hutang)' : 'Pengeluaran'}${sourceLabelForDesc ? ` (${sourceLabelForDesc})` : ''}: ${desc}${vendorName ? ` · ${vendorName}` : ''}`,
          sourceChannel: params.sourceChannel === 'MANUAL' ? '' : params.sourceChannel,
          sourceMeta: journalSourceMeta,
          createdBy: params.actorId,
          approvedBy: params.actorId,
          prefix: isUnpaidBill ? 'AP' : 'EXP',
          lines: [
            { coaId: targetCoaId, debit: amount, credit: 0, description: desc },
            {
              coaId: sourceCoaId,
              debit: 0,
              credit: amount,
              description: isUnpaidBill ? `Hutang tagihan ${expNumber}` : `Pembayaran ${expNumber}`,
            },
          ],
        });
        const journalNumber = getJournalNumById(journalId);

        const info = db
          .prepare(
            `INSERT INTO expenses (
              expense_number, category_id, description, amount, transaction_date, accounting_period,
              source_coa_id, target_coa_id, is_fixed_asset, payment_status, due_date, vendor_name, paid_at,
              proof_filename, proof_data_url, journal_id, created_by
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            expNumber,
            cat.id,
            desc,
            amount,
            txDate,
            accPeriod,
            sourceCoaId,
            targetCoaId,
            isFixedAsset ? 1 : 0,
            paymentStatus,
            dueDate,
            vendorName,
            isUnpaidBill ? '' : txDate,
            String(item.proof_filename || ''),
            String(item.proof_data_url || ''),
            journalId,
            params.actorId,
          );
        const expId = Number(info.lastInsertRowid);

        if (isFixedAsset) {
          const accumCoaId = getCoaByCode(db, '1290').id;
          const deprExpCoaId = getCoaByCode(db, '5108').id;
          const monthlyDepr = roundMoney(amount / 36);
          const assetCode = `AST-${accPeriod.replace('-', '')}-${expId}`;
          db.prepare(
            `INSERT INTO fixed_assets (
              asset_code, name, expense_id, acquisition_date, acquisition_cost, useful_life_months,
              salvage_value, monthly_depreciation, asset_coa_id, accum_depr_coa_id, expense_depr_coa_id
            ) VALUES (?, ?, ?, ?, ?, 36, 0, ?, ?, ?, ?)`,
          ).run(assetCode, desc, expId, txDate, amount, monthlyDepr, targetCoaId, accumCoaId, deprExpCoaId);
        }

        logAudit(db, {
          userId: params.actorId,
          username: params.actorUsername,
          action: 'CREATE_EXPENSE',
          entityType: 'expenses',
          entityId: expId,
          summary: `[${params.sourceChannel}${params.telegramMeta ? ` ${params.telegramMeta}` : ''}] Mencatat pengeluaran ${expNumber} Rp${amount.toLocaleString('id-ID')} (${desc})`,
        });

        if (params.sourceChannel !== 'MANUAL') {
          insertAiEntryLogStmt.run(
            params.sourceChannel,
            String(params.inputSummary || desc).slice(0, 500),
            'PENGELUARAN',
            expNumber,
            journalId,
            journalNumber,
            amount,
            `${desc}${vendorName ? ` · ${vendorName}` : ''}`,
            paymentStatus,
            params.telegramChatId || '',
            params.telegramUsername || '',
            params.topicLabel || '',
            params.actorId,
            actorDisplayName,
          );
        }

        results.push({
          entry_type: 'PENGELUARAN',
          id: expId,
          ref_number: expNumber,
          journal_id: journalId,
          journal_number: journalNumber,
          amount,
          description: desc,
          status: paymentStatus,
        });
      } else if (item.entry_type === 'PEMASUKAN_UMUM') {
        if (!canExpenses) {
          throw new Error('Anda tidak memiliki izin mencatat pemasukan umum ke buku besar.');
        }

        const destCoaId = Number(item.cash_coa_id || getCoaByCode(db, '1101').id);
        const destCoa = db.prepare(`SELECT id, code, name, is_active FROM coa_accounts WHERE id = ?`).get(destCoaId) as any;
        if (!destCoa || !destCoa.is_active || !String(destCoa.code || '').startsWith('110') || destCoa.code === '1105') {
          throw new Error(`Item #${index + 1}: rekening Kas/Bank penerima tidak valid.`);
        }

        const revCoaId = Number(item.target_coa_id || getCoaByCode(db, '4109').id);
        const revCoa = db.prepare(`SELECT id, code, category, is_active FROM coa_accounts WHERE id = ?`).get(revCoaId) as any;
        if (!revCoa || !revCoa.is_active || (revCoa.category !== 'PENDAPATAN' && !['3101', '3102'].includes(revCoa.code))) {
          throw new Error(`Item #${index + 1}: akun pendapatan/modal tujuan tidak valid.`);
        }

        const incNumber = `INC-${accPeriod.replace('-', '')}-${uniqueSuffix}`;
        const payerName = String(item.party_name || '').trim();
        const notes = String(item.notes || '').trim();

        const journalId = createJournal(db, {
          journalDate: txDate,
          referenceType: 'OTHER_INCOME',
          referenceCode: incNumber,
          description: `Pemasukan${sourceLabelForDesc ? ` (${sourceLabelForDesc})` : ''}: ${desc}${payerName ? ` · ${payerName}` : ''}`,
          sourceChannel: params.sourceChannel === 'MANUAL' ? '' : params.sourceChannel,
          sourceMeta: journalSourceMeta,
          createdBy: params.actorId,
          approvedBy: params.actorId,
          prefix: 'INC',
          lines: [
            { coaId: destCoaId, debit: amount, credit: 0, description: `Terima dana ${incNumber}` },
            { coaId: revCoaId, debit: 0, credit: amount, description: desc },
          ],
        });
        const journalNumber = getJournalNumById(journalId);

        const info = db
          .prepare(
            `INSERT INTO other_incomes (
              income_number, description, payer_name, amount, transaction_date, accounting_period,
              destination_coa_id, revenue_coa_id, source_channel, notes, status, journal_id, created_by
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'TERCATAT', ?, ?)`,
          )
          .run(
            incNumber,
            desc,
            payerName,
            amount,
            txDate,
            accPeriod,
            destCoaId,
            revCoaId,
            params.sourceChannel,
            notes,
            journalId,
            params.actorId,
          );
        const incId = Number(info.lastInsertRowid);

        logAudit(db, {
          userId: params.actorId,
          username: params.actorUsername,
          action: 'CREATE_OTHER_INCOME',
          entityType: 'other_incomes',
          entityId: incId,
          summary: `[${params.sourceChannel}${params.telegramMeta ? ` ${params.telegramMeta}` : ''}] Mencatat pemasukan ${incNumber} Rp${amount.toLocaleString('id-ID')} (${desc})`,
        });

        if (params.sourceChannel !== 'MANUAL') {
          insertAiEntryLogStmt.run(
            params.sourceChannel,
            String(params.inputSummary || desc).slice(0, 500),
            'PEMASUKAN_UMUM',
            incNumber,
            journalId,
            journalNumber,
            amount,
            `${desc}${payerName ? ` · ${payerName}` : ''}`,
            'TERCATAT',
            params.telegramChatId || '',
            params.telegramUsername || '',
            params.topicLabel || '',
            params.actorId,
            actorDisplayName,
          );
        }

        results.push({
          entry_type: 'PEMASUKAN_UMUM',
          id: incId,
          ref_number: incNumber,
          journal_id: journalId,
          journal_number: journalNumber,
          amount,
          description: desc,
          status: 'TERCATAT',
        });
      } else {
        // PEMBAYARAN_PELANGGAN
        const customerId = Number(item.customer_id);
        const cust = db.prepare(`SELECT id, name FROM customers WHERE id = ?`).get(customerId) as any;
        if (!cust) {
          throw new Error(`Item #${index + 1}: pelanggan tidak ditemukan.`);
        }

        const pm = db
          .prepare(`SELECT * FROM payment_methods WHERE id = ? AND channel_type = 'MANUAL' AND is_active = 1`)
          .get(Number(item.payment_method_id)) as any;
        if (!pm) {
          throw new Error(`Item #${index + 1}: metode pembayaran manual tidak valid.`);
        }

        const isCash = pm.code === 'CASH';
        if (isCash && !canCash) {
          throw new Error('Tidak memiliki izin mencatat pembayaran tunai.');
        }
        if (!isCash && !canBank) {
          throw new Error('Tidak memiliki izin mencatat transfer bank manual.');
        }

        const rawIds: number[] = Array.isArray(item.invoice_ids)
          ? item.invoice_ids.map((v) => Number(v)).filter((n) => Number.isInteger(n) && n > 0)
          : [];
        const invoiceIds = Array.from(new Set(rawIds));

        for (const invId of invoiceIds) {
          const inv = db
            .prepare(`SELECT id, invoice_number, customer_id, status, remaining_amount FROM invoices WHERE id = ?`)
            .get(invId) as any;
          if (!inv || inv.customer_id !== customerId || inv.status === 'Dibatalkan') {
            throw new Error(`Invoice #${invId} tidak valid untuk pelanggan ${cust.name}.`);
          }
          if (inv.status === 'Lunas' || roundMoney(inv.remaining_amount) <= 0) {
            throw new Error(`Invoice ${inv.invoice_number} sudah Lunas.`);
          }
        }

        const refNo = String(item.reference_number || '').trim();
        if (refNo) {
          // Allow 2+ DISTINCT customers to share 1 combined bank transfer reference,
          // while still blocking duplicate input for the SAME customer.
          const dup = db
            .prepare(
              `SELECT id FROM manual_payments
               WHERE reference_number = ? AND customer_id = ? AND verification_status != 'DITOLAK'`,
            )
            .get(refNo, customerId);
          if (dup) {
            throw new Error(`Nomor referensi transfer "${refNo}" untuk pelanggan ${cust.name} sudah tercatat sebelumnya.`);
          }
        }

        const payNumber = `MAN-${getJakartaCurrentMonthYm().replace('-', '')}-${uniqueSuffix}`;
        const info = db
          .prepare(
            `INSERT INTO manual_payments (
              payment_number, customer_id, invoice_id, invoice_ids_json, payment_date, amount, payment_method_id,
              reference_number, destination_account, proof_filename, proof_data_url, notes,
              received_by_user_id, verification_status
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'MENUNGGU_VERIFIKASI')`,
          )
          .run(
            payNumber,
            customerId,
            invoiceIds[0] ?? null,
            invoiceIds.length > 0 ? JSON.stringify(invoiceIds) : '',
            txDate,
            amount,
            pm.id,
            refNo,
            '',
            String(item.proof_filename || ''),
            String(item.proof_data_url || ''),
            params.sourceChannel === 'TELEGRAM' && !String(item.notes || desc).includes('[Bot Telegram]')
              ? `[Bot Telegram${params.telegramUsername ? ` @${params.telegramUsername}` : ''}] ${String(item.notes || desc).trim()}`
              : String(item.notes || desc).trim(),
            params.actorId,
          );
        const mpId = Number(info.lastInsertRowid);

        logAudit(db, {
          userId: params.actorId,
          username: params.actorUsername,
          action: 'CREATE_MANUAL_PAYMENT',
          entityType: 'manual_payments',
          entityId: mpId,
          summary: `[${params.sourceChannel}${params.telegramMeta ? ` ${params.telegramMeta}` : ''}] Mencatat pembayaran pelanggan ${cust.name} (${payNumber}) Rp${amount.toLocaleString('id-ID')}`,
        });

        if (params.sourceChannel !== 'MANUAL') {
          insertAiEntryLogStmt.run(
            params.sourceChannel,
            String(params.inputSummary || desc).slice(0, 500),
            'PEMBAYARAN_PELANGGAN',
            payNumber,
            null,
            '',
            amount,
            `Pembayaran ${cust.name} (${pm.name})`,
            'MENUNGGU_VERIFIKASI',
            params.telegramChatId || '',
            params.telegramUsername || '',
            params.topicLabel || '',
            params.actorId,
            actorDisplayName,
          );
        }

        results.push({
          entry_type: 'PEMBAYARAN_PELANGGAN',
          id: mpId,
          ref_number: payNumber,
          amount,
          description: `Pembayaran ${cust.name} (${pm.name})`,
          status: 'MENUNGGU_VERIFIKASI',
        });
      }
    });
  })();

  return results;
}

export function createOtherIncome(params: {
  description: string;
  payer_name?: string;
  amount: number;
  transaction_date?: string;
  destination_coa_id: number;
  revenue_coa_id: number;
  notes?: string;
  actorId: number;
  actorUsername: string;
  sourceChannel?: 'MANUAL' | 'WEB_AI' | 'TELEGRAM';
}) {
  const db = getDb();
  const amount = roundMoney(Number(params.amount));
  const desc = String(params.description || '').trim();
  if (!desc || amount <= 0 || !params.destination_coa_id || !params.revenue_coa_id) {
    throw new Error('Deskripsi, nominal > 0, rekening kas/bank, dan akun pendapatan wajib diisi.');
  }

  const txDate = isValidYmd(params.transaction_date) ? params.transaction_date.trim() : getJakartaTodayYmd();
  const accPeriod = txDate.slice(0, 7);

  const destCoa = db.prepare(`SELECT id, code, is_active FROM coa_accounts WHERE id = ?`).get(Number(params.destination_coa_id)) as any;
  if (!destCoa || !destCoa.is_active || !String(destCoa.code || '').startsWith('110') || destCoa.code === '1105') {
    throw new Error('Rekening Kas/Bank penerima tidak valid.');
  }

  const revCoa = db.prepare(`SELECT id, code, category, is_active FROM coa_accounts WHERE id = ?`).get(Number(params.revenue_coa_id)) as any;
  if (!revCoa || !revCoa.is_active || (revCoa.category !== 'PENDAPATAN' && !['3101', '3102'].includes(revCoa.code))) {
    throw new Error('Akun Pendapatan/Modal tidak valid.');
  }

  const incNumber = `INC-${accPeriod.replace('-', '')}-${Date.now().toString().slice(-5)}`;
  const payerName = String(params.payer_name || '').trim();
  const notes = String(params.notes || '').trim();
  const channel = params.sourceChannel || 'MANUAL';

  const result = db.transaction(() => {
    const journalId = createJournal(db, {
      journalDate: txDate,
      referenceType: 'OTHER_INCOME',
      referenceCode: incNumber,
      description: `Pemasukan: ${desc}${payerName ? ` · ${payerName}` : ''}`,
      createdBy: params.actorId,
      approvedBy: params.actorId,
      prefix: 'INC',
      lines: [
        { coaId: destCoa.id, debit: amount, credit: 0, description: `Terima dana ${incNumber}` },
        { coaId: revCoa.id, debit: 0, credit: amount, description: desc },
      ],
    });

    const info = db
      .prepare(
        `INSERT INTO other_incomes (
          income_number, description, payer_name, amount, transaction_date, accounting_period,
          destination_coa_id, revenue_coa_id, source_channel, notes, status, journal_id, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'TERCATAT', ?, ?)`,
      )
      .run(
        incNumber,
        desc,
        payerName,
        amount,
        txDate,
        accPeriod,
        destCoa.id,
        revCoa.id,
        channel,
        notes,
        journalId,
        params.actorId,
      );
    const id = Number(info.lastInsertRowid);

    logAudit(db, {
      userId: params.actorId,
      username: params.actorUsername,
      action: 'CREATE_OTHER_INCOME',
      entityType: 'other_incomes',
      entityId: id,
      summary: `Mencatat pemasukan ${incNumber} sebesar Rp${amount.toLocaleString('id-ID')} (${desc})`,
    });

    return { id, income_number: incNumber, journal_id: journalId };
  })();

  return result;
}
