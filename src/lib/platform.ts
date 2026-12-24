export type Platform = "macos" | "windows" | "linux" | "unknown";

/** Read from the webview's own user agent: each system has one webview, and each names its system. */
function readPlatform(): Platform {
  if (typeof navigator === "undefined") return "unknown";
  if (/mac/i.test(navigator.userAgent)) return "macos";
  if (/windows/i.test(navigator.userAgent)) return "windows";
  return /linux|x11/i.test(navigator.userAgent) ? "linux" : "unknown";
}

let cached: Platform | null = null;

export function currentPlatform(): Platform {
  cached ??= readPlatform();
  return cached;
}

export const isMac = (): boolean => currentPlatform() === "macos";
export const usePlatform = (): Platform => currentPlatform();
