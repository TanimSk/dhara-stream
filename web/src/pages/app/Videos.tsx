import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CircleCheck, Copy, FolderInput, Globe, ListChecks, Lock, Play, PlayCircle, Search, Trash2, UploadCloud, X } from "lucide-react";

import UploadDialog from "../../components/UploadDialog";
import { VideoCard } from "../../components/VideoBits";
import {
  Button, ConfirmModal, EmptyState, Field, Input, LoadingBlock, Modal, PageHeader, Select, Stat, Card, cx, useToast, type MenuItem,
} from "../../components/ui";
import { useAccount, useCategories, useVideos } from "../../hooks/queries";
import { patch, post } from "../../lib/api";
import { bytes, hours } from "../../lib/format";
import type { Video } from "../../lib/types";

/** Pick a category (or none) for one or more videos. */
function MoveDialog({ ids, onClose, onDone }: { ids: string[] | null; onClose: () => void; onDone: () => void }) {
  const { data: categories } = useCategories();
  const [target, setTarget] = useState("");
  const toast = useToast();
  const move = useMutation({
    mutationFn: () => post<{ message: string }>("/videos/bulk", { ids, action: "move", category: target ? Number(target) : null }),
    onSuccess: (d) => {
      toast(d.message);
      onDone();
    },
    onError: (e: Error) => toast(e.message, "bad"),
  });
  useEffect(() => setTarget(""), [ids]);
  const n = ids?.length ?? 0;
  return (
    <Modal
      open={!!ids}
      onClose={onClose}
      title={n > 1 ? `Move ${n} videos` : "Move to category"}
      description="Videos in a private category are private."
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={() => move.mutate()} loading={move.isPending}>Move</Button></>}
    >
      <Field label="Category">
        <Select value={target} onChange={(e) => setTarget(e.target.value)} autoFocus>
          <option value="">No category</option>
          {categories?.map((c) => <option key={c.id} value={c.id}>{c.name}{c.visibility === "private" ? " (private)" : ""}</option>)}
        </Select>
      </Field>
    </Modal>
  );
}

export default function Videos() {
  const [params, setParams] = useSearchParams();
  const category = params.get("category") ?? "";
  const visibility = params.get("visibility") ?? "";
  const page = Number(params.get("p") ?? 1);
  const [q, setQ] = useState(params.get("q") ?? "");
  const [upload, setUpload] = useState(false);
  const { data: account } = useAccount();
  const { data: categories } = useCategories();
  const { data, isLoading } = useVideos({ category, visibility, q: params.get("q") ?? "", p: page });

  const set = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    if (k !== "p") next.delete("p");
    setParams(next, { replace: true });
  };

  useEffect(() => {
    const t = setTimeout(() => q !== (params.get("q") ?? "") && set("q", q), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const stats = account?.stats;
  const bucketReady = account?.account.bucket_status === "ready";

  // Selection: toggled per card, cleared when the page or filters change.
  const qc = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [moveIds, setMoveIds] = useState<string[] | null>(null);
  const [deleteIds, setDeleteIds] = useState<string[] | null>(null);
  const pageIds = data?.results.map((v) => v.id) ?? [];
  const allSelected = pageIds.length > 0 && pageIds.every((id) => selected.has(id));

  const stopSelecting = () => {
    setSelecting(false);
    setSelected(new Set());
  };
  useEffect(stopSelecting, [params]);
  useEffect(() => {
    if (!selecting) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !moveIds && !deleteIds && stopSelecting();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selecting, moveIds, deleteIds]);

  const toggle = (id: string) =>
    setSelected((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["videos"] });
    qc.invalidateQueries({ queryKey: ["account"] });
    qc.invalidateQueries({ queryKey: ["categories"] });
  };

  const remove = useMutation({
    mutationFn: (ids: string[]) => post<{ message: string; failed: string[] }>("/videos/bulk", { ids, action: "delete" }),
    onSuccess: (d) => {
      toast(d.message, d.failed.length ? "bad" : undefined);
      setDeleteIds(null);
      stopSelecting();
      refresh();
    },
    onError: (e: Error) => toast(e.message, "bad"),
  });

  const setVisibility = useMutation({
    mutationFn: ({ v, to }: { v: Video; to: "public" | "private" }) => patch(`/videos/${v.id}`, { visibility: to }),
    onSuccess: (_d, { to }) => {
      toast(to === "private" ? "Video is now private" : "Video is now public");
      refresh();
    },
    onError: (e: Error) => toast(e.message, "bad"),
  });

  const menuFor = (v: Video): MenuItem[] => [
    { label: "Open", icon: <Play />, onSelect: () => navigate(`/app/videos/${v.id}`) },
    {
      label: "Copy video ID",
      icon: <Copy />,
      onSelect: () => navigator.clipboard.writeText(v.id).then(() => toast("Video ID copied")),
    },
    v.visibility === "public"
      ? { label: "Make private", icon: <Lock />, onSelect: () => setVisibility.mutate({ v, to: "private" }) }
      : { label: "Make public", icon: <Globe />, onSelect: () => setVisibility.mutate({ v, to: "public" }) },
    { label: "Move to category…", icon: <FolderInput />, onSelect: () => setMoveIds([v.id]) },
    {
      label: "Select",
      icon: <CircleCheck />,
      onSelect: () => {
        setSelecting(true);
        setSelected(new Set([v.id]));
      },
    },
    { label: "Delete", icon: <Trash2 />, danger: true, separator: true, onSelect: () => setDeleteIds([v.id]) },
  ];

  return (
    <>
      <PageHeader
        title="Videos"
        description="Everything you've uploaded. Public videos play on your allowed domains; private ones need a signed link."
        actions={<Button onClick={() => setUpload(true)} disabled={!bucketReady} icon={<UploadCloud className="size-4" />}>Upload</Button>}
      />

      {account && !bucketReady && (
        <Card className="mb-6 px-5 py-4 !bg-warn-soft !border-warn/20 text-[13.5px] text-warn">
          Your storage is still being set up ({account.account.bucket_status}). Uploads open as soon as your admin finishes it.
        </Card>
      )}

      {stats && (
        <Card className="mb-8 grid grid-cols-2 sm:grid-cols-4 divide-x divide-line">
          <Stat className="px-5 py-4" label="Videos" value={stats.videos} />
          <Stat className="px-5 py-4" label="Watch time stored" value={hours(stats.seconds)} />
          <Stat className="px-5 py-4" label="Storage" value={bytes(stats.storage_bytes)} />
          <Stat className="px-5 py-4" label="Private" value={stats.private} />
        </Card>
      )}

      <div className="flex flex-wrap items-center gap-2 mb-6">
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-ink-4" />
          <Input className="pl-9" placeholder="Search titles" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <Select className="!w-auto" value={category} onChange={(e) => set("category", e.target.value)} aria-label="Category">
          <option value="">All categories</option>
          <option value="none">Uncategorized</option>
          {categories?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </Select>
        <Select className="!w-auto" value={visibility} onChange={(e) => set("visibility", e.target.value)} aria-label="Visibility">
          <option value="">Any visibility</option>
          <option value="public">Public</option>
          <option value="private">Private</option>
        </Select>
        {!!data?.results.length && (
          <Button
            variant={selecting ? "primary" : "secondary"}
            className="ml-auto !h-11"
            icon={selecting ? <X className="size-4" /> : <ListChecks className="size-4" />}
            onClick={() => (selecting ? stopSelecting() : setSelecting(true))}
          >
            {selecting ? "Done" : "Select"}
          </Button>
        )}
      </div>

      {isLoading ? (
        <LoadingBlock />
      ) : !data?.results.length ? (
        <Card>
          <EmptyState
            icon={<PlayCircle className="size-6" />}
            title={params.toString() ? "No videos match" : "No videos yet"}
            description={params.toString() ? "Try another filter." : "Upload your first video. It's encrypted before it ever leaves your computer."}
            action={!params.toString() && bucketReady ? <Button onClick={() => setUpload(true)} icon={<UploadCloud className="size-4" />}>Upload a video</Button> : undefined}
          />
        </Card>
      ) : (
        <>
          <div className="grid gap-x-5 gap-y-7 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {data.results.map((v) => (
              <VideoCard key={v.id} v={v} selecting={selecting} selected={selected.has(v.id)} onToggle={() => toggle(v.id)} menu={menuFor(v)} />
            ))}
          </div>
          {data.num_pages > 1 && (
            <div className="mt-10 flex items-center justify-center gap-1.5">
              {Array.from({ length: data.num_pages }, (_, i) => i + 1).map((n) => (
                <button
                  key={n}
                  onClick={() => set("p", String(n))}
                  className={cx("size-9 rounded-full text-[13px] font-medium tabular", n === data.current_page ? "bg-ink text-canvas" : "text-ink-2 hover:bg-sunken")}
                >
                  {n}
                </button>
              ))}
            </div>
          )}
        </>
      )}

      {selecting && (
        <div className="fixed inset-x-0 bottom-5 z-40 flex justify-center px-4 pointer-events-none">
          <div className="pointer-events-auto flex flex-wrap items-center gap-1.5 rounded-full bg-ink text-canvas pl-5 pr-2 py-2 shadow-card animate-fade-up">
            <span className="text-[13.5px] font-medium tabular-nums mr-2">{selected.size ? `${selected.size} selected` : "Select videos"}</span>
            <button
              type="button"
              onClick={() => setSelected(allSelected ? new Set() : new Set(pageIds))}
              className="h-9 px-3.5 rounded-full text-[13px] font-medium text-canvas/75 hover:text-canvas hover:bg-white/10"
            >
              {allSelected ? "Clear" : "Select all"}
            </button>
            <button
              type="button"
              disabled={!selected.size}
              onClick={() => setMoveIds([...selected])}
              className="h-9 px-3.5 rounded-full text-[13px] font-medium inline-flex items-center gap-1.5 hover:bg-white/10 disabled:opacity-40 disabled:hover:bg-transparent"
            >
              <FolderInput className="size-4" />Move
            </button>
            <button
              type="button"
              disabled={!selected.size}
              onClick={() => setDeleteIds([...selected])}
              className="h-9 px-3.5 rounded-full text-[13px] font-medium inline-flex items-center gap-1.5 text-[#ff9c8f] hover:bg-white/10 disabled:opacity-40 disabled:hover:bg-transparent"
            >
              <Trash2 className="size-4" />Delete
            </button>
            <button type="button" onClick={stopSelecting} aria-label="Stop selecting" className="size-9 rounded-full flex items-center justify-center text-canvas/70 hover:text-canvas hover:bg-white/10">
              <X className="size-4" />
            </button>
          </div>
        </div>
      )}

      <MoveDialog
        ids={moveIds}
        onClose={() => setMoveIds(null)}
        onDone={() => {
          setMoveIds(null);
          stopSelecting();
          refresh();
        }}
      />
      <ConfirmModal
        open={!!deleteIds}
        onClose={() => setDeleteIds(null)}
        onConfirm={() => deleteIds && remove.mutate(deleteIds)}
        loading={remove.isPending}
        title={deleteIds && deleteIds.length > 1 ? `Delete ${deleteIds.length} videos?` : "Delete this video?"}
        description="They're removed from your storage and stop playing everywhere they're embedded or shared. This can't be undone."
      />

      <UploadDialog open={upload} onClose={() => setUpload(false)} defaultCategory={category && category !== "none" ? Number(category) : null} />
    </>
  );
}
