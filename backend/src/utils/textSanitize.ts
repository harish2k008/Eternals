export interface SanitizeStats {
  nullBytesRemoved: number;
  loneSurrogatesRemoved: number;
  controlCharsRemoved: number;
  totalRemoved: number;
}

export interface SanitizeResult {
  text: string;
  stats: SanitizeStats;
}

/**
 * Clean a string so it is strictly valid UTF-8 for PostgreSQL TEXT and JSONB columns.
 *
 * - Removes U+0000 (NUL) bytes, which PostgreSQL rejects with SQLSTATE 22021 / 22P05.
 * - Removes unpaired UTF-16 surrogates while preserving valid surrogate pairs (emoji, supplemental scripts).
 * - Removes non-printable C0 control chars except tab (\t), LF (\n) and CR (\r).
 * - Preserves all legitimate Unicode text, currency symbols (₹, €, £), accents and punctuation.
 */
export function sanitizePgText(input: string): SanitizeResult {
  let nullBytesRemoved = 0;
  let loneSurrogatesRemoved = 0;
  let controlCharsRemoved = 0;

  let hasInvalid = false;
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (code === 0) {
      hasInvalid = true;
      break;
    }
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < input.length ? input.charCodeAt(i + 1) : 0;
      if (next >= 0xdc00 && next <= 0xdfff) {
        i += 1;
      } else {
        hasInvalid = true;
        break;
      }
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      hasInvalid = true;
      break;
    } else if (code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d) {
      hasInvalid = true;
      break;
    }
  }

  if (!hasInvalid) {
    return {
      text: input,
      stats: {
        nullBytesRemoved: 0,
        loneSurrogatesRemoved: 0,
        controlCharsRemoved: 0,
        totalRemoved: 0,
      },
    };
  }

  const out: string[] = [];
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (code === 0) {
      nullBytesRemoved += 1;
      continue;
    }
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < input.length ? input.charCodeAt(i + 1) : 0;
      if (next >= 0xdc00 && next <= 0xdfff) {
        out.push(input[i], input[i + 1]);
        i += 1;
      } else {
        loneSurrogatesRemoved += 1;
      }
      continue;
    }
    if (code >= 0xdc00 && code <= 0xdfff) {
      loneSurrogatesRemoved += 1;
      continue;
    }
    if (code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d) {
      controlCharsRemoved += 1;
      continue;
    }
    out.push(input[i]);
  }

  return {
    text: out.join(''),
    stats: {
      nullBytesRemoved,
      loneSurrogatesRemoved,
      controlCharsRemoved,
      totalRemoved: nullBytesRemoved + loneSurrogatesRemoved + controlCharsRemoved,
    },
  };
}

export function cleanDbString(value: string): string {
  return sanitizePgText(value).text;
}

export function cleanDbText(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const cleaned = sanitizePgText(value).text;
  return cleaned;
}

export function cleanDbJson<T>(value: T, seen = new WeakSet<object>()): T {
  if (typeof value === 'string') {
    return sanitizePgText(value).text as unknown as T;
  }
  if (value === null || value === undefined || typeof value !== 'object') {
    return value;
  }
  if (value instanceof Date) {
    return value;
  }
  if (seen.has(value as object)) {
    return undefined as unknown as T;
  }
  seen.add(value as object);
  try {
    if (Array.isArray(value)) {
      return value.map((item) => cleanDbJson(item, seen)) as unknown as T;
    }
    const result: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (val === undefined) continue;
      result[sanitizePgText(key).text] = cleanDbJson(val, seen);
    }
    return result as T;
  } finally {
    seen.delete(value as object);
  }
}

export function mergeSanitizeStats(a: SanitizeStats, b: SanitizeStats): SanitizeStats {
  return {
    nullBytesRemoved: a.nullBytesRemoved + b.nullBytesRemoved,
    loneSurrogatesRemoved: a.loneSurrogatesRemoved + b.loneSurrogatesRemoved,
    controlCharsRemoved: a.controlCharsRemoved + b.controlCharsRemoved,
    totalRemoved: a.totalRemoved + b.totalRemoved,
  };
}

export function emptySanitizeStats(): SanitizeStats {
  return {
    nullBytesRemoved: 0,
    loneSurrogatesRemoved: 0,
    controlCharsRemoved: 0,
    totalRemoved: 0,
  };
}
