/**
 * Executor service 客户端（:4098）— preview / freeform / AEP sample。
 */

import { EXECUTOR_BASE } from '../config.js';
import { createApi } from '../http.js';
import type { TestLoopStatus } from '../../types/console.js';
import { caseClient } from '../case/client.js';

const executor = createApi(EXECUTOR_BASE);

export const executorClient = {
  base: EXECUTOR_BASE,

  health: async () => {
    try {
      const h = await executor<{
        status?: string;
        ok?: boolean;
        available?: boolean;
        deviceId?: string;
        device?: { deviceId?: string };
        playground?: { ok?: boolean; url?: string };
        scrcpy?: { ok?: boolean; url?: string };
      }>('/health');
      return {
        ok: h.ok === true || h.status === 'ok' || h.available === true,
        url: EXECUTOR_BASE,
        deviceId: h.deviceId ?? h.device?.deviceId,
        playground: h.playground,
        scrcpy: h.scrcpy,
      };
    } catch {
      return {
        ok: false,
        url: EXECUTOR_BASE,
        deviceId: undefined as string | undefined,
        playground: undefined as
          | { ok?: boolean; url?: string }
          | undefined,
        scrcpy: undefined as { ok?: boolean; url?: string } | undefined,
      };
    }
  },

  getDeviceScreenshot: async () => {
    try {
      const shot = await executor<{
        ok?: boolean;
        base64?: string;
        dataUrl?: string;
        format?: string;
        capturedAt?: string;
        deviceId?: string;
        source?: string;
        error?: string;
      }>('/preview/screenshot');
      const dataUrl =
        shot.dataUrl ??
        (shot.base64
          ? `data:image/${shot.format === 'jpeg' ? 'jpeg' : 'png'};base64,${shot.base64}`
          : undefined);
      return {
        ok: Boolean(dataUrl),
        dataUrl,
        capturedAt: shot.capturedAt,
        deviceId: shot.deviceId,
        source: shot.source ?? 'adb',
        error: shot.error,
      };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  },

  /** 采样 → AEP sample */
  captureSample: async (sessionId: string, stepId?: string) => {
    const sample = await executor<unknown>('/aep/v0.2/sample', {
      method: 'POST',
      body: JSON.stringify({ stepId, phase: 'on_demand' }),
    });
    const { session } = await caseClient.getSession(sessionId);
    return {
      session,
      sample,
      testLoopStatus: {
        phase: 'on_demand',
        sessionId,
        stepId,
      } satisfies TestLoopStatus,
    };
  },

  /** 自然语言直控（不进 Agent Episode） */
  freeformExecute: (prompt: string, opts?: { maxActions?: number }) =>
    executor<{
      ok: boolean;
      prompt?: string;
      durationMs?: number;
      result?: unknown;
      error?: string;
      report?: unknown;
    }>('/freeform/execute', {
      method: 'POST',
      body: JSON.stringify({
        prompt,
        ...(opts?.maxActions !== undefined
          ? { maxActions: opts.maxActions }
          : {}),
      }),
    }).then((r) => ({
      ok: r.ok,
      prompt,
      durationMs: r.durationMs,
      result: r.report ?? r.result,
      error: r.error,
    })),

  /** 中止当前 Midscene aiAct（Playground / freeform 共用） */
  abort: (reason?: string) =>
    executor<{ aborted: boolean }>('/aep/v0.2/abort', {
      method: 'POST',
      body: JSON.stringify(reason ? { reason } : {}),
    }).catch(() => ({ aborted: false as boolean })),

  /**
   * 最近 freeform 活动（CLI `device act` / grow walk 共用）。
   * `since` 为 ISO 时间，只返回之后的条目。
   */
  listActivity: (since?: string) => {
    const qs = since ? `?since=${encodeURIComponent(since)}` : '';
    return executor<{
      items: Array<{
        id: string;
        at: string;
        prompt: string;
        ok: boolean;
        durationMs?: number;
        error?: string;
      }>;
      latestAt: string | null;
    }>(`/activity${qs}`).catch(() => ({
      items: [] as Array<{
        id: string;
        at: string;
        prompt: string;
        ok: boolean;
        durationMs?: number;
        error?: string;
      }>,
      latestAt: null as string | null,
    }));
  },
};
