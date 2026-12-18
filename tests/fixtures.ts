/**
 * Fake credentials, assembled at runtime so that no credential-shaped string
 * is committed to the repository (keeps secret scanners and push protection quiet).
 * None of these are real.
 */
const j = (...parts: string[]): string => parts.join('');
const rep = (s: string, n: number): string => s.repeat(n);

export const FAKE = {
  awsKeyId: j('AKIA', 'IOSFODNN7', 'EXAMPLE'),
  awsSecret: j('wJalrXUtnFEMI/K7MDENG/', 'bPxRfiCYEXAMPLEKEY'),
  github: j('gh', 'p_', 'aB3dE5gH7jK9mN1pQ3sT5vX7zA9cE1gI3kM5'),
  githubPat: j('github', '_pat_', '11ABCDEFG0', rep('aB1cD2eF3g', 6)),
  gitlab: j('gl', 'pat-', 'xY12aB34cD56eF78gH90'),
  openai: j('sk-', 'proj-', rep('Ab3De5Gh7J', 5)),
  openaiLegacy: j('sk-', rep('Ab3De5Gh7Jk9', 4)),
  anthropic: j('sk-', 'ant-', 'api03-', rep('Ab3De5Gh7J_k', 8)),
  stripeLive: j('sk', '_live_', '51Hx2aB3cD4eF5gH6iJ7kL8mN'),
  stripeTest: j('sk', '_test_', '51Hx2aB3cD4eF5gH6iJ7kL8mN'),
  slack: j('xo', 'xb-', '1234567890-0987654321-', 'AbCdEfGhIjKlMnOpQrStUvWx'),
  slackWebhook: j('https://hooks.', 'slack.com/services/', 'T00000000/B00000000/', 'XXXXXXXXXXXXXXXXXXXXXXXX'),
  google: j('AI', 'za', 'SyA1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q'),
  hf: j('hf', '_', 'AbCdEfGhIjKlMnOpQrStUvWxYz012345678'),
  npm: j('np', 'm_', 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789'),
  sendgrid: j('SG', '.', 'aBcDeFgHiJkLmNoPqRsTuV', '.', 'aBcDeFgHiJkLmNoPqRsTuVwXyZ0123456789aBcDeFg'),
  jwt: j('eyJ', 'hbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9', '.eyJ', 'zdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4ifQ', '.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c'),
  privateKey: j('-----BEGIN ', 'RSA PRIVATE KEY-----\n', 'MIIEowIBAAKCAQEAu1SU1LfVLPHCozMxH2Mo4lgOEePzNm0tRgeLezV6ffAt0gun\n', '-----END ', 'RSA PRIVATE KEY-----'),
  pgUrl: j('postgres', '://admin:', 'S3cr3t!Pa55', '@db.internal.corp:5432/prod'),
  azure: j('DefaultEndpointsProtocol=https;AccountName=acme;', 'AccountKey=', rep('Ab3De5Gh7J+k', 7), '=='),
  discord: j('https://discord.com/api/', 'webhooks/', '123456789012345678/', rep('AbCdEfGhIj', 6)),
  password: j('password', ' = "', 'Tr0ub4dor&3xyz', '"'),
  card: '4111 1111 1111 1111',
  ssn: '123-45-6789',
  aadhaar: '2341 2341 2346',
  pan: 'ABCPE1234F',
  iban: 'GB82 WEST 1234 5698 7654 32',
  email: 'jane.doe@acme-corp.io',
  phone: '+1 415-555-0132',
};
