import 'dotenv/config';
import { z } from 'zod';

const positiveInt = (fallback) => z.coerce.number().int().positive().default(fallback);
const schema = z.object({
  DATABASE_URL: z.string().url().default('postgres://mgmi:mgmi@localhost:5432/mgmi'),
  TEST_DATABASE_URL: z.string().url().optional(),
  API_KEY: z.string().default(''),
  PORT: positiveInt(3000).refine((port) => port <= 65535),
  RESERVE_TTL_MINUTES: positiveInt(15),
  ANOMALY_MIN_DISTANCE_KM: z.coerce.number().positive().default(100),
  ANOMALY_MAX_SPEED_KMH: z.coerce.number().positive().default(900),
  ANOMALY_MAX_DEVICES_24H: positiveInt(3),
  ANOMALY_DEVICE_WINDOW_HOURS: positiveInt(24),
  ANOMALY_MIN_ELAPSED_MINUTES: z.coerce.number().positive().default(1),
  GEO_MAX_RADIUS_KM: z.coerce.number().positive().default(150),
  LEAK_MIN_SAMPLE: positiveInt(5),
  LEAK_RATIO_THRESHOLD: z.coerce.number().min(0).max(1).default(0.2),
  DOI_CRITICAL_DAYS: positiveInt(7),
  DOI_LOW_DAYS: positiveInt(14),
  DOI_WINDOW_DAYS: positiveInt(14).refine((days) => days <= 36500),
  DEFAULT_FULFILLMENT_LOCATION: z.string().min(1).default('CENTRAL_WH'),
});

export const config = schema.parse(process.env);
