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
    compileLibrarySequentially,
    libraryReports,
    activeLibraryReport,
    libraryReportHtmlUrl,
    libraryReportWritingBack,
    librarySequentialRunning,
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
        variant="case"
        libraryUrl={libraryUrl}
        onLibraryUrlChange={setLibraryUrl}
        status={libraryStatus}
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
        libraryReportWritingBack={libraryReportWritingBack}
        librarySequentialRunning={librarySequentialRunning}
        onConnect={connectCaseLibrary}
        onDisconnect={disconnectCaseLibrary}
        onRefresh={refreshLibraryList}
        onReorderCases={reorderLibraryCases}
        onSelect={selectLibraryCase}
        onCompileCase={compileLibraryCase}
        onRunCase={runLibraryCase}
        onRunLibrarySequentially={runLibrarySequentially}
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
