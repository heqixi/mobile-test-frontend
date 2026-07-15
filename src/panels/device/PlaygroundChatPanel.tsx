import type { StepResult } from '../../api/types';
import type { OrchestratorSession } from '../../types/console';
import { PlaygroundSDK } from '@midscene/playground';
import { UniversalPlayground } from '@midscene/visualizer';
import { ConfigProvider, theme } from 'antd';
import { useCallback, useEffect, useMemo, useState } from 'react';

type SendMode = 'playground' | 'orchestrate';

interface OrchestrateLogItem {
  id: string;
  role: 'user' | 'system';
  text: string;
  verdict?: string;
}

interface Props {
  /** Midscene PlaygroundServer base URL（含 /execute /status） */
  playgroundUrl: string;
  playgroundOk: boolean | null;
  session: OrchestratorSession | null;
  steps?: Array<{ order: number; content: string }>;
  orchestrateLoading?: boolean;
  onOrchestrateNext: (prompt?: string) => Promise<StepResult>;
}

/**
 * 复用官方 UniversalPlayground（直接控机），
 * 并增加「编排下一步」：走 Console :4100 step/next + 当前 session。
 */
export function PlaygroundChatPanel({
  playgroundUrl,
  playgroundOk,
  session,
  steps = [],
  orchestrateLoading = false,
  onOrchestrateNext,
}: Props) {
  const [ready, setReady] = useState(false);
  const [sendMode, setSendMode] = useState<SendMode>('playground');
  const [orchestratePrompt, setOrchestratePrompt] = useState('');
  const [orchestrateLog, setOrchestrateLog] = useState<OrchestrateLogItem[]>([]);
  const [orchestrateError, setOrchestrateError] = useState<string | null>(null);

  const playgroundSDK = useMemo(() => {
    if (!playgroundUrl) return null;
    return new PlaygroundSDK({
      type: 'remote-execution',
      serverUrl: playgroundUrl,
    });
  }, [playgroundUrl]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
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
    })();
    return () => {
      cancelled = true;
    };
  }, [playgroundSDK, playgroundOk]);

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

  const modeSwitcher = (
    <div className="omc-send-mode" role="tablist" aria-label="发送模式">
      <button
        type="button"
        role="tab"
        className="omc-send-mode-btn"
        aria-selected={sendMode === 'playground'}
        data-active={sendMode === 'playground'}
        onClick={() => setSendMode('playground')}
      >
        直接控机
      </button>
      <button
        type="button"
        role="tab"
        className="omc-send-mode-btn"
        aria-selected={sendMode === 'orchestrate'}
        data-active={sendMode === 'orchestrate'}
        onClick={() => setSendMode('orchestrate')}
      >
        编排下一步
      </button>
    </div>
  );

  if (sendMode === 'orchestrate') {
    return (
      <div className="omc-playground-chat">
        <div className="omc-playground-chat-header">
          <h3>Playground</h3>
          {modeSwitcher}
        </div>
        <p className="omc-orchestrate-hint">
          {session ? (
            <>
              session <code>{session.sessionId.slice(0, 8)}</code>
              {session.caseId ? (
                <>
                  {' '}
                  · case <code>{session.caseId}</code>
                </>
              ) : null}
              {' '}
              · cursor {session.stepCursor}
              {plannedStep ? (
                <>
                  {' '}
                  · 当前步: {plannedStep.content.slice(0, 80)}
                  {plannedStep.content.length > 80 ? '…' : ''}
                </>
              ) : null}
            </>
          ) : (
            <>请先在右侧选择 case 并创建编排会话，再发送。</>
          )}
        </p>
        <div className="omc-orchestrate-log">
          {orchestrateLog.length === 0 && (
            <p className="omc-muted">
              发送后走 Console <code>POST /api/orchestrator/step/next</code>
              ；留空则使用用例规划步骤。
            </p>
          )}
          {orchestrateLog.map((item) => (
            <div
              key={item.id}
              className="omc-orchestrate-log-item"
              data-role={item.role}
              data-verdict={item.verdict}
            >
              {item.text}
            </div>
          ))}
        </div>
        {orchestrateError && <div className="omc-error">{orchestrateError}</div>}
        <div className="omc-orchestrate-input">
          <textarea
            className="omc-prompt"
            rows={3}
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
    );
  }

  if (playgroundOk !== true || !playgroundSDK) {
    return (
      <div className="omc-playground-chat omc-playground-chat-offline">
        <div className="omc-playground-chat-header">
          <h3>Playground</h3>
          {modeSwitcher}
        </div>
        <p className="omc-muted">
          Playground API 未就绪。请确认 <code>npm run executor:serve</code>{' '}
          已启动（会内嵌 PlaygroundServer :5800）。也可切换到「编排下一步」。
        </p>
      </div>
    );
  }

  if (!ready) {
    return (
      <div className="omc-playground-chat omc-playground-chat-offline">
        <div className="omc-playground-chat-header">
          <h3>Playground</h3>
          {modeSwitcher}
        </div>
        <p className="omc-muted">正在连接 Playground…</p>
      </div>
    );
  }

  return (
    <div className="omc-playground-chat">
      <div className="omc-playground-chat-header">
        <h3>Playground</h3>
        {modeSwitcher}
      </div>
      <span className="omc-muted omc-playground-url">→ {playgroundUrl}</span>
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
    </div>
  );
}
