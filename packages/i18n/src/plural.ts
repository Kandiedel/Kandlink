/** Brands plural messages so that they cannot be confused with a namespace of messages. */
export const pluralMarker: unique symbol = Symbol('kandlink.plural');

/** Every plural form a language may need; `other` is the fallback that always exists. */
export type PluralForms = Readonly<
  Partial<Record<Exclude<Intl.LDMLPluralRule, 'other'>, string>>
> & {
  readonly other: string;
};

export interface PluralMessage<Forms extends PluralForms = PluralForms> {
  readonly [pluralMarker]: true;
  readonly forms: Forms;
}

/**
 * Declares a message whose wording depends on a number. The form is chosen with
 * `Intl.PluralRules` for the active locale, and the number is available as `{count}`.
 */
export function plural<const Forms extends PluralForms>(forms: Forms): PluralMessage<Forms> {
  return { [pluralMarker]: true, forms };
}

export function isPluralMessage(value: unknown): value is PluralMessage {
  return typeof value === 'object' && value !== null && pluralMarker in value;
}
