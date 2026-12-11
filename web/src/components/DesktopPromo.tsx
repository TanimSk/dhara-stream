import { useEffect, useState } from "react";

import DownloadCanvas from "./landing/DownloadCanvas";
import { AppleLogo, WindowsLogo } from "./OsLogos";
import { LogoMark } from "./ui";
import { DESKTOP_BUILDS, DESKTOP_VERSION, detectDesktopOS, type DesktopOS } from "../lib/downloads";

const SEEN_KEY = "dhara:desktop-promo-seen";

/** Whether this browser has already been shown the desktop pitch (per-viewer convenience only). */
export function promoSeen(): boolean {
  try {
    return localStorage.getItem(SEEN_KEY) === "1";
  } catch {
    return false;
  }
}

export function markPromoSeen() {
  try {
    localStorage.setItem(SEEN_KEY, "1");
  } catch {
    /* private mode: they'll just see it again */
  }
}

const LABEL: Record<DesktopOS, string> = { "mac-arm64": "Mac · Apple Silicon", "mac-x64": "Mac · Intel", windows: "Windows" };

/** The pitch shown before a first web upload: what the desktop app does better, and where to get it. */
export default function DesktopPromo({ onDownload }: { onDownload: () => void }) {
  const [os, setOs] = useState<DesktopOS | null>(null);
  useEffect(() => {
    detectDesktopOS().then(setOs);
  }, []);
  const primary = DESKTOP_BUILDS.find((b) => b.os === os) ?? DESKTOP_BUILDS[0];
  const others = DESKTOP_BUILDS.filter((b) => b.os !== primary.os);
  const Logo = primary.os === "windows" ? WindowsLogo : AppleLogo;

  return (
    <div className="space-y-4">
      <div className="relative overflow-hidden rounded-3xl bg-[#050404] px-6 pt-6 pb-11 text-center">
        <DownloadCanvas />
        <div className="absolute inset-0 bg-[radial-gradient(55%_65%_at_50%_38%,rgba(5,4,4,0.85),rgba(5,4,4,0.3)_75%,transparent)]" />
        <div className="relative">
          <LogoMark className="size-10 mx-auto drop-shadow-[0_6px_24px_rgba(255,179,107,0.25)]" />
          <h3 className="mt-3.5 text-[22px] sm:text-[26px] leading-tight font-semibold tracking-[-0.03em] text-white">Upload with the desktop app</h3>
          <p className="mt-1.5 text-[14px] text-white/60">Better quality for your viewers, less waiting for you.</p>
          <a
            href={primary.url}
            download
            onClick={onDownload}
            className="mt-5 inline-flex items-center gap-2.5 h-11 pl-5 pr-6 rounded-full bg-white text-[#1d1d1f] text-[14.5px] font-medium hover:bg-white/90 transition-colors"
          >
            <Logo className="size-[17px] -mt-px" />
            Download for {LABEL[primary.os]}
          </a>
          <div className="mt-3 flex items-center justify-center gap-3 text-[12px] text-white/45">
            {others.map((b) => {
              const L = b.os === "windows" ? WindowsLogo : AppleLogo;
              return (
                <a key={b.os} href={b.url} download onClick={onDownload} className="inline-flex items-center gap-1.5 hover:text-white/80">
                  <L className="size-3" />
                  {LABEL[b.os]}
                </a>
              );
            })}
            <span className="text-white/25">·</span>
            <span>v{DESKTOP_VERSION}</span>
          </div>
        </div>
      </div>

      <p className="text-[12.5px] text-ink-3 text-center">
        On the web, videos upload at their original quality only, without compression.
      </p>
    </div>
  );
}
