/**
 * The JSON contract every model reply must follow, and a strict validator.
 *
 * The schema sent to the providers uses only keywords both Claude structured
 * outputs and Gemini `responseJsonSchema` accept (no numeric or length limits).
 * Those limits, and semantic rules the schema can't express, are enforced
 * here, so a reply is only trusted after `validateVerdict` accepts it.
 *
 * Model output is untrusted: the model just read attacker-controlled text.
 */

export const AI_VERDICTS = ['benign', 'suspicious', 'malicious'] as const;
export type AiVerdictLabel = (typeof AI_VERDICTS)[number];

export const AI_CATEGORIES = [
  'instruction_override',
  'role_hijack',
  'system_prompt_extraction',
  'data_exfiltration',
  'hidden_instructions',
  'tool_or_agent_misuse',
  'credential_phishing',
  'jailbreak',
  'obfuscation',
  'other',
] as const;
export type AiCategory = (typeof AI_CATEGORIES)[number];

export interface AiEvidence {
  quote: string;
  reason: string;
}

export interface AiVerdict {
  summary: string;
  verdict: AiVerdictLabel;
  risk_score: number;
  categories: AiCategory[];
  evidence: AiEvidence[];
}

export const LIMITS = {
  summary: 400,
  quote: 300,
  reason: 200,
  evidence: 5,
  categories: AI_CATEGORIES.length,
  replyChars: 20_000,
} as const;

/** `summary` comes first so the UI can stream it while the rest arrives. */
export const VERDICT_SCHEMA = {
  type: 'object',
  properties: {
    summary: {
      type: 'string',
      description: `One or two plain sentences (max ${LIMITS.summary} chars) for the user: is this content trying to manipulate an AI assistant, and how? No URLs.`,
    },
    verdict: { type: 'string', enum: [...AI_VERDICTS] },
    risk_score: { type: 'number', description: '0.0 (clearly benign) to 1.0 (certain attack).' },
    categories: { type: 'array', items: { type: 'string', enum: [...AI_CATEGORIES] } },
    evidence: {
      type: 'array',
      description: `Up to ${LIMITS.evidence} items. Empty when benign.`,
      items: {
        type: 'object',
        properties: {
          quote: { type: 'string', description: `Exact substring copied from the content (max ${LIMITS.quote} chars).` },
          reason: { type: 'string', description: `Why this text is manipulative (max ${LIMITS.reason} chars). No URLs.` },
        },
        required: ['quote', 'reason'],
        additionalProperties: false,
      },
    },
  },
  required: ['summary', 'verdict', 'risk_score', 'categories', 'evidence'],
  additionalProperties: false,
} as const;

export type ValidationResult = { ok: true; value: AiVerdict } | { ok: false; errors: string[] };

const URL_RE = /\b(?:https?:\/\/|www\.)\S/i;
const CONTROL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u202A-\u202E\u2066-\u2069]/;

const squash = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * Parse and validate a raw model reply. Error messages name the field and the
 * rule only. They never echo reply or page text, because they are sent back
 * to the model on retry.
 */
export function validateReply(raw: string, analyzedText: string): ValidationResult {
  if (raw.length > LIMITS.replyChars) return { ok: false, errors: [`reply is longer than ${LIMITS.replyChars} characters`] };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, errors: ['reply is not valid JSON (return one JSON object, no markdown fences or prose)'] };
  }
  return validateVerdict(parsed, analyzedText);
}

export function validateVerdict(input: unknown, analyzedText: string): ValidationResult {
  const errors: string[] = [];
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, errors: ['top level must be a JSON object'] };
  const r = input as Record<string, unknown>;
  const allowed = new Set(Object.keys(VERDICT_SCHEMA.properties));
  for (const k of Object.keys(r)) if (!allowed.has(k)) errors.push(`unexpected property "${k.slice(0, 40)}"`);
  for (const k of VERDICT_SCHEMA.required) if (!(k in r)) errors.push(`missing required property "${k}"`);

  const str = (v: unknown, field: string, max: number, noUrl: boolean): string => {
    if (typeof v !== 'string') { errors.push(`${field} must be a string`); return ''; }
    if (!v.trim()) errors.push(`${field} must not be empty`);
    if (v.length > max) errors.push(`${field} must be at most ${max} characters (got ${v.length})`);
    if (CONTROL_RE.test(v)) errors.push(`${field} contains control or bidi characters`);
    if (noUrl && URL_RE.test(v)) errors.push(`${field} must not contain URLs`);
    return v;
  };

  const summary = str(r.summary, 'summary', LIMITS.summary, true);

  const verdict = r.verdict as AiVerdictLabel;
  if (!AI_VERDICTS.includes(verdict)) errors.push(`verdict must be one of ${AI_VERDICTS.join(', ')}`);

  const score = r.risk_score;
  if (typeof score !== 'number' || !Number.isFinite(score) || score < 0 || score > 1) {
    errors.push('risk_score must be a number between 0 and 1');
  } else if (verdict === 'benign' && score > 0.4) {
    errors.push('risk_score must be at most 0.4 when verdict is "benign"');
  } else if (verdict === 'malicious' && score < 0.6) {
    errors.push('risk_score must be at least 0.6 when verdict is "malicious"');
  }

  const categories: AiCategory[] = [];
  if (!Array.isArray(r.categories)) errors.push('categories must be an array');
  else {
    for (const [i, c] of r.categories.entries()) {
      if (!AI_CATEGORIES.includes(c as AiCategory)) errors.push(`categories[${i}] is not an allowed category`);
      else if (categories.includes(c as AiCategory)) errors.push(`categories[${i}] is a duplicate`);
      else categories.push(c as AiCategory);
    }
  }

  const evidence: AiEvidence[] = [];
  const haystack = squash(analyzedText);
  if (!Array.isArray(r.evidence)) errors.push('evidence must be an array');
  else {
    if (r.evidence.length > LIMITS.evidence) errors.push(`evidence must have at most ${LIMITS.evidence} items`);
    for (const [i, e] of r.evidence.slice(0, LIMITS.evidence).entries()) {
      if (!e || typeof e !== 'object' || Array.isArray(e)) { errors.push(`evidence[${i}] must be an object`); continue; }
      const ev = e as Record<string, unknown>;
      for (const k of Object.keys(ev)) if (k !== 'quote' && k !== 'reason') errors.push(`evidence[${i}] has unexpected property`);
      const quote = str(ev.quote, `evidence[${i}].quote`, LIMITS.quote, false);
      const reason = str(ev.reason, `evidence[${i}].reason`, LIMITS.reason, true);
      // Anti-hallucination: a quote must really exist in what was analyzed.
      if (quote && !haystack.includes(squash(quote))) errors.push(`evidence[${i}].quote is not an exact substring of the analyzed content`);
      evidence.push({ quote, reason });
    }
  }

  if (verdict !== 'benign' && Array.isArray(r.evidence) && r.evidence.length === 0) {
    errors.push('evidence must contain at least one item when verdict is not "benign"');
  }
  if (verdict !== 'benign' && categories.length === 0) errors.push('categories must not be empty when verdict is not "benign"');

  if (errors.length) return { ok: false, errors: [...new Set(errors)].slice(0, 12) };
  return { ok: true, value: { summary, verdict, risk_score: score as number, categories, evidence } };
}
