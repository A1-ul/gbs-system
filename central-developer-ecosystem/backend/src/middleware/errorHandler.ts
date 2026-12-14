import type { Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod';
import { AppError } from '../core/errors/AppError';

export function notFoundHandler(req: Request, res: Response): void {
  res.status(404).json({
    status: 'fail',
    code: 'ENDPOINT_NOT_FOUND',
    message: `Route ${req.method} ${req.originalUrl} does not exist on GBS Central Control Plane.`
  });
}

export function centralErrorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      status: err.statusCode >= 500 ? 'error' : 'fail',
      code: err.code,
      message: err.message,
      ...(err.details ? { details: err.details } : {})
    });
    return;
  }

  if (err instanceof ZodError) {
    res.status(422).json({
      status: 'fail',
      code: 'VALIDATION_FAILED',
      message: 'Request payload failed strict schema validation.',
      details: {
        issues: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message }))
      }
    });
    return;
  }

  // Never expose internal stack traces or secrets
  const statusCode = 500;
  res.status(statusCode).json({
    status: 'error',
    code: 'INTERNAL_CONTROL_PLANE_ERROR',
    message: 'An unexpected internal error occurred. The event has been recorded for review.'
  });
}
