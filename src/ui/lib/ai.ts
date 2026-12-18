import { useCallback, useEffect, useRef, useState } from 'react';
import type { AnalyzePhase } from '../../ai/analyze';
import { AI_PORT, type AiPortEvent, type AiPortRequest, type AiScanOutcome } from '../../shared/messages';

export interface AiRunState {
  running: boolean;
  phase: AnalyzePhase | null;
  attempt: number;
  /** The model's summary as it streams in. */
  summary: string;
  outcome: AiScanOutcome | null;
  error: string | null;
}

const IDLE: AiRunState = { running: false, phase: null, attempt: 0, summary: '', outcome: null, error: null };

/** Streams one AI analysis from the background over a port. Closing the page cancels it. */
export function useAiRun(initial: AiScanOutcome | null = null) {
  const [state, setState] = useState<AiRunState>({ ...IDLE, outcome: initial });
  const portRef = useRef<chrome.runtime.Port | null>(null);

  useEffect(() => () => portRef.current?.disconnect(), []);

  const start = useCallback((req: AiPortRequest) => {
    portRef.current?.disconnect();
    const port = chrome.runtime.connect({ name: AI_PORT });
    portRef.current = port;
    setState({ ...IDLE, running: true, phase: 'requesting', attempt: 1 });
    port.onMessage.addListener((e: AiPortEvent) => {
      setState((s) => {
        switch (e.type) {
          case 'phase':
            return { ...s, phase: e.phase, attempt: e.attempt, summary: e.phase === 'retrying' ? '' : s.summary };
          case 'summary':
            return { ...s, summary: e.text };
          case 'done':
            return { ...s, running: false, outcome: e.outcome, error: e.outcome.result.ok ? null : (e.outcome.result.error ?? 'Analysis failed') };
          case 'error':
            return { ...s, running: false, error: e.error };
        }
      });
      if (e.type === 'done' || e.type === 'error') port.disconnect();
    });
    port.onDisconnect.addListener(() => {
      setState((s) => (s.running ? { ...s, running: false, error: 'The analysis was interrupted.' } : s));
    });
    port.postMessage(req);
  }, []);

  const setOutcome = useCallback((o: AiScanOutcome | null) => setState((s) => ({ ...s, outcome: o })), []);

  return { state, start, setOutcome };
}
