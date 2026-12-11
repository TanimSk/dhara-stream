// Desktop app releases. Bump VERSION and the files after uploading a new build
// (desktop: `npm run dist:win` / `npm run dist:mac`, then copy release/* to the downloads folder).

export const DESKTOP_VERSION = "1.0.3";
const BASE = "https://transfer.2devs.net/uploads/dhara";

export type DesktopOS = "mac-arm64" | "mac-x64" | "windows";

export interface DesktopBuild {
  os: DesktopOS;
  label: string;
  detail: string;
  url: string;
  bytes: number;
  sha256: string;
}

export const DESKTOP_BUILDS: DesktopBuild[] = [
  {
    os: "mac-arm64",
    label: "macOS · Apple Silicon",
    detail: "M1, M2, M3, M4 · macOS 11+",
    url: `${BASE}/dhara-${DESKTOP_VERSION}-arm64.dmg`,
    bytes: 131982781,
    sha256: "9b38e69ab84ec6d22a3f282a41d1bd7427b1f4dfc323c5b5cc7dc342bd0dc5b8",
  },
  {
    os: "mac-x64",
    label: "macOS · Intel",
    detail: "Intel Macs · macOS 11+",
    url: `${BASE}/dhara-${DESKTOP_VERSION}-x64.dmg`,
    bytes: 138879661,
    sha256: "be3a658e08a9d62c5cf0dc712b1b301ac8baa5efca6cf165246ab11da7f575d5",
  },
  {
    os: "windows",
    label: "Windows",
    detail: "Windows 10 and 11 · 64-bit",
    url: `${BASE}/dhara-Setup-${DESKTOP_VERSION}.exe`,
    bytes: 118414398,
    sha256: "c3b24dce2b5a781dad1550edad570c660754a9cc672d8429e7205466a3f3b414",
  },
];

/** Best guess at the visitor's platform. Safari can't tell Apple Silicon from Intel, so Macs default to Apple Silicon. */
export async function detectDesktopOS(): Promise<DesktopOS | null> {
  const nav = navigator as Navigator & {
    userAgentData?: { platform?: string; getHighEntropyValues?: (h: string[]) => Promise<{ architecture?: string }> };
  };
  const platform = (nav.userAgentData?.platform || navigator.platform || navigator.userAgent).toLowerCase();
  if (/iphone|ipad|android/.test(navigator.userAgent.toLowerCase())) return null;
  if (platform.includes("win")) return "windows";
  if (platform.includes("mac")) {
    try {
      const hints = await nav.userAgentData?.getHighEntropyValues?.(["architecture"]);
      if (hints?.architecture === "x86") return "mac-x64";
    } catch {
      /* not available */
    }
    return "mac-arm64";
  }
  return null;
}
