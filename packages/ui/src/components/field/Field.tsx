import { useId } from 'react';

import { cx } from '../../internal/cx.ts';
import styles from './Field.module.css';

import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from 'react';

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
