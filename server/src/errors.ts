export class ApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export class UpstreamError extends ApiError {
  constructor(message: string, status = 502) {
    super(status, message);
    this.name = 'UpstreamError';
  }
}

export function errorMessage(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  return '未知错误';
}
