import type { CaseSummary, RunMode } from '../../types/console';

interface CaseStepSelectorProps {
  cases: CaseSummary[];
  selectedCaseId?: string;
  onSelect: (caseId: string) => void;
  disabled?: boolean;
}

export function CaseStepSelector({
  cases,
  selectedCaseId,
  onSelect,
  disabled,
}: CaseStepSelectorProps) {
  return (
    <label className="omc-field">
      <span className="omc-label">用例</span>
      <select
        className="omc-select"
        value={selectedCaseId ?? ''}
        disabled={disabled}
        onChange={(e) => onSelect(e.target.value)}
      >
        <option value="">选择用例…</option>
        {cases.map((item) => (
          <option key={item.caseId} value={item.caseId}>
            [{item.priority}] {item.title}
          </option>
        ))}
      </select>
    </label>
  );
}

interface RunModeBarProps {
  mode: RunMode;
  onChange: (mode: RunMode) => void;
  disabled?: boolean;
}

const MODES: { id: RunMode; label: string }[] = [
  { id: 'step', label: '单步' },
  { id: 'auto', label: '自动' },
  { id: 'manual', label: '手动' },
  { id: 'paused', label: '暂停' },
];

export function RunModeBar({ mode, onChange, disabled }: RunModeBarProps) {
  return (
    <div className="omc-mode-bar">
      {MODES.map((item) => (
        <button
          key={item.id}
          type="button"
          className={`omc-btn omc-btn-mode ${mode === item.id ? 'active' : ''}`}
          disabled={disabled}
          onClick={() => onChange(item.id)}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}
