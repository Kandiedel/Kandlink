import { readdirSync, readFileSync } from 'node:fs';
import { extname, join, relative, sep } from 'node:path';

/** File types the client build contains. Anything else in the directory is never served. */
const contentTypes: Readonly<Record<string, string>> = {
  '.css': 'text/css; charset=utf-8',
  '.ico': 'image/x-icon',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

/** Vite puts content-hashed files here: a changed file always gets a new name. */
const hashedAssetPrefix = '/assets/';
const immutableCache = 'public, max-age=31536000, immutable';
const revalidatedCache = 'public, max-age=3600';

interface StaticFile {
  readonly body: Uint8Array<ArrayBuffer>;
  readonly contentType: string;
  readonly cacheControl: string;
}

/** Answers a request with a file of the client build, or `undefined` if there is none. */
export type StaticFileHandler = (request: Request) => Response | undefined;

/**
 * Serves the client build from memory. The set of files is read once at startup and
 * requests are matched against it by exact path, so no request can reach a file outside
 * the build (`..`, encoded separators, symlinks) or a file added after startup. Hidden
 * files and unknown types are left out.
 */
export function createStaticFileHandler(directory: string): StaticFileHandler {
  const files = new Map<string, StaticFile>();
  for (const path of listFiles(directory)) {
    const contentType = contentTypes[extname(path).toLowerCase()];
    if (contentType === undefined) {
      continue;
    }
    const urlPath = `/${relative(directory, path).split(sep).join('/')}`;
    files.set(urlPath, {
      body: new Uint8Array(readFileSync(path)),
      contentType,
      cacheControl: urlPath.startsWith(hashedAssetPrefix) ? immutableCache : revalidatedCache,
    });
  }

  return (request) => {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return undefined;
    }
    const file = files.get(new URL(request.url).pathname);
    if (file === undefined) {
      return undefined;
    }
    return new Response(request.method === 'HEAD' ? null : file.body, {
      headers: {
        'Content-Type': file.contentType,
        'Content-Length': String(file.body.byteLength),
        'Cache-Control': file.cacheControl,
      },
    });
  };
}

function listFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name.startsWith('.')) {
      return [];
    }
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      return listFiles(path);
    }
    return entry.isFile() ? [path] : [];
  });
}
