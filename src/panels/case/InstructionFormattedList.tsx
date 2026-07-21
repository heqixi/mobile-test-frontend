import {
  DeleteOutlined,
  LoadingOutlined,
  PlayCircleOutlined,
  PlusOutlined,
} from '@ant-design/icons';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type {
  ExpectationEvidenceBindingDto,
  InstructionDto,
  StoredVisualEvidenceDto,
} from '../../types/console';

/** 新建空白 Instruction（插入用） */
export function createBlankInstruction(): InstructionDto {
  const instructionId =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `instr-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
  return {
    instructionId,
    expectation: '',
    preconditions: '',
    actions: [],
    hints: [],
  };
}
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

function listToText(items: string[] | undefined): string {
  return items?.length ? items.join('\n') : '';
}

function textToList(text: string): string[] | undefined {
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
  /** 列表预览（actions / hints） */
  listPreview?: string[];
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
  listPreview,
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

  const hasContent = listPreview
    ? listPreview.length > 0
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
      {listPreview ? (
        listPreview.length > 0 ? (
          <ul className="omc-compile-hints">
            {listPreview.map((item, i) => (
              <li key={`${i}-${item.slice(0, 24)}`}>{item}</li>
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
  /** 在 index 处上方（before）或下方（after）插入空白 Instruction */
  onInsertInstruction?: (
    index: number,
    position: 'before' | 'after',
  ) => void;
  /** 删除 index 处 Instruction */
  onRemoveInstruction?: (index: number) => void;
  onReviewEvidence?: (
    index: number,
    status: 'approved' | 'rejected',
  ) => void;
};

function readEvidenceBinding(
  instruction: InstructionDto,
): ExpectationEvidenceBindingDto | undefined {
  const raw = instruction.metadata?.expectationEvidence;
  if (!raw || typeof raw !== 'object') return undefined;
  return raw as ExpectationEvidenceBindingDto;
}

function EvidenceAnchor(props: {
  binding: ExpectationEvidenceBindingDto;
  disabled?: boolean;
  onReview?: (status: 'approved' | 'rejected') => void;
}) {
  const { binding, disabled, onReview } = props;
  const show: StoredVisualEvidenceDto | undefined =
    binding.candidate?.review.status === 'pending' ||
    binding.candidate?.validation?.status === 'awaiting_successor' ||
    binding.candidate?.validation?.status === 'false_positive'
      ? binding.candidate
      : binding.golden ?? binding.candidate;
  if (!show) return null;
  const pending =
    show.review.status === 'pending' ||
    show.validation?.status === 'awaiting_successor';
  const falsePositive = show.validation?.status === 'false_positive';
  const truePositive =
    show.validation?.status === 'true_positive' ||
    (show.review.status === 'approved' && !falsePositive);
  const img =
    show.assets.annotatedDataUrl ??
    show.assets.screenshotDataUrl ??
    show.assets.imageHttpUrl;

  const title = falsePositive
    ? '期望视觉参考（疑似 false-positive）'
    : pending
      ? '期望视觉参考（待下游验证）'
      : truePositive
        ? '期望视觉参考（Golden / true-positive）'
        : '期望视觉参考';

  return (
    <div className="omc-expectation-evidence">
      <div className="omc-expectation-evidence-head">
        <strong>{title}</strong>
        {pending && onReview && (
          <div className="omc-expectation-evidence-actions">
            <button
              type="button"
              className="omc-btn omc-library-run-btn"
              disabled={disabled}
              onClick={() => onReview('approved')}
            >
              人工通过
            </button>
            <button
              type="button"
              className="omc-btn omc-library-stop-btn"
              disabled={disabled}
              onClick={() => onReview('rejected')}
            >
              驳回
            </button>
          </div>
        )}
      </div>
      {img && (
        <img
          className="omc-visual-evidence-thumb"
          src={img}
          alt="expectation evidence"
        />
      )}
      {show.assets.imageHttpUrl && (
        <p className="omc-muted">
          <a href={show.assets.imageHttpUrl} target="_blank" rel="noreferrer">
            打开参考图
          </a>
        </p>
      )}
      <p className="omc-muted">
        {falsePositive
          ? '下游 Instruction 失败：本图不升 Golden，Replay 不会使用。'
          : pending
            ? '本步成功态是下一步的初始条件；需等下一条成功（单步会自动跑下一步验证），或人工核验。末步除外，可直接升 Golden。'
            : show.review.reviewer === 'case-tail'
              ? '末步 Golden：无需下游验证。Judge 失败时本图作为 Expectation 参考；下一步会把它当作 PreCondition 参考。'
              : '已通过下游验证（或人工核验）。Judge 失败时：上一步 Golden=PreCondition 参考，本步 Golden=Expectation 参考。'}
      </p>
      {show.regions.length > 0 && (
        <ul className="omc-compile-hints">
          {show.regions.map((r) => (
            <li key={r.id}>
              {r.label}
              {r.locateOk ? '' : ' (miss)'} — {r.phrase}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * 格式化展示 Instruction 列表；双击字段进入编辑，退出编辑后自动保存；
 * 插入/删除条目也会自动保存。
 */
export function InstructionFormattedList(props: Props) {
  const editable = Boolean(props.onUpdateInstruction);
  const canMutateList =
    Boolean(props.onInsertInstruction) || Boolean(props.onRemoveInstruction);
  const [editingKey, setEditingKey] = useState<string | null>(null);

  if (props.instructions.length === 0) {
    return (
      <div className="omc-instruction-formatted-empty">
        <p className="omc-muted">
          {props.emptyHint ?? '选择用例并编译后在此查看 Instruction'}
        </p>
        {props.onInsertInstruction && (
          <button
            type="button"
            className="omc-btn"
            disabled={props.loading}
            onClick={() => props.onInsertInstruction?.(0, 'before')}
          >
            <PlusOutlined />
            <span>添加 Instruction</span>
          </button>
        )}
      </div>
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
              <div className="omc-instruction-formatted-actions">
                {canMutateList && (
                  <>
                    {props.onInsertInstruction && (
                      <>
                        <button
                          type="button"
                          className="omc-btn omc-instruction-list-btn"
                          disabled={props.loading}
                          title="在上方插入"
                          onClick={() =>
                            props.onInsertInstruction?.(index, 'before')
                          }
                        >
                          <PlusOutlined />
                          <span>上方插入</span>
                        </button>
                        <button
                          type="button"
                          className="omc-btn omc-instruction-list-btn"
                          disabled={props.loading}
                          title="在下方插入"
                          onClick={() =>
                            props.onInsertInstruction?.(index, 'after')
                          }
                        >
                          <PlusOutlined />
                          <span>下方插入</span>
                        </button>
                      </>
                    )}
                    {props.onRemoveInstruction && (
                      <button
                        type="button"
                        className="omc-btn omc-instruction-list-btn omc-instruction-list-btn-danger"
                        disabled={props.loading}
                        title="删除本条"
                        onClick={() => props.onRemoveInstruction?.(index)}
                      >
                        <DeleteOutlined />
                        <span>删除</span>
                      </button>
                    )}
                  </>
                )}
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
              </div>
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
              {(() => {
                const binding = readEvidenceBinding(instruction);
                if (!binding?.candidate && !binding?.golden) return null;
                return (
                  <EvidenceAnchor
                    binding={binding}
                    disabled={props.loading}
                    onReview={
                      props.onReviewEvidence
                        ? (status) =>
                            props.onReviewEvidence?.(index, status)
                        : undefined
                    }
                  />
                );
              })()}
              <Field label="actions">
                {editable ? (
                  <EditableInstructionField
                    fieldKey={fieldKey('actions')}
                    editingKey={editingKey}
                    setEditingKey={setEditingKey}
                    value={listToText(instruction.actions)}
                    listPreview={instruction.actions}
                    placeholder="每行一条 action（主操作脚本）"
                    disabled={props.loading}
                    onCommit={(text) =>
                      patch({ actions: textToList(text) })
                    }
                  />
                ) : instruction.actions?.length ? (
                  <div className="omc-instruction-field-preview omc-instruction-field-box">
                    <ul className="omc-compile-hints">
                      {instruction.actions.map((action, i) => (
                        <li key={`${i}-${action.slice(0, 24)}`}>
                          {action}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : (
                  <span className="omc-muted">（无）</span>
                )}
              </Field>
              <Field label="hints">
                {editable ? (
                  <EditableInstructionField
                    fieldKey={fieldKey('hints')}
                    editingKey={editingKey}
                    setEditingKey={setEditingKey}
                    value={listToText(instruction.hints)}
                    listPreview={instruction.hints}
                    placeholder="每行一条 hint（清障/补充）"
                    disabled={props.loading}
                    onCommit={(text) =>
                      patch({ hints: textToList(text) })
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
