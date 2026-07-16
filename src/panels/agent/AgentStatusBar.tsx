import { StopOutlined } from '@ant-design/icons';
import type { AgentHealthDto } from '../../types/console';

const PHASE_LABEL: Record<string, string> = {
  running: '运行中',
  offline: '离线',
  ready: '就绪',
  unknown: '…',
};

type Props = {
  agentOk: boolean | null;
  agentHealth: AgentHealthDto | null;
  activeInstructionId?: string | null;
  loading?: boolean;
  /** 紧凑条：用于 Instructions 标题旁 */
  variant?: 'section' | 'inline';
  onStop?: () => void;
};

/**
 * Agent 连接与运行状态（与 AgentVizPanel AgentStatusSection 同源逻辑）。
 */
export function AgentStatusBar(props: Props) {
  const {
    agentOk,
    agentHealth,
    activeInstructionId,
    loading = false,
    variant = 'section',
    onStop,
  } = props;

  const phase = loading
    ? 'running'
    : agentOk === false
      ? 'offline'
      : agentOk
        ? 'ready'
        : 'unknown';

  const meta = (
    <>
      <span className={`omc-phase-badge phase-${phase}`}>
        {PHASE_LABEL[phase] ?? phase}
      </span>
      {agentHealth?.openCodeUrl && (
        <span className="omc-agent-status-item">
          OpenCode <code>{agentHealth.openCodeUrl}</code>
          {agentHealth.llmReachable === false && (
            <span className="omc-fail"> unreachable</span>
          )}
          {agentHealth.llmReachable === true && (
            <span className="omc-pass"> up</span>
          )}
        </span>
      )}
      {agentHealth?.openCodeVersion && (
        <span className="omc-agent-status-item">
          ver {agentHealth.openCodeVersion}
        </span>
      )}
      {activeInstructionId && (
        <span className="omc-agent-status-item">
          active <code>{activeInstructionId.slice(0, 8)}…</code>
        </span>
      )}
    </>
  );

  if (variant === 'inline') {
    return (
      <div className="omc-agent-status-inline">
        <div className="omc-case-meta omc-agent-status-meta">{meta}</div>
        {loading && onStop && (
          <button
            type="button"
            className="omc-btn omc-library-stop-btn"
            title="终止 Agent Loop 与 Midscene 任务"
            onClick={() => void onStop()}
          >
            <StopOutlined />
            <span>终止</span>
          </button>
        )}
      </div>
    );
  }

  return (
    <section className="omc-section">
      <h3>Agent 状态</h3>
      <div className="omc-case-meta">{meta}</div>
      {agentHealth?.message && (
        <p className="omc-muted" style={{ marginTop: 8 }}>
          {agentHealth.message}
        </p>
      )}
    </section>
  );
}
