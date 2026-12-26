import 'dotenv/config';
import express from 'express';
import path from 'path';
import { getDb } from './server/db.ts';
import { coreRouter } from './server/routes/coreRoutes.ts';
import { financeRouter } from './server/routes/financeRoutes.ts';
import { networkRouter } from './server/routes/networkRoutes.ts';
import { rescheduleAutomationSchedulers } from './server/services/automationAndSettingsBackup.ts';
import { startNetworkMonitorScheduler } from './server/services/networkMonitor.ts';
import { restartTelegramBotPolling } from './server/services/telegramBot.ts';
import { rescheduleTripayPolling } from './server/services/tripay.ts';
import { startVendorReminderScheduler } from './server/services/vendorReminders.ts';

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT || 3000);

  // Initialize database schema & seed reference COA/Payment Methods
  getDb();

  app.set('trust proxy', 1);
  try {
    const mod = await import('compression');
    const compressionMiddleware = mod.default || (mod as any);
    if (typeof compressionMiddleware === 'function') {
      app.use(compressionMiddleware({ threshold: 1024 }));
    }
  } catch {
    // Fallback gracefully if compression package is not yet installed on target host
  }
  app.use(express.json({ limit: '15mb' }));

  // Mount API routes
  app.use('/api', coreRouter);
  app.use('/api', financeRouter);
  app.use('/api', networkRouter);

  // Healthcheck
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, timestamp: new Date().toISOString() });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(
      '/assets',
      express.static(path.join(distDir, 'assets'), {
        maxAge: '365d',
        immutable: true,
      }),
    );
    app.use('/assets', (_req, res) => {
      res.status(404).send('Asset not found');
    });
    app.use(
      express.static(distDir, {
        maxAge: '1h',
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('index.html')) {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      }),
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Joyonet Ledger server listening on http://0.0.0.0:${PORT}`);
    rescheduleTripayPolling();
    restartTelegramBotPolling();
    rescheduleAutomationSchedulers();
    startNetworkMonitorScheduler();
    startVendorReminderScheduler();
  });
}

startServer();
