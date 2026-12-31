import 'dotenv/config';
import type { Server } from 'http';
import express from 'express';
import path from 'path';
import { getDb } from './server/db.ts';
import { coreRouter } from './server/routes/coreRoutes.ts';
import { financeRouter } from './server/routes/financeRoutes.ts';
import { networkRouter } from './server/routes/networkRoutes.ts';
import { rescheduleAutomationSchedulers } from './server/services/automationAndSettingsBackup.ts';
import { startNetworkMonitorScheduler, stopNetworkMonitorScheduler } from './server/services/networkMonitor.ts';
import { restartTelegramBotPolling, stopTelegramBotPolling } from './server/services/telegramBot.ts';
import { rescheduleTripayPolling } from './server/services/tripay.ts';
import { startVendorReminderScheduler } from './server/services/vendorReminders.ts';

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled Promise Rejection:', reason instanceof Error ? reason.message : reason);
});

let httpServer: Server | null = null;
let shuttingDown = false;

function gracefulShutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`Received ${signal}, shutting down Joyonet Ledger gracefully...`);
  try {
    stopTelegramBotPolling();
  } catch {}
  try {
    stopNetworkMonitorScheduler();
  } catch {}
  if (httpServer) {
    httpServer.close(() => {
      try {
        getDb().close();
      } catch {}
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 5000).unref();
  } else {
    try {
      getDb().close();
    } catch {}
    process.exit(0);
  }
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));
process.on('uncaughtException', (err) => {
  console.error('Uncaught Exception:', err?.message || err);
  // Exit cleanly so PM2 restarts fresh instead of leaving inconsistent state
  gracefulShutdown('uncaughtException');
});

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

  httpServer = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Joyonet Ledger server listening on http://0.0.0.0:${PORT}`);
    rescheduleTripayPolling();
    restartTelegramBotPolling();
    rescheduleAutomationSchedulers();
    startNetworkMonitorScheduler();
    startVendorReminderScheduler();
  });
}

startServer();
