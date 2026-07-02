import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { getConfig } from './config/index.js';
import { getPool } from './db/pool.js';
import { logger } from './lib/logger.js';
import { HttpError } from './lib/errors.js';
import { asyncHandler } from './lib/http.js';
import { authRouter } from './routes/auth.js';
import { encountersRouter } from './routes/encounters.js';
import { icd10Router } from './routes/icd10.js';
import { templatesRouter } from './routes/templates.js';
import { patientsRouter } from './routes/patients.js';
import { adminRouter } from './routes/admin.js';
import { eventsRouter } from './routes/events.js';
import { searchRouter } from './routes/search.js';

export function buildApp(): Express {
  const cfg = getConfig();
  const app = express();

  // Behind nginx; trust the proxy so req.ip / protocol reflect the real client.
  app.set('trust proxy', true);
  app.disable('x-powered-by');

  app.use(helmet());
  app.use(
    cors({
      origin: cfg.server.webOrigins,
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '2mb' }));
  app.use(cookieParser());
  app.use(
    pinoHttp({
      logger,
      autoLogging: { ignore: (req) => req.url === '/api/health' },
    }),
  );

  // Liveness — fast, no dependencies.
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'scribe-api', time: new Date().toISOString() });
  });

  // Readiness — verifies the DB pool can serve a query (for LB/nginx checks).
  app.get(
    '/api/health/ready',
    asyncHandler(async (_req, res) => {
      await getPool().query('SELECT 1');
      res.json({ status: 'ready' });
    }),
  );

  // --- Feature routers (mounted as milestones land) ---
  app.use('/api/auth', authRouter());
  app.use('/api/encounters', encountersRouter());
  app.use('/api/icd10', icd10Router());
  app.use('/api/templates', templatesRouter());
  app.use('/api/patients', patientsRouter());
  app.use('/api/admin', adminRouter());
  app.use('/api/events', eventsRouter());
  app.use('/api/search', searchRouter());

  // 404
  app.use((_req, res) => {
    res.status(404).json({ error: { code: 'not_found', message: 'Route not found' } });
  });

  // Centralized error handler -> stable ApiError shape.
  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) return next(err); // e.g. an SSE stream already started
    if (err instanceof HttpError) {
      res.status(err.status).json({
        error: { code: err.code, message: err.message, details: err.details },
      });
      return;
    }
    logger.error({ err }, 'unhandled error');
    res.status(500).json({ error: { code: 'internal_error', message: 'Internal server error' } });
  });

  return app;
}
