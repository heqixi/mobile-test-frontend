import type { useOrchestrator } from '../../hooks/useOrchestrator';
import { CaseVizPanel } from '../case/CaseVizPanel';
import { GoalSpacePanel } from '../goal-space';
import type { GuidedCaptureApi } from '../goal-space/useGuidedCapture';
import { RightPanelViewToggle } from './RightPanelViewToggle';

type Orchestrator = ReturnType<typeof useOrchestrator>;

type Props = Orchestrator & {
  onGuidedApiChange?: (api: GuidedCaptureApi | null) => void;
};

export function BrainControlPanel({
  onGuidedApiChange,
  ...orchestrator
}: Props) {
  const {
    rightPanelView,
    setRightPanelView,
    caseOk,
    refreshHealth,
    refreshCases,
    connectGoalSpace,
    goalSpaceConnected,
  } = orchestrator;

  const isGoal = rightPanelView === 'goal';
  const title = isGoal ? '目标采样' : '用例面板';
  const connected = isGoal ? goalSpaceConnected : caseOk;
  const portLabel = isGoal ? ':4104' : ':4102';
  const serviceLabel = isGoal ? 'GoalSpace' : 'Case';

  return (
    <div className="omc-panel">
      <div className="omc-panel-top">
        <div className="omc-panel-heading">
          <h2 className="omc-panel-title">{title}</h2>
          <div
            className="omc-panel-conn omc-executor-status"
            data-ok={connected}
          >
            {serviceLabel}:{' '}
            {connected === null
              ? '…'
              : connected
                ? `已连接 ${portLabel}`
                : '未连接'}
            <button
              type="button"
              className="omc-btn link"
              onClick={() => {
                if (isGoal) {
                  void connectGoalSpace();
                } else {
                  void refreshHealth();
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

      {isGoal ? (
        <GoalSpacePanel
          goalSpaceUrl={orchestrator.goalSpaceUrl}
          goalSpaceConnected={orchestrator.goalSpaceConnected}
          goalSpaceSpaces={orchestrator.goalSpaceSpaces}
          activeGoalSpaceId={orchestrator.activeGoalSpaceId}
          onActiveGoalSpaceIdChange={orchestrator.setActiveGoalSpaceId}
          onGuidedApiChange={onGuidedApiChange}
          libraryUrl={orchestrator.libraryUrl}
          onLibraryUrlChange={orchestrator.setLibraryUrl}
          libraryConnected={Boolean(orchestrator.libraryStatus?.connected)}
          libraryBusy={orchestrator.loading}
          libraryCaseCount={orchestrator.libraryList.length}
          libraryCaseIds={orchestrator.libraryList.map((c) => c.caseId)}
          onConnectCaseLibrary={orchestrator.connectCaseLibrary}
          onDisconnectCaseLibrary={orchestrator.disconnectCaseLibrary}
          onRefreshCaseLibrary={orchestrator.refreshLibraryList}
          onRefreshGoalSpaces={orchestrator.refreshGoalSpaceSpaces}
          onAppendAgentChat={orchestrator.appendAgentChat}
          onClearAgentChat={orchestrator.clearAgentChat}
          onRunPlaygroundAct={orchestrator.runPlaygroundAct}
        />
      ) : (
        <CaseVizPanel {...orchestrator} />
      )}
    </div>
  );
}
