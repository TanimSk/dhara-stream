import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, CalendarDays, Clock3, FileVideo, Globe, Lock, MonitorDown, Scan, ShieldCheck, Trash2 } from "lucide-react";

import ShareLinks from "../../components/ShareLinks";
import { StatusBadge, Thumb, VisibilityBadge } from "../../components/VideoBits";
import {
  Badge, Button, Card, CardHeader, CodeBlock, ConfirmModal, CopyField, Field, Input, LoadingBlock, Select, Tabs, Textarea, cx, useToast,
} from "../../components/ui";
import { useCategories, useVideo } from "../../hooks/queries";
import { del, get, patch } from "../../lib/api";
import { bitrate, bytes, date, duration } from "../../lib/format";
import type { Video, Visibility } from "../../lib/types";

interface EmbedInfo {
  embed_url: string;
  preview_url: string;
  iframe: string;
  private: boolean;
  key_id: string;
}

function Chip({ icon, children, title, className }: { icon: React.ReactNode; children: React.ReactNode; title?: string; className?: string }) {
  return (
    <span
      title={title}
      className={cx(
        "inline-flex items-center gap-1.5 h-8 pl-2.5 pr-3 rounded-full bg-sunken border border-line/70 text-[12.5px] font-medium text-ink-2 min-w-0",
        className,
      )}
    >
      <span className="shrink-0 text-ink-3 [&>svg]:size-3.5">{icon}</span>
      <span className="truncate">{children}</span>
    </span>
  );
}

/** Facts as capsules, then one compact row per quality with its share of the stored size. */
function MediaInfo({ v }: { v: Video }) {
  const rows = v.rendition_info;
  const sum = rows.reduce((a, r) => a + (r.bytes ?? 0), 0);
  const max = Math.max(1, ...rows.map((r) => r.bytes ?? 0));
  return (
    <div className="p-5 space-y-4">
      <div className="flex flex-wrap gap-1.5">
        <Chip icon={<Clock3 />} title="Duration">{duration(v.duration)}</Chip>
        {v.width > 0 && <Chip icon={<Scan />} title="Source resolution">{v.width}×{v.height}</Chip>}
        <Chip icon={<ShieldCheck />} title="Protection">{v.source === "hls" ? "AES-128 HLS" : "Signed MP4"}</Chip>
        <Chip icon={v.uploaded_via === "desktop" ? <MonitorDown /> : <Globe />} title="Uploaded from">
          {v.uploaded_via === "desktop" ? "Desktop app" : "Web upload"}
        </Chip>
        <Chip icon={<CalendarDays />} title="Added">{date(v.created_at)}</Chip>
        {v.original_filename && (
          <Chip icon={<FileVideo />} title={v.original_filename} className="max-w-full">{v.original_filename}</Chip>
        )}
      </div>

      <div className="rounded-2xl bg-sunken/50 border border-line/70 px-4 py-3.5">
        <div className="flex items-center justify-between gap-3 mb-1">
          <span className="text-[13px] font-semibold">{v.source === "mp4" ? "Original file" : "Qualities"}</span>
          <span className="inline-flex items-center h-6 px-2.5 rounded-full bg-ink text-canvas text-[12px] font-medium tabular-nums">
            {bytes(v.size_bytes)}
          </span>
        </div>
        {v.source === "mp4" ? (
          <p className="text-[12.5px] text-ink-3">Kept at original quality as a single MP4.</p>
        ) : !rows.length ? (
          <p className="text-[12.5px] text-ink-3">-</p>
        ) : (
          <ul>
            {rows.map((r) => {
              const pct = sum && r.bytes != null ? Math.round((100 * r.bytes) / sum) : null;
              return (
                <li key={r.quality} className="grid grid-cols-[60px_1fr_auto] items-center gap-3 py-2 border-t border-line/70 first:border-t-0">
                  <span className="inline-flex justify-center h-7 items-center rounded-full bg-surface border border-line text-[12.5px] font-semibold tabular-nums">
                    {r.quality >= 2160 ? "4K" : `${r.quality}p`}
                  </span>
                  <div className="min-w-0">
                    <div className="text-[12px] text-ink-3 tabular-nums truncate">
                      {r.width}×{r.height} <span className="text-ink-4">·</span> {bitrate(r.bitrate)}
                    </div>
                    <div className="mt-1.5 h-1.5 rounded-full bg-line/80 overflow-hidden">
                      <div className="h-full rounded-full bg-ink/75" style={{ width: `${r.bytes != null ? Math.max(3, (100 * r.bytes) / max) : 0}%` }} />
                    </div>
                  </div>
                  <div className="text-right tabular-nums leading-tight">
                    <div className="text-[13px] font-semibold">{r.bytes == null ? "-" : bytes(r.bytes)}</div>
                    {pct != null && rows.length > 1 && <div className="text-[11px] text-ink-4">{pct}%</div>}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}

export default function VideoDetail() {
  const { id = "" } = useParams();
  const { data: v, isLoading } = useVideo(id);
  const { data: categories } = useCategories();
  const { data: embed } = useQuery({
    queryKey: ["videos", "embed", id],
    queryFn: () => get<EmbedInfo>(`/videos/${id}/embed`),
    enabled: v?.status === "ready",
    staleTime: 30 * 60_000,
  });
  const qc = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const [form, setForm] = useState({ title: "", description: "", category: "", visibility: "public" as Visibility });
  const [confirm, setConfirm] = useState(false);

  useEffect(() => {
    if (v) setForm({ title: v.title, description: v.description, category: v.category ? String(v.category) : "", visibility: v.visibility });
  }, [v]);

  const save = useMutation({
    mutationFn: () => patch(`/videos/${id}`, { ...form, category: form.category ? Number(form.category) : null }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["videos"] });
      toast("Saved");
    },
    onError: (e: Error) => toast(e.message, "bad"),
  });
  const remove = useMutation({
    mutationFn: () => del(`/videos/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["videos"] });
      qc.invalidateQueries({ queryKey: ["account"] });
      toast("Video deleted");
      navigate("/app");
    },
    onError: (e: Error) => toast(e.message, "bad"),
  });

  if (isLoading || !v) return <LoadingBlock />;
  const dirty = form.title !== v.title || form.description !== v.description || form.category !== (v.category ? String(v.category) : "") || form.visibility !== v.visibility;

  return (
    <>
      <Link to="/app" className="inline-flex items-center gap-1.5 text-[13px] text-ink-3 hover:text-ink mb-5"><ArrowLeft className="size-4" />Videos</Link>
      <div className="flex flex-wrap items-start justify-between gap-4 mb-6 animate-fade-up">
        <div className="min-w-0">
          <h1 className="text-[26px] leading-tight font-semibold tracking-[-0.025em] break-words">{v.title}</h1>
          <div className="mt-2 flex flex-wrap gap-1.5"><StatusBadge v={v} /><VisibilityBadge v={v} />{v.category_name && <Badge>{v.category_name}</Badge>}</div>
        </div>
        <Button variant="danger" icon={<Trash2 className="size-4" />} onClick={() => setConfirm(true)}>Delete</Button>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1.5fr_1fr] items-start">
        <div className="space-y-6 min-w-0">
          {v.status === "ready" && embed ? (
            <div className="relative aspect-video rounded-3xl overflow-hidden bg-black shadow-card">
              <iframe
                src={embed.preview_url}
                title={v.title}
                className="absolute inset-0 h-full w-full border-0"
                allow="autoplay; fullscreen; picture-in-picture; encrypted-media"
                allowFullScreen
              />
            </div>
          ) : (
            <div className="relative">
              <Thumb v={v} className="!rounded-3xl" />
              <div className="absolute inset-0 flex items-center justify-center text-[14px] font-medium text-ink-2">
                {v.status === "failed" ? "This upload failed. Delete it and upload again." : v.status === "uploading" ? "Still uploading…" : null}
              </div>
            </div>
          )}

          <Card>
            <MediaInfo v={v} />
          </Card>

          {embed && (
            <Card>
              <CardHeader
                title="Embed"
                description={
                  embed.private ? (
                    <span className="inline-flex items-start gap-1.5"><Lock className="size-3.5 mt-0.5 shrink-0" />Private: your server replaces TOKEN and EXP with a signed token. See <Link to="/app/embedding" className="underline">Embed &amp; security</Link>.</span>
                  ) : "Paste this on any page of your allowed domains."
                }
              />
              <div className="px-6 pb-6 space-y-4">
                <CodeBlock language="html" code={embed.iframe} />
                <CopyField label="Video ID" value={v.id} />
              </div>
            </Card>
          )}
        </div>

        <div className="space-y-6 min-w-0">
          <Card>
            <CardHeader title="Details" />
            <form className="px-6 pb-6 space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
              <Field label="Title"><Input value={form.title} maxLength={200} onChange={(e) => setForm({ ...form, title: e.target.value })} /></Field>
              <Field label="Description"><Textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field>
              <Field label="Category">
                <Select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                  <option value="">No category</option>
                  {categories?.map((c) => <option key={c.id} value={c.id}>{c.name}{c.visibility === "private" ? " (private)" : ""}</option>)}
                </Select>
              </Field>
              <Field label="Visibility" hint={v.visibility === "public" && v.effective_visibility === "private" ? "Private because its category is private." : undefined}>
                <Tabs value={form.visibility} onChange={(x) => setForm({ ...form, visibility: x })} tabs={[{ value: "public", label: "Public" }, { value: "private", label: "Private" }]} />
              </Field>
              {form.visibility === "public" && <ShareLinks video={v} savedPublic={v.effective_visibility === "public"} />}
              <div className="flex justify-end"><Button type="submit" disabled={!dirty || !form.title.trim()} loading={save.isPending}>Save changes</Button></div>
            </form>
          </Card>
        </div>
      </div>

      <ConfirmModal
        open={confirm}
        onClose={() => setConfirm(false)}
        onConfirm={() => remove.mutate()}
        loading={remove.isPending}
        title="Delete this video?"
        description="It's removed from your storage and stops playing everywhere it's embedded. This can't be undone."
      />
    </>
  );
}
