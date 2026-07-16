import type { useOrchestrator } from '../../hooks/useOrchestrator';
import { AgentVizPanel as AgentVizView } from './AgentVizPanel';

type Orchestrator = ReturnType<typeof useOrchestrator>;

/**
 * Agent 面板容器：从编排 hook 取出 Instruction 工作区状态。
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
    cases,
    connectorCaseId,
    setConnectorCaseId,
    importInstructionsFromCase,
    importInstructionsFromCompiled,
    compiledItems,
    clearAgentInstructions,
    runSelectedInstruction,
    runAllInstructions,
    stopAgent,
  } = props;

  return (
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
      onImportFromCompiled={importInstructionsFromCompiled}
      canImportFromCompiled={compiledItems.length > 0}
      onRunSelected={runSelectedInstruction}
      onRunAll={runAllInstructions}
      onStop={stopAgent}
      onClear={clearAgentInstructions}
    />
  );
}
