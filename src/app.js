import express from 'express';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import { errorMiddleware, NotFoundError } from './lib/errors.js';
import { apiKeyMiddleware } from './middleware/apiKey.js';
import { inventoryRouter } from './modules/inventory/routes.js';
import { serialRouter } from './modules/serial/routes.js';
import { posRouter } from './modules/pos-sync/routes.js';
import { commandRouter } from './modules/command/routes.js';

export function createApp({ apiKey = config.API_KEY } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.static(fileURLToPath(new URL('../web/', import.meta.url))));
  app.use(apiKeyMiddleware(apiKey));
  app.use(express.json());
  app.get('/health', (req, res) => res.json({ status: 'ok' }));
  app.use(inventoryRouter);
  app.use(serialRouter);
  app.use(posRouter);
  app.use(commandRouter);
  app.use((req, res, next) => next(new NotFoundError('Route not found.')));
  app.use(errorMiddleware);
  return app;
}
