import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../lib/errors';

export function errorHandler(err: any, req: Request, res: Response, _next: NextFunction) {
  if (err instanceof AppError) {
    return res.status(err.status).json({ error: { code: err.code, message: err.message, fields: err.fields } });
  }
  if (err?.type === 'entity.parse.failed') {
    return res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: 'The request body is not valid JSON' } });
  }
  if (err?.code === 'LIMIT_FILE_SIZE') {
    return res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: 'The file is too large' } });
  }
  // Postgres: unique violation / invalid uuid
  if (err?.code === '23505') {
    return res.status(409).json({ error: { code: 'CONFLICT', message: 'This already exists' } });
  }
  if (err?.code === '22P02') {
    return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Not found' } });
  }
  if ((req as any).log) {
    (req as any).log.error({ err }, 'Unhandled error');
  } else {
    console.error({ err, path: req.path, method: req.method }, 'Unhandled error');
  }
  res.status(500).json({ error: { code: 'INTERNAL', message: 'Something went wrong. Please try again.' } });
}
