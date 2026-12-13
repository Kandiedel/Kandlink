/**
 * A tiny HTML builder for mail templates. Every interpolated value is escaped unless it is
 * already `SafeHtml`, so text from accounts (usernames) can never inject markup.
 */

export class SafeHtml {
  readonly value: string;

  constructor(value: string) {
    this.value = value;
  }

  toString(): string {
    return this.value;
  }
}

type HtmlValue = string | number | SafeHtml | readonly SafeHtml[];

const escapes: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (character) => escapes[character] ?? character);
}

function toHtml(value: HtmlValue): string {
  if (value instanceof SafeHtml) {
    return value.value;
  }
  if (typeof value === 'number') {
    return String(value);
  }
  if (typeof value === 'string') {
    return escapeHtml(value);
  }
  return value.map((part) => part.value).join('');
}

export function html(strings: TemplateStringsArray, ...values: readonly HtmlValue[]): SafeHtml {
  let result = strings[0] ?? '';
  values.forEach((value, index) => {
    result += toHtml(value) + (strings[index + 1] ?? '');
  });
  return new SafeHtml(result);
}

/** Links in mails must be absolute web addresses; anything else is a programming error. */
export function assertWebUrl(url: string): string {
  const { protocol } = new URL(url);
  if (protocol !== 'https:' && protocol !== 'http:') {
    throw new TypeError(`Mail links must use http(s), got ${protocol}`);
  }
  return url;
}
