import { colors, radii } from '@kandlink/ui/tokens';

import { assertWebUrl, html } from '../html.ts';

import type { RenderedMail } from '@kandlink/core';
import type { Locale } from '@kandlink/i18n';

/** The parts every mail consists of, already translated. */
export interface MailLayout {
  readonly locale: Locale;
  readonly subject: string;
  /** Shown by many mail apps next to the subject in the inbox. */
  readonly preview: string;
  readonly brandName: string;
  readonly greeting: string;
  readonly paragraphs: readonly string[];
  readonly action?: { readonly label: string; readonly url: string };
  /** Shown after the action, e.g. what to do if the mail was unexpected. */
  readonly closing?: readonly string[];
  readonly footer: readonly string[];
}

// Mail apps ignore most CSS and support no custom properties, so the light theme's tokens
// are written into inline styles. Mails stay light in every app: a fixed palette keeps the
// contrast that the tokens guarantee.
const palette = colors.light;
const fontStack =
  "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
const textStyle = `margin:0 0 16px;font-size:16px;line-height:1.5;color:${palette.text};`;

/** Renders the HTML and the plain-text version from the same parts. */
export function renderLayout(layout: MailLayout): RenderedMail {
  return { subject: layout.subject, html: renderHtml(layout), text: renderText(layout) };
}

function renderHtml(layout: MailLayout): string {
  const paragraph = (text: string) => html`<p style="${textStyle}">${text}</p>`;
  const action =
    layout.action === undefined
      ? html``
      : html`<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 24px;">
            <tr>
              <td style="border-radius:${radii.ctrl};background:${palette.accent};">
                <a
                  href="${assertWebUrl(layout.action.url)}"
                  style="display:inline-block;padding:14px 24px;font-size:16px;font-weight:600;line-height:1;color:${palette['on-accent']};text-decoration:none;border-radius:${radii.ctrl};"
                  >${layout.action.label}</a
                >
              </td>
            </tr>
          </table>
          <p
            style="margin:0 0 16px;font-size:13px;line-height:1.5;color:${palette.muted};word-break:break-all;"
          >
            ${layout.action.url}
          </p>`;

  return html`<!DOCTYPE html>
    <html lang="${layout.locale}">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="color-scheme" content="light" />
        <meta name="supported-color-schemes" content="light" />
        <title>${layout.subject}</title>
      </head>
      <body style="margin:0;padding:0;background:${palette.bg};font-family:${fontStack};">
        <div style="display:none;max-height:0;overflow:hidden;">${layout.preview}</div>
        <table
          role="presentation"
          width="100%"
          cellpadding="0"
          cellspacing="0"
          style="background:${palette.bg};"
        >
          <tr>
            <td align="center" style="padding:32px 16px;">
              <table
                role="presentation"
                width="100%"
                cellpadding="0"
                cellspacing="0"
                style="max-width:560px;"
              >
                <tr>
                  <td
                    style="padding:0 0 20px;font-size:20px;font-weight:700;letter-spacing:-0.01em;color:${palette.text};"
                  >
                    ${layout.brandName}
                  </td>
                </tr>
                <tr>
                  <td
                    style="padding:32px 28px 16px;background:${palette.surface};border:1px solid ${palette.line};border-radius:${radii.tail};"
                  >
                    ${paragraph(layout.greeting)} ${layout.paragraphs.map(paragraph)} ${action}
                    ${(layout.closing ?? []).map(paragraph)}
                  </td>
                </tr>
                <tr>
                  <td
                    style="padding:20px 4px 0;font-size:13px;line-height:1.5;color:${palette.muted};"
                  >
                    ${layout.footer.map((line) => html`<p style="margin:0 0 6px;">${line}</p>`)}
                  </td>
                </tr>
              </table>
            </td>
          </tr>
        </table>
      </body>
    </html> `.value;
}

function renderText(layout: MailLayout): string {
  const blocks = [
    layout.greeting,
    ...layout.paragraphs,
    ...(layout.action === undefined ? [] : [`${layout.action.label}: ${layout.action.url}`]),
    ...(layout.closing ?? []),
    `--\n${layout.footer.join('\n')}`,
  ];
  return `${blocks.join('\n\n')}\n`;
}
