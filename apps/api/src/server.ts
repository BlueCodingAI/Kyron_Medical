import { buildApp } from './app.js';
import { loadConfig } from './config/index.js';
import { closePool, getPool } from './db/pool.js';
import { initEventsBus } from './realtime/events.js';
import { logger } from './lib/logger.js';

async function main(): Promise<void> {
  const cfg = await loadConfig();
  getPool(); // build the connection pool once, at boot
  await initEventsBus().catch((err) => logger.warn({ err }, 'events bus init deferred'));

  const app = buildApp();
  // Bind to loopback only — nginx is the public entry point; the app process is
  // never directly exposed on 80/443 (or its own port) to the internet.
  const server = app.listen(cfg.server.port, '127.0.0.1', () => {
    logger.info(`scribe-api listening on 127.0.0.1:${cfg.server.port} (${cfg.env})`);
  });

  const shutdown = (signal: string) => {
    logger.info(`${signal} received — shutting down`);
    server.close(() => {
      void closePool().finally(() => process.exit(0));
    });
    // Hard exit if connections linger.
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((err) => {
  logger.error(err, 'fatal boot error');
  process.exit(1);
});
