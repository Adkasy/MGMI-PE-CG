import { ValidationError } from './errors.js';

export function validate(schema, value) {
  const result = schema.safeParse(value);
  if (!result.success) throw new ValidationError('Invalid request.', { issues: result.error.issues });
  return result.data;
}
