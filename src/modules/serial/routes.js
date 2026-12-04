import { Router } from 'express';
import { asyncHandler } from '../../lib/asyncHandler.js';
import { validate } from '../../lib/validate.js';
import * as schemas from './schemas.js';
import * as service from './service.js';

export const serialRouter = Router();
serialRouter.post('/batches', asyncHandler(async (req, res) => {
  res.status(201).json(await service.createBatch(validate(schemas.batchSchema, req.body)));
}));
serialRouter.post('/batches/:id/receive', asyncHandler(async (req, res) => {
  res.json(await service.receiveBatch(validate(schemas.idSchema, req.params.id), validate(schemas.receiveSchema, req.body)));
}));
serialRouter.post('/pallets/:code/ship', asyncHandler(async (req, res) => {
  res.json(await service.shipPallet(validate(schemas.codeSchema, req.params.code), validate(schemas.shipSchema, req.body)));
}));
serialRouter.post('/units/:serial/transition', asyncHandler(async (req, res) => {
  res.json(await service.transitionUnit(validate(schemas.serialSchema, req.params.serial), validate(schemas.transitionSchema, req.body)));
}));
serialRouter.post('/serials/check', asyncHandler(async (req, res) => {
  res.json(await service.checkSerial(validate(schemas.verifySchema, req.body)));
}));
serialRouter.post('/serials/claim', asyncHandler(async (req, res) => {
  res.json(await service.claimSerial(validate(schemas.verifySchema, req.body)));
}));
serialRouter.post('/serials/verify', asyncHandler(async (req, res) => {
  res.json(await service.verifySerial(validate(schemas.verifySchema, req.body)));
}));
serialRouter.get('/serials/:serial/trace', asyncHandler(async (req, res) => {
  res.json(await service.traceSerial(validate(schemas.serialSchema, req.params.serial)));
}));
serialRouter.post('/investigations/test-buy', asyncHandler(async (req, res) => {
  res.json(await service.testBuy(validate(schemas.testBuySchema, req.body)));
}));
