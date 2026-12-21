import express from 'express';
import { healthRouter } from './routes/health';
import { authRouter } from './routes/auth';
import { staffRouter } from './routes/staff';
import { errorHandler, notFound } from './errors';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '100kb' }));

  const api = express.Router();
  api.use(healthRouter);
  api.use(authRouter);
  api.use(staffRouter);
  app.use('/api', api);

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
