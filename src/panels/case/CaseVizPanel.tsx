import type { useOrchestrator } from '../../hooks/useOrchestrator';
import { CaseStepSelector } from './CaseStepSelector';
import { InstructionCompilePanel } from './InstructionCompilePanel';
import { StepTree } from './StepTree';

type Orchestrator = ReturnType<typeof useOrchestrator>;

/**
 * Case 域可视化：以 compile_instruction 为中心；一键运行保留为附属。
 */
export function CaseVizPanel(props: Orchestrator) {
  const {
    cases,
    session,
    caseRun,
    caseDefinition,
    compiledItems,
    selectedStepOrder,
    setSelectedStepOrder,
    steps,
    loading,
    error,
    prompt,
    setPrompt,
    caseOk,
    selectCase,
    compileAll,
    compileSelected,
    runAllRemaining,
    runNextStep,
    runSkipStep,
    runAbort,
  } = props;

  const canCompile =
    Boolean(caseDefinition || session?.caseId) &&
    !loading &&
    caseOk !== false;

  const canDrive =
    !!session &&
    !loading &&
    caseOk !== false &&
    caseRun?.status !== 'completed' &&
    caseRun?.status !== 'aborted';

  const selectedItem =
    compiledItems.find((i) => i.step.order === selectedStepOrder) ?? null;

  const compiledOrders = new Set(compiledItems.map((i) => i.step.order));

  return (
    <div className="omc-viz-body">
      <header className="omc-toolbar">
        <CaseStepSelector
          cases={cases}
          selectedCaseId={caseDefinition?.caseId ?? session?.caseId}
          onSelect={selectCase}
          disabled={loading || caseOk === false}
        />
        <div className="omc-actions">
          <button
            type="button"
            className="omc-btn primary"
            disabled={!canCompile}
            onClick={() => void compileAll()}
          >
            编译全部
          </button>
          <button
            type="button"
            className="omc-btn"
            disabled={!canCompile || selectedStepOrder == null}
            onClick={() => void compileSelected()}
          >
            编译选中
          </button>
          <button
            type="button"
            className="omc-btn"
            disabled={!canDrive}
            onClick={() => void runAllRemaining()}
            title="连续 step/next 直到完成或失败"
          >
            一键运行
          </button>
        </div>
      </header>

      {error && <div className="omc-error">{error}</div>}
      {caseOk === false && (
        <div className="omc-error">
          Case 服务未连接。请运行 <code>npm run case:serve</code>（:4102）
        </div>
      )}

      {caseDefinition && (
        <section className="omc-section omc-case-run-summary">
          <h3>用例 · 编译上下文</h3>
          <div className="omc-case-meta">
            <span>
              <strong>{caseDefinition.title}</strong>
            </span>
            <span>{caseDefinition.caseId}</span>
            <span>
              steps <strong>{caseDefinition.steps.length}</strong>
            </span>
            <span>
              compiled <strong>{compiledItems.length}</strong>
            </span>
            {caseDefinition.preconditions && (
              <span className="omc-muted">
                preconditions: {caseDefinition.preconditions}
              </span>
            )}
          </div>
        </section>
      )}

      <section className="omc-section">
        <h3>步骤 → 选中后查看编译</h3>
        {steps.length === 0 ? (
          <p className="omc-muted">选择用例后自动加载并编译</p>
        ) : (
          <StepTree
            steps={steps}
            cursor={caseRun?.stepCursor ?? session?.stepCursor ?? 0}
            stepResults={caseRun?.stepResults}
            compiledOrders={compiledOrders}
            compiledItems={compiledItems}
            selectedOrder={selectedStepOrder}
            onSelectOrder={setSelectedStepOrder}
          />
        )}
      </section>

      <InstructionCompilePanel item={selectedItem} />

      <section className="omc-section">
        <h3>Prompt 覆盖（编译用）</h3>
        <p className="omc-muted">
          写入后点「编译选中」：作为{' '}
          <code>promptOverride</code> → Instruction.expectation
        </p>
        <textarea
          className="omc-prompt"
          rows={3}
          placeholder="留空则 expectation = step.intent"
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          disabled={!canCompile}
        />
      </section>

      <section className="omc-section omc-run-secondary">
        <h3>运行（附属）</h3>
        <p className="omc-muted">
          正式路径仍是 compile → Agent.run_instruction；此处提供手动推进。
        </p>
        <div className="omc-actions" style={{ marginLeft: 0 }}>
          <button
            type="button"
            className="omc-btn"
            disabled={!canDrive}
            onClick={() => void runNextStep()}
          >
            下一步
          </button>
          <button
            type="button"
            className="omc-btn"
            disabled={!canDrive}
            onClick={() => void runSkipStep()}
          >
            跳过
          </button>
          <button
            type="button"
            className="omc-btn"
            disabled={!session || loading || caseOk === false}
            onClick={() => void runAbort()}
          >
            中止
          </button>
        </div>
        {caseRun && (
          <div className="omc-case-meta" style={{ marginTop: 10 }}>
            <span className={`omc-phase-badge phase-${caseRun.status}`}>
              {caseRun.status}
            </span>
            <span>
              cursor {caseRun.stepCursor} / {steps.length}
            </span>
            <span>run {caseRun.runId.slice(0, 8)}…</span>
          </div>
        )}
      </section>

      {compiledItems.length > 0 && (
        <section className="omc-section">
          <h3>整案编译 JSON</h3>
          <pre className="omc-json">
            {JSON.stringify(compiledItems, null, 2)}
          </pre>
        </section>
      )}
    </div>
  );
}
