import { useEffect, useMemo, useState } from 'react';
import type {
  LibraryCaseRunResultDto,
  LibraryRunReportDto,
  MidsceneTestStatus,
} from '../../types/console';

type Props = {
  report: LibraryRunReportDto;
  writingBack?: boolean;
  onClose: () => void;
  onWriteback: () => void;
  /** Midscene HTML（业务库直链；优先 Session artifacts） */
  htmlUrl?: string | null;
  /** 本机产物目录（整夹可拷贝） */
  artifactsPath?: string | null;
};

type StatusFilter = 'all' | 'passed' | 'failed' | 'other';

type DumpTask = {
  taskId?: string;
  status?: string;
  subType?: string;
  thought?: string;
  errorMessage?: string;
  timing?: { cost?: number };
  recorder?: Array<{
    type?: string;
    screenshot?: { base64?: string };
    description?: string;
  }>;
};

type DumpExecution = {
  name?: string;
  description?: string;
  tasks?: DumpTask[];
};

const CASE_SOURCE_FIELDS = [
  '用例标题',
  '前提条件',
  '操作步骤',
  '预期结果',
  '用例等级',
  '目录1',
  '目录2',
  '目录3',
] as const;

function statusClass(status: string): string {
  switch (status) {
    case 'passed':
    case 'completed':
      return 'omc-pass';
    case 'failed':
    case 'timedOut':
      return 'omc-fail';
    case 'interrupted':
    case 'aborted':
      return 'omc-warn';
    default:
      return 'omc-muted';
  }
}

function statusLabel(status: MidsceneTestStatus | string): string {
  switch (status) {
    case 'passed':
    case 'completed':
      return '通过';
    case 'failed':
      return '失败';
    case 'timedOut':
      return '超时';
    case 'interrupted':
    case 'aborted':
      return '暂停';
    case 'skipped':
      return '跳过';
    default:
      return status;
  }
}

function formatMs(ms?: number): string {
  if (ms == null || !Number.isFinite(ms)) return '—';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

function dumpTasks(c: LibraryCaseRunResultDto): DumpTask[] {
  const dump = c.dump as { executions?: DumpExecution[] } | undefined;
  const execs = dump?.executions ?? [];
  return execs.flatMap((e) => e.tasks ?? []);
}

function taskScreenshotDataUrl(task: DumpTask): string | undefined {
  const rec = task.recorder?.find((r) => r.screenshot?.base64);
  const b64 = rec?.screenshot?.base64?.trim();
  if (!b64) return undefined;
  if (b64.startsWith('data:')) return b64;
  return `data:image/png;base64,${b64}`;
}

function normalizeShot(dataUrl?: string): string | undefined {
  const s = dataUrl?.trim();
  if (!s) return undefined;
  if (s.startsWith('data:')) return s;
  return `data:image/png;base64,${s}`;
}

type StepView = {
  key: string;
  index: number;
  label: string;
  status: string;
  satisfied?: boolean;
  action?: string;
  expectation?: string;
  executorCommands?: string[];
  reason?: string;
  durationMs?: number;
  screenshot?: string;
};

function buildSteps(c: LibraryCaseRunResultDto): StepView[] {
  const irs = c.instructionResults ?? [];
  if (irs.length > 0) {
    return irs.map((ir, i) => ({
      key: ir.instructionId || `ir-${i}`,
      index: i + 1,
      label: ir.label || `Instruction #${i + 1}`,
      status: ir.status,
      satisfied: ir.satisfied,
      action: ir.action,
      expectation: ir.expectation,
      executorCommands: ir.executorCommands,
      reason: ir.reason,
      durationMs: ir.durationMs,
      screenshot: normalizeShot(ir.screenshotDataUrl),
    }));
  }
  return dumpTasks(c).map((t, i) => ({
    key: t.taskId || `task-${i}`,
    index: i + 1,
    label: t.subType || `步骤 ${i + 1}`,
    status: t.status || '—',
    reason: t.errorMessage || t.thought,
    durationMs: t.timing?.cost,
    screenshot: taskScreenshotDataUrl(t),
  }));
}

function caseSourceRows(
  c: LibraryCaseRunResultDto,
): Array<{ key: string; value: string }> {
  const fields = c.sourceFields ?? {};
  const rows: Array<{ key: string; value: string }> = [];
  for (const key of CASE_SOURCE_FIELDS) {
    const v = fields[key]?.trim();
    if (v) rows.push({ key, value: v });
  }
  if (rows.length === 0) {
    for (const [key, value] of Object.entries(fields)) {
      const v = value?.trim();
      if (v) rows.push({ key, value: v });
    }
  }
  return rows;
}

/**
 * 用例库运行报告：原始 Case 置顶 + Instruction 步骤（action / expectation / 命令 / 截图）。
 */
export function LibraryRunReportView(props: Props) {
  const { report } = props;
  const s = report.summary;
  const [filter, setFilter] = useState<StatusFilter>('all');
  const [selectedId, setSelectedId] = useState<string | null>(
    () =>
      report.cases.find((c) => c.status === 'failed')?.caseId ??
      report.cases[0]?.caseId ??
      null,
  );
  const [copied, setCopied] = useState(false);
  const [previewSrc, setPreviewSrc] = useState<string | null>(null);

  useEffect(() => {
    if (!previewSrc) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPreviewSrc(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [previewSrc]);

  const filteredCases = useMemo(() => {
    return report.cases.filter((c) => {
      if (filter === 'all') return true;
      if (filter === 'passed') return c.status === 'passed';
      if (filter === 'failed')
        return c.status === 'failed' || c.status === 'timedOut';
      return (
        c.status !== 'passed' &&
        c.status !== 'failed' &&
        c.status !== 'timedOut'
      );
    });
  }, [report.cases, filter]);

  const selected =
    filteredCases.find((c) => c.caseId === selectedId) ??
    filteredCases[0] ??
    null;

  const steps = selected ? buildSteps(selected) : [];
  const sourceRows = selected ? caseSourceRows(selected) : [];
  const artifactsPath =
    props.artifactsPath?.trim() || report.artifactsPath?.trim() || '';

  const copyLink = async () => {
    if (!props.htmlUrl) return;
    try {
      await navigator.clipboard.writeText(props.htmlUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      /* ignore */
    }
  };

  return (
    <section className="omc-library-report-view">
      <header className="omc-library-report-view-head">
        <div>
          <h4 className="omc-case-library-block-title">运行报告</h4>
          <p className="omc-muted omc-library-report-meta">
            {report.groupName}
            {report.finishedAt
              ? ` · ${new Date(report.finishedAt).toLocaleString()}`
              : ''}
            {` · Midscene ${report.sdkVersion}`}
            {report.writtenBackAt
              ? ` · 已回写 ${new Date(report.writtenBackAt).toLocaleString()}`
              : ''}
          </p>
        </div>
        <div className="omc-case-library-block-actions">
          <button
            type="button"
            className="omc-btn primary"
            disabled={props.writingBack || report.cases.length === 0}
            title="将测试结果回写到原始 CSV「测试结果」列"
            onClick={() => void props.onWriteback()}
          >
            {props.writingBack ? '回写中…' : '回写 CSV'}
          </button>
          <button type="button" className="omc-btn" onClick={props.onClose}>
            关闭
          </button>
        </div>
      </header>

      {(props.htmlUrl || artifactsPath) && (
        <div className="omc-library-report-share">
          {props.htmlUrl && (
            <div className="omc-library-report-share-row">
              <span className="omc-muted">独立链接</span>
              <input
                className="omc-library-report-share-input"
                readOnly
                value={props.htmlUrl}
                onFocus={(e) => e.currentTarget.select()}
              />
              <button
                type="button"
                className="omc-btn"
                title="复制链接"
                onClick={() => void copyLink()}
              >
                {copied ? '已复制' : '复制'}
              </button>
              <a
                className="omc-btn"
                href={props.htmlUrl}
                target="_blank"
                rel="noreferrer"
                title="在新标签打开 Midscene 报告"
              >
                打开
              </a>
            </div>
          )}
          {artifactsPath && (
            <div className="omc-library-report-share-row">
              <span className="omc-muted">产物目录</span>
              <code
                className="omc-library-report-share-path"
                title="整夹拷贝后，用浏览器打开目录内 index.html 即可离线查看"
              >
                {artifactsPath}
              </code>
              <span className="omc-muted omc-library-report-share-hint">
                整夹拷贝 · 打开 index.html
              </span>
            </div>
          )}
        </div>
      )}

      <div className="omc-library-report-filters" role="tablist">
        <button
          type="button"
          className={filter === 'all' ? 'is-active' : undefined}
          onClick={() => setFilter('all')}
        >
          全部 {s.total}
        </button>
        <button
          type="button"
          className={filter === 'passed' ? 'is-active omc-pass' : undefined}
          onClick={() => setFilter('passed')}
        >
          成功 {s.passed}
        </button>
        <button
          type="button"
          className={filter === 'failed' ? 'is-active omc-fail' : undefined}
          onClick={() => setFilter('failed')}
        >
          失败 {s.failed}
        </button>
        {s.skipped + s.interrupted + s.timedOut > 0 && (
          <button
            type="button"
            className={filter === 'other' ? 'is-active' : undefined}
            onClick={() => setFilter('other')}
          >
            其他 {s.skipped + s.interrupted + s.timedOut}
          </button>
        )}
      </div>

      <div className="omc-library-report-body">
        <aside className="omc-library-report-case-list">
          {filteredCases.length === 0 ? (
            <p className="omc-muted">当前筛选下无用例</p>
          ) : (
            filteredCases.map((c) => (
              <button
                key={c.caseId}
                type="button"
                className={`omc-library-report-case-item${
                  selected?.caseId === c.caseId ? ' is-selected' : ''
                }`}
                onClick={() => setSelectedId(c.caseId)}
              >
                <span className={statusClass(c.status)}>
                  {statusLabel(c.status)}
                </span>
                <span className="omc-library-report-case-title">{c.title}</span>
                <span className="omc-muted">{formatMs(c.durationMs)}</span>
              </button>
            ))
          )}
        </aside>

        <div className="omc-library-report-detail">
          {!selected ? (
            <p className="omc-muted">请选择左侧用例</p>
          ) : (
            <>
              <article className="omc-report-case-hero">
                <div className="omc-report-case-hero-top">
                  <span
                    className={`omc-report-status-pill ${statusClass(selected.status)}`}
                  >
                    {statusLabel(selected.status)}
                  </span>
                  <h5 className="omc-report-case-title">{selected.title}</h5>
                  <span className="omc-muted omc-report-case-meta">
                    {selected.path?.join(' / ') || '—'}
                    {selected.priority ? ` · ${selected.priority}` : ''}
                    {` · ${formatMs(selected.durationMs)}`}
                  </span>
                </div>
                {selected.reason && (
                  <p
                    className={`omc-report-case-reason${
                      selected.status === 'failed' ||
                      selected.status === 'timedOut'
                        ? ' is-fail'
                        : ''
                    }`}
                  >
                    {selected.status === 'failed' ||
                    selected.status === 'timedOut'
                      ? '失败原因'
                      : '说明'}
                    ：{selected.reason}
                  </p>
                )}
                {sourceRows.length > 0 && (
                  <dl className="omc-report-case-source">
                    {sourceRows.map((row) => (
                      <div key={row.key} className="omc-report-case-source-row">
                        <dt>{row.key}</dt>
                        <dd>{row.value}</dd>
                      </div>
                    ))}
                  </dl>
                )}
              </article>

              <div className="omc-report-steps-head">
                <h6>Instructions</h6>
                <span className="omc-muted">{steps.length} 步</span>
              </div>

              {steps.length === 0 ? (
                <p className="omc-muted">无 Instruction 步骤</p>
              ) : (
                <ol className="omc-report-steps">
                  {steps.map((step) => {
                    const failed =
                      step.satisfied === false ||
                      step.status === 'failed' ||
                      step.status === 'aborted' ||
                      step.status === 'cancelled';
                    return (
                      <li
                        key={step.key}
                        className={`omc-report-step${failed ? ' is-failed' : ''}`}
                      >
                        <div className="omc-report-step-main">
                          <header className="omc-report-step-head">
                            <span className="omc-report-step-index">
                              #{step.index}
                            </span>
                            <span
                              className={`omc-report-status-pill ${statusClass(
                                failed
                                  ? 'failed'
                                  : step.satisfied
                                    ? 'passed'
                                    : step.status,
                              )}`}
                            >
                              {statusLabel(
                                failed
                                  ? 'failed'
                                  : step.satisfied
                                    ? 'passed'
                                    : step.status,
                              )}
                            </span>
                            <strong className="omc-report-step-label">
                              {step.label}
                            </strong>
                            <span className="omc-muted">
                              {formatMs(step.durationMs)}
                            </span>
                          </header>

                          <div className="omc-report-step-fields">
                            {step.action && (
                              <div className="omc-report-field">
                                <span className="omc-report-field-label">
                                  Action
                                </span>
                                <pre className="omc-report-field-value">
                                  {step.action}
                                </pre>
                              </div>
                            )}
                            {step.expectation && (
                              <div className="omc-report-field is-emphasis">
                                <span className="omc-report-field-label">
                                  Expectation
                                </span>
                                <pre className="omc-report-field-value">
                                  {step.expectation}
                                </pre>
                              </div>
                            )}
                            {step.executorCommands &&
                              step.executorCommands.length > 0 && (
                                <div className="omc-report-field is-command">
                                  <span className="omc-report-field-label">
                                    Executor 命令
                                  </span>
                                  <ul className="omc-report-commands">
                                    {step.executorCommands.map((cmd, i) => (
                                      <li key={`${step.key}-cmd-${i}`}>
                                        <code>{cmd}</code>
                                      </li>
                                    ))}
                                  </ul>
                                </div>
                              )}
                            {step.reason && (
                              <div
                                className={`omc-report-field${
                                  failed ? ' is-fail' : ''
                                }`}
                              >
                                <span className="omc-report-field-label">
                                  {failed ? '失败原因' : '说明'}
                                </span>
                                <p className="omc-report-field-value">
                                  {step.reason}
                                </p>
                              </div>
                            )}
                          </div>
                        </div>

                        <figure className="omc-report-step-shot">
                          {step.screenshot ? (
                            <button
                              type="button"
                              className="omc-report-step-shot-btn"
                              title="点击放大预览"
                              onClick={() => setPreviewSrc(step.screenshot!)}
                            >
                              <img
                                src={step.screenshot}
                                alt={`step ${step.index}`}
                              />
                            </button>
                          ) : (
                            <div className="omc-muted omc-report-step-shot-empty">
                              无截图
                            </div>
                          )}
                        </figure>
                      </li>
                    );
                  })}
                </ol>
              )}
            </>
          )}
        </div>
      </div>
      {previewSrc ? (
        <div
          className="omc-report-lightbox"
          role="dialog"
          aria-modal="true"
          aria-label="截图预览"
          onClick={() => setPreviewSrc(null)}
        >
          <button
            type="button"
            className="omc-report-lightbox-close"
            aria-label="关闭预览"
            onClick={() => setPreviewSrc(null)}
          >
            ×
          </button>
          <img
            src={previewSrc}
            alt="截图放大预览"
            className="omc-report-lightbox-img"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      ) : null}
    </section>
  );
}
