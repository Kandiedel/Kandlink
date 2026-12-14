// A deliberately small user agent parser: it only tells the device class, the browser
// family and the operating system family for the statistics. No versions, no device models:
// coarse values are enough for the charts and reveal less about a visitor.

export const deviceTypes = ['desktop', 'mobile', 'tablet', 'other'] as const;

export type DeviceType = (typeof deviceTypes)[number];

export interface UserAgentInfo {
  readonly deviceType: DeviceType;
  /** Browser family such as `Chrome`; `null` when unknown. */
  readonly browser: string | null;
  /** Operating system family such as `Android`; `null` when unknown. */
  readonly os: string | null;
}

/** Longer user agents are not parsed (no real browser sends one). */
const maxUserAgentLength = 512;

/** Checked in order: the first match wins, so browsers built on Chrome come first. */
const browsers: readonly (readonly [string, RegExp])[] = [
  ['Edge', /\bEdg(?:e|A|iOS)?\//],
  ['Opera', /\b(?:OPR|OPiOS|Opera)\//],
  ['Samsung Internet', /\bSamsungBrowser\//],
  ['Firefox', /\b(?:Firefox|FxiOS)\//],
  ['Chrome', /\b(?:Chrome|CriOS|Chromium)\//],
  ['Safari', /\bVersion\/[\d.]+.*\bSafari\//],
];

const operatingSystems: readonly (readonly [string, RegExp])[] = [
  ['iOS', /\b(?:iPhone|iPad|iPod)\b/],
  ['Android', /\bAndroid\b/],
  ['Windows', /\bWindows\b/],
  ['ChromeOS', /\bCrOS\b/],
  ['macOS', /\bMacintosh\b/],
  ['Linux', /\b(?:Linux|X11)\b/],
];

const tabletPattern = /\b(?:iPad|Tablet|PlayBook|Silk|Kindle)\b/;
const mobilePattern = /\b(?:Mobi|iPhone|iPod|Windows Phone)/;

export function parseUserAgent(userAgent: string | null): UserAgentInfo {
  if (userAgent === null || userAgent.length > maxUserAgentLength) {
    return { deviceType: 'other', browser: null, os: null };
  }
  const os = firstMatch(operatingSystems, userAgent);
  return {
    deviceType: deviceTypeOf(userAgent, os),
    browser: firstMatch(browsers, userAgent),
    os,
  };
}

function deviceTypeOf(userAgent: string, os: string | null): DeviceType {
  // Android tablets leave out "Mobile"; iPads since iPadOS 13 look like a Mac (desktop).
  if (tabletPattern.test(userAgent) || (os === 'Android' && !userAgent.includes('Mobile'))) {
    return 'tablet';
  }
  if (mobilePattern.test(userAgent)) {
    return 'mobile';
  }
  return os === null ? 'other' : 'desktop';
}

function firstMatch(
  candidates: readonly (readonly [string, RegExp])[],
  userAgent: string,
): string | null {
  return candidates.find(([, pattern]) => pattern.test(userAgent))?.[0] ?? null;
}
