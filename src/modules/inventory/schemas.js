import { z } from 'zod';
import { config } from '../../config.js';

const text = z.string().trim().min(1);
const qty = z.number().int().positive().max(2147483647);
export const orderIdSchema = z.string().uuid();
export const skuSchema = text;
export const idempotencyKeySchema = text.optional();
export const orderSchema = z.object({
  channel: z.enum(['D2C', 'TOKOPEDIA', 'SHOPEE', 'TIKTOK']),
  externalOrderId: text.optional(),
  locationCode: text.default(config.DEFAULT_FULFILLMENT_LOCATION),
  items: z.array(z.object({ sku: text, qty })).min(1).max(20),
  alreadyPaid: z.boolean().optional(),
}).superRefine((order, ctx) => {
  if (new Set(order.items.map((item) => item.sku)).size !== order.items.length) {
    ctx.addIssue({ code: 'custom', path: ['items'], message: 'Duplicate SKU.' });
  }
  if (order.channel !== 'D2C' && !order.externalOrderId) {
    ctx.addIssue({ code: 'custom', path: ['externalOrderId'], message: 'Marketplace orders require externalOrderId.' });
  }
  if (order.channel === 'D2C' && order.alreadyPaid) {
    ctx.addIssue({ code: 'custom', path: ['alreadyPaid'], message: 'D2C payments must use the pay endpoint.' });
  }
});

// Decimal strings preserve PostgreSQL bigint amounts beyond JavaScript's safe integer range.
const amount = z.union([z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER), z.string().regex(/^\d+$/)])
  .transform((value) => BigInt(value).toString())
  .refine((value) => BigInt(value) <= 9223372036854775807n, 'Amount exceeds bigint range.');
export const paymentSchema = z.object({ paymentRef: text, amount });
export const quarantineSchema = z.object({ sku: text, locationCode: text, qty, reason: text });
