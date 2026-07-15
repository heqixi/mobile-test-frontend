interface VitestState {
  running: boolean;
  lastCommand?: string;
  exitCode?: number | null;
  startedAt?: string;
  finishedAt?: string;
  output: string;
}

interface Report {
  name: string;
  path: string;
  mtime: number;
}

interface RegressionRow {
  stepId: string;
  phase: string;
  changed: boolean;
  fields: string[];
}

interface Props {
  vitest: VitestState | null;
  reports: Report[];
  regression: RegressionRow[];
  onRun: () => void;
  loading: boolean;
}

export function VitestPanel({ vitest, reports, regression, onRun, loading }: Props) {
  const reportBase =
    typeof window !== 'undefined'
      ? (import.meta.env.PUBLIC_CONSOLE_URL as string) || 'http://127.0.0.1:4100'
      : '';

  return (
    <section className="omc-section omc-vitest">
      <h3>Vitest 执行器</h3>
      <div className="omc-vitest-toolbar">
        <button
          type="button"
          className="omc-btn primary"
          disabled={loading || vitest?.running}
          onClick={onRun}
        >
          {vitest?.running ? '运行中…' : '运行 test:executor'}
        </button>
        {vitest?.exitCode != null && !vitest.running && (
          <span className={vitest.exitCode === 0 ? 'omc-pass' : 'omc-fail'}>
            exit {vitest.exitCode}
          </span>
        )}
      </div>
      {vitest?.lastCommand && (
        <p className="omc-muted">
          <code>{vitest.lastCommand}</code>
        </p>
      )}
      {vitest?.output && (
        <pre className="omc-vitest-output">{vitest.output.slice(-4000)}</pre>
      )}

      {reports.length > 0 && (
        <div className="omc-reports">
          <h4>Midscene 报告</h4>
          <ul>
            {reports.map((r) => (
              <li key={r.path}>
                <a
                  href={`${typeof window !== 'undefined' ? ((import.meta.env.PUBLIC_CONSOLE_URL as string) || 'http://127.0.0.1:4100') : ''}/reports/${r.name}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  {r.name}
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}

      {regression.length > 0 && (
        <div className="omc-regression">
          <h4>快照回归 (case-context)</h4>
          <table className="omc-table">
            <thead>
              <tr>
                <th>Step</th>
                <th>Phase</th>
                <th>Fields</th>
              </tr>
            </thead>
            <tbody>
              {regression.map((row) => (
                <tr key={`${row.stepId}-${row.phase}`}>
                  <td>{row.stepId}</td>
                  <td>{row.phase}</td>
                  <td>{row.fields.join(', ') || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
