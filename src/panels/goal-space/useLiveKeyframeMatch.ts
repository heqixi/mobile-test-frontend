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
  | 'match_error'
  | 'pinned';

export type UseLiveKeyframeMatchArgs = {
  client: GoalSpaceClient;
  sessionId: string | null;
  enabled: boolean;
  /** 图钉锚定时停止自动识别 */
  pinned: boolean;
  captureFrame: () => Promise<string | null>;
  /** 含模型终审时建议 ≥2500ms */
  intervalMs?: number;
  stickyCount?: number;
};

export function useLiveKeyframeMatch(args: UseLiveKeyframeMatchArgs) {
  const {
    client,
    sessionId,
    enabled,
    pinned,
    captureFrame,
    intervalMs = 2800,
    stickyCount = 1,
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
  const liveIdRef = useRef<string | null>(null);
  const inFlightRef = useRef(false);
  const captureFrameRef = useRef(captureFrame);
  captureFrameRef.current = captureFrame;
  liveIdRef.current = liveKeyframeId;

  const commitLive = useCallback((id: string | null, score: number | null) => {
    setLiveKeyframeId(id);
    setLiveScore(score);
  }, []);

  useEffect(() => {
    if (pinned) {
      setPhase('pinned');
      setLiveKeyframeId(null);
      setLiveScore(null);
      setRejectReason(null);
      pendingIdRef.current = null;
      streakRef.current = 0;
      rejectStreakRef.current = 0;
      return;
    }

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
          confirmWithModel: true,
          previousKeyframeId: liveIdRef.current ?? undefined,
        });
        if (cancelled) return;
        setCandidates(result.candidates);
        setLastMatchedAt(new Date().toISOString());

        if (result.accepted && result.currentKeyframeId) {
          rejectStreakRef.current = 0;
          setRejectReason(null);
          const next = result.currentKeyframeId;
          // 已锁定同一帧：保持，不要求粘滞重置镜头
          if (liveIdRef.current === next) {
            const score =
              result.candidates.find((c) => c.id === next)?.score ?? null;
            commitLive(next, score);
            pendingIdRef.current = next;
            streakRef.current = stickyCount;
          } else if (pendingIdRef.current === next) {
            streakRef.current += 1;
            if (streakRef.current >= stickyCount) {
              const score =
                result.candidates.find((c) => c.id === next)?.score ?? null;
              commitLive(next, score);
            }
          } else {
            pendingIdRef.current = next;
            streakRef.current = 1;
            if (stickyCount <= 1) {
              const score =
                result.candidates.find((c) => c.id === next)?.score ?? null;
              commitLive(next, score);
            }
          }
        } else {
          setRejectReason(result.rejectReason ?? 'rejected');
          rejectStreakRef.current += 1;
          pendingIdRef.current = null;
          streakRef.current = 0;
          // 模型拒识时不要立刻清空已锁定帧，需连续拒绝才 unlock
          const unlockAfter = Math.max(stickyCount + 1, 2);
          if (rejectStreakRef.current >= unlockAfter) {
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
    pinned,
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
