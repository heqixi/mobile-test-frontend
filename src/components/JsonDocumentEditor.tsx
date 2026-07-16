import { useEffect, useMemo, useState } from 'react';
import { JsonEditor } from 'json-edit-react';

type Props = {
  value: unknown;
  onChange?: (next: unknown) => void;
  /** 只读预览，不可切换编辑 */
  readOnly?: boolean;
  minHeight?: number;
};

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/**
 * JSON 文档：预览 / 编辑切换；编辑态基于 json-edit-react。
 */
export function JsonDocumentEditor(props: Props) {
  const [mode, setMode] = useState<'preview' | 'edit'>('preview');
  const [draft, setDraft] = useState(() => cloneJson(props.value));
  const [parseError, setParseError] = useState<string | null>(null);
  const [rawText, setRawText] = useState(() =>
    JSON.stringify(props.value, null, 2),
  );

  const readOnly = props.readOnly === true;
  const canEdit = !readOnly && Boolean(props.onChange);

  useEffect(() => {
    const next = cloneJson(props.value);
    setDraft(next);
    setRawText(JSON.stringify(next, null, 2));
    setParseError(null);
  }, [props.value]);

  const pretty = useMemo(
    () => JSON.stringify(props.value, null, 2),
    [props.value],
  );

  const applyRaw = () => {
    if (!props.onChange) return;
    try {
      const parsed = JSON.parse(rawText) as unknown;
      setParseError(null);
      setDraft(cloneJson(parsed));
      props.onChange(parsed);
    } catch (err) {
      setParseError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="omc-json-doc">
      {canEdit && (
        <div className="omc-json-doc-toolbar">
          <div className="omc-segmented">
            <button
              type="button"
              className={mode === 'preview' ? 'active' : ''}
              onClick={() => setMode('preview')}
            >
              预览
            </button>
            <button
              type="button"
              className={mode === 'edit' ? 'active' : ''}
              onClick={() => setMode('edit')}
            >
              编辑
            </button>
          </div>
          {mode === 'edit' && (
            <button
              type="button"
              className="omc-btn"
              onClick={applyRaw}
            >
              应用 JSON
            </button>
          )}
        </div>
      )}

      {mode === 'preview' || readOnly ? (
        <pre
          className="omc-json omc-json-doc-preview"
          style={{ minHeight: props.minHeight }}
        >
          {pretty}
        </pre>
      ) : (
        <>
          <textarea
            className="omc-json-raw-editor"
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            spellCheck={false}
            style={{ minHeight: props.minHeight ?? 240 }}
          />
          {parseError && <p className="omc-error">{parseError}</p>}
          <div className="omc-json-tree-editor">
            <JsonEditor
              data={draft}
              setData={(next) => {
                const cloned = cloneJson(next);
                setDraft(cloned);
                setRawText(JSON.stringify(cloned, null, 2));
                setParseError(null);
                props.onChange?.(cloned);
              }}
              rootName="root"
              collapse={2}
            />
          </div>
        </>
      )}
    </div>
  );
}
