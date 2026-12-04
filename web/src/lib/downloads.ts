// Desktop app releases. Bump VERSION and the files after uploading a new build
// (desktop: `npm run dist:win` / `npm run dist:mac`, then copy release/* to the downloads folder).

export const DESKTOP_VERSION = "1.0.2";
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
    bytes: 131983136,
    sha256: "cb122e89a11a365f0230b3a987dc8a997a5131e7d2a926c71a78dee2bfc151fc",
  },
  {
    os: "mac-x64",
    label: "macOS · Intel",
    detail: "Intel Macs · macOS 11+",
    url: `${BASE}/dhara-${DESKTOP_VERSION}-x64.dmg`,
    bytes: 138878300,
    sha256: "d5d68e87cdf05a472ca8c4c15558ee60128e80f9916dd9bb7ce579698261219f",
  },
  {
    os: "windows",
    label: "Windows",
    detail: "Windows 10 and 11 · 64-bit",
    url: `${BASE}/dhara-Setup-${DESKTOP_VERSION}.exe`,
    bytes: 118413341,
    sha256: "180898c8095300eb919d3a4346c8607bb03539d5a6a525205b083b88cc9df6be",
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
