import type { LoggerService } from '@nestjs/common';

import type { LogLevel } from '../../env-config.js';
import { getRequestContext } from '../context/request-context.js';

const LEVEL_ORDER: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };

export type LogFields = Record<string, unknown>;

type Write = (line: string) => void;

const defaultWrite: Write = (line) => {
  process.stdout.write(`${line}\n`);
};

/**
 * Writes one JSON object per line to stdout. CloudWatch Logs Insights discovers
 * the fields automatically, so no log shipping agent or vendor SDK is needed.
 * Also implements Nest's LoggerService so framework logs share the same format.
 * Inside a request every line carries `requestId` (and `userId` once authenticated) from the
 * request context, so all lines of one request can be found with a single filter.
 */
export class JsonLogger implements LoggerService {
  constructor(
    private readonly minLevel: LogLevel = 'info',
    private readonly write: Write = defaultWrite,
  ) {}

  debug(message: unknown, ...rest: unknown[]): void {
    this.emit('debug', message, rest);
  }

  verbose(message: unknown, ...rest: unknown[]): void {
    this.emit('debug', message, rest);
  }

  log(message: unknown, ...rest: unknown[]): void {
    this.emit('info', message, rest);
  }

  info(message: string, fields: LogFields = {}): void {
    this.write(this.format('info', message, fields));
  }

  warn(message: unknown, ...rest: unknown[]): void {
    this.emit('warn', message, rest);
  }

  error(message: unknown, ...rest: unknown[]): void {
    this.emit('error', message, rest);
  }

  fatal(message: unknown, ...rest: unknown[]): void {
    this.emit('error', message, rest);
  }

  isEnabled(level: LogLevel): boolean {
    return LEVEL_ORDER[level] >= LEVEL_ORDER[this.minLevel];
  }

  /**
   * Nest calls logger methods as (message, ...optionalParams) where the last
   * string param is the context and, for errors, an earlier string is the stack.
   */
  private emit(level: LogLevel, message: unknown, rest: unknown[]): void {
    if (!this.isEnabled(level)) return;

    const fields: LogFields = {};
    const params = [...rest];
    const last = params.at(-1);
    if (typeof last === 'string') {
      fields.context = last;
      params.pop();
    }
    for (const param of params) {
      if (typeof param === 'string') fields.stack = param;
      else if (isPlainObject(param)) Object.assign(fields, param);
    }

    if (message instanceof Error) {
      fields.error = { name: message.name, message: message.message, stack: message.stack };
      this.write(this.format(level, message.message, fields));
      return;
    }
    const text = typeof message === 'string' ? message : JSON.stringify(message);
    this.write(this.format(level, text, fields));
  }

  private format(level: LogLevel, message: string, fields: LogFields): string {
    const context = getRequestContext();
    return JSON.stringify({
      timestamp: new Date().toISOString(),
      level,
      message,
      requestId: context?.requestId,
      userId: context?.userId,
      ...fields,
    });
  }
}

function isPlainObject(value: unknown): value is LogFields {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
