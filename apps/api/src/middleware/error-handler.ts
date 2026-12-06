import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import type { StructuredLogger } from '../logger.js';

export class AppError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown
  ) {
    super(message);
    this.name = 'AppError';
  }
}

function formatFriendlyValidationMessage(err: ZodError): string {
  const issues = err.issues;
  if (!issues || issues.length === 0) {
    return 'Please review your input and try again.';
  }
  const messages = issues.slice(0, 3).map((issue) => {
    const rawField = issue.path.length > 0 ? String(issue.path[issue.path.length - 1]) : '';
    const fieldLabel = rawField
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .replace(/_/g, ' ')
      .replace(/^./, (c) => c.toUpperCase());
    if (fieldLabel && !issue.message.toLowerCase().includes(fieldLabel.toLowerCase())) {
      return `${fieldLabel}: ${issue.message}`;
    }
    return issue.message;
  });
  return messages.join(' ');
}

export function createErrorHandler(logger: StructuredLogger) {
  return (err: unknown, req: Request, res: Response, _next: NextFunction): void => {
    const requestId = req.header('x-request-id') ?? res.getHeader('x-request-id');

    if (err instanceof AppError) {
      res.status(err.statusCode).json({
        error: { code: err.code, message: err.message, details: err.details, requestId },
      });
      return;
    }

    if (err instanceof ZodError) {
      res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: formatFriendlyValidationMessage(err),
          details: err.flatten(),
          requestId,
        },
      });
      return;
    }

    if (err instanceof SyntaxError && 'status' in err && err.status === 400) {
      res.status(400).json({
        error: { code: 'INVALID_JSON', message: 'Malformed JSON request body', requestId },
      });
      return;
    }

    logger.error('Unhandled API error', {
      path: req.path,
      method: req.method,
      requestId,
      error: err instanceof Error ? err.message : String(err),
    });

    res.status(500).json({
      error: { code: 'INTERNAL_ERROR', message: 'Internal server error', requestId },
    });
  };
}
