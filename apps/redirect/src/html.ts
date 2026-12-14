/** Markup that is already safe to insert, built by `html` or a trusted constant. */
export class SafeHtml {
  readonly value: string;

  constructor(value: string) {
    this.value = value;
  }
}

type HtmlValue = string | number | SafeHtml | readonly SafeHtml[] | null;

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

/**
 * Template tag for the error pages: every interpolated value is escaped unless it is
 * `SafeHtml`, so nothing from the request (the short code) can inject markup.
 */
export function html(strings: TemplateStringsArray, ...values: readonly HtmlValue[]): SafeHtml {
  let result = strings[0] ?? '';
  values.forEach((value, index) => {
    result += toHtml(value) + (strings[index + 1] ?? '');
  });
  return new SafeHtml(result);
}

function toHtml(value: HtmlValue): string {
  if (value === null) {
    return '';
  }
  if (typeof value === 'string' || typeof value === 'number') {
    return escapeHtml(String(value));
  }
  if (value instanceof SafeHtml) {
    return value.value;
  }
  return value.map((part) => part.value).join('');
}
