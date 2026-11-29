// Desktop app releases. Bump VERSION and the files after uploading a new build
// (desktop: `npm run dist:win` / `npm run dist:mac`, then copy release/* to the downloads folder).

export const DESKTOP_VERSION = "1.0.0";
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
    bytes: 131963827,
    sha256: "60cc8256a009b75b7f440413e4dfe71c0f23a621c3a671a98f7bd27f6c77b057",
  },
  {
    os: "mac-x64",
    label: "macOS · Intel",
    detail: "Intel Macs · macOS 11+",
    url: `${BASE}/dhara-${DESKTOP_VERSION}-x64.dmg`,
    bytes: 138876945,
    sha256: "e3326d470fd99c203f11ec4bc326c5eb4dfee12e7b1e9a3302b0469cd9b53668",
  },
  {
    os: "windows",
    label: "Windows",
    detail: "Windows 10 and 11 · 64-bit",
    url: `${BASE}/dhara-Setup-${DESKTOP_VERSION}.exe`,
    bytes: 118406303,
    sha256: "93176402cf2fd4fbcc668af11ddac1e2d4d59b375a30fc75470f3324f6e890c8",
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
