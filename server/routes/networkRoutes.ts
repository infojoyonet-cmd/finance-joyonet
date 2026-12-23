import { Router } from 'express';
import { requireAuth, type AuthenticatedRequest } from '../auth.ts';
import {
  getNetworkStatusPayload,
  logNetworkAudit,
  pollNetworkNow,
  resolveNetworkAlert,
  saveNetworkConfig,
  testNetworkConnections,
} from '../services/networkMonitor.ts';
import { sendTelegramNetworkAlert } from '../services/telegramBot.ts';

export const networkRouter = Router();

function ensureNetworkViewer(req: AuthenticatedRequest, res: any, next: any) {
  if (!req.user) {
    res.status(401).json({ error: 'Autentikasi diperlukan.' });
    return;
  }
  if (req.user.role === 'KASIR') {
    res.status(403).json({ error: 'Akses ditolak. Menu monitoring tidak tersedia untuk Kasir.' });
    return;
  }
  next();
}

function ensureNetworkAdmin(req: AuthenticatedRequest, res: any, next: any) {
  if (!req.user) {
    res.status(401).json({ error: 'Autentikasi diperlukan.' });
    return;
  }
  if (!['SUPERADMIN', 'OWNER'].includes(req.user.role)) {
    res.status(403).json({ error: 'Akses ditolak. Hanya Superadmin/Owner yang dapat mengubah konfigurasi monitoring.' });
    return;
  }
  next();
}

networkRouter.get('/network/status', requireAuth, ensureNetworkViewer, (_req, res) => {
  try {
    res.json(getNetworkStatusPayload());
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Gagal membaca status monitoring.' });
  }
});

networkRouter.put('/network/config', requireAuth, ensureNetworkAdmin, (req: AuthenticatedRequest, res) => {
  try {
    const body = req.body || {};
    const saved = saveNetworkConfig({
      config: body.config,
      rb4011Password: typeof body.rb4011Password === 'string' ? body.rb4011Password : undefined,
      ccr2004Password: typeof body.ccr2004Password === 'string' ? body.ccr2004Password : undefined,
      oltCommunities:
        body.oltCommunities && typeof body.oltCommunities === 'object' ? body.oltCommunities : undefined,
      telegramNetworkChatId:
        typeof body.telegramNetworkChatId === 'string' ? body.telegramNetworkChatId : undefined,
      telegramNetworkTopicId:
        typeof body.telegramNetworkTopicId === 'string' ? body.telegramNetworkTopicId : undefined,
      actorId: req.user!.id,
      actorName: req.user!.username,
      ipAddress: req.ip,
    });
    res.json({ ok: true, ...saved });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Konfigurasi monitoring tidak valid.' });
  }
});

networkRouter.post('/network/test-connection', requireAuth, ensureNetworkAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    const result = await testNetworkConnections();
    const enabledOlts = (result.olts || []).filter((o) => o.enabled);
    const oltOkCount = enabledOlts.filter((o) => o.reachable).length;
    logNetworkAudit({
      actorId: req.user!.id,
      actorName: req.user!.username,
      action: 'TEST_CONNECTION',
      target: 'RB4011 / CCR2004 / OLT / wg0',
      ipAddress: req.ip,
      note: `RB4011: ${result.rb4011.reachable ? 'OK' : 'Gagal'} · CCR2004: ${result.ccr2004.reachable ? 'OK' : 'Gagal'} · OLT: ${oltOkCount}/${enabledOlts.length}`,
    });
    res.json(result);
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Gagal menguji koneksi monitoring.' });
  }
});

networkRouter.post('/network/poll-now', requireAuth, ensureNetworkViewer, async (_req, res) => {
  try {
    await pollNetworkNow(true);
    res.json(getNetworkStatusPayload());
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Gagal menyegarkan data monitoring.' });
  }
});

networkRouter.post('/network/alerts/:id/resolve', requireAuth, ensureNetworkViewer, (req: AuthenticatedRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'ID peringatan tidak valid.' });
    return;
  }
  resolveNetworkAlert(id, req.user!.id, req.user!.username);
  res.json({ ok: true });
});

networkRouter.post('/network/telegram-test', requireAuth, ensureNetworkAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    const sent = await sendTelegramNetworkAlert({
      title: 'Tes Alert Monitoring — Joyonet',
      lines: [
        `Dikirim oleh: ${req.user!.username}`,
        'Koneksi ke topic/thread bot_monitoring berhasil.',
        'Alert ISP loss, router down, & PPPoE offline akan dikirim ke topic ini.',
      ],
      chatIdOverride: typeof req.body?.chatId === 'string' ? req.body.chatId : undefined,
      topicIdOverride: typeof req.body?.topicId === 'string' ? req.body.topicId : undefined,
    });
    if (!sent) {
      res.status(400).json({
        error: 'Token Bot Telegram atau Chat ID tujuan belum tersedia. Pastikan bot utama aktif & jalankan /set_monitoring di topic Telegram.',
      });
      return;
    }
    logNetworkAudit({
      actorId: req.user!.id,
      actorName: req.user!.username,
      action: 'TEST_TELEGRAM',
      target: 'bot_monitoring',
      ipAddress: req.ip,
    });
    res.json({ ok: true });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Gagal mengirim pesan tes ke Telegram.' });
  }
});
