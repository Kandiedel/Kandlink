import { cx } from '../../internal/cx.ts';
import styles from './SegmentedNav.module.css';

import type { ReactNode } from 'react';

export interface SegmentedChoiceOption {
  readonly value: string;
  readonly label: ReactNode;
  /** Language of the label when it differs from the page, e.g. `de` for "Deutsch". */
  readonly lang?: string;
}

export interface SegmentedChoiceProps {
  /** Visible group label, e.g. "Theme". */
  readonly label: string;
  /** Form field name submitted with the chosen value. */
  readonly name: string;
  readonly options: readonly SegmentedChoiceOption[];
  /** The value that is currently in effect; its button is marked as pressed. */
  readonly value: string;
  readonly className?: string;
}

/**
 * Segmented control made of submit buttons, for settings such as language or theme. Place it
 * inside a `<form method="post">`: each button submits its own value, so it works without
 * JavaScript and needs no separate save button.
 */
export function SegmentedChoice({ label, name, options, value, className }: SegmentedChoiceProps) {
  return (
    <fieldset className={cx(styles.segmented, styles.fieldset, className)}>
      <legend className={styles.legend}>{label}</legend>
      <div className={styles.list}>
        {options.map((option) => (
          <button
            key={option.value}
            type="submit"
            name={name}
            value={option.value}
            lang={option.lang}
            aria-pressed={option.value === value}
            className={cx(styles.item, styles.button)}
          >
            {option.label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}
