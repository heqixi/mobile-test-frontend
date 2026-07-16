import type {
  AgentHealthDto,
  AgentInstructionEntry,
  AgentInstructionRunState,
  InstructionDto,
  InstructionResultDto,
} from '../../types/console';

type Props = {
  agentOk: boolean | null;
  agentHealth: AgentHealthDto | null;
  entries: AgentInstructionEntry[];
  selectedInstructionId: string | null;
  onSelect: (instructionId: string) => void;
  runStates: Record<string, AgentInstructionRunState>;
  activeInstructionId: string | null;
  lastResult: InstructionResultDto | null;
  loading: boolean;
  error: string | null;
  cases: Array<{ caseId: string; title: string; stepCount: number }>;
  connectorCaseId: string;
  onConnectorCaseChange: (caseId: string) => void;
  onImportFromCase: () => void;
  onImportFromCompiled: () => void;
  canImportFromCompiled: boolean;
  onRunSelected: () => void;
  onRunAll: () => void;
  onStop: () => void;
  onClear: () => void;
};

function expectationPreview(instruction: InstructionDto): string {
  const e = instruction.expectation;
  const text = typeof e === 'string' ? e : JSON.stringify(e);
  return text.length > 120 ? `${text.slice(0, 120)}…` : text;
}

/**
 * Instruction 导入源：从 Case 编译拉取 Instruction 列表。
 * 导入后 Agent 面板只持有 Instruction，不再依赖 CaseRun。
 */
function InstructionConnector(props: {
  cases: Props['cases'];
  caseId: string;
  onCaseChange: (id: string) => void;
  onImportFromCase: () => void;
  onImportFromCompiled: () => void;
  canImportFromCompiled: boolean;
  loading: boolean;
  agentOk: boolean | null;
}) {
  const {
    cases,
    caseId,
    onCaseChange,
    onImportFromCase,
    onImportFromCompiled,
    canImportFromCompiled,
    loading,
    agentOk,
  } = props;

  return (
    <section className="omc-section omc-instruction-connector">
      <h3>Instruction Connector</h3>
      <p className="omc-muted">
        从 Case <code>compile</code> 导入 Instruction。Agent 域不感知 Case /
        CaseRun，只消费 Instruction。
      </p>
      <div className="omc-connector-row">
        <label className="omc-field">
          <span>编译源（Case）</span>
          <select
            value={caseId}
            onChange={(e) => onCaseChange(e.target.value)}
            disabled={loading || cases.length === 0}
          >
            <option value="">选择用例…</option>
            {cases.map((c) => (
              <option key={c.caseId} value={c.caseId}>
                {c.title} ({c.stepCount} steps)
              </option>
            ))}
          </select>
        </label>
        <div className="omc-actions" style={{ marginLeft: 0 }}>
          <button
            type="button"
            className="omc-btn primary"
            disabled={!caseId || loading}
            onClick={() => void onImportFromCase()}
            title="调用 Case compile 全部步骤，导入为 Instruction 列表"
          >
            编译并导入
          </button>
          <button
            type="button"
            className="omc-btn"
            disabled={!canImportFromCompiled || loading}
            onClick={() => onImportFromCompiled()}
            title="同步用例面板当前已编译的 Instruction"
          >
            从用例面板同步
          </button>
        </div>
      </div>
      {agentOk === false && (
        <p className="omc-muted" style={{ marginTop: 8 }}>
          Agent 服务未连接时仍可导入预览；运行需要{' '}
          <code>npm run agent:serve</code>（:4100）与 OpenCode。
        </p>
      )}
    </section>
  );
}

function AgentStatusSection(props: {
  agentOk: boolean | null;
  agentHealth: AgentHealthDto | null;
  activeInstructionId: string | null;
  loading: boolean;
}) {
  const { agentOk, agentHealth, activeInstructionId, loading } = props;
  const phase = loading
    ? 'running'
    : agentOk === false
      ? 'offline'
      : agentOk
        ? 'ready'
        : 'unknown';

  return (
    <section className="omc-section">
      <h3>Agent 状态</h3>
      <div className="omc-case-meta">
        <span className={`omc-phase-badge phase-${phase}`}>{phase}</span>
        {agentHealth?.openCodeUrl && (
          <span>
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
          <span>ver {agentHealth.openCodeVersion}</span>
        )}
        {activeInstructionId && (
          <span>
            active <code>{activeInstructionId.slice(0, 8)}…</code>
          </span>
        )}
      </div>
      {agentHealth?.message && (
        <p className="omc-muted" style={{ marginTop: 8 }}>
          {agentHealth.message}
        </p>
      )}
    </section>
  );
}

function InstructionQueue(props: {
  entries: AgentInstructionEntry[];
  selectedInstructionId: string | null;
  onSelect: (id: string) => void;
  runStates: Record<string, AgentInstructionRunState>;
  loading: boolean;
  onRunSelected: () => void;
  onRunAll: () => void;
  onStop: () => void;
  onClear: () => void;
  agentOk: boolean | null;
}) {
  const {
    entries,
    selectedInstructionId,
    onSelect,
    runStates,
    loading,
    onRunSelected,
    onRunAll,
    onStop,
    onClear,
    agentOk,
  } = props;

  const canRun = entries.length > 0 && !loading && agentOk !== false;

  return (
    <section className="omc-section">
      <header className="omc-toolbar" style={{ padding: 0, border: 0 }}>
        <h3 style={{ margin: 0 }}>Instruction 队列</h3>
        <div className="omc-actions">
          <button
            type="button"
            className="omc-btn primary"
            disabled={!canRun || !selectedInstructionId}
            onClick={() => void onRunSelected()}
          >
            运行选中
          </button>
          <button
            type="button"
            className="omc-btn"
            disabled={!canRun}
            onClick={() => void onRunAll()}
            title="按导入顺序依次 run_instruction"
          >
            运行全部
          </button>
          <button
            type="button"
            className="omc-btn danger"
            disabled={!loading}
            onClick={() => void onStop()}
            title="停止当前 Agent 运行"
          >
            停止
          </button>
          <button
            type="button"
            className="omc-btn"
            disabled={entries.length === 0 || loading}
            onClick={onClear}
          >
            清空
          </button>
        </div>
      </header>

      {entries.length === 0 ? (
        <p className="omc-muted" style={{ marginTop: 10 }}>
          尚未导入 Instruction — 使用上方 Connector
        </p>
      ) : (
        <ol className="omc-instruction-queue">
          {entries.map((entry, index) => {
            const id = entry.instruction.instructionId;
            const run = runStates[id];
            const runStatus = run?.status ?? 'idle';
            const selected = selectedInstructionId === id;
            return (
              <li
                key={id}
                className={`omc-step-item omc-instruction-item ${runStatus} ${
                  selected ? 'selected' : ''
                }`}
              >
                <button
                  type="button"
                  className="omc-step-select"
                  onClick={() => onSelect(id)}
                >
                  <div className="omc-instruction-item-head">
                    <span className="omc-instruction-index">#{index + 1}</span>
                    <strong>{entry.label}</strong>
                    <span className={`omc-phase-badge phase-${runStatus}`}>
                      {runStatus}
                    </span>
                    {run?.result && (
                      <span
                        className={
                          run.result.satisfied ? 'omc-pass' : 'omc-fail'
                        }
                      >
                        {run.result.satisfied ? 'satisfied' : 'unsatisfied'}
                      </span>
                    )}
                  </div>
                  <p className="omc-muted omc-instruction-preview">
                    {expectationPreview(entry.instruction)}
                  </p>
                  {entry.sourceHint && (
                    <p className="omc-muted" style={{ fontSize: 11 }}>
                      {entry.sourceHint}
                    </p>
                  )}
                </button>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

function InstructionRunDetail(props: {
  entry: AgentInstructionEntry | null;
  run: AgentInstructionRunState | undefined;
  lastResult: InstructionResultDto | null;
  loading: boolean;
}) {
  const { entry, run, lastResult, loading } = props;
  const result = run?.result ?? lastResult;
  const showForSelected =
    entry &&
    result &&
    result.instructionId === entry.instruction.instructionId;

  return (
    <section className="omc-section">
      <h3>Instruction 运行状况</h3>
      {!entry ? (
        <p className="omc-muted">选择队列中的一条 Instruction</p>
      ) : (
        <>
          <div className="omc-case-meta">
            <span>
              <strong>{entry.label}</strong>
            </span>
            <span>
              <code>{entry.instruction.instructionId.slice(0, 8)}…</code>
            </span>
            <span className={`omc-phase-badge phase-${run?.status ?? 'idle'}`}>
              {run?.status ?? 'idle'}
            </span>
          </div>

          <div className="omc-compile-map" style={{ marginTop: 12 }}>
            <div className="omc-compile-field">
              <div className="omc-compile-field-label">
                <span>expectation</span>
              </div>
              <div className="omc-compile-field-value">
                <pre>
                  {typeof entry.instruction.expectation === 'string'
                    ? entry.instruction.expectation
                    : JSON.stringify(entry.instruction.expectation, null, 2)}
                </pre>
              </div>
            </div>
          </div>

          {loading && run?.status === 'running' && (
            <p className="omc-muted">OpenCode 执行中…</p>
          )}
          {run?.error && <div className="omc-error">{run.error}</div>}

          {showForSelected && result ? (
            <>
              <div className="omc-testloop-header" style={{ marginTop: 12 }}>
                <span className={`omc-phase-badge phase-${result.status}`}>
                  {result.status}
                </span>
                <span
                  className={result.satisfied ? 'omc-pass' : 'omc-fail'}
                >
                  {result.satisfied ? 'satisfied' : 'unsatisfied'}
                </span>
              </div>
              <p className="omc-muted">{result.reason}</p>
              <dl className="omc-kv">
                <div>
                  <dt>episodeId</dt>
                  <dd>
                    <code>{result.episodeId}</code>
                  </dd>
                </div>
                <div>
                  <dt>instructionId</dt>
                  <dd>
                    <code>{result.instructionId}</code>
                  </dd>
                </div>
                <div>
                  <dt>finishedAt</dt>
                  <dd>{result.finishedAt}</dd>
                </div>
                <div>
                  <dt>turns</dt>
                  <dd>{result.turns?.length ?? 0}</dd>
                </div>
              </dl>
              <details>
                <summary>InstructionResult JSON</summary>
                <pre className="omc-json">
                  {JSON.stringify(result, null, 2)}
                </pre>
              </details>
              <details>
                <summary>Instruction JSON</summary>
                <pre className="omc-json">
                  {JSON.stringify(entry.instruction, null, 2)}
                </pre>
              </details>
            </>
          ) : (
            !loading && (
              <p className="omc-muted" style={{ marginTop: 10 }}>
                尚未运行 — 点「运行选中」调用 Agent{' '}
                <code>run_instruction</code>
              </p>
            )
          )}
        </>
      )}
    </section>
  );
}

/**
 * Agent 域可视化：Instruction 导入 + 单条/全部运行 + Agent 状态。
 * 不展示 CaseRun / stepCursor。
 */
export function AgentVizPanel(props: Props) {
  const selected =
    props.entries.find(
      (e) => e.instruction.instructionId === props.selectedInstructionId,
    ) ?? null;
  const selectedRun = props.selectedInstructionId
    ? props.runStates[props.selectedInstructionId]
    : undefined;

  return (
    <div className="omc-viz-body">
      <AgentStatusSection
        agentOk={props.agentOk}
        agentHealth={props.agentHealth}
        activeInstructionId={props.activeInstructionId}
        loading={props.loading}
      />

      {props.error && <div className="omc-error">{props.error}</div>}

      <InstructionConnector
        cases={props.cases}
        caseId={props.connectorCaseId}
        onCaseChange={props.onConnectorCaseChange}
        onImportFromCase={props.onImportFromCase}
        onImportFromCompiled={props.onImportFromCompiled}
        canImportFromCompiled={props.canImportFromCompiled}
        loading={props.loading}
        agentOk={props.agentOk}
      />

      <InstructionQueue
        entries={props.entries}
        selectedInstructionId={props.selectedInstructionId}
        onSelect={props.onSelect}
        runStates={props.runStates}
        loading={props.loading}
        onRunSelected={props.onRunSelected}
        onRunAll={props.onRunAll}
        onStop={props.onStop}
        onClear={props.onClear}
        agentOk={props.agentOk}
      />

      <InstructionRunDetail
        entry={selected}
        run={selectedRun}
        lastResult={props.lastResult}
        loading={props.loading}
      />
    </div>
  );
}
