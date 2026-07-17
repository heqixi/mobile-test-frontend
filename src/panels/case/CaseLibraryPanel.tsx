import { PlayCircleOutlined } from '@ant-design/icons';
import type {
  ConnectedCaseDetailDto,
  ConnectedCaseOutlineDto,
  ConnectedCaseSummaryDto,
  ConnectorStatusDto,
  AgentHealthDto,
  CompileProgressState,
  InstructionDto,
} from '../../types/console';
import { AgentStatusBar } from '../agent/AgentStatusBar';
import { InstructionFormattedList } from './InstructionFormattedList';

type Props = {
  /** case：浏览/编译；agent：加载 Instruction 到队列 */
  variant: 'case' | 'agent';
  libraryUrl: string;
  onLibraryUrlChange: (url: string) => void;
  status: ConnectorStatusDto | null;
  list: ConnectedCaseSummaryDto[];
  selectedId: string | null;
  outline: ConnectedCaseOutlineDto | null;
  detail: ConnectedCaseDetailDto | null;
  instructions: InstructionDto[];
  loading: boolean;
  /** 编译进度（流式） */
  compileProgress?: CompileProgressState | null;
  agentOk?: boolean | null;
  agentHealth?: AgentHealthDto | null;
  agentLoading?: boolean;
  /** 当前正在执行的 Instruction */
  activeInstructionId?: string | null;
  onConnect: () => void;
  onDisconnect: () => void;
  onRefresh: () => void;
  onSelect: (caseId: string) => void;
  onCompileCase: (caseId: string) => void;
  /** 运行整案（未编译则先编译） */
  onRunCase?: (caseId: string) => void;
  /** 单步运行一条 Instruction */
  onRunInstruction?: (instruction: InstructionDto) => void;
  /** 就地修改 Instruction 字段 */
  onUpdateInstruction?: (index: number, next: InstructionDto) => void;
  onReviewEvidence?: (
    index: number,
    status: 'approved' | 'rejected',
  ) => void;
  /** 将当前 Instruction 列表落盘到用例库 */
  onSaveInstructions?: () => void;
  /** 终止 Agent Loop + Midscene */
  onStop?: () => void;
  onLoadInstructions?: () => void;
};

/**
 * 业务用例库：连接器 + 用例列表 + 编译 Instruction 列表。
 */
export function CaseLibraryPanel(props: Props) {
  const connected = props.status?.connected === true;
  const isAgent = props.variant === 'agent';
  const busy = props.loading || props.agentLoading === true;
  const selectedTitle =
    props.outline?.title ?? props.detail?.title ?? props.selectedId;

  return (
    <section className="omc-section omc-case-library omc-case-library-stack">
      {/* 1. 标题 + 连接器 */}
      <header className="omc-case-library-header">
        <h3>业务用例库</h3>
        <div className="omc-connector-row">
          <label className="omc-field">
            <span>用例库地址</span>
            <input
              type="url"
              value={props.libraryUrl}
              onChange={(e) => props.onLibraryUrlChange(e.target.value)}
              placeholder="http://127.0.0.1:4103"
              disabled={busy || connected}
            />
          </label>
          <div className="omc-actions" style={{ marginLeft: 0 }}>
            <button
              type="button"
              className="omc-btn primary"
              disabled={busy || connected || !props.libraryUrl.trim()}
              onClick={() => void props.onConnect()}
            >
              连接
            </button>
            <button
              type="button"
              className="omc-btn"
              disabled={busy || !connected}
              onClick={() => void props.onDisconnect()}
            >
              断开
            </button>
            <button
              type="button"
              className="omc-btn"
              disabled={busy || !connected}
              onClick={() => void props.onRefresh()}
            >
              刷新列表
            </button>
          </div>
        </div>
      </header>

      {connected && (
        <>
          {/* 2. 原始用例列表 + 右侧 JSON 预览 */}
          <section className="omc-case-library-block">
            <h4 className="omc-case-library-block-title">用例列表</h4>
            <div className="omc-library-cases-split">
              <ol className="omc-instruction-queue omc-library-list">
                {props.list.length === 0 ? (
                  <p className="omc-muted">无匹配用例</p>
                ) : (
                  props.list.map((item) => (
                    <li
                      key={item.caseId}
                      className={`omc-step-item omc-instruction-item omc-library-case-row ${
                        props.selectedId === item.caseId ? 'selected' : ''
                      }`}
                    >
                      <button
                        type="button"
                        className="omc-step-select"
                        onClick={() => props.onSelect(item.caseId)}
                      >
                        <div className="omc-instruction-item-head">
                          <strong>{item.title}</strong>
                          <span
                            className={`omc-phase-badge phase-${
                              item.hasCompiled ? 'completed' : 'idle'
                            }`}
                          >
                            {item.hasCompiled ? '已编译' : '未编译'}
                          </span>
                          {item.priority && (
                            <span className="omc-muted">{item.priority}</span>
                          )}
                        </div>
                        {item.path?.length ? (
                          <p className="omc-muted omc-instruction-preview">
                            {item.path.join(' / ')}
                          </p>
                        ) : null}
                      </button>
                      <div className="omc-library-case-actions">
                        <button
                          type="button"
                          className="omc-btn omc-library-compile-btn"
                          disabled={busy}
                          title="切步 + LLM 编译并落盘"
                          onClick={(e) => {
                            e.stopPropagation();
                            void props.onCompileCase(item.caseId);
                          }}
                        >
                          {props.compileProgress?.caseId === item.caseId &&
                          props.compileProgress.status === 'running'
                            ? props.compileProgress.total > 0
                              ? `编译中 ${props.compileProgress.completedCount}/${props.compileProgress.total}`
                              : '编译中…'
                            : '编译'}
                        </button>
                        {props.onRunCase && (
                          <button
                            type="button"
                            className="omc-btn omc-library-run-btn"
                            disabled={busy}
                            title={
                              item.hasCompiled
                                ? '运行本用例全部 Instruction'
                                : '先编译再运行'
                            }
                            onClick={(e) => {
                              e.stopPropagation();
                              void props.onRunCase?.(item.caseId);
                            }}
                          >
                            <PlayCircleOutlined />
                          </button>
                        )}
                      </div>
                    </li>
                  ))
                )}
              </ol>
              <div className="omc-library-case-preview">
                {!props.selectedId ? (
                  <p className="omc-muted">选择左侧用例查看 JSON</p>
                ) : props.detail && props.detail.caseId === props.selectedId ? (
                  <>
                    <h5 className="omc-library-case-preview-title">
                      {props.detail.title}
                    </h5>
                    <pre className="omc-json omc-library-case-json">
                      {JSON.stringify(
                        props.detail.sourceFields ?? {
                          用例标题: props.detail.title,
                          前提条件: props.detail.preconditions ?? '',
                          操作步骤: props.detail.stepsText,
                          预期结果: props.detail.expectedText,
                          用例等级: props.detail.priority ?? '',
                          目录: props.detail.path ?? [],
                        },
                        null,
                        2,
                      )}
                    </pre>
                  </>
                ) : (
                  <p className="omc-muted">加载中…</p>
                )}
              </div>
            </div>
          </section>

          {/* 3. 编译后的 Instruction 列表 */}
          <section className="omc-case-library-block">
            <header className="omc-case-library-block-head">
              <h4 className="omc-case-library-block-title">Instructions</h4>
              <div className="omc-case-library-block-actions">
                <AgentStatusBar
                  variant="inline"
                  agentOk={props.agentOk ?? null}
                  agentHealth={props.agentHealth ?? null}
                  activeInstructionId={props.activeInstructionId}
                  loading={props.agentLoading}
                  onStop={props.onStop}
                />
                {isAgent && props.onLoadInstructions && (
                  <button
                    type="button"
                    className="omc-btn primary"
                    disabled={
                      busy ||
                      !props.selectedId ||
                      props.instructions.length === 0
                    }
                    onClick={() => void props.onLoadInstructions?.()}
                  >
                    加载到队列
                  </button>
                )}
                {props.onSaveInstructions && (
                  <button
                    type="button"
                    className="omc-btn"
                    disabled={
                      props.loading ||
                      !props.selectedId ||
                      props.instructions.length === 0
                    }
                    title="保存当前编辑的 Instruction 到用例库"
                    onClick={() => void props.onSaveInstructions?.()}
                  >
                    保存
                  </button>
                )}
              </div>
            </header>
            {props.compileProgress &&
              props.compileProgress.caseId === props.selectedId && (
                <div
                  className={`omc-compile-progress omc-compile-progress-${props.compileProgress.status}`}
                  role="status"
                >
                  <div className="omc-compile-progress-head">
                    <strong>
                      {props.compileProgress.status === 'running'
                        ? '正在编译'
                        : props.compileProgress.status === 'done'
                          ? '编译完成'
                          : '编译失败'}
                    </strong>
                    {props.compileProgress.total > 0 && (
                      <span className="omc-compile-progress-count">
                        {props.compileProgress.completedCount}/
                        {props.compileProgress.total}
                      </span>
                    )}
                  </div>
                  {props.compileProgress.total > 0 && (
                    <div
                      className="omc-compile-progress-bar"
                      aria-hidden
                    >
                      <div
                        className="omc-compile-progress-bar-fill"
                        style={{
                          width: `${Math.min(
                            100,
                            (props.compileProgress.completedCount /
                              props.compileProgress.total) *
                              100,
                          )}%`,
                        }}
                      />
                    </div>
                  )}
                  <p className="omc-compile-progress-msg">
                    {props.compileProgress.status === 'running' &&
                    props.compileProgress.stepText
                      ? `第 ${(props.compileProgress.index ?? 0) + 1} 步：${props.compileProgress.stepText}`
                      : props.compileProgress.message}
                  </p>
                </div>
              )}
            <InstructionFormattedList
              instructions={props.instructions}
              selectedTitle={selectedTitle}
              loading={busy}
              activeInstructionId={props.activeInstructionId}
              onRunInstruction={props.onRunInstruction}
              onUpdateInstruction={props.onUpdateInstruction}
              onReviewEvidence={props.onReviewEvidence}
              emptyHint={
                props.compileProgress?.status === 'running' &&
                props.compileProgress.caseId === props.selectedId
                  ? '编译进行中，完成后的步骤会逐条出现在这里…'
                  : props.selectedId
                    ? '尚未编译 — 点用例右侧「编译」'
                    : '选择用例后查看编译结果'
              }
            />
          </section>
        </>
      )}
    </section>
  );
}
