import type { StepResult } from '../../api/types';
import { agentClient } from '../../api/agent/client';
import type {
  AgentChatMessage,
  OrchestratorSession,
} from '../../types/console';
import { PlaygroundSDK } from '@midscene/playground';
import { UniversalPlayground } from '@midscene/visualizer';
import { ConfigProvider, theme } from 'antd';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
} from 'react';
import type { GuidedCaptureApi } from '../goal-space/useGuidedCapture';

interface OrchestrateLogItem {
  id: string;
  role: 'user' | 'system';
  text: string;
  verdict?: string;
}

interface PlaygroundExternalRun {
  id: string;
  command: string;
  actionKind?: string;
  maxActions?: number;
}

interface Props {
  /** Midscene PlaygroundServer base URL（含 /execute /status） */
  playgroundUrl: string;
  playgroundOk: boolean | null;
  session: OrchestratorSession | null;
  steps?: Array<{ order: number; content: string }>;
  orchestrateLoading?: boolean;
  onOrchestrateNext: (prompt?: string) => Promise<StepResult>;
  /** Agent Loop SSE → 编排对话流 */
  agentChatMessages?: AgentChatMessage[];
  agentLoading?: boolean;
  agentSseOk?: boolean;
  onClearAgentChat?: () => void;
  /** Agent act_nl → UniversalPlayground externalRunRequest */
  playgroundExternalRun?: PlaygroundExternalRun | null;
  onPlaygroundExternalRunConsumed?: () => void;
  /** Space Builder explore 等：本地等待 Playground 执行结果（非 agent SSE） */
  onPlaygroundExternalRunResult?: (
    id: string,
    result: { ok: boolean; error?: string; durationMs?: number },
  ) => void;
  /** Goal Space GuidedCapture：Playground aiAct 后自动生长图 */
  guidedCaptureRef?: MutableRefObject<GuidedCaptureApi | null>;
  /**
   * full：控机+Agent 同列（旧布局）
   * playground：仅控机（左列下半）
   * agent：仅 Agent 对话流（中间列）
   */
  pane?: 'full' | 'playground' | 'agent';
}

function FoldableText({
  text,
  collapsedByDefault = false,
}: {
  text: string;
  collapsedByDefault?: boolean;
}) {
  const [expanded, setExpanded] = useState(!collapsedByDefault);
  // 短于预览窗则无需折叠；避免点「展开全文」内容却不变
  if (text.length <= 160) {
    return <pre className="omc-agent-chat-text">{text}</pre>;
  }
  const preview = `${text.slice(0, 160).trimEnd()}…`;
  return (
    <div className="omc-foldable">
      <pre className="omc-agent-chat-text">{expanded ? text : preview}</pre>
      <button
        type="button"
        className="omc-fold-toggle"
        onClick={() => setExpanded((v) => !v)}
      >
        {expanded ? '收起' : '展开全文'}
      </button>
    </div>
  );
}

/**
 * 思考气泡：流式时强制展开；结束后自动折叠，可手动再打开。
 */
function ThinkingFoldableText({
  text,
  streaming,
}: {
  text: string;
  streaming: boolean;
}) {
  const [expanded, setExpanded] = useState(true);
  const wasStreaming = useRef(streaming);

  useEffect(() => {
    if (streaming) {
      setExpanded(true);
    } else if (wasStreaming.current) {
      // 刚收到 ended → 自动折叠
      setExpanded(false);
    }
    wasStreaming.current = streaming;
  }, [streaming]);

  const empty = !text.trim();
  const previewLen = 96;
  const showFull = streaming || expanded;
  const preview = empty
    ? '（无思考内容）'
    : text.length <= previewLen
      ? text
      : `${text.slice(0, previewLen).trimEnd()}…`;

  return (
    <div className="omc-foldable omc-thinking-foldable">
      <pre className="omc-agent-chat-text omc-thinking-text">
        {showFull
          ? empty && streaming
            ? '思考中…'
            : text || (streaming ? '思考中…' : '')
          : preview}
      </pre>
      {!streaming && text.trim() ? (
        <button
          type="button"
          className="omc-fold-toggle"
          onClick={() => setExpanded((v) => !v)}
        >
          {expanded ? '收起思考' : '展开思考'}
        </button>
      ) : null}
    </div>
  );
}

/** 给 Agent 只回传一句话结果，去掉 Midscene dump */
function summarizePlaygroundResult(raw: unknown): string | null {
  if (raw == null) return null;
  if (typeof raw === 'string') {
    const t = raw.trim();
    return t || null;
  }
  if (typeof raw !== 'object') return String(raw);
  const obj = raw as Record<string, unknown>;
  if (typeof obj.result === 'string' && obj.result.trim()) {
    return obj.result.trim();
  }
  if (obj.result && typeof obj.result === 'object') {
    const inner = obj.result as Record<string, unknown>;
    if (typeof inner.result === 'string' && inner.result.trim()) {
      return inner.result.trim();
    }
  }
  if (typeof obj.message === 'string' && obj.message.trim()) {
    return obj.message.trim();
  }
  return null;
}

function extractPlaygroundErrorText(errVal: unknown): string | undefined {
  if (errVal == null || errVal === false || errVal === '') return undefined;
  if (typeof errVal === 'string') {
    const t = errVal.trim();
    return t || undefined;
  }
  if (typeof errVal === 'object') {
    const obj = errVal as {
      message?: unknown;
      error?: unknown;
      cause?: { message?: unknown };
      name?: unknown;
    };
    if (typeof obj.message === 'string' && obj.message.trim()) {
      return obj.message.trim();
    }
    if (typeof obj.error === 'string' && obj.error.trim()) {
      return obj.error.trim();
    }
    if (
      obj.cause &&
      typeof obj.cause === 'object' &&
      typeof obj.cause.message === 'string' &&
      obj.cause.message.trim()
    ) {
      return obj.cause.message.trim();
    }
    // Abort / APIUserAbortError 常被序列化成几乎空的对象
    const name = typeof obj.name === 'string' ? obj.name : '';
    if (/abort/i.test(name)) {
      return 'Request was aborted (act timeout or cancelled)';
    }
    try {
      const s = JSON.stringify(errVal);
      if (s && s !== '{}' && s !== 'null') return s;
    } catch {
      /* ignore */
    }
    return 'Unknown Midscene error (empty error object)';
  }
  return String(errVal);
}

function extractActPrompt(value: unknown): string | null {
  if (typeof value === 'string' && value.trim()) return value.trim();
  if (value && typeof value === 'object') {
    const v = value as Record<string, unknown>;
    if (typeof v.prompt === 'string' && v.prompt.trim()) return v.prompt.trim();
    if (typeof v.value === 'string' && v.value.trim()) return v.value.trim();
    if (v.value && typeof v.value === 'object') {
      const inner = v.value as Record<string, unknown>;
      if (typeof inner.prompt === 'string' && inner.prompt.trim()) {
        return inner.prompt.trim();
      }
    }
  }
  return null;
}

function isGuidedActAction(actionType: string, value?: unknown): boolean {
  const types = [actionType];
  if (value && typeof value === 'object' && 'type' in value) {
    types.push(String((value as { type?: unknown }).type ?? ''));
  }
  return types.some((raw) => {
    const t = raw.toLowerCase().replace(/[_-]/g, '');
    return t === 'aiact' || t === 'act' || t === 'aiaction';
  });
}

/**
 * 控机（UniversalPlayground）与 Agent/编排对话流。
 * pane=playground | agent：分列独占；full：同列上下分栏。
 */
export function PlaygroundChatPanel({
  playgroundUrl,
  playgroundOk,
  session,
  steps = [],
  orchestrateLoading = false,
  onOrchestrateNext,
  agentChatMessages = [],
  agentLoading = false,
  agentSseOk = false,
  onClearAgentChat,
  playgroundExternalRun = null,
  onPlaygroundExternalRunConsumed,
  onPlaygroundExternalRunResult,
  guidedCaptureRef,
  pane = 'full',
}: Props) {
  const [ready, setReady] = useState(false);
  const [orchestratePrompt, setOrchestratePrompt] = useState('');
  const [orchestrateLog, setOrchestrateLog] = useState<OrchestrateLogItem[]>([]);
  const [orchestrateError, setOrchestrateError] = useState<string | null>(null);
  const [playgroundShare, setPlaygroundShare] = useState(0.48);
  const [externalRunRequest, setExternalRunRequest] = useState<{
    id: string;
    value: { type: string; prompt: string };
    displayContent: string;
    reportDisplay: { type: string; prompt: string };
  } | null>(null);
  const streamRef = useRef<HTMLDivElement>(null);
  const splitRef = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const pendingAgentRunIdRef = useRef<string | null>(null);
  /** Agent 点击类动作：注入到下一次 Playground aiAct options（若 SDK/服务端支持） */
  const pendingMaxActionsRef = useRef<number | undefined>(undefined);

  const playgroundSDK = useMemo(() => {
    if (!playgroundUrl) return null;
    const sdk = new PlaygroundSDK({
      type: 'remote-execution',
      serverUrl: playgroundUrl,
    });
    const originalExecute = sdk.executeAction.bind(sdk);
    sdk.executeAction = async (actionType, value, options) => {
      const agentRunId = pendingAgentRunIdRef.current;
      const maxActions = pendingMaxActionsRef.current;
      pendingMaxActionsRef.current = undefined;
      const startedAt = Date.now();
      // 每次执行时读最新 ref，避免 SDK 闭包过期
      const guided = guidedCaptureRef?.current ?? null;
      const actLike = isGuidedActAction(String(actionType), value);
      const actionText = extractActPrompt(value);
      const fromKeyframeId = guided?.peekFromId?.() ?? null;

      if (actLike && !guided?.enabled) {
        console.warn(
          '[playground] guided skip: Goal Space 会话未就绪（请在目标采样页开启会话并标记关键帧）',
          {
            actionType,
            guidedPresent: Boolean(guided),
            enabled: guided?.enabled,
          },
        );
      }

      console.log('[playground] executeAction', {
        actionType,
        prompt: actionText,
        agentRunId,
        maxActions,
        guidedEnabled: guided?.enabled,
        fromKeyframeId,
      });
      try {
        const result = await originalExecute(actionType, value, {
          ...options,
          ...(maxActions !== undefined ? { maxActions } : {}),
        } as typeof options);
        const resultObj =
          result && typeof result === 'object' && result !== null
            ? (result as {
                error?: unknown;
                errorMessage?: unknown;
                message?: unknown;
              })
            : null;
        const errVal = resultObj?.error;
        // Midscene 常把真实文案放在 errorMessage，error 序列化成空对象 {}
        const fromErrorMessage =
          typeof resultObj?.errorMessage === 'string' &&
          resultObj.errorMessage.trim()
            ? resultObj.errorMessage.trim()
            : undefined;
        const fromMessage =
          typeof resultObj?.message === 'string' && resultObj.message.trim()
            ? resultObj.message.trim()
            : undefined;
        const fromError = extractPlaygroundErrorText(errVal);
        const errorText =
          fromErrorMessage ||
          fromMessage ||
          (fromError &&
          fromError !== 'Unknown Midscene error (empty error object)'
            ? fromError
            : undefined);
        const hasError = Boolean(
          errorText ||
            (errVal != null && errVal !== '' && errVal !== false),
        );
        console.log('[playground] executeAction result', {
          actionType,
          ok: !hasError,
        });
        if (agentRunId) {
          pendingAgentRunIdRef.current = null;
          onPlaygroundExternalRunResult?.(agentRunId, {
            ok: !errorText,
            durationMs: Date.now() - startedAt,
            error: errorText,
          });
          // Space Builder 本地 id 不以 agent SSE 结算
          if (!agentRunId.startsWith('sb_explore_')) {
            await agentClient
              .completePlaygroundRun(agentRunId, {
                ok: !errorText,
                durationMs: Date.now() - startedAt,
                result: summarizePlaygroundResult(result),
                error: errorText,
              })
              .catch(() => undefined);
          }
        }
        const guidedAfter = guidedCaptureRef?.current ?? guided;
        if (actLike && actionText && guidedAfter?.enabled) {
          const reconcile = await guidedAfter
            .afterAiAct({
              actionText,
              midsceneOk: !hasError,
              fromKeyframeId: fromKeyframeId || guidedAfter.peekFromId(),
            })
            .catch((e) => {
              console.error('[playground] guided afterAiAct error', e);
              return null;
            });
          console.log('[playground] guided reconcile', reconcile?.decision);
        } else if (actLike && actionText) {
          console.warn('[playground] guided not run after act', {
            enabled: guidedAfter?.enabled,
          });
        }
        return result;
      } catch (error) {
        if (agentRunId) {
          pendingAgentRunIdRef.current = null;
          const errMsg =
            error instanceof Error ? error.message : String(error);
          onPlaygroundExternalRunResult?.(agentRunId, {
            ok: false,
            durationMs: Date.now() - startedAt,
            error: errMsg,
          });
          if (!agentRunId.startsWith('sb_explore_')) {
            await agentClient
              .completePlaygroundRun(agentRunId, {
                ok: false,
                durationMs: Date.now() - startedAt,
                error: errMsg,
              })
              .catch(() => undefined);
          }
        }
        const guidedAfter = guidedCaptureRef?.current ?? guided;
        if (actLike && actionText && guidedAfter?.enabled) {
          await guidedAfter
            .afterAiAct({
              actionText,
              midsceneOk: false,
              fromKeyframeId,
            })
            .catch(() => undefined);
        }
        throw error;
      }
    };
    return sdk;
  }, [playgroundUrl, guidedCaptureRef, onPlaygroundExternalRunResult]);

  useEffect(() => {
    if (!playgroundExternalRun?.id || !playgroundExternalRun.command) return;
    pendingAgentRunIdRef.current = playgroundExternalRun.id;
    pendingMaxActionsRef.current = playgroundExternalRun.maxActions;
    setExternalRunRequest({
      id: playgroundExternalRun.id,
      value: { type: 'aiAct', prompt: playgroundExternalRun.command },
      displayContent: `${
        playgroundExternalRun.id.startsWith('sb_explore_')
          ? '[Space Builder · explore]'
          : '[Agent]'
      } ${playgroundExternalRun.command}${
        playgroundExternalRun.actionKind
          ? ` · ${playgroundExternalRun.actionKind}`
          : ''
      }`,
      reportDisplay: {
        type: 'aiAct',
        prompt: playgroundExternalRun.command,
      },
    });
    onPlaygroundExternalRunConsumed?.();
  }, [playgroundExternalRun, onPlaygroundExternalRunConsumed]);

  useEffect(() => {
    let cancelled = false;
    const probe = async () => {
      if (!playgroundSDK) {
        setReady(false);
        return;
      }
      try {
        await playgroundSDK.checkStatus();
        if (!cancelled) setReady(true);
      } catch {
        if (!cancelled) setReady(false);
      }
    };
    void probe();
    // Playground 晚启动 / 短暂断开时自动重试
    const timer = setInterval(() => {
      if (!cancelled) void probe();
    }, 4000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [playgroundSDK, playgroundOk]);

  useEffect(() => {
    const el = streamRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [agentChatMessages, orchestrateLog]);

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!dragging.current || !splitRef.current) return;
      const rect = splitRef.current.getBoundingClientRect();
      const next = (e.clientY - rect.top) / rect.height;
      setPlaygroundShare(Math.min(0.78, Math.max(0.22, next)));
    };
    const onUp = () => {
      dragging.current = false;
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, []);

  const plannedStep = useMemo(() => {
    if (!session || !steps.length) return null;
    return (
      steps.find((s) => s.order === session.stepCursor) ??
      steps[session.stepCursor] ??
      null
    );
  }, [session, steps]);

  const submitOrchestrate = useCallback(async () => {
    if (!session || orchestrateLoading) return;
    const prompt = orchestratePrompt.trim();
    const display =
      prompt ||
      plannedStep?.content ||
      `step/next @ cursor ${session.stepCursor}`;

    setOrchestrateError(null);
    setOrchestrateLog((prev) => [
      ...prev,
      {
        id: `u-${Date.now()}`,
        role: 'user',
        text: prompt
          ? `编排下一步（覆盖指令）: ${prompt}`
          : `编排下一步（使用用例步骤）: ${display}`,
      },
    ]);

    try {
      const result = await onOrchestrateNext(prompt || undefined);
      const verdict = result.verdict ?? 'unknown';
      const stepId = result.session.currentStepId ?? '—';
      setOrchestrateLog((prev) => [
        ...prev,
        {
          id: `s-${Date.now()}`,
          role: 'system',
          text: `verdict=${verdict} · step=${stepId} · cursor=${result.session.stepCursor}`,
          verdict,
        },
      ]);
      setOrchestratePrompt('');
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setOrchestrateError(message);
      setOrchestrateLog((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'system',
          text: `失败: ${message}`,
          verdict: 'failed',
        },
      ]);
    }
  }, [
    session,
    orchestrateLoading,
    orchestratePrompt,
    plannedStep,
    onOrchestrateNext,
  ]);

  const playgroundOnline = playgroundOk === true && playgroundSDK && ready;

  /** CLI freeform / grow walk：仅镜像「正在执行」的一步，不堆历史（历史留给下方 agent 流里的非控机消息） */
  const isDeviceMirrorEvent = (t: string) =>
    t === 'executor.freeform' ||
    t === 'space_builder.walk' ||
    t === 'space_builder.verify_pending' ||
    t === 'space_builder.verify' ||
    t.startsWith('space_builder.walk');

  const deviceMirrorMessages = useMemo(() => {
    // 从最新往前找：未结算的 verify_pending 才算「当前」；已 verify / freeform 完成则不展示
    for (let i = agentChatMessages.length - 1; i >= 0; i--) {
      const m = agentChatMessages[i];
      const t = m.eventType ?? '';
      if (!isDeviceMirrorEvent(t)) continue;
      if (t === 'space_builder.verify_pending') return [m];
      // 最近一条已是结果/完成态 → 当前无控机中的动作
      return [];
    }
    return [];
  }, [agentChatMessages]);

  /** 采样/Agent 对话：保留历史；控机类事件不进此流（避免与上方面板重复堆日志） */
  const agentStreamMessages = useMemo(
    () =>
      agentChatMessages.filter((m) => !isDeviceMirrorEvent(m.eventType ?? '')),
    [agentChatMessages],
  );

  const showPlayground = pane === 'full' || pane === 'playground';
  const showAgent = pane === 'full' || pane === 'agent';
  const splitLayout = pane === 'full';

  const playgroundPane = (
    <div
      className="omc-chat-playground-pane"
      style={splitLayout ? { flex: `${playgroundShare} 1 0` } : undefined}
    >
      {deviceMirrorMessages.length > 0 ? (
        <div className="omc-device-mirror-log" aria-label="当前远端控机">
          <p className="omc-muted omc-device-mirror-title">
            当前控机（grow walk / CLI）
          </p>
          {deviceMirrorMessages.map((item) => (
            <div
              key={item.id}
              className="omc-orchestrate-log-item omc-agent-chat-item"
              data-role={item.role}
              data-verdict={item.verdict}
            >
              <div className="omc-agent-chat-meta">
                <span>{item.role}</span>
                {item.eventType && <code>{item.eventType}</code>}
                <span className="omc-muted">{item.at.slice(11, 19)}</span>
              </div>
              <FoldableText text={item.text} collapsedByDefault={false} />
            </div>
          ))}
        </div>
      ) : null}
      {playgroundOnline ? (
        <>
          <span className="omc-muted omc-playground-url">
            直接控机 → {playgroundUrl}
          </span>
          <ConfigProvider
            theme={{
              algorithm: theme.defaultAlgorithm,
              token: { borderRadius: 8 },
            }}
          >
            <UniversalPlayground
              playgroundSDK={playgroundSDK}
              dryMode={false}
              showContextPreview={false}
              className="omc-universal-playground"
              branding={{
                title: 'Device Agent',
              }}
              config={{
                serverMode: true,
                layout: 'vertical',
                showVersionInfo: false,
                showEnvConfigReminder: false,
                showClearButton: true,
                showSystemMessageHeader: false,
                persistMessages: false,
                enableScrollToBottom: true,
                deviceType: 'android',
                externalRunRequest,
                promptInputChrome: {
                  variant: 'minimal',
                  placeholder: '用自然语言操作设备，例如：点击底部输入框',
                  primaryActionLabel: '发送',
                },
                executionFlow: {
                  collapsible: true,
                  label: '执行过程',
                },
              }}
            />
          </ConfigProvider>
        </>
      ) : (
        <div className="omc-playground-chat-offline">
          <p className="omc-muted">
            {playgroundOk !== true || !playgroundSDK
              ? 'Playground API 未就绪。请确认 executor:serve 已启动。'
              : '正在连接 Playground…'}
          </p>
        </div>
      )}
    </div>
  );

  const agentPane = (
    <div
      className="omc-chat-stream-pane"
      style={splitLayout ? { flex: `${1 - playgroundShare} 1 0` } : undefined}
    >
      <p className="omc-orchestrate-hint">
        编排下一步 / Agent 对话流
        {session ? (
          <>
            {' · '}
            session <code>{session.sessionId.slice(0, 8)}</code>
            {session.caseId ? (
              <>
                {' '}
                · case <code>{session.caseId}</code>
              </>
            ) : null}
            {' · '}
            cursor {session.stepCursor}
          </>
        ) : (
          <> · Case 编排可选；Agent 运行时 SSE 会写入下方</>
        )}
      </p>

      <div className="omc-orchestrate-log omc-agent-chat-log" ref={streamRef}>
        {orchestrateLog.length === 0 && agentStreamMessages.length === 0 && (
          <p className="omc-muted">
            Case「编排下一步」、Agent SSE，以及采样（grow）对话会显示在这里。超长消息默认折叠。
          </p>
        )}

        {orchestrateLog.map((item) => (
          <div
            key={item.id}
            className="omc-orchestrate-log-item"
            data-role={item.role}
            data-verdict={item.verdict}
          >
            <FoldableText
              text={item.text}
              collapsedByDefault={item.text.length > 280}
            />
          </div>
        ))}

        {agentStreamMessages.map((item) => (
          <div
            key={item.id}
            className="omc-orchestrate-log-item omc-agent-chat-item"
            data-role={item.role}
            data-verdict={item.verdict}
            data-streaming={
              item.role === 'thinking' && item.thinkingStreaming
                ? 'true'
                : undefined
            }
          >
            <div className="omc-agent-chat-meta">
              <span>
                {item.role === 'thinking'
                  ? item.thinkingStreaming
                    ? 'thinking…'
                    : 'thinking'
                  : item.role}
              </span>
              {item.eventType && <code>{item.eventType}</code>}
              <span className="omc-muted">{item.at.slice(11, 19)}</span>
            </div>
            {item.role === 'thinking' ? (
              <ThinkingFoldableText
                text={item.text}
                streaming={item.thinkingStreaming === true}
              />
            ) : (
              <FoldableText
                text={item.text}
                collapsedByDefault={item.collapsedByDefault === true}
              />
            )}
            {item.imageUrl && (
              <img
                className="omc-visual-evidence-thumb"
                src={item.imageUrl}
                alt="visual evidence"
              />
            )}
            {(item.fileUrl || item.localPath) && (
              <p className="omc-visual-evidence-path">
                <span className="omc-muted">本地文件 </span>
                <code title={item.localPath ?? item.fileUrl}>
                  {item.fileUrl ?? item.localPath}
                </code>
              </p>
            )}
          </div>
        ))}
      </div>

      {orchestrateError && <div className="omc-error">{orchestrateError}</div>}

      <div className="omc-orchestrate-input">
        <textarea
          className="omc-prompt"
          rows={2}
          value={orchestratePrompt}
          disabled={!session || orchestrateLoading}
          placeholder={
            plannedStep
              ? `可选：覆盖指令（默认用当前步）\n${plannedStep.content}`
              : '可选覆盖指令；留空则执行编排规划的下一步'
          }
          onChange={(e) => setOrchestratePrompt(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              void submitOrchestrate();
            }
          }}
        />
        <div className="omc-orchestrate-actions">
          <button
            type="button"
            className="omc-btn"
            disabled={
              agentChatMessages.length === 0 && orchestrateLog.length === 0
            }
            onClick={() => {
              setOrchestrateLog([]);
              onClearAgentChat?.();
            }}
          >
            清空对话流
          </button>
          <button
            type="button"
            className="omc-btn primary"
            disabled={!session || orchestrateLoading}
            onClick={() => void submitOrchestrate()}
          >
            {orchestrateLoading ? '编排中…' : '编排下一步'}
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <section
      className={`omc-playground-chat${
        pane !== 'full' ? ` omc-playground-chat-${pane}` : ''
      }`}
    >
      <div className="omc-playground-chat-header">
        <h3>
          {pane === 'playground'
            ? '控机'
            : pane === 'agent'
              ? 'Agent'
              : '对话'}
        </h3>
        <div className="omc-chat-status-row">
          {showPlayground ? (
            <span className="omc-playground-status" data-ok={playgroundOnline}>
              控机 {playgroundOnline ? '就绪' : '离线'}
            </span>
          ) : null}
          {showAgent ? (
            <>
              <span className="omc-playground-status" data-ok={agentSseOk}>
                Agent SSE {agentSseOk ? '已连接' : '未连接'}
              </span>
              {agentLoading ? (
                <span className="omc-muted">Agent 执行中…</span>
              ) : null}
            </>
          ) : null}
        </div>
      </div>

      {splitLayout ? (
        <div className="omc-chat-split" ref={splitRef}>
          {playgroundPane}
          <div
            className="omc-chat-v-resizer"
            role="separator"
            aria-orientation="horizontal"
            aria-label="调节控机与编排流高度"
            onMouseDown={(e) => {
              e.preventDefault();
              dragging.current = true;
              document.body.style.cursor = 'row-resize';
              document.body.style.userSelect = 'none';
            }}
          />
          {agentPane}
        </div>
      ) : showPlayground ? (
        playgroundPane
      ) : (
        agentPane
      )}
    </section>
  );
}
