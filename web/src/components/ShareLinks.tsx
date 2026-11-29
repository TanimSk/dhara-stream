import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link2, X } from "lucide-react";

import { Button, ConfirmModal, CopyButton, Input, Toggle, cx, useToast } from "./ui";
import { del, get, patch, post } from "../lib/api";
import { dateTime, until } from "../lib/format";
import type { ShareLink, Video } from "../lib/types";

const PRESETS = [
  { id: "1h", label: "1 hour", seconds: 3600 },
  { id: "1d", label: "1 day", seconds: 86400 },
  { id: "7d", label: "7 days", seconds: 7 * 86400 },
  { id: "30d", label: "30 days", seconds: 30 * 86400 },
  { id: "never", label: "Unlimited", seconds: 0 },
  { id: "custom", label: "Custom", seconds: 0 },
] as const;
type PresetId = (typeof PRESETS)[number]["id"];

/** `datetime-local` value for a Date, in the viewer's time zone. */
function localInput(d: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * Direct link sharing for one public video. Changes apply immediately (not through the Save button):
 * the switch, creating a link and revoking one.
 */
export default function ShareLinks({ video, savedPublic }: { video: Video; savedPublic: boolean }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [preset, setPreset] = useState<PresetId>("7d");
  const [custom, setCustom] = useState(() => localInput(new Date(Date.now() + 3 * 86400_000)));
  const [confirmOff, setConfirmOff] = useState(false);
  const key = ["videos", "share", video.id];

  const { data } = useQuery({
    queryKey: key,
    queryFn: () => get<{ share_enabled: boolean; links: ShareLink[] }>(`/videos/${video.id}/share-links`),
    enabled: video.status === "ready",
  });
  const links = data?.links ?? [];
  const enabled = video.share_enabled;
  const canShare = savedPublic && video.status === "ready";

  const toggle = useMutation({
    mutationFn: (on: boolean) => patch(`/videos/${video.id}`, { share_enabled: on }),
    onSuccess: (_d, on) => {
      qc.invalidateQueries({ queryKey: ["videos"] });
      toast(on ? "Direct link sharing is on" : "Sharing off. Every link stopped working.");
      setConfirmOff(false);
    },
    onError: (e: Error) => toast(e.message, "bad"),
  });

  const create = useMutation({
    mutationFn: () => {
      const p = PRESETS.find((x) => x.id === preset)!;
      const body =
        p.id === "never" ? { never: true } : p.id === "custom" ? { expires_at: new Date(custom).toISOString() } : { expires_in: p.seconds };
      return post<{ link: ShareLink }>(`/videos/${video.id}/share-links`, body);
    },
    onSuccess: (d) => {
      qc.invalidateQueries({ queryKey: key });
      navigator.clipboard?.writeText(d.link.url).then(() => toast("Link created and copied"), () => toast("Link created"));
    },
    onError: (e: Error) => toast(e.message, "bad"),
  });

  const revoke = useMutation({
    mutationFn: (id: number) => del(`/videos/${video.id}/share-links/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: key });
      toast("Link revoked");
    },
    onError: (e: Error) => toast(e.message, "bad"),
  });

  const now = new Date();
  const customDate = new Date(custom);
  const customInvalid =
    preset === "custom" && (isNaN(customDate.getTime()) || customDate.getTime() < now.getTime() + 5 * 60_000 || customDate.getTime() > now.getTime() + 365 * 86400_000);

  return (
    <div className="rounded-2xl border border-line bg-sunken/40 p-4">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="text-[13.5px] font-medium">Allow direct link sharing</div>
          <p className="mt-0.5 text-[12.5px] leading-relaxed text-ink-3">
            {canShare
              ? "Anyone with a link can watch, on any website or straight in the browser, until it expires or you revoke it."
              : video.status !== "ready"
                ? "Available once the video is ready."
                : "Save the video as public to share links."}
          </p>
        </div>
        <Toggle
          label="Allow direct link sharing"
          checked={enabled && canShare}
          disabled={!canShare || toggle.isPending}
          onChange={(on) => (on || !links.length ? toggle.mutate(on) : setConfirmOff(true))}
        />
      </div>

      {enabled && canShare && (
        <div className="mt-4 pt-4 border-t border-line space-y-4">
          <div>
            <div className="text-[12.5px] font-medium text-ink-2 mb-2">Link expires after</div>
            <div className="flex flex-wrap gap-1.5">
              {PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPreset(p.id)}
                  className={cx(
                    "h-8 px-3.5 rounded-full text-[12.5px] font-medium border transition-colors",
                    preset === p.id ? "bg-ink text-canvas border-ink" : "bg-surface text-ink-2 border-line hover:border-line-strong",
                  )}
                >
                  {p.label}
                </button>
              ))}
            </div>
            {preset === "custom" && (
              <div className="mt-2.5">
                <Input
                  type="datetime-local"
                  value={custom}
                  min={localInput(new Date(Date.now() + 5 * 60_000))}
                  max={localInput(new Date(Date.now() + 365 * 86400_000))}
                  onChange={(e) => setCustom(e.target.value)}
                />
                {customInvalid && <p className="mt-1.5 text-[12px] text-bad">Pick a time between 5 minutes and a year from now.</p>}
              </div>
            )}
          </div>

          <Button size="sm" icon={<Link2 className="size-3.5" />} onClick={() => create.mutate()} loading={create.isPending} disabled={customInvalid}>
            Generate link
          </Button>

          {links.length > 0 && (
            <ul className="space-y-2">
              {links.map((l) => (
                <li key={l.id} className="rounded-xl border border-line bg-surface pl-3.5 pr-1.5 py-2">
                  <div className="flex items-center gap-2">
                    <code className="flex-1 min-w-0 truncate font-mono text-[12.5px] text-ink-2" title={l.url}>{l.url.replace(/^https?:\/\//, "")}</code>
                    <CopyButton text={l.url} />
                    <button
                      type="button"
                      onClick={() => revoke.mutate(l.id)}
                      disabled={revoke.isPending}
                      className="size-8 shrink-0 rounded-full flex items-center justify-center text-ink-3 hover:text-bad hover:bg-bad-soft transition-colors"
                      aria-label="Revoke link"
                      title="Revoke link"
                    >
                      <X className="size-4" />
                    </button>
                  </div>
                  <div className="mt-0.5 text-[12px] text-ink-3">
                    {l.expires_at ? <>Expires {until(l.expires_at)} · {dateTime(l.expires_at)}</> : "Never expires · revoke it to stop it"}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <ConfirmModal
        open={confirmOff}
        onClose={() => setConfirmOff(false)}
        onConfirm={() => toggle.mutate(false)}
        loading={toggle.isPending}
        title="Turn off direct link sharing?"
        description={`${links.length} active link${links.length === 1 ? "" : "s"} will stop working right away, including for anyone watching now.`}
        confirmLabel="Turn off"
      />
    </div>
  );
}
