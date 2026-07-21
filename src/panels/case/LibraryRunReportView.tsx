import { useMemo, useState } from 'react';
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
  /** Midscene HTML（业务库直链） */
  htmlUrl?: string | null;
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

function statusClass(status: MidsceneTestStatus): string {
  switch (status) {
    case 'passed':
      return 'omc-pass';
    case 'failed':
    case 'timedOut':
      return 'omc-fail';
    case 'interrupted':
      return 'omc-warn';
    default:
      return 'omc-muted';
  }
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

function firstFailedTask(tasks: DumpTask[]): DumpTask | undefined {
  return tasks.find((t) => t.status === 'failed' || t.status === 'cancelled');
}

/**
 * 用例库运行报告：左侧用例列表 + 状态筛选 + 中间截图/失败概要。
 * Midscene HTML 查看器另开；其左侧是「当前用例内步骤」，用例切换在顶部下拉。
 */
export function LibraryRunReportView(props: Props) {
  const { report } = props;
  const s = report.summary;
  const [filter, setFilter] = useState<StatusFilter>('all');
  const [selectedId, setSelectedId] = useState<string | null>(
    () => report.cases.find((c) => c.status === 'failed')?.caseId ?? report.cases[0]?.caseId ?? null,
  );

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

  const tasks = selected ? dumpTasks(selected) : [];
  const failedTask = selected ? firstFailedTask(tasks) : undefined;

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
          {props.htmlUrl && (
            <a
              className="omc-btn"
              href={props.htmlUrl}
              target="_blank"
              rel="noreferrer"
              title="Midscene 查看器：顶部下拉可切换/筛选全部用例；左侧是当前用例的步骤"
            >
              打开 Midscene 报告
            </a>
          )}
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
                <span className={statusClass(c.status)}>{c.status}</span>
                <span className="omc-library-report-case-title">{c.title}</span>
                <span className="omc-muted">
                  {Math.round(c.durationMs)}ms
                </span>
              </button>
            ))
          )}
        </aside>

        <div className="omc-library-report-detail">
          {!selected ? (
            <p className="omc-muted">请选择左侧用例</p>
          ) : (
            <>
              <div className="omc-library-report-detail-head">
                <h5>
                  <span className={statusClass(selected.status)}>
                    {selected.status}
                  </span>{' '}
                  {selected.title}
                </h5>
                <p className="omc-muted">
                  {selected.path?.join(' / ') || '—'}
                  {selected.priority ? ` · ${selected.priority}` : ''}
                  {` · ${Math.round(selected.durationMs)}ms`}
                </p>
                {selected.reason && (
                  <p className="omc-library-report-reason">
                    {selected.status === 'failed' ||
                    selected.status === 'timedOut'
                      ? '失败原因：'
                      : '说明：'}
                    {selected.reason}
                  </p>
                )}
                {failedTask && (
                  <p className="omc-library-report-fail-step omc-fail">
                    失败步骤：
                    {failedTask.subType || failedTask.taskId || 'unknown'}
                    {failedTask.errorMessage
                      ? ` — ${failedTask.errorMessage}`
                      : ''}
                  </p>
                )}
              </div>

              <div className="omc-library-report-shots">
                {tasks.length === 0 ? (
                  <p className="omc-muted">无步骤截图</p>
                ) : (
                  tasks.map((t, i) => {
                    const src = taskScreenshotDataUrl(t);
                    const failed =
                      t.status === 'failed' || t.status === 'cancelled';
                    return (
                      <figure
                        key={t.taskId || `step-${i}`}
                        className={`omc-library-report-shot${
                          failed ? ' is-failed' : ''
                        }`}
                      >
                        <figcaption>
                          <span className={failed ? 'omc-fail' : 'omc-pass'}>
                            {t.status || '—'}
                          </span>{' '}
                          {t.subType || `步骤 ${i + 1}`}
                          {t.timing?.cost != null
                            ? ` · ${Math.round(t.timing.cost)}ms`
                            : ''}
                          {t.errorMessage ? (
                            <div className="omc-fail">{t.errorMessage}</div>
                          ) : null}
                        </figcaption>
                        {src ? (
                          <img src={src} alt={t.subType || `step ${i + 1}`} />
                        ) : (
                          <div className="omc-muted">无截图</div>
                        )}
                      </figure>
                    );
                  })
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
