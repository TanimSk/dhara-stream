// Desktop app releases. Bump VERSION and the files after uploading a new build
// (desktop: `npm run dist:win` / `npm run dist:mac`, then copy release/* to the downloads folder).

export const DESKTOP_VERSION = "1.0.1";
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
    bytes: 131970522,
    sha256: "d1d2077426f0844afd77ead668f7fc25a370b530325da3be2b2e7fce970bc01c",
  },
  {
    os: "mac-x64",
    label: "macOS · Intel",
    detail: "Intel Macs · macOS 11+",
    url: `${BASE}/dhara-${DESKTOP_VERSION}-x64.dmg`,
    bytes: 138866918,
    sha256: "7529cc186214a8d66567686e4f47a5bbc05d06bdffec943f05685666f5e8eb06",
  },
  {
    os: "windows",
    label: "Windows",
    detail: "Windows 10 and 11 · 64-bit",
    url: `${BASE}/dhara-Setup-${DESKTOP_VERSION}.exe`,
    bytes: 118412890,
    sha256: "32fb1536d60db1386195db228bebf7479c7935d4eecf1a08084c27773d494a6a",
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
