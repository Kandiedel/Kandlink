import { Fragment } from 'react';

import type { ReactNode } from 'react';

const start = '\u{E000}';
const end = '\u{E001}';
const slotPattern = /\u{E000}([A-Za-z][A-Za-z0-9]*)\u{E001}/u;

/**
 * A placeholder value for a translated message whose parameter becomes an element (code,
 * a key) instead of text. The private-use characters never occur in a message.
 */
export function slot(name: string): string {
  return `${start}${name}${end}`;
}

/**
 * Splits a translated message at its slots and puts the given elements there, so the
 * sentence keeps the word order of its language around the element.
 */
export function withSlots(text: string, elements: Readonly<Record<string, ReactNode>>): ReactNode {
  const parts = text.split(new RegExp(slotPattern, 'gu'));
  return parts.map((part, index) => {
    if (index % 2 === 0) {
      return part;
    }
    if (!Object.hasOwn(elements, part)) {
      throw new Error(`No element for the slot "${part}"`);
    }
    return <Fragment key={part}>{elements[part]}</Fragment>;
  });
}
