import { Check, Clock, Ellipsis, Globe2, Lock, PlayCircle } from "lucide-react";
import { Link } from "react-router-dom";

import { duration, relative } from "../lib/format";
import type { Video } from "../lib/types";
import { Badge, Menu, Spinner, cx, type MenuItem } from "./ui";

export function VisibilityBadge({ v }: { v: Video }) {
  return v.effective_visibility === "private" ? (
    <Badge tone="clay"><Lock className="size-3" />Private{v.visibility === "public" ? " (category)" : ""}</Badge>
  ) : (
    <Badge tone="neutral"><Globe2 className="size-3" />Public</Badge>
  );
}

export function StatusBadge({ v }: { v: Video }) {
  if (v.status === "ready") return null;
  if (v.status === "failed") return <Badge tone="bad" dot>Failed</Badge>;
  return <Badge tone="warn"><Spinner className="size-3 !text-warn" />Uploading</Badge>;
}

export function Thumb({ v, className }: { v: Video; className?: string }) {
  return (
    <div className={cx("relative aspect-video rounded-2xl overflow-hidden bg-sunken border border-line", className)}>
      {v.thumbnail_url ? (
        <img src={v.thumbnail_url} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
      ) : (
        <div className="absolute inset-0 flex items-center justify-center text-ink-4"><PlayCircle className="size-8" strokeWidth={1.4} /></div>
      )}
      {v.status === "ready" && v.duration > 0 && (
        <span className="absolute bottom-2 right-2 rounded-md bg-black/70 text-white text-[11.5px] font-medium px-1.5 py-0.5 tabular">{duration(v.duration)}</span>
      )}
    </div>
  );
}

/** In select mode the card toggles selection; otherwise it opens the video. */
function Wrap({ selecting, selected, onToggle, to, className, children }: {
  selecting: boolean; selected: boolean; onToggle?: () => void; to: string; className?: string; children: React.ReactNode;
}) {
  return selecting ? (
    <button type="button" onClick={onToggle} aria-pressed={selected} className={cx("block w-full text-left", className)}>{children}</button>
  ) : (
    <Link to={to} className={cx("block", className)}>{children}</Link>
  );
}

export function VideoCard({ v, selecting = false, selected = false, onToggle, menu }: {
  v: Video;
  selecting?: boolean;
  selected?: boolean;
  onToggle?: () => void;
  menu?: MenuItem[];
}) {
  const wrap = { selecting, selected, onToggle, to: `/app/videos/${v.id}` };
  return (
    <div className="group">
      <Wrap {...wrap}>
        <div className="relative">
          <Thumb
            v={v}
            className={cx(
              "transition-all duration-200",
              selected ? "ring-2 ring-ink ring-offset-2 ring-offset-canvas scale-[0.97]" : "group-hover:shadow-card",
            )}
          />
          {selecting && (
            <span
              className={cx(
                "absolute top-2.5 left-2.5 size-6 rounded-full flex items-center justify-center transition-colors",
                selected ? "bg-ink text-canvas" : "bg-black/30 ring-[1.5px] ring-white/90 backdrop-blur-sm",
              )}
            >
              {selected && <Check className="size-3.5" strokeWidth={3} />}
            </span>
          )}
        </div>
      </Wrap>
      <div className="mt-2.5 flex items-start gap-1 pl-0.5">
        <Wrap {...wrap} className="flex-1 min-w-0">
          <div className={cx("text-[14px] font-medium leading-snug line-clamp-2", !selecting && "group-hover:underline decoration-ink-4 underline-offset-2")}>{v.title}</div>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <StatusBadge v={v} />
            <VisibilityBadge v={v} />
            {v.qualities[0] && <Badge tone="neutral">{v.qualities[0] >= 2160 ? "4K" : `${v.qualities[0]}p`}</Badge>}
            {v.category_name && <Badge tone="neutral" className="max-w-[140px] truncate">{v.category_name}</Badge>}
            <span className="text-[12px] text-ink-3 inline-flex items-center gap-1"><Clock className="size-3" />{relative(v.created_at)}</span>
          </div>
        </Wrap>
        {menu && !selecting && <Menu label={`Options for ${v.title}`} trigger={<Ellipsis className="size-[18px]" />} items={menu} className="-mt-1 -mr-1" />}
      </div>
    </div>
  );
}
