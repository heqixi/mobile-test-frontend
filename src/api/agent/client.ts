/**
 * Agent service 客户端（:4100）。
 * Instruction 运行 + SSE 事件流。
 */

import { AGENT_BASE } from '../config.js';
import { createApi } from '../http.js';
import type {
  AgentHealthDto,
  AgentLoopEventDto,
  InstructionDto,
  InstructionResultDto,
} from '../../types/console.js';

const agent = createApi(AGENT_BASE);

export const agentClient = {
  base: AGENT_BASE,

  health: async (): Promise<AgentHealthDto> => {
    try {
      const h = await agent<AgentHealthDto>('/api/agent/health');
      return {
        ok: h.ok === true,
        url: AGENT_BASE,
        service: h.service ?? 'agent-service',
        llmReachable: h.llmReachable,
        openCodeUrl: h.openCodeUrl,
        openCodeVersion: h.openCodeVersion,
        message: h.message,
      };
    } catch {
      return { ok: false, url: AGENT_BASE, service: 'agent-service' };
    }
  },

  /**
   * POST /api/agent/instructions/run
   * @param streamId 可选；与 SSE ?streamId= 对齐过滤
   * @param goalSpaceBind 可选；本轮 Agent 按需检索的 space scope（不塞全图）
   */
  runInstruction: async (
    instruction: InstructionDto,
    options?: {
      streamId?: string;
      goalSpaceBind?: { baseUrl: string; spaceIds: string[] } | null;
    },
  ) => {
    return agent<InstructionResultDto>('/api/agent/instructions/run', {
      method: 'POST',
      body: JSON.stringify({
        ...instruction,
        streamId: options?.streamId,
        goalSpaceBind: options?.goalSpaceBind,
        metadata: {
          ...(instruction.metadata ?? {}),
          ...(options?.streamId ? { streamId: options.streamId } : {}),
        },
      }),
    });
  },

  /**
   * POST /api/agent/instructions/run-gated
   * Gate → 可选 Recover Episode → Main；返回更新后的 Runtime Trail。
   */
  runInstructionGated: async (
    instruction: InstructionDto,
    options?: {
      streamId?: string;
      goalSpaceBind?: { baseUrl: string; spaceIds: string[] } | null;
      runtimeTrail?: import('../../types/console.js').RuntimeTrailDto | null;
      casePreconditions?: string | null;
      applyGate?: boolean;
    },
  ) => {
    return agent<{
      gate: { decision: string; reason?: string; combinedPreconditions?: string };
      runtimeTrail: import('../../types/console.js').RuntimeTrailDto;
      recoverResult?: InstructionResultDto;
      result: InstructionResultDto;
      blockedByRecover: boolean;
    }>('/api/agent/instructions/run-gated', {
      method: 'POST',
      body: JSON.stringify({
        ...instruction,
        streamId: options?.streamId,
        goalSpaceBind: options?.goalSpaceBind,
        runtimeTrail: options?.runtimeTrail,
        casePreconditions: options?.casePreconditions,
        applyGate: options?.applyGate,
        metadata: {
          ...(instruction.metadata ?? {}),
          ...(options?.streamId ? { streamId: options.streamId } : {}),
        },
      }),
    });
  },

  /**
   * POST /api/agent/goal-space/bind — 会话级检索 scope（按需 ContextPack）
   * 传 null 清除绑定。
   */
  bindGoalSpace: async (
    bind: {
      baseUrl: string;
      spaceIds: string[];
      sessionId?: string;
    } | null,
  ) => {
    return agent<{ ok: boolean; bound: boolean }>(
      '/api/agent/goal-space/bind',
      {
        method: 'POST',
        body: JSON.stringify(bind ?? { clear: true }),
      },
    );
  },

  /**
   * POST /api/agent/abort — 停止正在运行的 Agent（推荐用 streamId）
   */
  abort: async (target: { streamId?: string; episodeId?: string }) => {
    return agent<{
      episodeId: string;
      status: string;
      instruction?: InstructionDto;
    }>('/api/agent/abort', {
      method: 'POST',
      body: JSON.stringify(target),
    });
  },

  /** POST /api/agent/episodes/:id/abort */
  abortEpisode: async (episodeId: string) => {
    return agent<{ episodeId: string; status: string }>(
      `/api/agent/episodes/${encodeURIComponent(episodeId)}/abort`,
      { method: 'POST', body: '{}' },
    );
  },

  /** 认领 turn.playground_run，避免 Agent 回退到 silent freeform */
  ackPlaygroundRun: async (requestId: string) => {
    return agent<{ ok: boolean }>(
      `/api/agent/playground-runs/${encodeURIComponent(requestId)}/ack`,
      { method: 'POST', body: '{}' },
    );
  },

  /** 回报 UniversalPlayground 执行结果 */
  completePlaygroundRun: async (
    requestId: string,
    body: {
      ok: boolean;
      durationMs?: number;
      result?: unknown;
      error?: string;
    },
  ) => {
    return agent<{ ok: boolean }>(
      `/api/agent/playground-runs/${encodeURIComponent(requestId)}/result`,
      { method: 'POST', body: JSON.stringify(body) },
    );
  },

  /**
   * 订阅 Agent Loop SSE。返回关闭函数。
   * EventSource 断线后会自动重连；onOpen/onError 反映当前就绪态。
   */
  subscribeEvents: (
    onEvent: (event: AgentLoopEventDto) => void,
    options?: {
      streamId?: string;
      onError?: (error: Event) => void;
      onOpen?: () => void;
    },
  ): (() => void) => {
    const qs = options?.streamId
      ? `?streamId=${encodeURIComponent(options.streamId)}`
      : '';
    const es = new EventSource(`${AGENT_BASE}/api/agent/events${qs}`);

    const handle = (type: string) => (ev: MessageEvent) => {
      try {
        const data = JSON.parse(String(ev.data)) as AgentLoopEventDto;
        // 部分代理会丢掉 event: 名，兜底用 data.type
        if (!data.type && type && type !== 'message') {
          (data as { type: string }).type = type;
        }
        onEvent(data);
      } catch {
        onEvent({
          type: type as AgentLoopEventDto['type'],
          at: new Date().toISOString(),
          episodeId: '',
          instructionId: '',
          raw: ev.data,
        } as AgentLoopEventDto);
      }
    };

    const types = [
      'episode.started',
      'turn.user',
      'turn.thinking',
      'turn.plan',
      'turn.playground_run',
      'turn.tool_result',
      'turn.visual_evidence',
      'episode.completed',
      'episode.failed',
      'episode.aborted',
    ] as const;

    for (const t of types) {
      es.addEventListener(t, handle(t) as EventListener);
    }

    // 兜底：无 event 名时按 message（data 内仍有 type）
    es.onmessage = handle('message') as (ev: MessageEvent) => void;
    // 仅在真正关闭时视为失败。CONNECTING 重连中的 error 是 EventSource 常态，
    // 若也 onError → FE 每 6s 强制重建订阅 → 丢 turn.plan / playground_run。
    es.onerror = (err) => {
      if (es.readyState === EventSource.CLOSED) {
        options?.onError?.(err);
      }
    };
    es.onopen = () => options?.onOpen?.();

    return () => {
      es.close();
    };
  },
};
