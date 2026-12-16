import 'dotenv/config';
import express from 'express';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { createDatabaseBackup, getDb } from './server/db.ts';
import { coreRouter } from './server/routes/coreRoutes.ts';
import { financeRouter } from './server/routes/financeRoutes.ts';
import { restartTelegramBotPolling } from './server/services/telegramBot.ts';
import { rescheduleTripayPolling } from './server/services/tripay.ts';

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT || 3000);

  // Initialize database schema & seed reference COA/Payment Methods
  getDb();

  app.set('trust proxy', 1);
  app.use(express.json({ limit: '15mb' }));

  // Mount API routes
  app.use('/api', coreRouter);
  app.use('/api', financeRouter);

  // Healthcheck
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, timestamp: new Date().toISOString() });
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Joyonet Ledger server listening on http://0.0.0.0:${PORT}`);
    rescheduleTripayPolling();
    restartTelegramBotPolling();

    // Automatic daily backup scheduler (every 24h)
    setInterval(() => {
      try {
        const db = getDb();
        const autoRow = db.prepare(`SELECT value_plain FROM app_settings WHERE key = 'auto_backup_enabled'`).get() as
          | { value_plain: string }
          | undefined;
        if (autoRow?.value_plain !== 'false') {
          createDatabaseBackup('AUTO', null);
        }
      } catch (err) {
        console.error('Auto backup error:', err);
      }
    }, 24 * 60 * 60 * 1000);
  });
}

startServer();
