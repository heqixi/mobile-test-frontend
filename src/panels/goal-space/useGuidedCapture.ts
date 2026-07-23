import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  GoalSpaceClient,
  GuidedActResultDto,
} from '../../api/goal-space/client';
import { executorClient } from '../../api/executor/client';

export type GuidedUiPhase =
  | 'idle'
  | 'acting'
  | 'settling'
  | 'reconciling'
  | 'labeling'
  | 'act_failed';

export type GuidedCaptureApi = {
  enabled: boolean;
  phase: GuidedUiPhase;
  lastResult: GuidedActResultDto | null;
  error: string | null;
  /** act 发送前冻结 from；无可用 from 返回 null */
  peekFromId: () => string | null;
  afterAiAct: (args: {
    actionText: string;
    midsceneOk: boolean;
    fromKeyframeId?: string | null;
  }) => Promise<GuidedActResultDto | null>;
};

type Args = {
  client: GoalSpaceClient;
  sessionId: string | null;
  sessionOpen: boolean;
  liveKeyframeId: string | null;
  /** LIVE 未锁定时回退：cursor / 手动 from */
  fallbackFromId?: string | null;
  enabled: boolean;
  onSessionUpdated: (session: GuidedActResultDto['session']) => void;
  settleMs?: number;
};

export function useGuidedCapture(args: Args): GuidedCaptureApi {
  const {
    client,
    sessionId,
    sessionOpen,
    liveKeyframeId,
    fallbackFromId = null,
    enabled,
    onSessionUpdated,
    settleMs = 1500,
  } = args;

  const [phase, setPhase] = useState<GuidedUiPhase>('idle');
  const [lastResult, setLastResult] = useState<GuidedActResultDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const liveRef = useRef(liveKeyframeId);
  liveRef.current = liveKeyframeId;
  const fallbackRef = useRef(fallbackFromId);
  fallbackRef.current = fallbackFromId;
  const frozenFromRef = useRef<string | null>(null);

  const resolveFromId = useCallback(() => {
    return (
      liveRef.current?.trim() ||
      fallbackRef.current?.trim() ||
      frozenFromRef.current?.trim() ||
      null
    );
  }, []);

  const afterAiAct = useCallback(
    async (actArgs: {
      actionText: string;
      midsceneOk: boolean;
      fromKeyframeId?: string | null;
    }) => {
      if (!enabled || !sessionId || !sessionOpen) {
        console.warn('[guided] skip: session not ready', {
          enabled,
          sessionId,
          sessionOpen,
        });
        return null;
      }

      const fromId =
        actArgs.fromKeyframeId?.trim() ||
        frozenFromRef.current?.trim() ||
        resolveFromId();
      frozenFromRef.current = null;

      if (!fromId) {
        const msg =
          '无可用 from 关键帧，无法自动生长图；请先「截图并标记关键帧」或等待 LIVE 定屏';
        console.warn('[guided]', msg);
        setError(msg);
        setPhase('idle');
        return null;
      }

      if (!actArgs.midsceneOk) {
        setPhase('act_failed');
        setError('Midscene 执行失败，未生长图');
        setTimeout(() => setPhase('idle'), 800);
        return null;
      }

      console.log('[guided] reconcile start', {
        sessionId,
        fromId,
        actionText: actArgs.actionText,
      });
      setPhase('settling');
      setError(null);
      await new Promise((r) => setTimeout(r, settleMs));

      setPhase('reconciling');
      try {
        const shot = await executorClient.getDeviceScreenshot();
        const postScreenshotBase64 = shot?.dataUrl;
        if (!postScreenshotBase64) {
          setError('act 后截图失败');
          setPhase('idle');
          return null;
        }

        const result = await client.guidedReconcile(sessionId, {
          fromKeyframeId: fromId,
          actionText: actArgs.actionText,
          postScreenshotBase64,
          midsceneOk: true,
          label: true,
        });

        console.log('[guided] reconcile done', {
          kind: result.decision?.kind,
          createdKeyframeId: result.createdKeyframeId,
          createdTransitionId: result.createdTransitionId,
          label: result.label,
        });

        if (
          result.label?.status === 'pending' ||
          result.label?.status === 'done'
        ) {
          setPhase('labeling');
        }
        setLastResult(result);
        onSessionUpdated(result.session);
        setPhase('idle');
        return result;
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        console.error('[guided] reconcile failed', msg);
        setError(msg);
        setPhase('idle');
        return null;
      }
    },
    [
      enabled,
      sessionId,
      sessionOpen,
      client,
      onSessionUpdated,
      settleMs,
      resolveFromId,
    ],
  );

  useEffect(() => {
    if (!enabled) frozenFromRef.current = null;
  }, [enabled]);

  const peekAndFreeze = useCallback(() => {
    const id = resolveFromId();
    if (id) frozenFromRef.current = id;
    return id;
  }, [resolveFromId]);

  return useMemo(
    () => ({
      enabled: enabled && Boolean(sessionId) && sessionOpen,
      phase,
      lastResult,
      error,
      peekFromId: peekAndFreeze,
      afterAiAct,
    }),
    [
      enabled,
      sessionId,
      sessionOpen,
      phase,
      lastResult,
      error,
      peekAndFreeze,
      afterAiAct,
    ],
  );
}
