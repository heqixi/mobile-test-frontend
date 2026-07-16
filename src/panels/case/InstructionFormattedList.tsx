import {
  LoadingOutlined,
  PlayCircleOutlined,
} from '@ant-design/icons';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { InstructionDto } from '../../types/console';

function Field({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="omc-compile-field omc-instruction-compile-field">
      <div className="omc-compile-field-label">
        <span>{label}</span>
      </div>
      <div className="omc-compile-field-value omc-instruction-field-wrap">
        {children}
      </div>
    </div>
  );
}

function toEditableText(value: unknown): string {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  return JSON.stringify(value, null, 2);
}

function hintsToText(hints: string[] | undefined): string {
  return hints?.length ? hints.join('\n') : '';
}

function textToHints(text: string): string[] | undefined {
  const lines = text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  return lines.length > 0 ? lines : undefined;
}

type EditableFieldProps = {
  fieldKey: string;
  editingKey: string | null;
  setEditingKey: (key: string | null) => void;
  value: string;
  placeholder: string;
  disabled?: boolean;
  emptyLabel?: string;
  /** hints 预览用列表 */
  hintsPreview?: string[];
  onCommit: (text: string) => void;
};

function autoSizeTextarea(el: HTMLTextAreaElement | null) {
  if (!el) return;
  el.style.height = 'auto';
  el.style.height = `${el.scrollHeight}px`;
}

function EditableInstructionField({
  fieldKey,
  editingKey,
  setEditingKey,
  value,
  placeholder,
  disabled,
  emptyLabel = '（无）',
  hintsPreview,
  onCommit,
}: EditableFieldProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [draft, setDraft] = useState(value);
  const isEditing = editingKey === fieldKey;

  useEffect(() => {
    if (!isEditing) setDraft(value);
  }, [value, isEditing]);

  useEffect(() => {
    if (isEditing) {
      autoSizeTextarea(textareaRef.current);
      textareaRef.current?.focus();
      textareaRef.current?.select();
    }
  }, [isEditing]);

  const finish = useCallback(
    (save: boolean) => {
      if (save) onCommit(draft);
      else setDraft(value);
      setEditingKey(null);
    },
    [draft, onCommit, setEditingKey, value],
  );

  if (isEditing) {
    return (
      <textarea
        ref={textareaRef}
        className="omc-instruction-field-input omc-instruction-field-box"
        disabled={disabled}
        value={draft}
        placeholder={placeholder}
        rows={1}
        onChange={(e) => {
          setDraft(e.target.value);
          autoSizeTextarea(e.target);
        }}
        onBlur={() => finish(true)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            finish(false);
          }
        }}
      />
    );
  }

  const hasContent = hintsPreview
    ? hintsPreview.length > 0
    : value.trim().length > 0;

  return (
    <div
      className={`omc-instruction-field-preview omc-instruction-field-box${
        disabled ? ' is-disabled' : ''
      }`}
      title={disabled ? undefined : '双击编辑'}
      onDoubleClick={() => {
        if (disabled) return;
        setDraft(value);
        setEditingKey(fieldKey);
      }}
    >
      {hintsPreview ? (
        hintsPreview.length > 0 ? (
          <ul className="omc-compile-hints">
            {hintsPreview.map((hint, i) => (
              <li key={`${i}-${hint.slice(0, 24)}`}>{hint}</li>
            ))}
          </ul>
        ) : (
          <span className="omc-muted">{emptyLabel}</span>
        )
      ) : (
        <pre>{hasContent ? value : emptyLabel}</pre>
      )}
    </div>
  );
}

type Props = {
  instructions: InstructionDto[];
  selectedTitle?: string | null;
  emptyHint?: string;
  loading?: boolean;
  activeInstructionId?: string | null;
  onRunInstruction?: (instruction: InstructionDto) => void;
  onUpdateInstruction?: (index: number, next: InstructionDto) => void;
};

/**
 * 格式化展示 Instruction 列表；双击字段进入编辑。
 */
export function InstructionFormattedList(props: Props) {
  const editable = Boolean(props.onUpdateInstruction);
  const [editingKey, setEditingKey] = useState<string | null>(null);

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
      {props.instructions.map((instruction, index) => {
        const id = instruction.instructionId;
        const isActive =
          Boolean(id) && props.activeInstructionId === id;
        const patch = (partial: Partial<InstructionDto>) => {
          props.onUpdateInstruction?.(index, {
            ...instruction,
            ...partial,
          });
        };
        const fieldKey = (name: string) =>
          `${id ?? index}-${name}`;

        return (
          <article
            key={id ?? index}
            className={`omc-instruction-formatted-card${
              isActive ? ' is-running' : ''
            }`}
          >
            <header className="omc-instruction-formatted-head">
              <div className="omc-instruction-formatted-title">
                <span className="omc-instruction-index">#{index + 1}</span>
                <code className="omc-muted">
                  {id?.slice(0, 8) ?? '—'}
                </code>
              </div>
              {props.onRunInstruction && (
                <button
                  type="button"
                  className={`omc-btn omc-library-run-btn${
                    isActive ? ' is-loading' : ''
                  }`}
                  disabled={props.loading || isActive}
                  title={
                    isActive ? '正在运行…' : '运行本条 Instruction'
                  }
                  onClick={() => void props.onRunInstruction?.(instruction)}
                >
                  {isActive ? (
                    <LoadingOutlined spin />
                  ) : (
                    <PlayCircleOutlined />
                  )}
                  <span>{isActive ? '运行中' : '运行'}</span>
                </button>
              )}
            </header>
            <div className="omc-compile-map">
              <Field label="preconditions">
                {editable ? (
                  <EditableInstructionField
                    fieldKey={fieldKey('preconditions')}
                    editingKey={editingKey}
                    setEditingKey={setEditingKey}
                    value={toEditableText(instruction.preconditions)}
                    placeholder="前提条件"
                    disabled={props.loading}
                    onCommit={(text) =>
                      patch({
                        preconditions: text.trim() || undefined,
                      })
                    }
                  />
                ) : (
                  <div className="omc-instruction-field-preview omc-instruction-field-box">
                    <pre>
                      {toEditableText(instruction.preconditions) || '（无）'}
                    </pre>
                  </div>
                )}
              </Field>
              <Field label="expectation">
                {editable ? (
                  <EditableInstructionField
                    fieldKey={fieldKey('expectation')}
                    editingKey={editingKey}
                    setEditingKey={setEditingKey}
                    value={toEditableText(instruction.expectation)}
                    placeholder="期望结果"
                    disabled={props.loading}
                    onCommit={(text) =>
                      patch({ expectation: text })
                    }
                  />
                ) : (
                  <div className="omc-instruction-field-preview omc-instruction-field-box">
                    <pre>
                      {toEditableText(instruction.expectation) || '（无）'}
                    </pre>
                  </div>
                )}
              </Field>
              <Field label="hints">
                {editable ? (
                  <EditableInstructionField
                    fieldKey={fieldKey('hints')}
                    editingKey={editingKey}
                    setEditingKey={setEditingKey}
                    value={hintsToText(instruction.hints)}
                    hintsPreview={instruction.hints}
                    placeholder="每行一条 hint"
                    disabled={props.loading}
                    onCommit={(text) =>
                      patch({ hints: textToHints(text) })
                    }
                  />
                ) : instruction.hints?.length ? (
                  <div className="omc-instruction-field-preview omc-instruction-field-box">
                    <ul className="omc-compile-hints">
                      {instruction.hints.map((hint, i) => (
                        <li key={`${i}-${hint.slice(0, 24)}`}>{hint}</li>
                      ))}
                    </ul>
                  </div>
                ) : (
                  <span className="omc-muted">（无）</span>
                )}
              </Field>
            </div>
          </article>
        );
      })}
    </div>
  );
}
