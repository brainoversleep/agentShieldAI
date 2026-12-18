import type { PageSegment, ScanResult } from '../engine/types';
import type { EventDraft, SecurityEvent } from './events';
import type { AnalyzePhase, AnalyzeResult } from '../ai/analyze';
import type { ProviderId } from '../ai/models';
import type { RiskLevel } from '../engine/types';

/** Messages handled by the background service worker. */
export type BackgroundRequest =
  | { type: 'scan-tab'; tabId: number }
  | { type: 'get-tab-result'; tabId: number }
  | { type: 'record-event'; event: EventDraft }
  | { type: 'list-events'; limit?: number }
  | { type: 'clear-events' }
  | { type: 'get-stats' }
  | { type: 'ai-key-status' }
  | { type: 'ai-set-key'; provider: ProviderId; key: string; persist: boolean }
  | { type: 'ai-clear-key'; provider: ProviderId }
  | { type: 'get-ai-result'; tabId: number };

export interface AiKeyStatus {
  set: boolean;
  persisted: boolean;
  hint: string | null;
}

export interface TabScanResult extends ScanResult {
  site: string;
  scannedAt: number;
  segmentCount: number;
  hiddenSegmentCount: number;
}

export interface Stats {
  total: number;
  last30d: number;
  byType: Record<string, number>;
  byAction: Record<string, number>;
  secretsBlocked: number;
  injectionPages: number;
}

export type BackgroundResponse<T extends BackgroundRequest['type']> = T extends 'scan-tab'
  ? { ok: true; result: TabScanResult } | { ok: false; error: string }
  : T extends 'get-tab-result'
    ? { ok: true; result: TabScanResult | null }
    : T extends 'list-events'
      ? { ok: true; events: SecurityEvent[] }
      : T extends 'get-stats'
        ? { ok: true; stats: Stats }
        : T extends 'get-ai-result'
          ? { ok: true; outcome: AiScanOutcome | null }
        : T extends 'ai-key-status' | 'ai-set-key'
          ? { ok: true; status: Record<ProviderId, AiKeyStatus> } | { ok: false; error: string }
          : { ok: boolean; error?: string };

// ── AI deep scan (long-lived port, so the reply can stream) ──────────────────

export const AI_PORT = 'agentshield-ai';

export type AiPortRequest =
  | { type: 'analyze-tab'; tabId: number }
  | { type: 'test-connection'; provider: ProviderId };

export interface AiScanOutcome {
  result: AnalyzeResult;
  provider: ProviderId;
  modelLabel: string;
  /** Risk from the AI verdict alone. */
  aiRisk: RiskLevel;
  /** max(local rules, AI): the AI can raise the risk level but never lower it. */
  combinedRisk: RiskLevel;
  ruleRisk: RiskLevel;
  sent: { chars: number; redactions: number; truncated: boolean; segmentsIncluded: number; segmentsTotal: number };
  at: number;
}

export type AiPortEvent =
  | { type: 'phase'; phase: AnalyzePhase; attempt: number }
  | { type: 'summary'; text: string }
  | { type: 'done'; outcome: AiScanOutcome }
  | { type: 'error'; error: string };

/** Messages handled by the on-demand page scanner content script. */
export type ScannerRequest =
  | { type: 'agentshield:extract' }
  | { type: 'agentshield:highlight'; segmentId: number }
  | { type: 'agentshield:clear-highlight' };

export interface ExtractResponse {
  ok: true;
  segments: PageSegment[];
  truncated: boolean;
}

export async function sendToBackground<T extends BackgroundRequest>(
  msg: T,
): Promise<BackgroundResponse<T['type']>> {
  return chrome.runtime.sendMessage(msg) as Promise<BackgroundResponse<T['type']>>;
}
