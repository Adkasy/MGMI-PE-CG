import { Router } from 'express';
import { asyncHandler } from '../../lib/asyncHandler.js';
import { validate } from '../../lib/validate.js';
import { batchSchema } from './schemas.js';
import { syncBatch } from './service.js';

export const posRouter = Router();
posRouter.post('/pos/sync', asyncHandler(async (req, res) => {
  res.json(await syncBatch(validate(batchSchema, req.body)));
}));
