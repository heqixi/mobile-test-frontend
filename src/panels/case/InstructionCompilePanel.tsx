import type { ReactNode } from 'react';
import type { CompileCaseItemDto, InstructionDto } from '../../types/console';

interface Props {
  item: CompileCaseItemDto | null;
  /** 高亮展示的覆盖提示 */
  emptyHint?: string;
}

function Field({
  label,
  children,
  note,
}: {
  label: string;
  children: ReactNode;
  note?: string;
}) {
  return (
    <div className="omc-compile-field">
      <div className="omc-compile-field-label">
        <span>{label}</span>
        {note && <span className="omc-muted">{note}</span>}
      </div>
      <div className="omc-compile-field-value">{children}</div>
    </div>
  );
}

function expectationText(instruction: InstructionDto): string {
  const e = instruction.expectation;
  return typeof e === 'string' ? e : JSON.stringify(e, null, 2);
}

/**
 * 展示一步 CaseStep → Instruction 的编译映射。
 */
export function InstructionCompilePanel({ item, emptyHint }: Props) {
  if (!item) {
    return (
      <section className="omc-section omc-compile-panel">
        <h3>编译结果 · Instruction</h3>
        <p className="omc-muted">
          {emptyHint ?? '选择左侧步骤，查看 compile_instruction 产出'}
        </p>
      </section>
    );
  }

  const { step, instruction } = item;
  const source =
    (instruction.metadata?.expectationSource as string | undefined) ??
    'step.intent';
  const sourceIntent =
    (instruction.metadata?.sourceIntent as string | undefined) ?? step.intent;

  return (
    <section className="omc-section omc-compile-panel">
      <h3>编译结果 · Instruction</h3>
      <p className="omc-compile-pipeline">
        <code>CaseStep#{step.order}</code>
        <span aria-hidden> → </span>
        <code>compile_instruction</code>
        <span aria-hidden> → </span>
        <code>Instruction</code>
      </p>

      <div className="omc-compile-map">
        <Field label="step.intent（源）" note="用例定义原文">
          <pre>{sourceIntent}</pre>
        </Field>
        <Field
          label="expectation（编译）"
          note={
            source === 'promptOverride'
              ? '来自 promptOverride'
              : '来自 step.intent'
          }
        >
          <pre data-source={source}>{expectationText(instruction)}</pre>
        </Field>
        <Field label="preconditions" note="用例级 → Instruction">
          <pre>
            {instruction.preconditions
              ? typeof instruction.preconditions === 'string'
                ? instruction.preconditions
                : JSON.stringify(instruction.preconditions, null, 2)
              : '（无）'}
          </pre>
        </Field>
        <Field label="actions" note="主操作脚本 → Midscene">
          {instruction.actions?.length ? (
            <ul className="omc-compile-hints">
              {instruction.actions.map((a) => (
                <li key={a}>{a}</li>
              ))}
            </ul>
          ) : (
            <span className="omc-muted">（无）</span>
          )}
        </Field>
        <Field label="hints" note="清障/补充提示">
          {instruction.hints?.length ? (
            <ul className="omc-compile-hints">
              {instruction.hints.map((h) => (
                <li key={h}>{h}</li>
              ))}
            </ul>
          ) : (
            <span className="omc-muted">（无）</span>
          )}
        </Field>
        <Field label="metadata">
          <pre>{JSON.stringify(instruction.metadata ?? {}, null, 2)}</pre>
        </Field>
        <Field label="instructionId">
          <code>{instruction.instructionId}</code>
        </Field>
      </div>

      <details>
        <summary>完整 Instruction JSON</summary>
        <pre className="omc-json">{JSON.stringify(instruction, null, 2)}</pre>
      </details>
    </section>
  );
}
