export interface FieldError {
  field: string;
  message: string;
}

export class AppError extends Error {
  status: number;
  code: string;
  errors: FieldError[];

  constructor(status: number, code: string, message: string, errors: FieldError[] = []) {
    super(message);
    this.status = status;
    this.code = code;
    this.errors = errors;
  }
}

export const badRequest = (message: string) => new AppError(400, 'BAD_REQUEST', message);
export const unauthorized = (message = 'Authentication required.') => new AppError(401, 'UNAUTHORIZED', message);
export const sessionExpired = () =>
  new AppError(401, 'SESSION_EXPIRED', 'Session expired. Re-authenticate to continue; your draft is preserved.');
export const forbidden = (message = 'You do not have permission to perform this action.') =>
  new AppError(403, 'FORBIDDEN', message);
export const notFound = (entity = 'Resource') => new AppError(404, 'NOT_FOUND', `${entity} not found.`);
export const conflict = (message: string) => new AppError(409, 'CONFLICT', message);
export const rejected = (message: string, field?: string) =>
  new AppError(422, 'VALIDATION_ERROR', message, field ? [{ field, message }] : []);

export const isDuplicateKeyError = (err: unknown): boolean =>
  typeof err === 'object' && err !== null && (err as { code?: number }).code === 11000;
