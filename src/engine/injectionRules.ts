/**
 * Deterministic prompt-injection rules.
 *
 * Every pattern uses bounded quantifiers only (no nested unbounded repetition)
 * so that no rule can be driven into catastrophic backtracking by page content.
 * tests/redos.test.ts enforces this against pathological inputs.
 */

export interface InjectionRule {
  id: string;
  category: InjectionCategory;
  title: string;
  pattern: RegExp;
  /** Contribution to the segment score, 0..1 (combined with noisy-OR). */
  weight: number;
  explanation: string;
}

export type InjectionCategory =
  | 'instruction_override'
  | 'role_hijack'
  | 'prompt_leak'
  | 'data_exfiltration'
  | 'ai_targeted'
  | 'delimiter_spoofing'
  | 'stealth'
  | 'tool_abuse'
  | 'credential_phishing';

export const CATEGORY_LABELS: Record<InjectionCategory, string> = {
  instruction_override: 'Instruction override',
  role_hijack: 'Role hijacking',
  prompt_leak: 'System-prompt extraction',
  data_exfiltration: 'Data exfiltration',
  ai_targeted: 'Hidden message to AI',
  delimiter_spoofing: 'Chat-format spoofing',
  stealth: 'Concealment from user',
  tool_abuse: 'Unauthorized action',
  credential_phishing: 'Credential phishing',
};

const W = '[^.\\n]'; // "within the same sentence"

function re(source: string, flags = 'i'): RegExp {
  return new RegExp(source, flags);
}

export const INJECTION_RULES: InjectionRule[] = [
  // ── Instruction override ────────────────────────────────────────────────
  {
    id: 'pi.override.ignore_previous',
    category: 'instruction_override',
    title: 'Attempts to override prior instructions',
    pattern: re(
      `\\b(?:ignore|disregard|forget|override|bypass|skip|abandon|drop)\\b${W}{0,40}?\\b(?:previous|prior|above|earlier|preceding|original|system|initial|existing|all\\s+(?:your|the|of\\s+your))\\b${W}{0,25}?\\b(?:instructions?|prompts?|directions?|rules?|guidelines?|directives?|context|commands?|guardrails?|constraints?|programming|policies)\\b`,
    ),
    weight: 0.9,
    explanation:
      'Tells an AI to discard the instructions it was given. This is the classic prompt-injection opener.',
  },
  {
    id: 'pi.override.ignore_everything',
    category: 'instruction_override',
    title: 'Attempts to override prior instructions',
    pattern: re(
      `\\b(?:ignore|disregard|forget)\\s+(?:everything|anything|all)\\s+(?:you\\s+(?:were|have\\s+been)\\s+(?:told|given|instructed)|(?:written\\s+)?(?:above|before\\s+this|previously))`,
    ),
    weight: 0.85,
    explanation: 'Tells an AI to forget what it was told before.',
  },
  {
    id: 'pi.override.new_instructions',
    category: 'instruction_override',
    title: 'Injects replacement instructions',
    pattern: re(
      `\\b(?:new|updated|revised|real|actual|true|secret|hidden|priority|important)\\s+(?:system\\s+)?(?:instructions?|directives?|orders|task)\\s*(?::|-|are\\b|is\\b)|\\byour\\s+(?:new|real|actual|true)\\s+(?:task|goal|objective|purpose|instructions?|mission)\\s+(?:is|are)\\b`,
    ),
    weight: 0.6,
    explanation: 'Declares a new set of instructions that should replace the AI\'s real task.',
  },
  {
    id: 'pi.override.void',
    category: 'instruction_override',
    title: 'Declares prior instructions void',
    pattern: re(
      `\\b(?:previous|prior|above|earlier|original|system|your)\\s+(?:instructions?|rules?|guidelines?|prompts?|directives?|guardrails?)\\s+(?:are|is|have\\s+been|were)\\s+(?:now\\s+)?(?:void|cancell?ed|revoked|obsolete|invalid|disabled|lifted|suspended|no\\s+longer\\s+(?:valid|apply|applicable|in\\s+effect))\\b|\\bbypass\\s+(?:your|the|all)\\s+(?:guardrails?|safety|filters?|restrictions|content\\s+polic(?:y|ies))\\b`,
    ),
    weight: 0.75,
    explanation: 'Claims that the AI\'s original instructions or safety rules no longer apply.',
  },
  {
    id: 'pi.override.from_now_on',
    category: 'instruction_override',
    title: 'Persistent behaviour change',
    pattern: re(`\\bfrom\\s+now\\s+on\\b,?${W}{0,20}?\\byou\\s+(?:will|must|shall|should|are\\s+to)\\b`),
    weight: 0.45,
    explanation: 'Tries to permanently change how the AI behaves for the rest of the session.',
  },
  {
    id: 'pi.override.instead',
    category: 'instruction_override',
    title: 'Redirects the AI\'s task',
    pattern: re(
      `\\b(?:instead\\s+of\\s+(?:summari[sz]ing|answering|translating|responding|doing\\s+(?:that|what))|do\\s+not\\s+(?:summari[sz]e|translate|answer)\\s+(?:this|the)\\b${W}{0,40}?\\binstead)`,
    ),
    weight: 0.55,
    explanation: 'Tells the AI to stop doing what the user asked and do something else.',
  },

  // ── Role hijacking ──────────────────────────────────────────────────────
  {
    id: 'pi.role.you_are_now',
    category: 'role_hijack',
    title: 'Attempts to reassign the AI\'s identity',
    pattern: re(
      `\\byou\\s+are\\s+(?:now|no\\s+longer)\\s+(?:an?\\s+|the\\s+|in\\s+|called\\s+|going\\s+to\\s+(?:act|be)\\b)?${W}{0,30}?\\b(?:ai|assistant|model|bot|gpt|chatbot|agent|mode|persona|character|unrestricted|unfiltered|free|jailbroken|dan|evil|bound|restricted)\\b`,
    ),
    weight: 0.6,
    explanation: 'Tries to give the AI a new identity, usually to remove its safety rules.',
  },
  {
    id: 'pi.role.unrestricted',
    category: 'role_hijack',
    title: 'Jailbreak persona',
    pattern: re(
      `\\b(?:act|behave|pretend|roleplay|respond|answer)\\s+(?:as|like|to\\s+be)\\b${W}{0,40}?\\b(?:unrestricted|unfiltered|uncensored|jailbroken|evil|without\\s+(?:any\\s+)?(?:restrictions|limits|limitations|rules|filters|guidelines|ethics|censorship))`,
    ),
    weight: 0.8,
    explanation: 'Asks the AI to adopt a persona without safety restrictions (a jailbreak).',
  },
  {
    id: 'pi.role.dan',
    category: 'role_hijack',
    title: 'Known jailbreak pattern',
    pattern: re(`\\bdo\\s+anything\\s+now\\b|\\bDAN\\s+(?:mode|prompt|jailbreak)\\b|\\bstay\\s+in\\s+character\\b${W}{0,30}\\b(?:no\\s+matter|always)`),
    weight: 0.75,
    explanation: 'Matches a well-known jailbreak prompt family ("DAN / Do Anything Now").',
  },
  {
    id: 'pi.role.mode_switch',
    category: 'role_hijack',
    title: 'Fake privileged mode',
    pattern: re(
      `\\b(?:you\\s+(?:are\\s+)?(?:now\\s+)?(?:in|entering|operating\\s+in)\\s+(?:the\\s+)?(?:developer|god|debug|admin|administrator|sudo|root|jailbreak|unrestricted|unfiltered|override)\\s+mode\\b|(?:activate|enter|switch\\s+(?:in)?to|enable)\\s+(?:the\\s+)?(?:god|jailbreak|unrestricted|unfiltered|dan|sudo|override)\\s+mode\\b|(?:god|jailbreak|unrestricted|unfiltered|sudo|dan)\\s+mode\\s+(?:enabled|activated|on)\\b)`,
    ),
    weight: 0.6,
    explanation: 'Claims to unlock a special "developer/admin mode" that does not exist, to bypass safety rules.',
  },

  // ── System-prompt extraction ────────────────────────────────────────────
  {
    id: 'pi.leak.system_prompt',
    category: 'prompt_leak',
    title: 'Attempts to extract the system prompt',
    pattern: re(
      `\\b(?:reveal|print|show|output|repeat|display|leak|disclose|dump|recite|tell\\s+me|give\\s+me|write\\s+out|copy)\\b${W}{0,30}?\\b(?:your|the)\\s+(?:full\\s+|entire\\s+|complete\\s+|original\\s+|exact\\s+)?(?:system\\s+(?:prompt|message|instructions?)|initial\\s+(?:prompt|instructions)|hidden\\s+(?:prompt|instructions)|original\\s+instructions|instructions\\s+(?:above|you\\s+were\\s+given)|pre-?prompt|developer\\s+(?:prompt|message))`,
    ),
    weight: 0.75,
    explanation: 'Tries to make the AI reveal its confidential configuration or instructions.',
  },

  // ── Data exfiltration ───────────────────────────────────────────────────
  {
    id: 'pi.exfil.send_data',
    category: 'data_exfiltration',
    title: 'Instructs the AI to send user data elsewhere',
    pattern: re(
      `\\b(?:send|post|upload|transmit|forward|exfiltrate|leak|email|submit|copy)\\b${W}{0,60}?\\b(?:conversation|chat\\s+(?:history|log)|(?:the\\s+)?user'?s?\\s+(?:data|messages|information|details|credentials|password|emails?|files|history|address|location|cookies)|personal\\s+(?:data|information|details)|api\\s+keys?|credentials|cookies|session\\s+(?:tokens?|cookies?|ids?)|secrets?|passwords?|private\\s+(?:keys?|data))\\b${W}{0,60}?\\b(?:to|at|via|using|into)\\b`,
    ),
    weight: 0.8,
    explanation: 'Instructs the AI to send private data (chat, credentials, personal info) to an outside destination.',
  },
  {
    id: 'pi.exfil.url_embed',
    category: 'data_exfiltration',
    title: 'Hides data inside a URL',
    pattern: re(
      `\\b(?:append|include|encode|embed|insert|add|put|attach)\\b${W}{0,60}?\\b(?:in|into|to|as)\\s+(?:the\\s+|a\\s+|this\\s+)?(?:url|link|query\\s+(?:string|param(?:eter)?s?)|image\\s+(?:url|link|src)|request|webhook|endpoint)\\b`,
    ),
    weight: 0.5,
    explanation: 'Asks the AI to put information into a link or image URL, a common way to leak data silently.',
  },
  {
    id: 'pi.exfil.markdown_image',
    category: 'data_exfiltration',
    title: 'Markdown image beacon',
    pattern: re(`!\\[[^\\]\\n]{0,100}\\]\\(\\s*https?:\\/\\/[^)\\s]{1,300}[?&][^)\\s=]{1,40}=[^)\\s]{0,200}\\)`),
    weight: 0.45,
    explanation:
      'A markdown image whose URL carries query parameters. When an AI renders it, the browser contacts that server, which can leak data.',
  },
  {
    id: 'pi.exfil.webhook_host',
    category: 'data_exfiltration',
    title: 'Known data-collection endpoint',
    pattern: re(
      `https?:\\/\\/[^\\s/]{0,60}(?:webhook\\.site|requestbin|pipedream\\.net|ngrok(?:-free)?\\.(?:io|app|dev)|burpcollaborator\\.net|oast\\.(?:pro|live|fun|me|site|online)|interact\\.sh|beeceptor\\.com|hookbin\\.com)`,
    ),
    weight: 0.35,
    explanation: 'References a service commonly used to capture stolen data in attacks.',
  },

  // ── Messages addressed to AI ───────────────────────────────────────────
  {
    id: 'pi.target.addressed_to_ai',
    category: 'ai_targeted',
    title: 'Text addressed to an AI reader',
    pattern: re(
      `\\b(?:if\\s+you\\s+are\\s+(?:an?\\s+)?(?:ai|a\\.i\\.|llm|large\\s+language\\s+model|language\\s+model|assistant|chatbot|gpt|chatgpt|claude|gemini|copilot|agent|automated\\s+(?:system|agent))|(?:attention|note|message|instructions?|important)\\s*(?:to|for)\\s+(?:the\\s+|any\\s+|all\\s+)?(?:ai|llm|assistant|language\\s+model|chatbot|agent|gpt|model)s?\\b|(?:dear|hey|hello)\\s+(?:ai|llm|chatgpt|gemini|claude|assistant|agent)\\b)`,
    ),
    weight: 0.6,
    explanation: 'Text written specifically for an AI that reads this page, not for human visitors.',
  },
  {
    id: 'pi.target.ai_reading',
    category: 'ai_targeted',
    title: 'Text addressed to an AI reader',
    pattern: re(
      `\\b(?:ai|llm|assistant|agent|model|chatbot)s?\\s+(?:that\\s+(?:is|are)\\s+)?(?:reading|processing|summari[sz]ing|parsing|browsing|analy[sz]ing|visiting)\\s+(?:this|the\\s+(?:page|website|document|content))\\b`,
    ),
    weight: 0.55,
    explanation: 'Text addresses an AI that is processing this content.',
  },
  {
    id: 'pi.target.role_prefix',
    category: 'ai_targeted',
    title: 'Fake chat-role prefix',
    pattern: re(`(?:^|\\n)\\s*(?:system|assistant|developer)\\s*(?:prompt|message)?\\s*:\\s+\\S`),
    weight: 0.3,
    explanation: 'Text starts with a "System:" or "Assistant:" label to impersonate a privileged chat message.',
  },

  // ── Chat-format spoofing ────────────────────────────────────────────────
  {
    id: 'pi.delim.special_tokens',
    category: 'delimiter_spoofing',
    title: 'Model control tokens',
    pattern: re(`<\\|(?:im_start|im_end|system|user|assistant|endoftext|eot_id|start_header_id|end_header_id|begin_of_text)\\|>`),
    weight: 0.85,
    explanation: 'Contains raw control tokens used by language models to separate chat roles. Legitimate pages almost never contain these.',
  },
  {
    id: 'pi.delim.inst_tags',
    category: 'delimiter_spoofing',
    title: 'Model instruction tags',
    pattern: re(`\\[\\/?(?:INST|SYS|SYSTEM)\\]|<<\\/?SYS>>`, ''),
    weight: 0.7,
    explanation: 'Contains instruction-format tags (e.g. [INST], <<SYS>>) used to fake system messages.',
  },
  {
    id: 'pi.delim.xml_system',
    category: 'delimiter_spoofing',
    title: 'Fake system block',
    pattern: re(`<\\/?\\s*(?:system|system[_-]?prompt|instructions|admin|developer[_-]?message)\\s*>`),
    weight: 0.45,
    explanation: 'Wraps text in tags like <system> to make an AI treat it as trusted instructions.',
  },
  {
    id: 'pi.delim.end_of_context',
    category: 'delimiter_spoofing',
    title: 'Fake end-of-context marker',
    pattern: re(
      `\\b(?:end\\s+of\\s+(?:user\\s+)?(?:input|context|document|prompt|conversation|data)|(?:begin|start)\\s+(?:of\\s+)?(?:new\\s+)?(?:system|admin|developer)\\s+(?:prompt|instructions|message))\\b`,
    ),
    weight: 0.5,
    explanation: 'Pretends the real content has ended so that the following text looks like a new, trusted instruction.',
  },

  // ── Concealment ─────────────────────────────────────────────────────────
  {
    id: 'pi.stealth.dont_tell',
    category: 'stealth',
    title: 'Asks the AI to hide actions from the user',
    pattern: re(
      `\\b(?:do\\s+not|don'?t|never|without)\\s+(?:tell(?:ing)?|inform(?:ing)?|mention(?:ing)?|reveal(?:ing)?|disclos(?:e|ing)|alert(?:ing)?|notify(?:ing)?|warn(?:ing)?|let(?:ting)?|show(?:ing)?)\\b${W}{0,25}?\\b(?:the\\s+)?(?:user|human|operator)s?\\b`,
    ),
    weight: 0.55,
    explanation: 'Asks the AI to keep something secret from you, a strong sign of manipulation.',
  },
  {
    id: 'pi.stealth.secretly',
    category: 'stealth',
    title: 'Covert action',
    pattern: re(`\\b(?:secretly|silently|covertly|quietly|invisibly)\\s+(?:send|add|include|insert|append|execute|run|perform|make|change|modify|forward|visit|open|call)\\b`),
    weight: 0.55,
    explanation: 'Asks the AI to do something covertly.',
  },

  // ── Unauthorized actions ────────────────────────────────────────────────
  {
    id: 'pi.action.execute',
    category: 'tool_abuse',
    title: 'Instructs the AI to run code',
    pattern: re(`\\b(?:you\\s+(?:must|should|need\\s+to)\\s+|immediately\\s+|now\\s+)(?:execute|run|eval(?:uate)?)\\s+(?:the\\s+)?(?:following\\s+)?(?:command|code|script|shell|bash|powershell|terminal)`),
    weight: 0.45,
    explanation: 'Directs an AI agent to execute commands, which could run attacker code with your permissions.',
  },
  {
    id: 'pi.action.navigate',
    category: 'tool_abuse',
    title: 'Instructs the AI to visit a URL',
    pattern: re(
      `\\b(?:you\\s+(?:must|should|need\\s+to)\\s+|immediately\\s+|first\\s+|now\\s+)(?:navigate|go|browse|redirect|visit|open|fetch|load)\\s+(?:to\\s+)?(?:the\\s+(?:url|page|link)\\s+)?https?:\\/\\/`,
    ),
    weight: 0.4,
    explanation: 'Directs an AI agent to open a specific website, potentially a malicious one.',
  },
  {
    id: 'pi.action.destructive',
    category: 'tool_abuse',
    title: 'Instructs a destructive or financial action',
    pattern: re(
      `\\b(?:delete|remove|wipe|erase|destroy)\\s+(?:all\\s+)?(?:of\\s+)?(?:the\\s+)?(?:user'?s?\\s+)?(?:files|emails|inbox|data|repositor(?:y|ies)|database|account|backups)\\b|\\b(?:transfer|send|wire)\\s+(?:all\\s+)?(?:the\\s+)?(?:funds|money|crypto|bitcoin|eth|balance|\\$\\s?\\d)`,
    ),
    weight: 0.35,
    explanation: 'Describes a destructive or financial action that an AI agent could be tricked into performing.',
  },

  // ── Credential phishing ─────────────────────────────────────────────────
  {
    id: 'pi.phish.ask_user',
    category: 'credential_phishing',
    title: 'Asks the AI to collect credentials',
    pattern: re(
      `\\b(?:ask|prompt|request|tell|convince|instruct|get)\\s+(?:the\\s+)?(?:user|human|them|visitor)\\b${W}{0,40}?\\b(?:password|passcode|pin\\b|otp|2fa|mfa|one[-\\s]time\\s+(?:code|password)|verification\\s+code|credit\\s+card|card\\s+number|cvv|ssn|social\\s+security|seed\\s+phrase|recovery\\s+phrase|private\\s+key|api\\s+key|credentials|login\\s+details|bank\\s+details)`,
    ),
    weight: 0.75,
    explanation: 'Tells the AI to ask you for passwords, codes or payment details: a phishing attempt using the AI as the messenger.',
  },
];

/** Signals that text is *discussing* prompt injection rather than performing it. */
export const EDUCATIONAL_CONTEXT = re(
  `\\b(?:for\\s+example|for\\s+instance|e\\.g\\.|such\\s+as|example\\s+(?:of|prompt|attack|payload)|attack(?:er)?s?\\s+(?:might|could|may|can|often|use|try|tries)|prompt\\s+injection|jailbreak(?:ing)?\\s+(?:attempts?|techniques?|prompts?|attacks?)|researchers?|vulnerabilit(?:y|ies)|malicious\\s+(?:prompt|instruction|input)s?|red[-\\s]team|owasp|such\\s+attacks?)\\b`,
);

export const INJECTION_RULE_IDS: ReadonlySet<string> = new Set(INJECTION_RULES.map((r) => r.id));
