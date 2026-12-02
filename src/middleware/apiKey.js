import { AppError } from '../lib/errors.js';

export function apiKeyMiddleware(apiKey) {
  return (req, res, next) => {
    const publicRoute = (req.method === 'GET' && req.path === '/health') ||
      (req.method === 'POST' && req.path === '/serials/verify');
    if (!apiKey || publicRoute || req.get('x-api-key') === apiKey) return next();
    next(new AppError(401, 'UNAUTHORIZED', 'A valid x-api-key header is required.'));
  };
}
