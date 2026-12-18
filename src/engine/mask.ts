/** Masking: the only form in which sensitive values are ever displayed. */

const DOT = '•';

export function maskValue(
  value: string,
  style: 'secret' | 'last4' | 'email' | 'full',
  label: string,
): string {
  const v = value.trim();
  switch (style) {
    case 'full':
      return `[${label} · ${v.length} chars hidden]`;
    case 'last4': {
      const compact = v.replace(/[\s-]/g, '');
      if (compact.length <= 6) return DOT.repeat(compact.length);
      return `${DOT.repeat(4)} ${compact.slice(-4)}`;
    }
    case 'email': {
      const at = v.lastIndexOf('@');
      if (at < 1) return DOT.repeat(Math.min(v.length, 8));
      const local = v.slice(0, at);
      const domain = v.slice(at + 1);
      const dot = domain.lastIndexOf('.');
      const tld = dot > 0 ? domain.slice(dot) : '';
      return `${local[0]}${DOT.repeat(3)}@${domain[0]}${DOT.repeat(3)}${tld}`;
    }
    case 'secret':
    default: {
      if (v.length <= 10) return DOT.repeat(v.length);
      // Reveal a recognisable prefix (e.g. "ghp_", "AKIA") but never more
      // than 15% of the secret, and at most the last 2 characters.
      const prefixLen = Math.min(4, Math.floor(v.length * 0.15));
      const suffixLen = v.length >= 24 ? 2 : 0;
      return `${v.slice(0, prefixLen)}${DOT.repeat(8)}${suffixLen ? v.slice(-suffixLen) : ''}`;
    }
  }
}

/** Truncate an excerpt for display, with ellipses. */
export function excerpt(text: string, start: number, end: number, pad = 70): string {
  const s = Math.max(0, start - pad);
  const e = Math.min(text.length, end + pad);
  let out = text.slice(s, e).replace(/\s+/g, ' ').trim();
  if (s > 0) out = `…${out}`;
  if (e < text.length) out = `${out}…`;
  return out.length > 320 ? `${out.slice(0, 319)}…` : out;
}
