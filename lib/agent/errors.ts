/**
 * Typed error for the agent layer. Thrown by data.ts / http.ts / demo-request.ts and converted
 * to the `{ error: { code, message, details? } }` envelope by http.ts (REST) and mcp-tools.ts (MCP).
 */

import { ERROR_STATUS, type ErrorCode } from './config';
import type { ErrorResponse, ValidationIssue } from './types';

export class AgentError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly details?: ValidationIssue[];
  /** Extra response headers (e.g. Retry-After for 429, Allow for 405). */
  readonly headers?: Record<string, string>;

  constructor(
    code: ErrorCode,
    message: string,
    opts: { details?: ValidationIssue[]; headers?: Record<string, string> } = {},
  ) {
    super(message);
    this.name = 'AgentError';
    this.code = code;
    this.status = ERROR_STATUS[code];
    if (opts.details && opts.details.length > 0) this.details = opts.details;
    if (opts.headers) this.headers = opts.headers;
  }

  toBody(): ErrorResponse {
    return errorBody(this.code, this.message, this.details);
  }
}

export function isAgentError(e: unknown): e is AgentError {
  return e instanceof AgentError;
}

export function errorBody(code: ErrorCode, message: string, details?: ValidationIssue[]): ErrorResponse {
  return details && details.length > 0
    ? { error: { code, message, details } }
    : { error: { code, message } };
}
