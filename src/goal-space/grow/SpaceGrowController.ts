/**
 * Space Builder Device Worker：发 Start 命令 + 订 Envelope + 真机回传。
 * 编排在服务端 BuilderOrchestrator；本文件不 while-tick。
 */

import type {
  GoalSpaceBuilderEnvelopeDto,
  GoalSpaceBuilderRunDetailDto,
  GoalSpaceClient,
} from '../../api/goal-space/client.js';
import type { DeviceVerifyPort } from './DeviceVerifyPort.js';

export type LibraryCaseInput = {
  caseId: string;
  title: string;
  path?: string[];
  preconditions?: string;
  stepsText: string;
  expectedText: string;
  priority?: string;
};

export type SpaceGrowChatMessage = {
  role: 'system' | 'user' | 'agent';
  eventType: string;
  text: string;
  at?: string;
  collapsedByDefault?: boolean;
};

export type SpaceGrowCallbacks = {
  onSnapshot: (run: GoalSpaceBuilderRunDetailDto) => void;
  onChat?: (msg: SpaceGrowChatMessage) => void;
  onCaseChange?: (caseId: string) => void;
  onStatus?: (text: string) => void;
  /** 协议回传：业务侧自行落盘（含 spaceId）；goal-space 不权威持久化 */
  onFeatureBindingsExport?: (
    exportBundle: NonNullable<
      GoalSpaceBuilderRunDetailDto['featureBindingsExport']
    >,
  ) => void;
  isPaused: () => boolean;
  signal: AbortSignal;
};

export type RunSpaceGrowInput = {
  client: GoalSpaceClient;
  device: DeviceVerifyPort;
  spaceId: string;
  sessionId: string;
  libraryCases: LibraryCaseInput[];
  maxDeviceRounds?: number;
  callbacks: SpaceGrowCallbacks;
};

/** Envelope → 聊天旁路 */
export function envelopesToChat(
  envelopes: GoalSpaceBuilderEnvelopeDto[],
): SpaceGrowChatMessage[] {
  const out: SpaceGrowChatMessage[] = [];
  for (const env of envelopes) {
    const kind = env.summary?.kind ?? env.groupId;
    const text = env.summary?.text ?? kind;
    if (kind === 'verify_pending') {
      out.push({
        role: 'system',
        eventType: 'space_builder.verify_pending',
        text: `真机待执行：${text}`,
      });
    } else if (kind === 'verify_settled') {
      out.push({
        role: 'system',
        eventType: 'space_builder.verify',
        text: `真机结果：${text}`,
        collapsedByDefault: text.length > 160,
      });
    } else if (kind === 'propose_round_settled') {
      const prompt = env.summary?.llmPrompt?.trim();
      if (prompt) {
        out.push({
          role: 'user',
          eventType: 'space_builder.propose_prompt',
          text: prompt,
          collapsedByDefault: prompt.length > 160,
        });
      }
      out.push({
        role: 'agent',
        eventType: 'space_builder.proposal',
        text: `提案：${text}`,
        collapsedByDefault: text.length > 160,
      });
    } else if (kind === 'graph_grown') {
      out.push({
        role: 'system',
        eventType: 'space_builder.commit',
        text: `合图 ${text}`,
      });
    } else if (kind === 'case_finished') {
      out.push({
        role: 'system',
        eventType: 'space_builder.case_advance',
        text: `结案 ${text}`,
      });
    } else if (kind === 'feature_bindings') {
      out.push({
        role: 'system',
        eventType: 'space_builder.feature_bindings',
        text: `featureBindings 已产出（业务落盘）：${text}`,
      });
    } else if (kind === 'compile_done') {
      out.push({
        role: 'system',
        eventType: 'space_builder.compile',
        text: `soft compile：${text}`,
      });
    } else if (kind === 'feedback') {
      out.push({
        role: 'system',
        eventType: 'space_builder.feedback',
        text,
        collapsedByDefault: text.length > 160,
      });
    }
  }
  return out;
}

/** @deprecated 旧 turns 聊天；保留导出以免外部引用断裂 */
export function builderTurnsToChat(
  _turns: unknown[],
): SpaceGrowChatMessage[] {
  return [];
}

/**
 * 创建 CorpusRun；SSE 实时灌聊天；仅在 verify_pending 时做 Device Worker。
 */
export async function runSpaceGrow(
  input: RunSpaceGrowInput,
): Promise<GoalSpaceBuilderRunDetailDto> {
  const {
    client,
    device,
    spaceId,
    sessionId,
    libraryCases,
    maxDeviceRounds = 400,
    callbacks,
  } = input;
  const { signal, isPaused, onSnapshot, onChat, onCaseChange, onStatus, onFeatureBindingsExport } =
    callbacks;

  let lastExportSig = '';
  const pushSnapshot = (run: GoalSpaceBuilderRunDetailDto) => {
    onSnapshot(run);
    const exp = run.featureBindingsExport;
    if (!exp?.featureBindings?.length) return;
    const sig = `${exp.featureBindings.length}:${exp.featureBindings
      .map((b) => `${b.caseId}|${b.feature}|${b.ref.type}`)
      .join(';')}`;
    if (sig === lastExportSig) return;
    lastExportSig = sig;
    onFeatureBindingsExport?.(exp);
  };

  const throwIfAborted = async (runId?: string) => {
    if (!signal.aborted) return;
    if (runId) {
      await client.cancelBuilderRun(spaceId, runId).catch(() => undefined);
    }
    throw new Error('已停止');
  };

  const liveScreen = await device.captureLiveScreen();
  const created = await client.createBuilderRun(spaceId, {
    mode: 'llm',
    sessionId,
    libraryCases,
    maxCases: libraryCases.length,
    liveScreen,
  });
  pushSnapshot(created);
  onStatus?.(
    `从用例库拉取 ${libraryCases.length} 条，服务端编排生长…`,
  );

  let cursor = 0;
  const seenEnvelopeIds = new Set<string>();
  const applyEnvelopes = (envs: GoalSpaceBuilderEnvelopeDto[] | undefined) => {
    if (!envs?.length) return;
    const fresh: GoalSpaceBuilderEnvelopeDto[] = [];
    for (const env of envs) {
      if (env.cursor > cursor) cursor = env.cursor;
      if (seenEnvelopeIds.has(env.envelopeId)) continue;
      seenEnvelopeIds.add(env.envelopeId);
      fresh.push(env);
    }
    for (const msg of envelopesToChat(fresh)) onChat?.(msg);
  };

  let latestPending = created.pendingDevice;
  let latestAwaiting = Boolean(created.awaitingDevice);
  let latestStatus = created.status;

  const closeSse = client.subscribeBuilderEvents(
    spaceId,
    created.runId,
    {
      onEnvelope: (env) => applyEnvelopes([env]),
      onSnapshot: (snap) => {
        latestAwaiting = Boolean(snap.awaitingDevice);
        latestPending = snap.pendingDevice as GoalSpaceBuilderRunDetailDto['pendingDevice'];
        if (snap.status) latestStatus = snap.status as GoalSpaceBuilderRunDetailDto['status'];
        if (snap.caseId) onCaseChange?.(snap.caseId);
        if (snap.draftStats) {
          onStatus?.(
            `生长中… ${snap.status ?? 'running'} · S=${snap.draftStats.states} E=${snap.draftStats.edges}`,
          );
        }
      },
    },
    0,
  );

  const cleanup = () => {
    try {
      closeSse();
    } catch {
      /* ignore */
    }
  };
  signal.addEventListener('abort', cleanup, { once: true });

  let finished: GoalSpaceBuilderRunDetailDto = created;
  let shownCaseId = libraryCases[0]?.caseId ?? null;
  if (shownCaseId) onCaseChange?.(shownCaseId);

  try {
    for (let i = 0; i < maxDeviceRounds; i++) {
      await throwIfAborted(created.runId);
      while (isPaused()) {
        await throwIfAborted(created.runId);
        await new Promise((r) => setTimeout(r, 120));
      }

      finished = await client.getBuilderRun(spaceId, created.runId);
      pushSnapshot(finished);
      latestPending = finished.pendingDevice ?? latestPending;
      latestAwaiting =
        finished.awaitingDevice === true || Boolean(finished.pendingDevice);
      latestStatus = finished.status;

      if (latestStatus !== 'running') break;

      const pending = finished.pendingDevice ?? latestPending;
      const awaiting =
        latestAwaiting ||
        finished.episode?.status === 'sample_verify' ||
        Boolean(pending);

      if (awaiting && pending) {
        const kind = (pending.kind ?? 'extend') as
          | 'explore'
          | 'extend'
          | 'merge';
        const cmds = pending.commands ?? [];
        onChat?.({
          role: 'system',
          eventType:
            kind === 'explore' ? 'space_builder.explore' : 'space_builder.verify',
          text: `${kind}：${cmds.join(' → ') || '(观察屏，无 midscene)'}`,
        });

        const verified = await device.execute({
          kind,
          commands: cmds,
          observeOnly: cmds.length === 0 && kind !== 'explore',
          committedDelta: finished.episode?.pendingProposal?.delta,
        });

        latestPending = undefined;
        latestAwaiting = false;

        const reported = await client.reportBuilderDevice(
          spaceId,
          created.runId,
          {
            observation: verified.observation,
            liveScreen: verified.liveScreen,
          },
        );
        pushSnapshot(reported);

        const runningCaseId = reported.episode?.caseCursor.caseId;
        if (runningCaseId && runningCaseId !== shownCaseId) {
          shownCaseId = runningCaseId;
          onCaseChange?.(runningCaseId);
        }
        onStatus?.(
          `生长中${isPaused() ? '（已暂停）' : ''}… case=${runningCaseId ?? '—'} · ${reported.episode?.status ?? reported.status} · Q=${reported.queueRemaining ?? 0} · S=${reported.draftStats?.states ?? 0} E=${reported.draftStats?.edges ?? 0}`,
        );
        finished = reported;
        continue;
      }

      // 等待服务端 pump / SSE：短轮询投影
      await new Promise((r) => setTimeout(r, 150));
    }
  } finally {
    cleanup();
  }

  finished = await client.getBuilderRun(spaceId, created.runId);
  pushSnapshot(finished);
  return finished;
}
