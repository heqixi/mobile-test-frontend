import { InstructionFormattedList } from './InstructionFormattedList';
import type {
  ConnectedCaseDetailDto,
  ConnectedCaseOutlineDto,
  ConnectedCaseSummaryDto,
  ConnectorStatusDto,
  InstructionDto,
} from '../../types/console';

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
  onConnect: () => void;
  onDisconnect: () => void;
  onRefresh: () => void;
  onSelect: (caseId: string) => void;
  onCompileCase: (caseId: string) => void;
  onLoadInstructions?: () => void;
};

/**
 * 业务用例库：连接器 + 用例列表 + 编译 Instruction 列表。
 */
export function CaseLibraryPanel(props: Props) {
  const connected = props.status?.connected === true;
  const isAgent = props.variant === 'agent';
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
              disabled={props.loading || connected}
            />
          </label>
          <div className="omc-actions" style={{ marginLeft: 0 }}>
            <button
              type="button"
              className="omc-btn primary"
              disabled={
                props.loading || connected || !props.libraryUrl.trim()
              }
              onClick={() => void props.onConnect()}
            >
              连接
            </button>
            <button
              type="button"
              className="omc-btn"
              disabled={props.loading || !connected}
              onClick={() => void props.onDisconnect()}
            >
              断开
            </button>
            <button
              type="button"
              className="omc-btn"
              disabled={props.loading || !connected}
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
                      <button
                        type="button"
                        className="omc-btn omc-library-compile-btn"
                        disabled={props.loading}
                        title="业务规则编译并落盘"
                        onClick={(e) => {
                          e.stopPropagation();
                          void props.onCompileCase(item.caseId);
                        }}
                      >
                        编译
                      </button>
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
              {isAgent && props.onLoadInstructions && (
                <button
                  type="button"
                  className="omc-btn primary"
                  disabled={
                    props.loading ||
                    !props.selectedId ||
                    props.instructions.length === 0
                  }
                  onClick={() => void props.onLoadInstructions?.()}
                >
                  加载到队列
                </button>
              )}
            </header>
            <InstructionFormattedList
              instructions={props.instructions}
              selectedTitle={selectedTitle}
              emptyHint={
                props.selectedId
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
