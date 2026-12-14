import { testAppOrigin as appOrigin } from './test-app.ts';

/** A minimal browser: keeps cookies and the CSRF token of the last page it rendered. */
export class Browser {
  readonly cookies = new Map<string, string>();
  token = '';
  /** Sent as `User-Agent` when set, like a real browser. */
  userAgent: string | undefined;

  readonly #handle: (request: Request) => Promise<Response>;

  constructor(handle: (request: Request) => Promise<Response>) {
    this.#handle = handle;
  }

  async get(path: string): Promise<Response> {
    const response = await this.#send(new Request(new URL(path, appOrigin), this.#init()));
    const html = await response.clone().text();
    this.token = /name="csrf" value="([^"]+)"/.exec(html)?.[1] ?? this.token;
    return response;
  }

  /** Submits a form from the app: same origin, with the cookies and the current token. */
  post(path: string, form: Record<string, string>): Promise<Response> {
    const init = this.#init();
    return this.#send(
      new Request(new URL(path, appOrigin), {
        method: 'POST',
        headers: { ...init.headers, origin: appOrigin, 'sec-fetch-site': 'same-origin' },
        body: new URLSearchParams({ csrf: this.token, ...form }),
      }),
    );
  }

  async #send(request: Request): Promise<Response> {
    const response = await this.#handle(request);
    for (const cookie of response.headers.getSetCookie()) {
      const [pair = '', ...attributes] = cookie.split('; ');
      const [name = '', value = ''] = pair.split('=');
      const expired = attributes.includes('Max-Age=0');
      if (expired || value === '') {
        this.cookies.delete(name);
      } else {
        this.cookies.set(name, value);
      }
    }
    return response;
  }

  #init(): { headers: Record<string, string> } {
    const cookie = [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; ');
    return {
      headers: {
        ...(cookie === '' ? {} : { cookie }),
        ...(this.userAgent === undefined ? {} : { 'user-agent': this.userAgent }),
      },
    };
  }
}
