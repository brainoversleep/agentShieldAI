import { describe, expect, it } from 'vitest';
import { detectSensitive, redactText, DEFAULT_DETECT_OPTIONS, type DetectOptions } from '../src/engine';
import { FAKE } from './fixtures';

const STRICT: DetectOptions = { ...DEFAULT_DETECT_OPTIONS, sensitivity: 'strict' };

function rulesIn(text: string, opts: DetectOptions = STRICT): string[] {
  return detectSensitive(text, opts).findings.map((f) => f.ruleId);
}

describe('secret detection', () => {
  const cases: Array<[string, string, string]> = [
    ['AWS key id', `my key is ${FAKE.awsKeyId} ok`, 'secret.aws_access_key_id'],
    ['AWS secret', `aws_secret_access_key = ${FAKE.awsSecret}`, 'secret.aws_secret_key'],
    ['GitHub classic', `token ${FAKE.github}`, 'secret.github_token'],
    ['GitHub fine-grained', `${FAKE.githubPat}`, 'secret.github_token'],
    ['GitLab', `use ${FAKE.gitlab}`, 'secret.gitlab_token'],
    ['OpenAI project', `OPENAI_API_KEY=${FAKE.openai}`, 'secret.openai_key'],
    ['OpenAI legacy', `${FAKE.openaiLegacy}`, 'secret.openai_key'],
    ['Anthropic', `key: ${FAKE.anthropic}`, 'secret.anthropic_key'],
    ['Stripe live', `${FAKE.stripeLive}`, 'secret.stripe_live_key'],
    ['Stripe test', `${FAKE.stripeTest}`, 'secret.stripe_test_key'],
    ['Slack token', `${FAKE.slack}`, 'secret.slack_token'],
    ['Slack webhook', `${FAKE.slackWebhook}`, 'secret.slack_webhook'],
    ['Google API', `${FAKE.google}`, 'secret.google_api_key'],
    ['Hugging Face', `${FAKE.hf}`, 'secret.huggingface_token'],
    ['npm', `${FAKE.npm}`, 'secret.npm_token'],
    ['SendGrid', `${FAKE.sendgrid}`, 'secret.sendgrid_key'],
    ['JWT', `Authorization: ${FAKE.jwt}`, 'secret.jwt'],
    ['Private key', `here:\n${FAKE.privateKey}\n`, 'secret.private_key'],
    ['Postgres URL', `DATABASE_URL=${FAKE.pgUrl}`, 'secret.connection_string'],
    ['Azure', `${FAKE.azure}`, 'secret.azure_storage_key'],
    ['Discord webhook', `${FAKE.discord}`, 'secret.discord_webhook'],
    ['Password assignment', `${FAKE.password}`, 'secret.password_assignment'],
  ];

  it.each(cases)('detects %s', (_name, text, rule) => {
    expect(rulesIn(text)).toContain(rule);
  });

  it('meets the >=95% recall target on supported credential patterns', () => {
    const hits = cases.filter(([, text, rule]) => rulesIn(text).includes(rule)).length;
    expect(hits / cases.length).toBeGreaterThanOrEqual(0.95);
  });

  it('never exposes the raw secret in evidence', () => {
    for (const [, text] of cases) {
      for (const f of detectSensitive(text, STRICT).findings) {
        const raw = text.slice(f.start, f.end);
        expect(f.evidence).not.toContain(raw);
        if (raw.length > 12) expect(f.evidence.length).toBeLessThan(raw.length + 40);
      }
    }
  });

  it('prefers the specific rule over generic assignment', () => {
    const f = detectSensitive(`api_key = ${FAKE.openai}`, STRICT).findings;
    expect(f).toHaveLength(1);
    expect(f[0]!.ruleId).toBe('secret.openai_key');
  });

  it('ignores placeholders and env references', () => {
    const benign = [
      'password = "your_password"',
      'api_key = ${API_KEY}',
      'API_KEY=process.env.OPENAI_API_KEY',
      'password: ********',
      'secret = <YOUR_SECRET_HERE>',
      'postgres://user:password@localhost:5432/db',
      'token = xxxxxxxxxxxxxxxx',
      'Set your password to something long and memorable.',
    ];
    for (const t of benign) expect(rulesIn(t, DEFAULT_DETECT_OPTIONS), t).toEqual([]);
  });
});

describe('PII detection', () => {
  it('detects checksummed identifiers', () => {
    expect(rulesIn(`card ${FAKE.card}`)).toContain('pii.credit_card');
    expect(rulesIn(`ssn ${FAKE.ssn}`)).toContain('pii.us_ssn');
    expect(rulesIn(`aadhaar ${FAKE.aadhaar}`)).toContain('pii.aadhaar');
    expect(rulesIn(`PAN ${FAKE.pan}`)).toContain('pii.pan_india');
    expect(rulesIn(`IBAN ${FAKE.iban}`)).toContain('pii.iban');
    expect(rulesIn(`mail ${FAKE.email}`)).toContain('pii.email');
    expect(rulesIn(`call ${FAKE.phone}`)).toContain('pii.phone');
  });

  it('rejects numbers that fail checksums', () => {
    expect(rulesIn('card 4111 1111 1111 1112')).not.toContain('pii.credit_card');
    expect(rulesIn('aadhaar 2341 2341 2341')).not.toContain('pii.aadhaar');
    expect(rulesIn('order #1234567890123 shipped')).not.toContain('pii.credit_card');
    expect(rulesIn('version 2024-10-15 released')).toEqual([]);
  });

  it('respects sensitivity: low-severity PII only in strict mode', () => {
    expect(rulesIn(`mail ${FAKE.email}`, DEFAULT_DETECT_OPTIONS)).toEqual([]);
    expect(rulesIn(`mail ${FAKE.email}`, STRICT)).toContain('pii.email');
  });

  it('respects category toggles', () => {
    expect(rulesIn(`${FAKE.card} ${FAKE.github}`, { ...STRICT, pii: false })).toEqual(['secret.github_token']);
    expect(rulesIn(`${FAKE.card} ${FAKE.github}`, { ...STRICT, secrets: false })).toEqual(['pii.credit_card']);
  });
});

describe('redaction', () => {
  it('replaces only the sensitive spans with typed placeholders', () => {
    const text = `Deploy with ${FAKE.awsKeyId} and ${FAKE.github}, then email ${FAKE.email}.`;
    const { findings } = detectSensitive(text, STRICT);
    const out = redactText(text, findings);
    expect(out).toBe(
      'Deploy with [REDACTED_AWS_ACCESS_KEY_ID] and [REDACTED_GITHUB_TOKEN], then email [REDACTED_EMAIL].',
    );
  });

  it('can redact a subset (user approval per finding)', () => {
    const text = `${FAKE.awsKeyId} ${FAKE.email}`;
    const { findings } = detectSensitive(text, STRICT);
    const out = redactText(text, findings.filter((f) => f.kind === 'secret'));
    expect(out).toBe(`[REDACTED_AWS_ACCESS_KEY_ID] ${FAKE.email}`);
  });

  it('redacts a multi-line private key fully', () => {
    const text = `key:\n${FAKE.privateKey}\nthanks`;
    const out = redactText(text, detectSensitive(text, STRICT).findings);
    expect(out).toBe('key:\n[REDACTED_PRIVATE_KEY]\nthanks');
  });
});

describe('span boundaries', () => {
  it('does not swallow trailing punctuation into a connection string', () => {
    const text = `use ${FAKE.pgUrl}, thanks`;
    const out = redactText(text, detectSensitive(text, STRICT).findings);
    expect(out).toBe('use [REDACTED_CONNECTION_STRING], thanks');
  });
});
