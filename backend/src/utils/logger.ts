import { maskSensitiveText, sanitizeLogMeta } from './masking.js';

type Level = 'debug' | 'info' | 'warn' | 'error';

function write(level: Level, message: string, meta?: unknown) {
  const safeMessage = maskSensitiveText(message);
  const safeMeta = meta !== undefined ? sanitizeLogMeta(meta) : undefined;
  const line = {
    time: new Date().toISOString(),
    level,
    message: safeMessage,
    ...(safeMeta !== undefined ? { meta: safeMeta } : {}),
  };
  const text = JSON.stringify(line);
  if (level === 'error') console.error(text);
  else if (level === 'warn') console.warn(text);
  else console.log(text);
}

export const logger = {
  debug: (message: string, meta?: unknown) => {
    if (process.env.NODE_ENV !== 'production') write('debug', message, meta);
  },
  info: (message: string, meta?: unknown) => write('info', message, meta),
  warn: (message: string, meta?: unknown) => write('warn', message, meta),
  error: (message: string, meta?: unknown) => write('error', message, meta),
};
