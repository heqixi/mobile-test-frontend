import type { useOrchestrator } from '../../hooks/useOrchestrator';
import { AgentVizPanel } from '../agent/AgentVizPanel';
import { CaseVizPanel } from '../case/CaseVizPanel';
import { RightPanelViewToggle } from './RightPanelViewToggle';

type Orchestrator = ReturnType<typeof useOrchestrator>;

export function BrainControlPanel(props: Orchestrator) {
  const {
    rightPanelView,
    setRightPanelView,
    caseOk,
    agentOk,
    refreshHealth,
    refreshCases,
  } = props;

  const isCase = rightPanelView === 'case';
  const connected = isCase ? caseOk : agentOk;
  const portLabel = isCase ? ':4102' : ':4100';
  const serviceLabel = isCase ? 'Case' : 'Agent';

  return (
    <div className="omc-panel">
      <div className="omc-panel-top">
        <div className="omc-panel-heading">
          <h2 className="omc-panel-title">
            {isCase ? '用例面板' : 'Agent 面板'}
          </h2>
          <div
            className="omc-panel-conn omc-executor-status"
            data-ok={connected}
          >
            {serviceLabel}:{' '}
            {connected === null
              ? '…'
              : connected
                ? `已连接 ${portLabel}`
                : isCase
                  ? '未连接'
                  : '未连接 / 桩模式'}
            <button
              type="button"
              className="omc-btn link"
              onClick={() => {
                void refreshHealth();
                if (isCase) {
                  void refreshCases().catch(() => undefined);
                }
              }}
            >
              刷新
            </button>
          </div>
        </div>
        <RightPanelViewToggle
          view={rightPanelView}
          onChange={setRightPanelView}
        />
      </div>

      {isCase ? <CaseVizPanel {...props} /> : <AgentVizPanel {...props} />}
    </div>
  );
}
