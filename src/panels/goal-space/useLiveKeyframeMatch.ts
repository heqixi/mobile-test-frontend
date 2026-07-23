import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  GoalSpaceClient,
  SessionVisualMatchDto,
} from '../../api/goal-space/client';

export type LiveMatchPhase =
  | 'off'
  | 'arming'
  | 'polling'
  | 'matching'
  | 'capture_error'
  | 'match_error';

export type UseLiveKeyframeMatchArgs = {
  client: GoalSpaceClient;
  sessionId: string | null;
  enabled: boolean;
  captureFrame: () => Promise<string | null>;
  intervalMs?: number;
  stickyCount?: number;
};

export function useLiveKeyframeMatch(args: UseLiveKeyframeMatchArgs) {
  const {
    client,
    sessionId,
    enabled,
    captureFrame,
    intervalMs = 1500,
    stickyCount = 2,
  } = args;

  const [phase, setPhase] = useState<LiveMatchPhase>('off');
  const [liveKeyframeId, setLiveKeyframeId] = useState<string | null>(null);
  const [liveScore, setLiveScore] = useState<number | null>(null);
  const [candidates, setCandidates] = useState<
    SessionVisualMatchDto['candidates']
  >([]);
  const [rejectReason, setRejectReason] = useState<string | null>(null);
  const [lastMatchedAt, setLastMatchedAt] = useState<string | null>(null);

  const pendingIdRef = useRef<string | null>(null);
  const streakRef = useRef(0);
  const rejectStreakRef = useRef(0);
  const inFlightRef = useRef(false);
  const captureFrameRef = useRef(captureFrame);
  captureFrameRef.current = captureFrame;

  const commitLive = useCallback((id: string | null, score: number | null) => {
    setLiveKeyframeId(id);
    setLiveScore(score);
  }, []);

  useEffect(() => {
    if (!enabled || !sessionId) {
      setPhase('off');
      setLiveKeyframeId(null);
      setLiveScore(null);
      setCandidates([]);
      setRejectReason(null);
      pendingIdRef.current = null;
      streakRef.current = 0;
      rejectStreakRef.current = 0;
      return;
    }

    setPhase('arming');
    let cancelled = false;

    const tick = async () => {
      if (cancelled || inFlightRef.current) return;
      inFlightRef.current = true;
      setPhase('matching');
      try {
        const frame = await captureFrameRef.current();
        if (cancelled) return;
        if (!frame) {
          setPhase('capture_error');
          return;
        }
        const result = await client.visualMatchSession(sessionId, {
          screenshotBase64: frame,
          maxCandidates: 5,
        });
        if (cancelled) return;
        setCandidates(result.candidates);
        setLastMatchedAt(new Date().toISOString());

        if (result.accepted && result.currentKeyframeId) {
          rejectStreakRef.current = 0;
          setRejectReason(null);
          const next = result.currentKeyframeId;
          if (pendingIdRef.current === next) {
            streakRef.current += 1;
          } else {
            pendingIdRef.current = next;
            streakRef.current = 1;
          }
          if (streakRef.current >= stickyCount) {
            const score =
              result.candidates.find((c) => c.id === next)?.score ?? null;
            commitLive(next, score);
          }
        } else {
          setRejectReason(result.rejectReason ?? 'rejected');
          rejectStreakRef.current += 1;
          pendingIdRef.current = null;
          streakRef.current = 0;
          if (rejectStreakRef.current >= stickyCount) {
            commitLive(null, null);
          }
        }
        setPhase('polling');
      } catch {
        if (!cancelled) setPhase('match_error');
      } finally {
        inFlightRef.current = false;
      }
    };

    void tick();
    const timer = setInterval(() => void tick(), intervalMs);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [
    enabled,
    sessionId,
    client,
    intervalMs,
    stickyCount,
    commitLive,
  ]);

  return {
    phase,
    liveKeyframeId,
    liveScore,
    candidates,
    rejectReason,
    lastMatchedAt,
  };
}
