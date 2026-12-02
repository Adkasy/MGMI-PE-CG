import { Router } from 'express';
import { z } from 'zod';
import { config } from '../../config.js';
import { asyncHandler } from '../../lib/asyncHandler.js';
import { validate } from '../../lib/validate.js';
import * as service from './service.js';

const daysQuery = z.object({
  sku: z.string().trim().min(1),
  locationCode: z.string().trim().min(1),
  windowDays: z.coerce.number().int().positive().max(36500).default(config.DOI_WINDOW_DAYS),
}).strict();

export const commandRouter = Router();
commandRouter.get('/command/inventory', asyncHandler(async (req, res) => {
  res.json(await service.getInventorySummary());
}));
commandRouter.get('/command/days-of-inventory', asyncHandler(async (req, res) => {
  res.json(await service.getDaysOfInventory(validate(daysQuery, req.query)));
}));
commandRouter.get('/command/distribution-anomalies', asyncHandler(async (req, res) => {
  res.json(await service.getDistributionAnomalies());
}));
