import type { TestLoopStatus } from '../../types/console';

const PHASE_LABELS: Record<string, string> = {
  idle: '空闲',
  pending: '待执行',
  running: '执行中',
  prepare: 'Prepare',
  act: 'Act',
  judge: 'Judge',
  awaiting_approval: '待审批',
  completed: '完成',
  failed: '失败',
  aborted: '已中止',
  on_demand: '按需采样',
};

interface Props {
  status: TestLoopStatus | null;
}

export function TestLoopStatusPanel({ status }: Props) {
  if (!status) {
    return (
      <section className="omc-section omc-testloop">
        <h3>最近一步</h3>
        <p className="omc-muted">选择 Case 并执行步骤后显示</p>
      </section>
    );
  }

  const phase = status.phase ?? 'idle';

  return (
    <section className="omc-section omc-testloop">
      <h3>最近一步</h3>
      <div className="omc-testloop-header">
        <span className={`omc-phase-badge phase-${phase}`}>
          {PHASE_LABELS[phase] ?? phase}
        </span>
        {status.verdict && (
          <span className={`omc-verdict verdict-${status.verdict}`}>
            {status.verdict}
          </span>
        )}
        {status.stepId && (
          <span className="omc-muted">
            {status.stepId}
            {status.stepOrder != null ? ` (#${status.stepOrder})` : ''}
          </span>
        )}
      </div>

      {status.reason && <p className="omc-muted">{status.reason}</p>}

      {status.judge && (
        <div className="omc-judge">
          <strong>Judge</strong>
          <span className={status.judge.pass ? 'omc-pass' : 'omc-fail'}>
            {status.judge.pass ? 'PASS' : 'FAIL'}
          </span>
          {status.judge.reason && (
            <p className="omc-muted">{status.judge.reason}</p>
          )}
        </div>
      )}

      <details>
        <summary>原始 JSON</summary>
        <pre className="omc-json">{JSON.stringify(status, null, 2)}</pre>
      </details>
    </section>
  );
}
