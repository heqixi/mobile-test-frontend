import type { useOrchestrator } from '../../hooks/useOrchestrator';

type Orchestrator = ReturnType<typeof useOrchestrator>;

/**
 * Agent 域可视化：健康、最近 InstructionResult（来自 Case step → Agent）。
 * 左侧 Playground 仍是 freeform 直控，不进 Episode。
 */
export function AgentVizPanel(props: Orchestrator) {
  const {
    agentOk,
    lastInstructionResult,
    caseRun,
    session,
    loading,
  } = props;

  return (
    <div className="omc-viz-body">
      <section className="omc-section">
        <h3>说明</h3>
        <p className="omc-muted">
          Case <code>step/next</code> 会调用 Agent{' '}
          <code>run_instruction</code>，结果落在本面板。左侧 Playground
          是 Executor freeform，不进入 Agent Episode。
        </p>
        {!agentOk && (
          <p className="omc-muted">
            当前后端默认 Agent stub（步步 satisfied），便于 Case
            可视化；接入真实 Agent 服务后此处会显示真实 Judge / turns。
          </p>
        )}
      </section>

      <section className="omc-section">
        <h3>关联 Run</h3>
        {session && caseRun ? (
          <div className="omc-case-meta">
            <span>
              case <strong>{caseRun.caseId}</strong>
            </span>
            <span>
              run <strong>{caseRun.runId.slice(0, 8)}…</strong>
            </span>
            <span className={`omc-phase-badge phase-${caseRun.status}`}>
              {caseRun.status}
            </span>
            {caseRun.activeEpisodeId && (
              <span>
                active episode {caseRun.activeEpisodeId.slice(0, 8)}…
              </span>
            )}
          </div>
        ) : (
          <p className="omc-muted">
            先在「Case 可视化」选择用例并执行步骤
          </p>
        )}
      </section>

      <section className="omc-section">
        <h3>最近 InstructionResult</h3>
        {loading && <p className="omc-muted">执行中…</p>}
        {!lastInstructionResult ? (
          <p className="omc-muted">尚无结果 — 在 Case 视图点「下一步」</p>
        ) : (
          <>
            <div className="omc-testloop-header">
              <span
                className={`omc-phase-badge phase-${lastInstructionResult.status}`}
              >
                {lastInstructionResult.status}
              </span>
              <span
                className={
                  lastInstructionResult.satisfied ? 'omc-pass' : 'omc-fail'
                }
              >
                {lastInstructionResult.satisfied ? 'satisfied' : 'unsatisfied'}
              </span>
            </div>
            <p className="omc-muted">{lastInstructionResult.reason}</p>
            <dl className="omc-kv">
              <div>
                <dt>episodeId</dt>
                <dd>
                  <code>{lastInstructionResult.episodeId}</code>
                </dd>
              </div>
              <div>
                <dt>instructionId</dt>
                <dd>
                  <code>{lastInstructionResult.instructionId}</code>
                </dd>
              </div>
              <div>
                <dt>finishedAt</dt>
                <dd>{lastInstructionResult.finishedAt}</dd>
              </div>
              <div>
                <dt>turns</dt>
                <dd>{lastInstructionResult.turns?.length ?? 0}</dd>
              </div>
            </dl>
            <details>
              <summary>完整 JSON</summary>
              <pre className="omc-json">
                {JSON.stringify(lastInstructionResult, null, 2)}
              </pre>
            </details>
          </>
        )}
      </section>
    </div>
  );
}
