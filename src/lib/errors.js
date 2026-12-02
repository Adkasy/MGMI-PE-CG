export class AppError extends Error {
  constructor(status, code, message, details = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export class ValidationError extends AppError {
  constructor(message = 'Invalid request.', details = {}) {
    super(400, 'VALIDATION_ERROR', message, details);
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'Resource not found.', details = {}) {
    super(404, 'NOT_FOUND', message, details);
  }
}

export class ConflictError extends AppError {
  constructor(code = 'CONFLICT', message = 'The operation conflicts with the current state.', details = {}) {
    super(409, code, message, details);
  }
}

export function errorMiddleware(error, req, res, next) {
  if (res.headersSent) return next(error);
  let handled = error;
  if (error.type === 'entity.parse.failed') handled = new ValidationError('Invalid JSON body.');
  if (error.type === 'entity.too.large') handled = new ValidationError('Request body is too large.');
  if (error.code === '23505') handled = new ConflictError();
  if (!(handled instanceof AppError)) {
    console.error(error);
    handled = new AppError(500, 'INTERNAL_ERROR', 'An unexpected error occurred.');
  }
  res.status(handled.status).json({
    error: { code: handled.code, message: handled.message, details: handled.details },
  });
}
