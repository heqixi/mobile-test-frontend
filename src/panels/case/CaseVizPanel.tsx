import type { useOrchestrator } from '../../hooks/useOrchestrator';
import { CaseLibraryPanel } from './CaseLibraryPanel';

type Orchestrator = ReturnType<typeof useOrchestrator>;

/**
 * Case 域可视化：业务用例库（连接 / 列表 / 编译 / 运行 Instruction）。
 */
export function CaseVizPanel(props: Orchestrator) {
  const {
    loading,
    agentLoading,
    agentOk,
    agentHealth,
    activeInstructionId,
    error,
    agentError,
    caseOk,
    libraryStatus,
    libraryUrl,
    setLibraryUrl,
    libraryList,
    librarySelectedId,
    libraryOutline,
    libraryDetail,
    libraryInstructions,
    compileProgress,
    connectCaseLibrary,
    disconnectCaseLibrary,
    refreshLibraryList,
    reorderLibraryCases,
    selectLibraryCase,
    compileLibraryCase,
    runLibraryCase,
    runLibrarySequentially,
    pauseLibraryRunSession,
    resumeLibraryRunSession,
    terminateLibraryRunSession,
    resetSessionCaseToPending,
    selectLibraryRunSession,
    refreshRunSessions,
    compileLibrarySequentially,
    libraryReports,
    activeLibraryReport,
    libraryReportHtmlUrl,
    libraryReportArtifactsPath,
    libraryReportWritingBack,
    librarySequentialRunning,
    activeRunSession,
    libraryRunSessions,
    refreshLibraryReports,
    openLibraryReport,
    closeLibraryReport,
    writebackLibraryReport,
    runLibraryInstruction,
    stopAgent,
    updateLibraryInstruction,
    insertLibraryInstruction,
    removeLibraryInstruction,
    saveLibraryCompiled,
    libraryAutoSaving,
    reviewLibraryEvidence,
  } = props;


  return (
    <div className="omc-viz-body">
      <CaseLibraryPanel
        libraryUrl={libraryUrl}
        onLibraryUrlChange={setLibraryUrl}
        status={libraryStatus}
        goalSpaceUrl={props.goalSpaceUrl}
        onGoalSpaceUrlChange={props.setGoalSpaceUrl}
        goalSpaceConnected={props.goalSpaceConnected}
        goalSpaceBusy={props.goalSpaceBusy}
        goalSpaceError={props.goalSpaceError}
        goalSpaceSpaces={props.goalSpaceSpaces}
        selectedGoalSpaceIds={props.selectedGoalSpaceIds}
        activeGoalSpaceId={props.activeGoalSpaceId}
        goalSpaceSessions={props.goalSpaceSessions}
        activeGoalSpaceSessionId={props.activeGoalSpaceSessionId}
        onConnectGoalSpace={props.connectGoalSpace}
        onDisconnectGoalSpace={props.disconnectGoalSpace}
        onRefreshGoalSpaces={() => void props.refreshGoalSpaceSpaces()}
        onToggleGoalSpaceId={props.toggleGoalSpaceId}
        onSetActiveGoalSpaceId={props.setActiveGoalSpaceId}
        onSetActiveGoalSpaceSessionId={props.setActiveGoalSpaceSessionId}
        onRefreshGoalSpaceSessions={() =>
          void props.refreshGoalSpaceSessions()
        }
        list={libraryList}
        selectedId={librarySelectedId}
        outline={libraryOutline}
        detail={libraryDetail}
        instructions={libraryInstructions}
        loading={loading}
        compileProgress={compileProgress}
        agentOk={agentOk}
        agentHealth={agentHealth}
        agentLoading={agentLoading}
        activeInstructionId={activeInstructionId}
        libraryReports={libraryReports}
        activeLibraryReport={activeLibraryReport}
        libraryReportHtmlUrl={libraryReportHtmlUrl}
        libraryReportArtifactsPath={libraryReportArtifactsPath}
        libraryReportWritingBack={libraryReportWritingBack}
        librarySequentialRunning={librarySequentialRunning}
        skipPassedCases={props.skipPassedCases}
        onSkipPassedCasesChange={props.setSkipPassedCases}
        skipFailedCases={props.skipFailedCases}
        onSkipFailedCasesChange={props.setSkipFailedCases}
        activeRunSession={activeRunSession}
        libraryRunSessions={libraryRunSessions}
        onConnect={connectCaseLibrary}
        onDisconnect={disconnectCaseLibrary}
        onRefresh={refreshLibraryList}
        onReorderCases={(caseIds) => {
          void reorderLibraryCases(caseIds);
        }}
        onSelect={selectLibraryCase}
        onCompileCase={compileLibraryCase}
        onRunCase={(caseId) => void runLibrarySequentially([caseId])}
        onRunLibrarySequentially={runLibrarySequentially}
        onPauseLibraryRunSession={pauseLibraryRunSession}
        onResumeLibraryRunSession={resumeLibraryRunSession}
        onTerminateLibraryRunSession={terminateLibraryRunSession}
        onResetSessionCaseToPending={resetSessionCaseToPending}
        onSelectLibraryRunSession={selectLibraryRunSession}
        onRefreshRunSessions={refreshRunSessions}
        onCompileLibrarySequentially={compileLibrarySequentially}
        onOpenLibraryReport={openLibraryReport}
        onCloseLibraryReport={closeLibraryReport}
        onWritebackLibraryReport={writebackLibraryReport}
        onRefreshLibraryReports={refreshLibraryReports}
        onRunInstruction={runLibraryInstruction}
        onUpdateInstruction={updateLibraryInstruction}
        onInsertInstruction={insertLibraryInstruction}
        onRemoveInstruction={removeLibraryInstruction}
        onReviewEvidence={reviewLibraryEvidence}
        onSaveInstructions={saveLibraryCompiled}
        autoSaving={libraryAutoSaving}
        onStop={stopAgent}
      />

      {(error || agentError) && (
        <div className="omc-error">{error || agentError}</div>
      )}
      {caseOk === false && (
        <div className="omc-error">
          Case 服务未连接。请运行 <code>npm run case:serve</code>（:4102）
        </div>
      )}
    </div>
  );
}
