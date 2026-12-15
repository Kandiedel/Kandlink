import { useId } from 'react';

import { cx } from '../../internal/cx.ts';
import styles from './Field.module.css';

import type {
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from 'react';

type NativeInputProps = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'id' | 'aria-describedby' | 'aria-invalid' | 'children'
>;

interface FieldTextProps {
  /** Visible label above the control. Every field has one; placeholders never replace it. */
  readonly label: ReactNode;
  /** Helper text below the control, linked with `aria-describedby`. */
  readonly hint?: ReactNode;
  /**
   * Error text below the control. Setting it marks the input invalid. Server-side validation
   * passes it in, so the field works the same without JavaScript.
   */
  readonly error?: ReactNode;
}

interface ShellProps extends FieldTextProps {
  readonly className?: string | undefined;
  readonly children: (control: {
    readonly id: string;
    readonly describedBy: string | undefined;
    readonly invalid: boolean;
  }) => ReactNode;
  readonly after?: (ids: { readonly statusId: string }) => ReactNode;
}

function FieldShell({ label, hint, error, className, children, after }: ShellProps) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const statusId = `${id}-status`;
  const invalid = error !== undefined && error !== null && error !== false;
  const hasHint = hint !== undefined && hint !== null && hint !== false;
  const describedBy =
    cx(invalid && errorId, hasHint && hintId, after !== undefined && statusId) || undefined;

  return (
    <div className={cx(styles.field, className)}>
      <label className={styles.label} htmlFor={id}>
        {label}
      </label>
      {children({ id, describedBy, invalid })}
      {after?.({ statusId })}
      {hasHint ? (
        <p id={hintId} className={styles.hint}>
          {hint}
        </p>
      ) : null}
      {invalid ? (
        <p id={errorId} className={styles.error}>
          {error}
        </p>
      ) : null}
    </div>
  );
}

export interface TextFieldProps extends NativeInputProps, FieldTextProps {
  /**
   * Required so every field states what it holds. Set `inputMode` and `autoComplete` to match
   * (docs/design.md, Inputs and fields).
   */
  readonly type:
    'text' | 'email' | 'password' | 'url' | 'search' | 'tel' | 'number' | 'datetime-local';
  readonly name: string;
  /** Class for the outer wrapper. */
  readonly className?: string | undefined;
}

/** Labelled text input with helper and error text. */
export function TextField({ label, hint, error, className, ...inputProps }: TextFieldProps) {
  return (
    <FieldShell label={label} hint={hint} error={error} className={className}>
      {({ id, describedBy, invalid }) => (
        <input
          id={id}
          className={styles.input}
          aria-describedby={describedBy}
          aria-invalid={invalid || undefined}
          {...inputProps}
        />
      )}
    </FieldShell>
  );
}

export interface SearchFieldProps extends Omit<NativeInputProps, 'type'>, FieldTextProps {
  readonly name: string;
  /** Class for the outer wrapper. */
  readonly className?: string | undefined;
  /**
   * Keyboard shortcut that focuses the field, for example "/". Shown as a key at the end of the
   * field, like in the search of the nav strip, while the field is not focused.
   */
  readonly shortcut?: string | undefined;
  /**
   * Whether the shortcut works right now, for example only once JavaScript runs. Until then
   * the key stays hidden and `aria-keyshortcuts` is left out. The markup stays the same either
   * way, so the input keeps its focus when this changes. Defaults to true.
   */
  readonly shortcutActive?: boolean | undefined;
}

/**
 * Labelled search input in the look of the search in the nav strip: a magnifier in front, the
 * placeholder in the muted colour, the clear button drawn in the same stroke style, and the
 * shortcut key at the end until the field is focused.
 */
export function SearchField({
  label,
  hint,
  error,
  className,
  shortcut,
  shortcutActive = true,
  ...inputProps
}: SearchFieldProps) {
  const active = shortcut !== undefined && shortcutActive;
  return (
    <FieldShell label={label} hint={hint} error={error} className={className}>
      {({ id, describedBy, invalid }) => (
        <div className={styles.search} data-invalid={invalid || undefined}>
          <svg className={styles.searchIcon} viewBox="0 0 20 20" aria-hidden="true">
            <circle cx="8.5" cy="8.5" r="5.5" />
            <path d="m12.6 12.6 4.4 4.4" />
          </svg>
          <input
            id={id}
            type="search"
            className={styles.searchInput}
            aria-describedby={describedBy}
            aria-invalid={invalid || undefined}
            aria-keyshortcuts={active ? shortcut : undefined}
            {...inputProps}
          />
          {shortcut === undefined ? null : (
            <kbd className={styles.searchKey} aria-hidden="true" hidden={!active}>
              {shortcut}
            </kbd>
          )}
        </div>
      )}
    </FieldShell>
  );
}

type NativeSelectProps = Omit<
  SelectHTMLAttributes<HTMLSelectElement>,
  'id' | 'aria-describedby' | 'aria-invalid' | 'children' | 'multiple' | 'size'
>;

export interface SelectFieldOption {
  readonly value: string;
  readonly label: ReactNode;
}

export interface SelectFieldProps extends NativeSelectProps, FieldTextProps {
  readonly name: string;
  readonly options: readonly SelectFieldOption[];
  /** Class for the outer wrapper. */
  readonly className?: string | undefined;
}

/**
 * Labelled native select in the look of the text fields. It stays a real `<select>`, so it
 * works without JavaScript and keeps the platform's own option list and keyboard handling.
 */
export function SelectField({
  label,
  hint,
  error,
  options,
  className,
  ...selectProps
}: SelectFieldProps) {
  return (
    <FieldShell label={label} hint={hint} error={error} className={className}>
      {({ id, describedBy, invalid }) => (
        <div className={styles.selectWrap}>
          <select
            id={id}
            className={cx(styles.input, styles.select)}
            aria-describedby={describedBy}
            aria-invalid={invalid || undefined}
            {...selectProps}
          >
            {options.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
      )}
    </FieldShell>
  );
}

type NativeTextAreaProps = Omit<
  TextareaHTMLAttributes<HTMLTextAreaElement>,
  'id' | 'aria-describedby' | 'aria-invalid' | 'children'
>;

export interface TextAreaFieldProps extends NativeTextAreaProps, FieldTextProps {
  readonly name: string;
  /** Class for the outer wrapper. */
  readonly className?: string | undefined;
}

/**
 * Labelled multi-line text in the look of the text fields, for free text such as a
 * description. It grows only when the reader drags it, never by itself.
 */
export function TextAreaField({
  label,
  hint,
  error,
  className,
  rows = 5,
  ...textAreaProps
}: TextAreaFieldProps) {
  return (
    <FieldShell label={label} hint={hint} error={error} className={className}>
      {({ id, describedBy, invalid }) => (
        <textarea
          id={id}
          className={cx(styles.input, styles.textarea)}
          aria-describedby={describedBy}
          aria-invalid={invalid || undefined}
          rows={rows}
          {...textAreaProps}
        />
      )}
    </FieldShell>
  );
}

export const availabilityStates = ['checking', 'available', 'unavailable'] as const;
export type AvailabilityState = (typeof availabilityStates)[number];

export interface AliasFieldProps extends Omit<NativeInputProps, 'type' | 'prefix'>, FieldTextProps {
  readonly name: string;
  /**
   * Fixed text in front of the alias, for example the short domain and a slash. It comes
   * from the site configuration, so this component holds no domain of its own.
   */
  readonly prefix: string;
  /**
   * Result of the availability check, announced politely to screen readers. The message is
   * passed in by the caller, so all wording stays in the app.
   */
  readonly availability?: {
    readonly state: AvailabilityState;
    readonly message: ReactNode;
  };
  readonly className?: string | undefined;
}

/** Input for a custom short code with a fixed, non-editable prefix and an availability hint. */
export function AliasField({
  label,
  hint,
  error,
  prefix,
  availability,
  className,
  ...inputProps
}: AliasFieldProps) {
  return (
    <FieldShell
      label={label}
      hint={hint}
      error={error}
      className={className}
      after={({ statusId }) => (
        <p id={statusId} className={styles.status} data-state={availability?.state} role="status">
          {availability?.message}
        </p>
      )}
    >
      {({ id, describedBy, invalid }) => (
        <div className={styles.affix} data-invalid={invalid || undefined}>
          <span className={styles.prefix} aria-hidden="true">
            {prefix}
          </span>
          <input
            id={id}
            type="text"
            className={styles.affixInput}
            aria-describedby={describedBy}
            aria-invalid={invalid || undefined}
            autoCapitalize="none"
            autoCorrect="off"
            autoComplete="off"
            spellCheck={false}
            {...inputProps}
          />
        </div>
      )}
    </FieldShell>
  );
}
