import express from 'express';
import { documentsRouter, signRouter } from './routes/documents';
import { logoRouter } from './routes/logo';
import { healthRouter } from './routes/health';
import { authRouter } from './routes/auth';
import { staffRouter } from './routes/staff';
import { devicesRouter } from './routes/devices';
import { kioskRouter } from './routes/kiosk';
import { punchIssuesRouter } from './routes/punchIssues';
import { requestsRouter } from './routes/requests';
import { meRouter } from './routes/me';
import { shiftsRouter } from './routes/shifts';
import { timesheetRouter } from './routes/timesheet';
import { paySettingsRouter } from './routes/paySettings';
import { payrollRouter } from './routes/payroll';
import { ownersRouter } from './routes/owners';
import { locksRouter } from './routes/locks';
import { hiringRouter } from './routes/hiring';
import { personalRouter } from './routes/personal';
import { errorHandler, notFound } from './errors';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  // req.ip is the forwarded address only if the connection comes from this machine (Caddy).
  app.set('trust proxy', 'loopback');
  app.use('/api', logoRouter); // has its own, larger body limit
  app.use('/api', signRouter); // the same
  app.use(express.json({ limit: '100kb' }));

  const api = express.Router();
  api.use(healthRouter);
  api.use(authRouter);
  api.use(staffRouter);
  api.use(devicesRouter);
  api.use(kioskRouter);
  api.use(punchIssuesRouter);
  api.use(requestsRouter);
  api.use(meRouter);
  api.use(shiftsRouter);
  api.use(timesheetRouter);
  api.use(paySettingsRouter);
  api.use(payrollRouter);
  api.use(documentsRouter);
  api.use(ownersRouter);
  api.use(locksRouter);
  api.use(hiringRouter);
  api.use(personalRouter);
  app.use('/api', api);

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
