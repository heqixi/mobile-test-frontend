import type { ReactNode } from 'react';
import type { InstructionDto } from '../../types/console';

function Field({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="omc-compile-field">
      <div className="omc-compile-field-label">
        <span>{label}</span>
      </div>
      <div className="omc-compile-field-value">{children}</div>
    </div>
  );
}

function displayText(value: unknown): string {
  if (value == null || value === '') return '（无）';
  if (typeof value === 'string') return value;
  return JSON.stringify(value, null, 2);
}

type Props = {
  instructions: InstructionDto[];
  selectedTitle?: string | null;
  emptyHint?: string;
};

/**
 * 格式化展示 Instruction 列表（非 JSON 编辑器）。
 */
export function InstructionFormattedList(props: Props) {
  if (props.instructions.length === 0) {
    return (
      <p className="omc-muted">
        {props.emptyHint ?? '选择用例并编译后在此查看 Instruction'}
      </p>
    );
  }

  return (
    <div className="omc-instruction-formatted-list">
      {props.selectedTitle && (
        <p className="omc-muted omc-instruction-formatted-context">
          用例：<strong>{props.selectedTitle}</strong>
        </p>
      )}
      {props.instructions.map((instruction, index) => (
        <article
          key={instruction.instructionId ?? index}
          className="omc-instruction-formatted-card"
        >
          <header className="omc-instruction-formatted-head">
            <span className="omc-instruction-index">#{index + 1}</span>
            <code className="omc-muted">
              {instruction.instructionId?.slice(0, 8) ?? '—'}
            </code>
          </header>
          <div className="omc-compile-map">
            <Field label="preconditions">
              <pre>{displayText(instruction.preconditions)}</pre>
            </Field>
            <Field label="expectation">
              <pre>{displayText(instruction.expectation)}</pre>
            </Field>
            <Field label="hints">
              {instruction.hints?.length ? (
                <ul className="omc-compile-hints">
                  {instruction.hints.map((hint, i) => (
                    <li key={`${i}-${hint.slice(0, 24)}`}>{hint}</li>
                  ))}
                </ul>
              ) : (
                <span className="omc-muted">（无）</span>
              )}
            </Field>
          </div>
        </article>
      ))}
    </div>
  );
}
