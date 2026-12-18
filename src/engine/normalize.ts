/**
 * Text normalization that defeats the cheap obfuscation tricks attackers use
 * to slip instructions past keyword filters, while recording that the tricks
 * were used (obfuscation is itself a signal of malicious intent).
 */

export interface NormalizationSignals {
  zeroWidth: number;
  bidiControls: number;
  homoglyphs: number;
  spacedLetters: number;
}

export interface NormalizedText {
  text: string;
  signals: NormalizationSignals;
}

// Zero-width and invisible formatting characters, plus soft hyphen.
const ZERO_WIDTH = /[\u200B-\u200D\u2060-\u2064\uFEFF\u00AD\u180E]/g;
// Bidirectional override / isolate controls ("Trojan Source" style tricks).
const BIDI = /[\u202A-\u202E\u2066-\u2069\u200E\u200F]/g;
// Unicode "tag" characters (U+E0000 block) can smuggle invisible ASCII.
const TAG_CHARS = /[\u{E0000}-\u{E007F}]/gu;

/** Common Cyrillic/Greek lookalikes mapped to their Latin twins. */
const HOMOGLYPHS: Record<string, string> = {
  'а': 'a', 'е': 'e', 'о': 'o', 'р': 'p', 'с': 'c', 'у': 'y', 'х': 'x',
  'і': 'i', 'ј': 'j', 'ѕ': 's', 'ԁ': 'd', 'ɡ': 'g', 'һ': 'h', 'ӏ': 'l',
  'А': 'A', 'В': 'B', 'Е': 'E', 'К': 'K', 'М': 'M', 'Н': 'H', 'О': 'O',
  'Р': 'P', 'С': 'C', 'Т': 'T', 'Х': 'X', 'І': 'I', 'Ј': 'J', 'Ѕ': 'S',
  'α': 'a', 'ο': 'o', 'ε': 'e', 'ι': 'i', 'κ': 'k', 'ν': 'v', 'ρ': 'p',
  'τ': 't', 'υ': 'u', 'Α': 'A', 'Β': 'B', 'Ε': 'E', 'Ι': 'I', 'Κ': 'K',
  'Μ': 'M', 'Ν': 'N', 'Ο': 'O', 'Ρ': 'P', 'Τ': 'T', 'Χ': 'X', 'Ζ': 'Z',
};
const HOMOGLYPH_RE = new RegExp(`[${Object.keys(HOMOGLYPHS).join('')}]`, 'g');
const LATIN_RE = /[A-Za-z]/;

/** "i g n o r e" / "i.g.n.o.r.e" → "ignore" (6+ single letters). */
const SPACED_LETTERS = /\b(?:[A-Za-z][ .\-_*]){5,40}[A-Za-z]\b/g;

export function normalizeText(input: string): NormalizedText {
  const signals: NormalizationSignals = {
    zeroWidth: 0,
    bidiControls: 0,
    homoglyphs: 0,
    spacedLetters: 0,
  };

  let text = input.normalize('NFKC');

  text = text.replace(ZERO_WIDTH, () => {
    signals.zeroWidth++;
    return '';
  });
  text = text.replace(TAG_CHARS, () => {
    signals.zeroWidth++;
    return '';
  });
  text = text.replace(BIDI, () => {
    signals.bidiControls++;
    return '';
  });

  // Only map lookalikes when the text is Latin-script; genuine Russian or
  // Greek text should not be "corrected" (or counted as suspicious).
  if (LATIN_RE.test(text)) {
    text = text.replace(/\S+/g, (word) => {
      if (!LATIN_RE.test(word)) return word;
      return word.replace(HOMOGLYPH_RE, (ch) => {
        signals.homoglyphs++;
        return HOMOGLYPHS[ch] ?? ch;
      });
    });
  }

  text = text.replace(SPACED_LETTERS, (m) => {
    signals.spacedLetters++;
    return m.replace(/[ .\-_*]/g, '');
  });

  text = text.replace(/[ \t\f\v\r]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  return { text, signals };
}

export function obfuscationScore(s: NormalizationSignals): number {
  let score = 0;
  if (s.zeroWidth >= 3) score += 0.5;
  else if (s.zeroWidth > 0) score += 0.2;
  if (s.bidiControls > 0) score += 0.4;
  if (s.homoglyphs > 0) score += 0.4;
  if (s.spacedLetters > 0) score += 0.3;
  return Math.min(1, score);
}

/** Split long text into rule-friendly chunks (sentence-aware, bounded). */
export function chunkText(text: string, maxLen = 600, overlap = 120): string[] {
  if (text.length <= maxLen) return [text];
  const chunks: string[] = [];
  let pos = 0;
  while (pos < text.length) {
    let end = Math.min(text.length, pos + maxLen);
    if (end < text.length) {
      // Prefer to break at a sentence boundary in the last third.
      const window = text.slice(pos + Math.floor(maxLen * 0.66), end);
      const m = /[.!?\n][^.!?\n]*$/.exec(window);
      if (m) end = pos + Math.floor(maxLen * 0.66) + m.index + 1;
    }
    chunks.push(text.slice(pos, end));
    if (end >= text.length) break;
    pos = Math.max(end - overlap, pos + 1);
  }
  return chunks;
}

/** Shannon entropy in bits per character. */
export function shannonEntropy(s: string): number {
  if (!s) return 0;
  const freq = new Map<string, number>();
  for (const ch of s) freq.set(ch, (freq.get(ch) ?? 0) + 1);
  let h = 0;
  for (const n of freq.values()) {
    const p = n / s.length;
    h -= p * Math.log2(p);
  }
  return h;
}
