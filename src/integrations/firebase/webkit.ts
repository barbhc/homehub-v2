/**
 * Is this page running in WebKit: the iPhone app, Safari, or any browser on an
 * iPhone or iPad (they are all WebKit underneath)?
 *
 * Chrome, Edge and Android's web view say "AppleWebKit" too, but always beside
 * "Chrome/". The iPhone app's web view says "Mobile/" and no "Safari/".
 */
export function isWebKit(userAgent: string): boolean {
  return /AppleWebKit\//.test(userAgent)
    && /(?:Safari|Mobile)\//.test(userAgent)
    && !/(?:Chrome|Chromium)\//.test(userAgent)
}
