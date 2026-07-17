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
    selectLibraryCase,
    compileLibraryCase,
    runLibraryCase,
    runLibraryInstruction,
    stopAgent,
    updateLibraryInstruction,
    saveLibraryCompiled,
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
        onConnect={connectCaseLibrary}
        onDisconnect={disconnectCaseLibrary}
        onRefresh={refreshLibraryList}
        onSelect={selectLibraryCase}
        onCompileCase={compileLibraryCase}
        onRunCase={runLibraryCase}
        onRunInstruction={runLibraryInstruction}
        onUpdateInstruction={updateLibraryInstruction}
        onReviewEvidence={reviewLibraryEvidence}
        onSaveInstructions={saveLibraryCompiled}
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
