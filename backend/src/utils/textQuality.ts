export interface TextQualityStats {
  length: number;
  wordCount: number;
  realWordCount: number;
  alphaNumRatio: number;
  symbolRatio: number;
  shortTokenRatio: number;
  unclearCount: number;
  hasRepeatedNoise: boolean;
}

export interface TextQualityReport {
  isReadable: boolean;
  isGarbage: boolean;
  hasUnclearMarkers: boolean;
  reason: string | null;
  stats: TextQualityStats;
}

const UNCLEAR_MARKER_REGEX = /\[(?:unclear|unreadable)\]/gi;
// Real alphabetic word: 3+ ASCII/Unicode letters (or 2+ common words like "To", "Of", "On", "In", "By")
const COMMON_SHORT_WORDS = new Set([
  'to', 'of', 'in', 'on', 'at', 'by', 'is', 'am', 'be', 'as', 'or', 'an', 'no', 'we', 'my', 'he', 'me', 'us', 'it', 'if', 'do', 'so', 'up', 'go', 'od', 'hi', 'mr', 'ms', 'dr',
]);

/**
 * Deterministically inspect extracted OCR or transcription text to catch
 * empty output, Tesseract handwriting symbol noise (e.g. "S 7 : g 7 V &/ § i § & b"),
 * and repeated gibberish characters before persisting as verified text.
 */
export function assessRecognizedTextQuality(raw: string | null | undefined): TextQualityReport {
  const text = (raw ?? '').trim();
  const unclearMatches = text.match(UNCLEAR_MARKER_REGEX);
  const unclearCount = unclearMatches ? unclearMatches.length : 0;

  if (text.length === 0) {
    return {
      isReadable: false,
      isGarbage: true,
      hasUnclearMarkers: false,
      reason: 'No readable text could be recognized from the image.',
      stats: {
        length: 0,
        wordCount: 0,
        realWordCount: 0,
        alphaNumRatio: 0,
        symbolRatio: 0,
        shortTokenRatio: 0,
        unclearCount: 0,
        hasRepeatedNoise: false,
      },
    };
  }

  // Strip explicit [Unclear]/[unreadable] markers when evaluating noise ratios.
  const withoutMarkers = text.replace(UNCLEAR_MARKER_REGEX, ' ').trim();
  const nonWs = withoutMarkers.replace(/\s+/g, '');
  if (nonWs.length === 0) {
    return {
      isReadable: false,
      isGarbage: true,
      hasUnclearMarkers: unclearCount > 0,
      reason: 'All recognized text was marked [Unclear] and could not be read reliably.',
      stats: {
        length: text.length,
        wordCount: 0,
        realWordCount: 0,
        alphaNumRatio: 0,
        symbolRatio: 0,
        shortTokenRatio: 0,
        unclearCount,
        hasRepeatedNoise: false,
      },
    };
  }

  const alphaNumMatches = nonWs.match(/[A-Za-z0-9]/g) ?? [];
  const symbolMatches = nonWs.match(/[^A-Za-z0-9.,:;!?'"()\-]/g) ?? [];
  const alphaNumRatio = alphaNumMatches.length / nonWs.length;
  const symbolRatio = symbolMatches.length / nonWs.length;

  const tokens = withoutMarkers.split(/\s+/).filter(Boolean);
  const wordCount = tokens.length;

  let shortTokens = 0;
  let realWordCount = 0;
  for (const token of tokens) {
    const stripped = token.replace(/^[.,:;!?'"()\-/&|\\]+|[.,:;!?'"()\-/&|\\]+$/g, '');
    if (stripped.length <= 2 && !/^\d{1,2}$/.test(stripped) && !COMMON_SHORT_WORDS.has(stripped.toLowerCase())) {
      shortTokens += 1;
    }
    if (/^[A-Za-z]{3,}$/.test(stripped) && /[aeiouyAEIOUY]/.test(stripped)) {
      realWordCount += 1;
    } else if (COMMON_SHORT_WORDS.has(stripped.toLowerCase()) || /^\d{3,}$/.test(stripped)) {
      realWordCount += 1;
    }
  }
  const shortTokenRatio = wordCount > 0 ? shortTokens / wordCount : 0;

  // Detect runs of repeated garbage symbols (e.g. "////", "§§§", "&&&", "~~~~")
  const hasRepeatedNoise = /([^A-Za-z0-9\s])\1{3,}|(?:[§&|/\\~^`]{2,}\s*){3,}/.test(withoutMarkers);

  // Garbage detection rules tuned for handwritten OCR failure modes:
  const excessiveSymbols = symbolRatio >= 0.18 && nonWs.length >= 12;
  const mostlyShortNoise = wordCount >= 6 && shortTokenRatio >= 0.6;
  const almostNoRealWords = wordCount >= 5 && realWordCount / wordCount < 0.35;
  const lowAlphaNum = alphaNumRatio < 0.58 && nonWs.length >= 12;

  const isGarbage =
    excessiveSymbols ||
    mostlyShortNoise ||
    almostNoRealWords ||
    lowAlphaNum ||
    (hasRepeatedNoise && realWordCount < 5);

  let reason: string | null = null;
  if (excessiveSymbols) {
    reason = `Recognized text contains excessive symbol noise (${Math.round(symbolRatio * 100)}% non-text symbols).`;
  } else if (mostlyShortNoise || almostNoRealWords) {
    reason = 'Recognized text consists mostly of disconnected characters or meaningless fragments.';
  } else if (lowAlphaNum) {
    reason = 'Recognized text contains insufficient readable words or numbers.';
  } else if (hasRepeatedNoise && realWordCount < 5) {
    reason = 'Recognized text contains repeated noise characters.';
  }

  return {
    isReadable: !isGarbage,
    isGarbage,
    hasUnclearMarkers: unclearCount > 0,
    reason,
    stats: {
      length: text.length,
      wordCount,
      realWordCount,
      alphaNumRatio: Math.round(alphaNumRatio * 1000) / 1000,
      symbolRatio: Math.round(symbolRatio * 1000) / 1000,
      shortTokenRatio: Math.round(shortTokenRatio * 1000) / 1000,
      unclearCount,
      hasRepeatedNoise,
    },
  };
}
