/** Checksum validators that eliminate most false positives for numeric PII. */

export function digitsOnly(s: string): string {
  return s.replace(/\D/g, '');
}

/** Luhn (mod 10) check used by payment cards. */
export function luhnValid(num: string): boolean {
  const d = digitsOnly(num);
  if (d.length < 12) return false;
  let sum = 0;
  let double = false;
  for (let i = d.length - 1; i >= 0; i--) {
    let n = d.charCodeAt(i) - 48;
    if (double) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    double = !double;
  }
  return sum % 10 === 0;
}

export function isPaymentCard(raw: string): boolean {
  const d = digitsOnly(raw);
  if (d.length < 13 || d.length > 19) return false;
  if (/^(\d)\1+$/.test(d)) return false;
  // Visa, Mastercard (51-55, 2221-2720), Amex, Discover, JCB, Diners, UnionPay, Maestro, RuPay
  const knownPrefix = /^(?:4|5[1-5]|2(?:2[2-9]|[3-6]\d|7[01]|720)|3[47]|6(?:011|5|4[4-9]|22)|35|3(?:0[0-5]|[689])|62|5[06-9]|60|65|81|82|508)/;
  return knownPrefix.test(d) && luhnValid(d);
}

// Verhoeff tables (used by India's Aadhaar numbers).
const VD = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 2, 3, 4, 0, 6, 7, 8, 9, 5],
  [2, 3, 4, 0, 1, 7, 8, 9, 5, 6], [3, 4, 0, 1, 2, 8, 9, 5, 6, 7],
  [4, 0, 1, 2, 3, 9, 5, 6, 7, 8], [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
  [6, 5, 9, 8, 7, 1, 0, 4, 3, 2], [7, 6, 5, 9, 8, 2, 1, 0, 4, 3],
  [8, 7, 6, 5, 9, 3, 2, 1, 0, 4], [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
];
const VP = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 5, 7, 6, 2, 8, 3, 0, 9, 4],
  [5, 8, 0, 3, 7, 9, 6, 1, 4, 2], [8, 9, 1, 6, 0, 4, 3, 5, 2, 7],
  [9, 4, 5, 3, 1, 2, 6, 8, 7, 0], [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
  [2, 7, 9, 3, 8, 0, 6, 4, 1, 5], [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
];

export function verhoeffValid(num: string): boolean {
  const d = digitsOnly(num);
  let c = 0;
  const len = d.length;
  for (let i = 0; i < len; i++) {
    const digit = d.charCodeAt(len - 1 - i) - 48;
    c = VD[c]![VP[i % 8]![digit]!]!;
  }
  return c === 0;
}

export function isAadhaar(raw: string): boolean {
  const d = digitsOnly(raw);
  return d.length === 12 && /^[2-9]/.test(d) && !/^(\d)\1+$/.test(d) && verhoeffValid(d);
}

/** ISO 13616 IBAN mod-97 check. */
export function isIban(raw: string): boolean {
  const s = raw.replace(/\s/g, '').toUpperCase();
  if (s.length < 15 || s.length > 34 || !/^[A-Z]{2}\d{2}[A-Z0-9]+$/.test(s)) return false;
  const rearranged = s.slice(4) + s.slice(0, 4);
  let rem = 0;
  for (const ch of rearranged) {
    const code = ch.charCodeAt(0);
    const val = code >= 65 ? String(code - 55) : ch;
    for (const v of val) rem = (rem * 10 + (v.charCodeAt(0) - 48)) % 97;
  }
  return rem === 1;
}

export function isPhoneNumber(raw: string): boolean {
  const d = digitsOnly(raw);
  if (d.length < 10 || d.length > 15) return false;
  if (/^(\d)\1+$/.test(d)) return false;
  // Exclude things that look like dates or version numbers: require a + or a separator pattern typical of phones.
  return /^\+/.test(raw.trim()) || /[\s().-]/.test(raw);
}

const PLACEHOLDER_VALUES =
  /^(?:x+|\*+|•+|\.+|-+|_+|0+|1234\d*|password\d*|passw0rd|secret|token|changeme|example\w*|sample\w*|dummy\w*|test\w*|placeholder|redacted|hidden|null|none|undefined|true|false|your[_-]?\w+|my[_-]?\w+|<[^>]*>|\{[^}]*\}|\[[^\]]*\]|\$\{?\w+\}?|%\w+%|env\(.*|process\.env.*|os\.environ.*|getenv.*|settings\.\w+|config\.\w+|\w+\.(?:get|getenv)\(.*)$/i;

/** Rejects obvious placeholders like `password=your_password` or `api_key=${API_KEY}`. */
export function isLikelyRealSecretValue(value: string): boolean {
  const v = value.replace(/^["'`]|["'`]$/g, '');
  if (v.length < 8) return false;
  if (PLACEHOLDER_VALUES.test(v)) return false;
  if (/^(\w)\1+$/.test(v)) return false;
  // A real credential nearly always mixes character classes.
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(v)).length;
  return classes >= 2;
}
