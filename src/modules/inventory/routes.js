import { Router } from 'express';
import { asyncHandler } from '../../lib/asyncHandler.js';
import { validate } from '../../lib/validate.js';
import * as schemas from './schemas.js';
import * as service from './service.js';

export const inventoryRouter = Router();
inventoryRouter.post('/orders', asyncHandler(async (req, res) => {
  const input = validate(schemas.orderSchema, req.body);
  const key = validate(schemas.idempotencyKeySchema, req.get('Idempotency-Key'));
  const result = await service.createOrder(input, key);
  res.status(result.status).json(result.body);
}));
inventoryRouter.get('/orders/:id', asyncHandler(async (req, res) => {
  res.json(await service.getOrder(validate(schemas.orderIdSchema, req.params.id)));
}));
inventoryRouter.post('/orders/:id/pay', asyncHandler(async (req, res) => {
  const result = await service.payOrder(validate(schemas.orderIdSchema, req.params.id), validate(schemas.paymentSchema, req.body));
  res.status(result.status).json(result.body);
}));
for (const action of ['cancel', 'fulfill']) {
  inventoryRouter.post(`/orders/:id/${action}`, asyncHandler(async (req, res) => {
    res.json(await service.changeOrder(validate(schemas.orderIdSchema, req.params.id), action));
  }));
}
inventoryRouter.post('/internal/jobs/expire-reservations', asyncHandler(async (req, res) => {
  res.json(await service.expireReservationJob());
}));
inventoryRouter.get('/inventory/:sku', asyncHandler(async (req, res) => {
  res.json(await service.getInventory(validate(schemas.skuSchema, req.params.sku)));
}));
for (const action of ['quarantine', 'release-quarantine']) {
  inventoryRouter.post(`/inventory/${action}`, asyncHandler(async (req, res) => {
    res.json(await service.quarantineStock(validate(schemas.quarantineSchema, req.body), action === 'release-quarantine'));
  }));
}
