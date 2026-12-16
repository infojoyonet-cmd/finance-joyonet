import { GoogleGenAI } from '@google/genai';
import { logAudit } from '../auth.ts';
import { getDb } from '../db.ts';
import { decryptSecret, encryptSecret, maskSecret } from '../security.ts';
import { getBalanceSheet, getCashFlow, getIncomeStatement } from './accounting.ts';

function getSetting(key: string): { plain: string; secret: string } {
  const db = getDb();
  const row = db
    .prepare(`SELECT value_plain, value_encrypted FROM app_settings WHERE key = ?`)
    .get(key) as { value_plain: string | null; value_encrypted: string | null } | undefined;
  return {
    plain: row?.value_plain || '',
    secret: row?.value_encrypted ? decryptSecret(row.value_encrypted) : '',
  };
}

export function getAiConfig() {
  const enabled = getSetting('ai_enabled').plain !== 'false';
  const provider = (getSetting('ai_provider').plain || 'GEMINI').toUpperCase() as 'GEMINI' | 'OPENAI';
  const model = getSetting('ai_model').plain || (provider === 'GEMINI' ? 'gemini-4-hydrogen' : 'gpt-4o-mini');
  const maxTokens = Math.max(500, Math.min(8000, Number(getSetting('ai_max_tokens_per_run').plain) || 2000));
  const openaiKey = process.env.OPENAI_API_KEY || getSetting('openai_api_key').secret;
  const geminiConfigured = Boolean(process.env.GEMINI_API_KEY);

  return {
    enabled,
    provider,
    model,
    maxTokens,
    geminiConfigured,
    hasOpenaiKey: Boolean(openaiKey),
    maskedOpenaiKey: openaiKey ? maskSecret(openaiKey) : '',
  };
}

export function saveAiConfig(
  params: {
    enabled?: boolean;
    provider?: 'GEMINI' | 'OPENAI';
    model?: string;
    maxTokens?: number;
    openaiApiKey?: string;
  },
  actorId: number,
  actorUsername: string,
) {
  const db = getDb();
  const upsertPlain = db.prepare(
    `INSERT INTO app_settings (key, value_plain, is_secret, updated_by, updated_at)
     VALUES (?, ?, 0, ?, datetime('now'))
     ON CONFLICT(key) DO UPDATE SET value_plain = excluded.value_plain, updated_by = excluded.updated_by, updated_at = datetime('now')`,
  );

  if (typeof params.enabled === 'boolean') upsertPlain.run('ai_enabled', String(params.enabled), actorId);
  if (params.provider) upsertPlain.run('ai_provider', params.provider, actorId);
  if (params.model) upsertPlain.run('ai_model', params.model, actorId);
  if (params.maxTokens !== undefined) {
    upsertPlain.run('ai_max_tokens_per_run', String(Math.max(500, Math.min(8000, params.maxTokens))), actorId);
  }
  if (params.openaiApiKey !== undefined && params.openaiApiKey.trim() !== '') {
    const trimmedKey = params.openaiApiKey.trim();
    if (/^(AIza|AQ\.)/i.test(trimmedKey)) {
      throw new Error(
        'Key yang dimasukkan (AIza.../AQ...) adalah API Key Google/Gemini, bukan OpenAI (sk-...). Untuk Gemini, pilih provider Google Gemini lalu pasang GEMINI_API_KEY di file .env server.',
      );
    }
    const encrypted = encryptSecret(trimmedKey);
    db.prepare(
      `INSERT INTO app_settings (key, value_encrypted, is_secret, updated_by, updated_at)
       VALUES ('openai_api_key', ?, 1, ?, datetime('now'))
       ON CONFLICT(key) DO UPDATE SET value_encrypted = excluded.value_encrypted, updated_by = excluded.updated_by, updated_at = datetime('now')`,
    ).run(encrypted, actorId);
  } else if (params.provider === 'GEMINI') {
    const existingOpenai = getSetting('openai_api_key').secret;
    if (existingOpenai && /^(AIza|AQ\.)/i.test(existingOpenai.trim())) {
      db.prepare(
        `UPDATE app_settings SET value_encrypted = '', updated_by = ?, updated_at = datetime('now') WHERE key = 'openai_api_key'`,
      ).run(actorId);
    }
  }

  logAudit(db, {
    userId: actorId,
    username: actorUsername,
    action: 'UPDATE_AI_CONFIG',
    entityType: 'app_settings',
    entityId: 'ai',
    summary: `Pembaruan konfigurasi AI (provider=${params.provider || 'tetap'}, aktif=${params.enabled ?? 'tetap'})`,
  });
}

export function collectFinancialSnapshotForAi(periodMonth?: string) {
  const db = getDb();
  const now = new Date();
  const targetMonth = periodMonth || now.toISOString().slice(0, 7);
  const startOfMonth = `${targetMonth}-01`;
  const endOfMonth = `${targetMonth}-31`;

  const prevDate = new Date(`${targetMonth}-01T00:00:00Z`);
  prevDate.setUTCMonth(prevDate.getUTCMonth() - 1);
  const prevMonth = prevDate.toISOString().slice(0, 7);

  const currentPnl = getIncomeStatement(db, startOfMonth, endOfMonth);
  const prevPnl = getIncomeStatement(db, `${prevMonth}-01`, `${prevMonth}-31`);
  const balanceSheet = getBalanceSheet(db, endOfMonth);
  const cashFlow = getCashFlow(db, startOfMonth, endOfMonth);

  const paymentMethodStatsPeriod = db
    .prepare(
      `SELECT payment_method, payment_name, COUNT(*) as tx_count,
              COALESCE(SUM(amount), 0) as gross_amount,
              COALESCE(SUM(fee_merchant), 0) as total_fee_merchant,
              COALESCE(SUM(fee_customer), 0) as total_fee_customer,
              COALESCE(SUM(amount_received), 0) as net_received
       FROM tripay_transactions
       WHERE status = 'PAID'
         AND substr(COALESCE(NULLIF(paid_time, ''), created_time), 1, 7) = ?
       GROUP BY payment_method`,
    )
    .all(targetMonth);

  const unmatchedTripay = db
    .prepare(
      `SELECT id, reference, merchant_ref, customer_name, amount, fee_merchant, status, reconciliation_status, reconciliation_notes,
              substr(COALESCE(NULLIF(paid_time, ''), created_time), 1, 7) as tx_period
       FROM tripay_transactions
       WHERE reconciliation_status IN ('NEEDS_VERIFICATION', 'UNIDENTIFIED', 'UNDERPAID', 'OVERPAID', 'DUPLICATE')
       LIMIT 30`,
    )
    .all();

  const duplicateCandidates = db
    .prepare(
      `SELECT matched_invoice_id, COUNT(*) as paid_count, GROUP_CONCAT(reference) as refs
       FROM tripay_transactions
       WHERE status = 'PAID' AND matched_invoice_id IS NOT NULL
       GROUP BY matched_invoice_id
       HAVING COUNT(*) > 1`,
    )
    .all();

  const highFeeAnomalies = db
    .prepare(
      `SELECT id, reference, payment_method, amount, fee_merchant, ROUND((fee_merchant * 100.0) / NULLIF(amount, 0), 2) as fee_pct
       FROM tripay_transactions
       WHERE status = 'PAID'
         AND substr(COALESCE(NULLIF(paid_time, ''), created_time), 1, 7) = ?
         AND amount > 0 AND (fee_merchant * 1.0 / amount) > 0.04
       LIMIT 20`,
    )
    .all(targetMonth);

  const groupRevenue = db
    .prepare(
      `SELECT COALESCE(g.name, 'Tanpa Kelompok') as group_name,
              COUNT(DISTINCT c.id) as customer_count,
              COALESCE(SUM(CASE WHEN i.billing_period = ? THEN i.amount ELSE 0 END), 0) as billed_period,
              COALESCE(SUM(CASE WHEN i.billing_period = ? THEN i.paid_amount ELSE 0 END), 0) as collected_period,
              COALESCE(SUM(CASE WHEN i.billing_period = ? THEN i.remaining_amount ELSE 0 END), 0) as unpaid_period,
              COALESCE(SUM(i.remaining_amount), 0) as total_unpaid_all_time
       FROM customers c
       LEFT JOIN customer_groups g ON g.id = c.group_id
       LEFT JOIN invoices i ON i.customer_id = c.id AND i.status != 'Dibatalkan'
       GROUP BY COALESCE(g.name, 'Tanpa Kelompok')`,
    )
    .all(targetMonth, targetMonth, targetMonth);

  const overdueReceivables = db
    .prepare(
      `SELECT COUNT(*) as overdue_count,
              COALESCE(SUM(remaining_amount), 0) as overdue_total,
              COALESCE(SUM(CASE WHEN CAST(julianday('now') - julianday(due_date) AS INTEGER) > 30 THEN remaining_amount ELSE 0 END), 0) as overdue_over_30d
       FROM invoices
       WHERE status NOT IN ('Lunas', 'Dibatalkan') AND remaining_amount > 0 AND substr(due_date, 1, 10) < date('now')`,
    )
    .get();

  const unpaidVendorBills = db
    .prepare(
      `SELECT COUNT(*) as unpaid_bill_count,
              COALESCE(SUM(amount), 0) as unpaid_bill_total
       FROM expenses
       WHERE status = 'TERCATAT' AND COALESCE(payment_status, 'LUNAS') = 'BELUM_DIBAYAR'`,
    )
    .get();

  const fixedAssetsSummary = db
    .prepare(
      `SELECT COUNT(*) as active_asset_count,
              COALESCE(SUM(acquisition_cost), 0) as total_acquisition_cost,
              COALESCE(SUM(accumulated_depreciation), 0) as total_accumulated_depreciation,
              COALESCE(SUM(MAX(0, acquisition_cost - accumulated_depreciation)), 0) as total_net_book_value
       FROM fixed_assets
       WHERE status = 'AKTIF'`,
    )
    .get();

  const expenseBreakdown = db
    .prepare(
      `SELECT ec.name as category_name, COUNT(*) as count, COALESCE(SUM(e.amount), 0) as total_amount
       FROM expenses e
       JOIN expense_categories ec ON ec.id = e.category_id
       WHERE e.status = 'TERCATAT' AND e.accounting_period = ?
       GROUP BY ec.id`,
    )
    .all(targetMonth);

  return {
    periode: targetMonth,
    periode_sebelumnya: prevMonth,
    laba_rugi_bulan_ini: currentPnl,
    laba_rugi_bulan_lalu: prevPnl,
    neraca: {
      total_aset: balanceSheet.totalAssets,
      total_kewajiban: balanceSheet.totalLiabilities,
      total_ekuitas: balanceSheet.totalEquity,
      seimbang: balanceSheet.isBalanced,
    },
    arus_kas: {
      saldo_awal: cashFlow.openingCash,
      kas_masuk_operasi: cashFlow.operatingInflow,
      kas_keluar_operasi: cashFlow.operatingOutflow,
      saldo_akhir: cashFlow.endingCash,
    },
    efisiensi_metode_pembayaran_bulan_ini: paymentMethodStatsPeriod,
    transaksi_tripay_bermasalah: unmatchedTripay,
    kandidat_pembayaran_ganda: duplicateCandidates,
    anomali_biaya_gateway_tinggi_bulan_ini: highFeeAnomalies,
    pendapatan_per_kelompok_pelanggan: groupRevenue,
    ringkasan_piutang_menunggak: overdueReceivables,
    ringkasan_hutang_vendor_belum_dibayar: unpaidVendorBills,
    ringkasan_aset_tetap_aktif: fixedAssetsSummary,
    rincian_pengeluaran_bulan_ini: expenseBreakdown,
  };
}

export async function runAiFinancialAnalysis(params: {
  analysisType: string;
  periodMonth?: string;
  customQuestion?: string;
  actorId: number;
  actorUsername: string;
}) {
  const db = getDb();
  const cfg = getAiConfig();
  if (!cfg.enabled) {
    throw new Error('Modul AI sedang dinonaktifkan oleh Superadmin.');
  }

  const snapshot = collectFinancialSnapshotForAi(params.periodMonth);

  const systemPrompt = `Anda adalah Analis Keuangan & Akuntansi Senior ISP untuk Perwira Media.
ATURAN KETAT:
1. Anda HANYA membaca data faktual JSON yang diberikan. Dilarang mengarang angka atau membuat asumsi di luar data sumber.
2. Cantumkan ID/nomor referensi sumber (misal reference Tripay, kode akun, kelompok pelanggan) saat menyebutkan anomali atau temuan.
3. Jawab dalam Bahasa Indonesia profesional, terstruktur rapi dengan poin-poin jelas, format Rupiah Indonesia (Rp), dan rekomendasi pengendalian biaya yang realistis.
4. Anda bersifat read-only: Anda tidak mengubah jurnal, transaksi, atau saldo.`;

  const userPrompt = `Lakukan analisis keuangan ISP untuk tipe analisis: "${params.analysisType}" pada periode ${snapshot.periode}.
${params.customQuestion ? `Pertanyaan khusus: ${params.customQuestion}\n` : ''}
Cakup aspek berikut secara akurat berdasarkan data sumber:
- Ringkasan kondisi keuangan & laba/rugi bulanan vs bulan sebelumnya
- Analisis pendapatan, pengeluaran, hutang vendor belum dibayar, serta efisiensi metode pembayaran bulan ini (biaya merchant vs dana bersih)
- Deteksi selisih Tripay dengan invoice, transaksi belum cocok, kandidat transaksi ganda, dan biaya payment gateway yang tidak wajar (>4%)
- Analisis kontribusi pendapatan & piutang menunggak per kelompok pelanggan
- Rekomendasi pengendalian biaya dan tindakan verifikasi untuk admin keuangan.

Data Sumber Aktual (JSON):
${JSON.stringify(snapshot, null, 2)}`;

  let resultMarkdown = '';
  let tokensUsed = 0;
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
    const invokeGemini = (modelName: string) =>
      ai.models.generateContent({
        model: modelName,
        contents: userPrompt,
        config: {
          systemInstruction: systemPrompt,
        },
      });
    let response;
    try {
      response = await invokeGemini(usedModel);
    } catch (gemErr: any) {
      const msg = String(gemErr?.message || '');
      const status = Number(gemErr?.status || 0);
      const shouldFallback =
        usedModel !== 'gemini-3.5-flash-lite' &&
        (status === 503 ||
          status === 429 ||
          status === 404 ||
          /UNAVAILABLE|high demand|overloaded|NOT_FOUND/i.test(msg));
      if (!shouldFallback) throw gemErr;
      usedModel = 'gemini-3.5-flash-lite';
      response = await invokeGemini(usedModel);
    }
    resultMarkdown = (response.text || '').trim();
    tokensUsed = Number(response.usageMetadata?.totalTokenCount || 0);
  } else {
    const openaiKey = process.env.OPENAI_API_KEY || getSetting('openai_api_key').secret;
    if (!openaiKey) {
      throw new Error('API Key OpenAI belum diisi di menu Pengaturan AI.');
    }
    if (/^(AIza|AQ\.)/i.test(openaiKey.trim())) {
      throw new Error(
        'API Key OpenAI yang tersimpan adalah key Google/Gemini (AIza.../AQ...). Ubah Provider AI ke "Google Gemini" dan pasang GEMINI_API_KEY di file .env server (lalu restart server).',
      );
    }
    usedModel = cfg.model.startsWith('gpt-') ? cfg.model : 'gpt-4o-mini';
    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${openaiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: usedModel,
        max_tokens: cfg.maxTokens,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }),
    });
    const json = (await response.json()) as any;
    if (!response.ok) {
      throw new Error(json?.error?.message || `OpenAI API error (${response.status})`);
    }
    resultMarkdown = json?.choices?.[0]?.message?.content || '';
    tokensUsed = Number(json?.usage?.total_tokens || 0);
  }

  const info = db
    .prepare(
      `INSERT INTO ai_analyses (provider, model, analysis_type, prompt_summary, result_markdown, source_metrics_json, tokens_used, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      cfg.provider,
      usedModel,
      params.analysisType,
      params.customQuestion || `Analisis ${params.analysisType} periode ${snapshot.periode}`,
      resultMarkdown,
      JSON.stringify(snapshot),
      tokensUsed,
      params.actorId,
    );

  logAudit(db, {
    userId: params.actorId,
    username: params.actorUsername,
    action: 'RUN_AI_ANALYSIS',
    entityType: 'ai_analyses',
    entityId: Number(info.lastInsertRowid),
    summary: `Menjalankan analisis AI (${cfg.provider}/${usedModel}): ${params.analysisType}`,
  });

  return {
    id: Number(info.lastInsertRowid),
    provider: cfg.provider,
    model: usedModel,
    analysis_type: params.analysisType,
    result_markdown: resultMarkdown,
    tokens_used: tokensUsed,
    source_metrics: snapshot,
    created_at: new Date().toISOString(),
  };
}
