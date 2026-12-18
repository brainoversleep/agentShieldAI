/**
 * Core types for the AgentShield detection engine.
 * The engine is pure TypeScript with no DOM or network access, so it can run
 * in the service worker, extension pages, content scripts, and unit tests.
 */

export type Severity = 'low' | 'medium' | 'high' | 'critical';
export type RiskLevel = 'safe' | Severity;
export type FindingKind = 'prompt_injection' | 'secret' | 'pii';
export type Sensitivity = 'strict' | 'balanced' | 'relaxed';

export const SEVERITY_ORDER: Record<Severity, number> = {
  low: 1,
  medium: 2,
  high: 3,
  critical: 4,
};

export interface Finding {
  /** Stable id, unique within one scan result. */
  id: string;
  kind: FindingKind;
  /** Primary rule that produced this finding. */
  ruleId: string;
  /** All rules that contributed (prompt injection can match several). */
  ruleIds: string[];
  title: string;
  /** Human-readable categories, e.g. "Instruction override". */
  categories: string[];
  severity: Severity;
  /** 0..1 */
  confidence: number;
  explanation: string;
  remediation: string;
  /**
   * Safe-to-display evidence. For secrets and PII this is always masked;
   * the raw value never leaves the scanned input.
   */
  evidence: string;
  /** Character offsets in the scanned input (sensitive-data findings only). */
  start?: number;
  end?: number;
  /** Placeholder label used when redacting, e.g. AWS_ACCESS_KEY. */
  redactionLabel?: string;
  /** Page-scan findings: which extracted segment this came from. */
  segmentId?: number;
  hidden?: boolean;
  hiddenReason?: string;
  source?: SegmentSource;
}

export type SegmentSource = 'text' | 'attribute' | 'comment' | 'meta';

/** A unit of webpage text produced by the content-script extractor. */
export interface PageSegment {
  id: number;
  text: string;
  hidden: boolean;
  hiddenReason?: string;
  source: SegmentSource;
}

export interface ScanResult {
  findings: Finding[];
  riskLevel: RiskLevel;
  durationMs: number;
  scannedChars: number;
  truncated: boolean;
}

export interface DetectOptions {
  sensitivity: Sensitivity;
  secrets: boolean;
  pii: boolean;
  injection: boolean;
}

export const DEFAULT_DETECT_OPTIONS: DetectOptions = {
  sensitivity: 'balanced',
  secrets: true,
  pii: true,
  injection: true,
};
