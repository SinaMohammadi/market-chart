import { useEffect, useId, useState } from 'react';

export interface TextFieldProps {
  readonly label: string;
  readonly value: string;
  readonly maxLength?: number;
  /** A text area: Ctrl/⌘+Enter applies, Enter starts a new line. */
  readonly multiline?: boolean;
  readonly disabled?: boolean;
  readonly changed?: boolean;
  readonly changedLabel?: string;
  readonly description?: string;
  /** Called when the user leaves the field or applies it with the keyboard, only if the text changed. */
  readonly onCommit: (value: string) => void;
}

/**
 * A text setting. The draft stays local while typing (the chart is not redrawn for every key); it is applied
 * when the field loses focus or with Enter (Ctrl/⌘+Enter in a text area). Escape brings back the stored text.
 */
export function TextField({
  label,
  value,
  maxLength,
  multiline = false,
  disabled = false,
  changed = false,
  changedLabel = '',
  description,
  onCommit,
}: TextFieldProps) {
  const id = useId();
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = (): void => {
    if (draft !== value) onCommit(draft);
  };
  const common = {
    id,
    className: 'mc-ui-field mc-ui-text-field',
    value: draft,
    disabled,
    dir: 'auto' as const,
    maxLength,
    'aria-describedby': description ? `${id}-d` : undefined,
    onBlur: commit,
  };
  return (
    <div className="mc-ui-row mc-ui-text-row" data-changed={changed ? 'true' : undefined}>
      <label htmlFor={id}>{label}</label>
      {changed ? (
        <span className="mc-ui-changed" role="img" aria-label={changedLabel} title={changedLabel} />
      ) : null}
      {multiline ? (
        <textarea
          {...common}
          rows={3}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              commit();
            } else if (e.key === 'Escape' && draft !== value) {
              e.stopPropagation();
              setDraft(value);
            }
          }}
        />
      ) : (
        <input
          {...common}
          type="text"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commit();
            } else if (e.key === 'Escape' && draft !== value) {
              e.stopPropagation();
              setDraft(value);
            }
          }}
        />
      )}
      {description ? (
        <p id={`${id}-d`} className="mc-ui-hint mc-ui-row-hint">
          {description}
        </p>
      ) : null}
    </div>
  );
}
