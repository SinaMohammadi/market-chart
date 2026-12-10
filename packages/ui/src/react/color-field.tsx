import { useEffect, useId, useRef, useState } from 'react';
import type { ChartUi } from '../chart-ui.js';
import {
  MIN_TEXT_CONTRAST,
  colorHex,
  contrastRatio,
  formatColorValue,
  isColor,
  parseColorValue,
} from '../colors.js';
import type { ColorValue } from '../colors.js';

const FALLBACK: ColorValue = { r: 0, g: 0, b: 0, a: 1 };

export interface ColorFieldProps {
  readonly ui: ChartUi;
  readonly label: string;
  readonly value: string;
  readonly disabled?: boolean;
  readonly changed?: boolean;
  readonly changedLabel?: string;
  readonly description?: string;
  /** The colour on the other side of text (see `ColorSettingsField.contrastWith`). */
  readonly contrastWith?: string | null;
  readonly minimumContrast?: number;
  /** While dragging the picker or the opacity slider (throttled by the caller). */
  readonly onPreview: (value: string) => void;
  /** A finished choice: a typed code, a recent colour, the end of a drag. */
  readonly onCommit: (value: string) => void;
}

/**
 * A colour setting: the system colour picker, a colour code field, an opacity slider and the recent colours.
 * Every part has a label for screen readers; codes that are not `#rgb`, `#rrggbb`, `rgb()` or `rgba()` are
 * refused with a message, so nothing but a plain colour reaches the setting.
 */
export function ColorField({
  ui,
  label,
  value,
  disabled = false,
  changed = false,
  changedLabel = '',
  description,
  contrastWith,
  minimumContrast = MIN_TEXT_CONTRAST,
  onPreview,
  onCommit,
}: ColorFieldProps) {
  const id = useId();
  const t = (key: string, values?: Record<string, string>): string => ui.translate(key, values);
  const color = parseColorValue(value) ?? FALLBACK;
  const [text, setText] = useState(value);
  const [invalid, setInvalid] = useState(false);
  // What the picker and slider show while the preview waits for its frame (fast key presses add up).
  const [draft, setDraft] = useState<ColorValue | null>(null);
  // The latest value from the picker or the slider, kept as a recent colour once they lose focus (sliders
  // report a change for every arrow key, which must not fill the recent colours).
  const dragged = useRef<string | null>(null);
  useEffect(() => {
    setText(value);
    setInvalid(false);
    setDraft(null);
  }, [value]);

  const applyText = (): void => {
    const next = text.trim();
    if (next === value) return;
    if (!isColor(next)) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    onCommit(next);
  };
  const preview = (next: string): void => {
    dragged.current = next;
    setDraft(parseColorValue(next));
    onPreview(next);
  };
  const endDrag = (): void => {
    const last = dragged.current;
    dragged.current = null;
    if (last) onCommit(last);
  };

  const recent = ui.preferences
    .get()
    .recentColors.filter((c) => isColor(c) && c !== value)
    .slice(0, 8);
  const ratio = contrastWith ? contrastRatio(value, contrastWith) : null;
  const lowContrast = ratio !== null && ratio < minimumContrast;
  const shown = draft ?? color;
  const opacity = Math.round(shown.a * 100);
  // In the language's digits (the colour code stays as written).
  const percent = ui.i18n.formatNumber(opacity / 100, { style: 'percent' });
  const describedBy =
    [description ? `${id}-d` : '', invalid ? `${id}-e` : '', lowContrast ? `${id}-w` : '']
      .filter(Boolean)
      .join(' ') || undefined;

  return (
    <div
      className="mc-ui-row mc-ui-color-row"
      role="group"
      aria-label={label}
      data-changed={changed ? 'true' : undefined}
    >
      <span className="mc-ui-row-label mc-ui-color-label">{label}</span>
      {changed ? (
        <span className="mc-ui-changed" role="img" aria-label={changedLabel} title={changedLabel} />
      ) : null}
      <div className="mc-ui-color-controls">
        <input
          type="color"
          className="mc-ui-color-picker"
          value={colorHex(shown)}
          disabled={disabled}
          aria-label={t('color.pick', { label })}
          onChange={(e) => {
            const picked = parseColorValue(e.target.value);
            if (picked) preview(formatColorValue({ ...picked, a: shown.a }));
          }}
          onBlur={endDrag}
        />
        <input
          type="text"
          className="mc-ui-field mc-ui-color-code"
          dir="ltr"
          spellCheck={false}
          autoComplete="off"
          maxLength={40}
          value={text}
          disabled={disabled}
          aria-label={t('color.code', { label })}
          aria-invalid={invalid ? true : undefined}
          aria-describedby={describedBy}
          onChange={(e) => {
            setText(e.target.value);
            if (invalid) setInvalid(false);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              applyText();
            }
          }}
          onBlur={applyText}
        />
        <input
          type="range"
          className="mc-ui-color-opacity"
          min={0}
          max={100}
          step={1}
          value={opacity}
          disabled={disabled}
          aria-label={t('color.opacity', { label })}
          aria-valuetext={percent}
          onChange={(e) => preview(formatColorValue({ ...shown, a: Number(e.target.value) / 100 }))}
          onBlur={endDrag}
        />
        <output className="mc-ui-color-percent" aria-hidden="true">
          {percent}
        </output>
      </div>
      {recent.length ? (
        <div className="mc-ui-color-recent" role="group" aria-label={t('color.recent')}>
          {recent.map((c) => (
            <button
              key={c}
              type="button"
              className="mc-ui-color-swatch"
              disabled={disabled}
              aria-label={t('color.use', { color: c })}
              title={c}
              // Only checked colours reach a style (see `isColor`).
              style={{ background: c }}
              onClick={() => onCommit(c)}
            />
          ))}
        </div>
      ) : null}
      {description ? (
        <p id={`${id}-d`} className="mc-ui-hint mc-ui-row-hint">
          {description}
        </p>
      ) : null}
      {invalid ? (
        <p id={`${id}-e`} className="mc-ui-hint mc-ui-row-hint mc-ui-row-error" role="alert">
          {t('color.invalid')}
        </p>
      ) : null}
      {lowContrast ? (
        <p id={`${id}-w`} className="mc-ui-hint mc-ui-row-hint mc-ui-row-warning">
          {t('color.lowContrast', {
            ratio: ui.i18n.formatNumber(ratio, { maximumFractionDigits: 1 }),
          })}
        </p>
      ) : null}
    </div>
  );
}

export interface NumberFieldProps {
  readonly label: string;
  readonly value: number;
  readonly min?: number;
  readonly max?: number;
  readonly step?: number;
  readonly slider?: boolean;
  /** Shows the value (in the language's digits); default: as is. */
  readonly format?: (value: number) => string;
  readonly disabled?: boolean;
  readonly changed?: boolean;
  readonly changedLabel?: string;
  readonly description?: string;
  /** Slider drags (throttled by the caller). */
  readonly onPreview: (value: number) => void;
  readonly onCommit: (value: number) => void;
}

/** A number setting: a slider (live preview) or a number field applied on Enter or when it loses focus. */
export function NumberField({
  label,
  value,
  min,
  max,
  step,
  slider = false,
  format = String,
  disabled = false,
  changed = false,
  changedLabel = '',
  description,
  onPreview,
  onCommit,
}: NumberFieldProps) {
  const id = useId();
  const [text, setText] = useState(String(value));
  const [draft, setDraft] = useState<number | null>(null);
  useEffect(() => {
    setText(String(value));
    setDraft(null);
  }, [value]);
  const apply = (): void => {
    const next = Number(text);
    if (text.trim() === '' || !Number.isFinite(next)) {
      setText(String(value));
      return;
    }
    const bounded = Math.min(max ?? Infinity, Math.max(min ?? -Infinity, next));
    if (bounded !== value) onCommit(bounded);
    else setText(String(value));
  };
  return (
    <div className="mc-ui-row" data-changed={changed ? 'true' : undefined}>
      <label htmlFor={id}>{label}</label>
      {changed ? (
        <span className="mc-ui-changed" role="img" aria-label={changedLabel} title={changedLabel} />
      ) : null}
      {slider ? (
        <span className="mc-ui-number-slider">
          <input
            id={id}
            type="range"
            min={min}
            max={max}
            step={step}
            value={draft ?? value}
            aria-valuetext={format(draft ?? value)}
            disabled={disabled}
            aria-describedby={description ? `${id}-d` : undefined}
            onChange={(e) => {
              setDraft(Number(e.target.value));
              onPreview(Number(e.target.value));
            }}
          />
          <output htmlFor={id} aria-hidden="true">
            {format(draft ?? value)}
          </output>
        </span>
      ) : (
        <input
          id={id}
          type="number"
          className="mc-ui-field mc-ui-number"
          dir="ltr"
          min={min}
          max={max}
          step={step ?? 'any'}
          value={text}
          disabled={disabled}
          aria-describedby={description ? `${id}-d` : undefined}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              apply();
            }
          }}
          onBlur={apply}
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
