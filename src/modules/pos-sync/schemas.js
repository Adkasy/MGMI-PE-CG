import { z } from 'zod';
import { normalizeSerial } from '../../lib/serial.js';

const text = z.string().trim().min(1);
const money = z.union([z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER), z.string().regex(/^\d+$/)])
  .transform((v) => BigInt(v).toString())
  .refine((v) => BigInt(v) <= 9223372036854775807n, 'Amount exceeds bigint range.');
export const batchSchema = z.object({ deviceId: text, storeCode: text, transactions: z.array(z.unknown()).min(1).max(200) });
export const transactionSchema = z.object({
  clientTxnId: z.string().uuid(), occurredAt: z.string().datetime({ offset: true }),
  paymentMethod: text.optional(), totalAmount: money,
  items: z.array(z.object({ sku: text, qty: z.number().int().positive().max(2147483647),
    unitPrice: money, serials: z.array(text.transform(normalizeSerial)).optional() })).min(1).max(20),
}).superRefine((txn, ctx) => {
  const serials = txn.items.flatMap((i) => i.serials ?? []);
  if (new Set(txn.items.map((i) => i.sku)).size !== txn.items.length || new Set(serials).size !== serials.length) {
    ctx.addIssue({ code: 'custom', message: 'Duplicate SKU or serial.' });
  }
  if (txn.items.some((i) => (i.serials?.length ?? 0) > i.qty)) ctx.addIssue({ code: 'custom', message: 'Serial count exceeds quantity.' });
  // Zod may still run object refinements when a field refinement failed; do not coerce invalid money.
  const isMoney = (value) => typeof value === 'string' && /^\d+$/.test(value);
  if (!isMoney(txn.totalAmount) || txn.items.some((i) => !isMoney(i.unitPrice) || !Number.isInteger(i.qty))) return;
  if (txn.items.reduce((sum, i) => sum + BigInt(i.unitPrice) * BigInt(i.qty), 0n) !== BigInt(txn.totalAmount)) {
    ctx.addIssue({ code: 'custom', message: 'Total must equal the sum of item amounts.' });
  }
});
