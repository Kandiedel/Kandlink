import type { PluralMessage } from './plural.ts';

/** A tree of messages: plain texts, plural messages, or nested namespaces. */
export interface MessageTree {
  readonly [key: string]: string | PluralMessage | MessageTree;
}

/**
 * The shape every translation must have: the same keys as the source catalog, each holding
 * a text or a plural message. `satisfies CatalogShape<typeof en>` turns a missing or an
 * unknown key into a type error.
 */
export type CatalogShape<Source> = {
  readonly [Key in keyof Source]: Source[Key] extends string
    ? string
    : Source[Key] extends PluralMessage
      ? PluralMessage
      : CatalogShape<Source[Key]>;
};

/** Every key of a catalog in dot notation, e.g. `preferences.theme.label`. */
export type MessageKey<Tree> = {
  [Key in keyof Tree & string]: Tree[Key] extends string | PluralMessage
    ? Key
    : `${Key}.${MessageKey<Tree[Key]>}`;
}[keyof Tree & string];

type MessageAt<Tree, Path extends string> = Path extends `${infer Head}.${infer Rest}`
  ? Head extends keyof Tree
    ? MessageAt<Tree[Head], Rest>
    : never
  : Path extends keyof Tree
    ? Tree[Path]
    : never;

/** The names inside `{…}` of a text, e.g. `'Hi {name}'` yields `'name'`. */
type Placeholders<Text extends string> = Text extends `${string}{${infer Name}}${infer Rest}`
  ? Name | Placeholders<Rest>
  : never;

export type ParamValue = string | number;

type PluralTexts<Forms> = Forms[keyof Forms] & string;

type ParamsOf<Message> = Message extends string
  ? Readonly<Record<Placeholders<Message>, ParamValue>>
  : Message extends PluralMessage<infer Forms>
    ? { readonly count: number } & Readonly<
        Record<Exclude<Placeholders<PluralTexts<Forms>>, 'count'>, ParamValue>
      >
    : never;

type HasParams<Message> = Message extends string
  ? [Placeholders<Message>] extends [never]
    ? false
    : true
  : true;

/** The arguments `t` takes after the key: nothing, or exactly the message's parameters. */
export type TranslateArgs<Tree, Key extends string> =
  HasParams<MessageAt<Tree, Key>> extends true ? [params: ParamsOf<MessageAt<Tree, Key>>] : [];
