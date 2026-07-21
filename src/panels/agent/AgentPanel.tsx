import type { useOrchestrator } from '../../hooks/useOrchestrator';
import { CaseLibraryPanel } from '../case/CaseLibraryPanel';
import { AgentVizPanel as AgentVizView } from './AgentVizPanel';

type Orchestrator = ReturnType<typeof useOrchestrator>;

/**
 * Agent 面板容器：业务用例库连接 + Instruction 工作区。
 */
export function AgentVizPanel(props: Orchestrator) {
  const {
    agentOk,
    agentHealth,
    agentEntries,
    selectedInstructionId,
    setSelectedInstructionId,
    agentRunStates,
    activeInstructionId,
    lastInstructionResult,
    agentLoading,
    agentError,
    loading,
    cases,
    connectorCaseId,
    setConnectorCaseId,
    importInstructionsFromCase,
    clearAgentInstructions,
    runSelectedInstruction,
    runAllInstructions,
    stopAgent,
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
    loadLibraryInstructions,
    runLibraryCase,
    runLibraryInstruction,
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
  } = props;

  return (
    <div className="omc-viz-body">
      <CaseLibraryPanel
        variant="agent"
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
        onReorderCases={(caseIds) => {
          void reorderLibraryCases(caseIds);
        }}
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
        onUpdateInstruction={props.updateLibraryInstruction}
        onInsertInstruction={props.insertLibraryInstruction}
        onRemoveInstruction={props.removeLibraryInstruction}
        onReviewEvidence={props.reviewLibraryEvidence}
        onSaveInstructions={props.saveLibraryCompiled}
        autoSaving={props.libraryAutoSaving}
        onStop={stopAgent}
        onLoadInstructions={loadLibraryInstructions}
      />

      <AgentVizView
        agentOk={agentOk}
        agentHealth={agentHealth}
        entries={agentEntries}
        selectedInstructionId={selectedInstructionId}
        onSelect={setSelectedInstructionId}
        runStates={agentRunStates}
        activeInstructionId={activeInstructionId}
        lastResult={lastInstructionResult}
        loading={agentLoading}
        error={agentError}
        cases={cases}
        connectorCaseId={connectorCaseId}
        onConnectorCaseChange={setConnectorCaseId}
        onImportFromCase={importInstructionsFromCase}
        onRunSelected={runSelectedInstruction}
        onRunAll={runAllInstructions}
        onStop={stopAgent}
        onClear={clearAgentInstructions}
      />
    </div>
  );
}
