import type { CaseRunDto, CompileCaseItemDto } from '../../types/console';

interface StepTreeProps {
  steps: Array<{ order: number; content: string; stepId?: string }>;
  cursor: number;
  stepResults?: CaseRunDto['stepResults'];
  /** 已编译的步骤 order 集合 */
  compiledOrders?: Set<number>;
  selectedOrder?: number | null;
  onSelectOrder?: (order: number) => void;
  compiledItems?: CompileCaseItemDto[];
}

export function StepTree({
  steps,
  cursor,
  stepResults,
  compiledOrders,
  selectedOrder,
  onSelectOrder,
  compiledItems,
}: StepTreeProps) {
  const byOrder = new Map((stepResults ?? []).map((r) => [r.order, r]));
  const compileByOrder = new Map(
    (compiledItems ?? []).map((c) => [c.step.order, c]),
  );

  return (
    <ol className="omc-step-tree">
      {steps.map((step) => {
        const ledger = byOrder.get(step.order);
        const compiled = compileByOrder.get(step.order);
        const active = step.order === cursor + 1;
        const done = step.order <= cursor;
        const selected = selectedOrder === step.order;
        const verdict = ledger?.verdict;
        const isCompiled = compiledOrders?.has(step.order) ?? Boolean(compiled);
        return (
          <li
            key={step.order}
            className={`omc-step-item ${active ? 'active' : ''} ${done ? 'done' : ''} ${selected ? 'selected' : ''} ${verdict ?? ''}`}
            data-verdict={verdict ?? (active ? 'current' : '')}
          >
            <button
              type="button"
              className="omc-step-select"
              onClick={() => onSelectOrder?.(step.order)}
            >
              <div className="omc-step-header">
                <span className="omc-step-num">{step.order}</span>
                {isCompiled && (
                  <span className="omc-tag omc-tag-compiled">已编译</span>
                )}
                {verdict && (
                  <span className={`omc-verdict verdict-${verdict}`}>
                    {verdict}
                  </span>
                )}
                {active && !verdict && (
                  <span className="omc-verdict verdict-pending">next</span>
                )}
              </div>
              <div className="omc-step-content">{step.content}</div>
              {compiled && (
                <div className="omc-step-note omc-muted">
                  → expectation:{' '}
                  {typeof compiled.instruction.expectation === 'string'
                    ? compiled.instruction.expectation.slice(0, 80)
                    : '(json)'}
                  {typeof compiled.instruction.expectation === 'string' &&
                  compiled.instruction.expectation.length > 80
                    ? '…'
                    : ''}
                </div>
              )}
              {ledger?.reason && (
                <div className="omc-step-note">{ledger.reason}</div>
              )}
            </button>
          </li>
        );
      })}
    </ol>
  );
}
