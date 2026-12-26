"use client";

import { useEffect, useRef, useState } from "react";
import type { Asset } from "./types";
import { formatTime } from "./types";
import { binDisplayName, matchAssetQuery } from "./ui5";

interface BinPanelProps {
  assets: Asset[];
  loadingCount: number;
  selectedAssetId: string | null;
  onSelectAsset: (id: string | null) => void;
  onAddFiles: (f: FileList | File[]) => void;
  onAddToTimeline: (asset: Asset) => void;
  onRemoveAsset: (id: string) => void;
  onRenameAsset: (id: string, name: string) => void;
  onRelink: (files: File[]) => void;
  onNewText: () => void;
  onNewAdjustment: () => void;
}

const KIND_LABEL: Record<Asset["kind"], string> = {
  video: "Video",
  audio: "Audio",
  image: "Image",
};

const BINS_KEY = "clipmint5.bins.v1";

interface BinsState {
  bins: string[];
  map: Record<string, string>;
}

function loadBins(): BinsState {
  if (typeof window === "undefined") return { bins: [], map: {} };
  try {
    const raw = window.localStorage.getItem(BINS_KEY);
    if (!raw) return { bins: [], map: {} };
    const p = JSON.parse(raw) as Partial<BinsState>;
    return {
      bins: Array.isArray(p.bins) ? p.bins.filter((b) => typeof b === "string" && b.length > 0).slice(0, 50) : [],
      map: p.map && typeof p.map === "object" ? (p.map as Record<string, string>) : {},
    };
  } catch {
    return { bins: [], map: {} };
  }
}

export default function BinPanel({
  assets,
  loadingCount,
  selectedAssetId,
  onSelectAsset,
  onAddFiles,
  onAddToTimeline,
  onRemoveAsset,
  onRenameAsset,
  onRelink,
  onNewText,
  onNewAdjustment,
}: BinPanelProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const relinkRef = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const [query, setQuery] = useState("");
  const [view, setView] = useState<"thumb" | "list">("thumb");
  const [activeBin, setActiveBin] = useState<string>("__all__");
  const [binsState, setBinsState] = useState<BinsState>(loadBins);
  const [newBinOpen, setNewBinOpen] = useState(false);
  const [newBinName, setNewBinName] = useState("");
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [menu, setMenu] = useState<{ assetId: string; x: number; y: number } | null>(null);
  const [menuBinOpen, setMenuBinOpen] = useState(false);

  const missing = assets.filter((a) => a.missing);

  useEffect(() => {
    try {
      window.localStorage.setItem(BINS_KEY, JSON.stringify(binsState));
    } catch {
      /* storage full or blocked — bins just won't persist */
    }
  }, [binsState]);

  // Prune bin assignments for assets that no longer exist.
  useEffect(() => {
    const ids = new Set(assets.map((a) => a.id));
    setBinsState((prev) => {
      const map: Record<string, string> = {};
      let changed = false;
      for (const [k, v] of Object.entries(prev.map)) {
        if (ids.has(k)) map[k] = v;
        else changed = true;
      }
      return changed ? { bins: prev.bins, map } : prev;
    });
  }, [assets]);

  // Close the context menu on outside interactions.
  useEffect(() => {
    if (!menu) return;
    const close = () => {
      setMenu(null);
      setMenuBinOpen(false);
    };
    window.addEventListener("click", close);
    window.addEventListener("scroll", close, true);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("scroll", close, true);
    };
  }, [menu]);

  const setBinOf = (assetId: string, bin: string) =>
    setBinsState((prev) => {
      const map = { ...prev.map };
      if (bin === "") delete map[assetId];
      else map[assetId] = bin;
      return { bins: prev.bins, map };
    });

  const createBin = () => {
    const name = newBinName.trim().slice(0, 40);
    if (!name) return;
    setBinsState((prev) =>
      prev.bins.includes(name) ? prev : { bins: [...prev.bins, name], map: prev.map },
    );
    setNewBinName("");
    setNewBinOpen(false);
    setActiveBin(name);
  };

  const deleteBin = (bin: string) => {
    if (!window.confirm(`Delete bin "${bin}"? Its media stays in the main bin.`)) return;
    setBinsState((prev) => {
      const map = { ...prev.map };
      for (const [k, v] of Object.entries(map)) if (v === bin) delete map[k];
      return { bins: prev.bins.filter((b) => b !== bin), map };
    });
    if (activeBin === bin) setActiveBin("__all__");
  };

  const commitRename = (assetId: string) => {
    const name = renameValue.trim();
    if (name) onRenameAsset(assetId, name.slice(0, 120));
    setRenamingId(null);
  };

  const visible = assets.filter(
    (a) =>
      (activeBin === "__all__" || (binsState.map[a.id] ?? "") === activeBin) &&
      matchAssetQuery(a, query),
  );

  const openMenu = (e: React.MouseEvent, assetId: string) => {
    e.preventDefault();
    e.stopPropagation();
    onSelectAsset(assetId);
    setMenuBinOpen(false);
    setMenu({ assetId, x: Math.min(e.clientX, window.innerWidth - 220), y: Math.min(e.clientY, window.innerHeight - 260) });
  };

  const menuAsset = menu ? assets.find((a) => a.id === menu.assetId) : undefined;

  const menuItem =
    "flex w-full items-center gap-2 rounded-md px-3 py-1.5 text-left text-xs text-zinc-200 transition hover:bg-zinc-700";

  const renderMeta = (a: Asset) => (
    <p className="text-[10px] tabular-nums text-zinc-500">
      {KIND_LABEL[a.kind]} · {a.kind === "image" ? "still" : formatTime(a.duration)}
      {(binsState.map[a.id] ?? "") !== "" && (
        <span className="ml-1 rounded bg-zinc-700 px-1 text-[9px] font-semibold text-zinc-300">
          {binsState.map[a.id]}
        </span>
      )}
      {a.missing && <span className="ml-1 font-bold text-amber-400">OFFLINE</span>}
    </p>
  );

  const itemShell = (a: Asset, inner: React.ReactNode) => (
    <li
      key={a.id}
      draggable={renamingId !== a.id}
      onDragStart={(e) => {
        e.dataTransfer.setData("clipmint/asset", a.id);
        e.dataTransfer.effectAllowed = "copy";
      }}
      onClick={() => onSelectAsset(a.id)}
      onDoubleClick={() => {
        if (!a.missing) onAddToTimeline(a);
      }}
      onContextMenu={(e) => openMenu(e, a.id)}
      className={`cursor-pointer rounded-lg border p-1.5 transition ${
        selectedAssetId === a.id ? "border-blue-500 bg-blue-950/30" : a.missing ? "border-amber-800 bg-zinc-900/60" : "border-zinc-800 bg-zinc-900/60 hover:border-zinc-600"
      }`}
      title="Click to preview in Source Monitor · double-click or drag to add to timeline · right-click for options"
    >
      {inner}
    </li>
  );

  return (
    <div className="flex h-full flex-col">
      <div className="mb-2 flex items-center gap-2">
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="flex-1 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-blue-500"
        >
          Import media
        </button>
        <button
          type="button"
          onClick={onNewText}
          title="New text clip on V2 at the playhead (T)"
          className="rounded-lg bg-zinc-800 px-3 py-1.5 text-xs font-bold text-zinc-200 transition hover:bg-zinc-700"
        >
          Text
        </button>
        <button
          type="button"
          onClick={onNewAdjustment}
          title="New adjustment layer on V3 at the playhead — grades everything below it"
          className="rounded-lg bg-zinc-800 px-3 py-1.5 text-xs font-bold text-zinc-200 transition hover:bg-zinc-700"
        >
          Adjust
        </button>
      </div>

      {/* search + view toggle */}
      <div className="mb-2 flex items-center gap-1.5">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search media…"
          aria-label="Search media"
          className="min-w-0 flex-1 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-100 outline-none placeholder:text-zinc-600 focus:border-blue-500"
        />
        <div className="flex rounded-lg bg-zinc-800 p-0.5" role="group" aria-label="Bin view">
          {(["thumb", "list"] as const).map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => setView(v)}
              aria-pressed={view === v}
              title={v === "thumb" ? "Thumbnail view" : "List view"}
              className={`rounded-md px-2 py-1 text-[11px] font-bold transition ${view === v ? "bg-zinc-600 text-white" : "text-zinc-400 hover:text-zinc-200"}`}
            >
              {v === "thumb" ? "▦" : "☰"}
            </button>
          ))}
        </div>
      </div>

      {/* bins */}
      <div className="mb-2 flex flex-wrap items-center gap-1">
        <button
          type="button"
          onClick={() => setActiveBin("__all__")}
          className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${activeBin === "__all__" ? "bg-blue-600 text-white" : "bg-zinc-800 text-zinc-400 hover:text-zinc-200"}`}
        >
          All
        </button>
        <button
          type="button"
          onClick={() => setActiveBin("")}
          title={binDisplayName("")}
          className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${activeBin === "" ? "bg-blue-600 text-white" : "bg-zinc-800 text-zinc-400 hover:text-zinc-200"}`}
        >
          {binDisplayName("")}
        </button>
        {binsState.bins.map((b) => (
          <span
            key={b}
            className={`flex items-center rounded-full transition ${activeBin === b ? "bg-blue-600 text-white" : "bg-zinc-800 text-zinc-400 hover:text-zinc-200"}`}
          >
            <button
              type="button"
              onClick={() => setActiveBin(b)}
              className="max-w-24 truncate px-2.5 py-1 text-[11px] font-semibold"
              title={`Bin: ${b}`}
            >
              {b}
            </button>
            <button
              type="button"
              onClick={() => deleteBin(b)}
              className="pr-2 text-[11px] opacity-60 hover:opacity-100 hover:text-red-300"
              title={`Delete bin "${b}"`}
              aria-label={`Delete bin ${b}`}
            >
              ×
            </button>
          </span>
        ))}
        {newBinOpen ? (
          <span className="flex items-center gap-1">
            <input
              value={newBinName}
              onChange={(e) => setNewBinName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") createBin();
                if (e.key === "Escape") {
                  setNewBinOpen(false);
                  setNewBinName("");
                }
              }}
              placeholder="Bin name…"
              autoFocus
              aria-label="New bin name"
              className="w-24 rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-100 outline-none focus:border-blue-500"
            />
            <button type="button" onClick={createBin} className="rounded bg-zinc-700 px-2 py-1 text-[11px] font-bold text-white hover:bg-zinc-600">Add</button>
          </span>
        ) : (
          <button
            type="button"
            onClick={() => setNewBinOpen(true)}
            className="rounded-full border border-dashed border-zinc-700 px-2.5 py-1 text-[11px] font-semibold text-zinc-500 transition hover:border-zinc-500 hover:text-zinc-300"
            title="Create a new bin (folder)"
          >
            + Bin
          </button>
        )}
      </div>

      {missing.length > 0 && (
        <button
          type="button"
          onClick={() => relinkRef.current?.click()}
          className="mb-2 rounded-lg border border-amber-700 bg-amber-950/60 px-3 py-1.5 text-xs font-semibold text-amber-300 transition hover:bg-amber-900/60"
        >
          Relink {missing.length} offline file{missing.length === 1 ? "" : "s"}
        </button>
      )}

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          void onAddFiles(e.dataTransfer.files);
        }}
        onClick={() => fileInputRef.current?.click()}
        className={`cursor-pointer rounded-xl border-2 border-dashed p-3 text-center transition ${
          drag ? "border-blue-500 bg-blue-950/40" : "border-zinc-700 hover:border-zinc-500"
        }`}
      >
        <p className="text-xs font-medium text-zinc-300">Drop video / audio / images</p>
        <p className="mt-0.5 text-[10px] text-zinc-500">or click to browse — files stay on your device</p>
      </div>

      {loadingCount > 0 && (
        <p className="mt-2 text-[11px] text-zinc-400">
          Loading {loadingCount} file{loadingCount === 1 ? "" : "s"}…
        </p>
      )}

      <ul className="scrollbar-thin mt-2 min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-0.5">
        {visible.map((a) =>
          itemShell(
            a,
            view === "thumb" ? (
              <>
                <div className="flex cursor-grab gap-2 active:cursor-grabbing">
                  {a.thumb ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={a.thumb} alt="" className="h-10 w-16 shrink-0 rounded object-cover" draggable={false} />
                  ) : (
                    <div className="flex h-10 w-16 shrink-0 items-center justify-center rounded bg-zinc-800 text-[10px] font-bold text-zinc-500">
                      {a.kind === "audio" ? "AUDIO" : "—"}
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    {renamingId === a.id ? (
                      <input
                        value={renameValue}
                        onChange={(e) => setRenameValue(e.target.value)}
                        onClick={(e) => e.stopPropagation()}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") commitRename(a.id);
                          if (e.key === "Escape") setRenamingId(null);
                        }}
                        onBlur={() => commitRename(a.id)}
                        autoFocus
                        aria-label="Rename asset"
                        className="w-full rounded border border-blue-500 bg-zinc-900 px-1 py-0.5 text-[11px] text-zinc-100 outline-none"
                      />
                    ) : (
                      <p className="truncate text-[11px] font-medium text-zinc-200" title={a.name}>
                        {a.name}
                      </p>
                    )}
                    {renderMeta(a)}
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onRemoveAsset(a.id);
                    }}
                    className="self-start rounded px-1 text-xs text-zinc-600 hover:text-red-400"
                    aria-label={`Remove ${a.name} from bin`}
                  >
                    ×
                  </button>
                </div>
                {!a.missing && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onAddToTimeline(a);
                    }}
                    className="mt-1.5 w-full rounded-md bg-zinc-800 px-2 py-1 text-[11px] font-semibold text-zinc-200 transition hover:bg-blue-600 hover:text-white"
                  >
                    + Add to timeline
                  </button>
                )}
              </>
            ) : (
              <div className="flex cursor-grab items-center gap-2 px-1 active:cursor-grabbing">
                <span className={`w-12 shrink-0 rounded px-1 py-0.5 text-center text-[9px] font-bold uppercase ${a.kind === "video" ? "bg-blue-950 text-blue-300" : a.kind === "audio" ? "bg-emerald-950 text-emerald-300" : "bg-purple-950 text-purple-300"}`}>
                  {a.kind}
                </span>
                <div className="min-w-0 flex-1">
                  {renamingId === a.id ? (
                    <input
                      value={renameValue}
                      onChange={(e) => setRenameValue(e.target.value)}
                      onClick={(e) => e.stopPropagation()}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") commitRename(a.id);
                        if (e.key === "Escape") setRenamingId(null);
                      }}
                      onBlur={() => commitRename(a.id)}
                      autoFocus
                      aria-label="Rename asset"
                      className="w-full rounded border border-blue-500 bg-zinc-900 px-1 py-0.5 text-[11px] text-zinc-100 outline-none"
                    />
                  ) : (
                    <p className="truncate text-[11px] font-medium text-zinc-200" title={a.name}>
                      {a.name}
                    </p>
                  )}
                  {renderMeta(a)}
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onRemoveAsset(a.id);
                  }}
                  className="rounded px-1 text-xs text-zinc-600 hover:text-red-400"
                  aria-label={`Remove ${a.name} from bin`}
                >
                  ×
                </button>
              </div>
            ),
          ),
        )}
      </ul>

      {visible.length === 0 && (
        <p className="mt-2 text-[11px] leading-relaxed text-zinc-600">
          {assets.length === 0 && loadingCount === 0
            ? "Bin is empty. Import media, then drag it onto V1 (video) or A1 (audio)."
            : "No media matches the current filter."}
        </p>
      )}

      {/* context menu */}
      {menu && menuAsset && (
        <div
          className="fixed z-50 w-52 rounded-xl border border-zinc-700 bg-[#1e1e21] p-1.5 shadow-2xl"
          style={{ left: menu.x, top: menu.y }}
          onClick={(e) => e.stopPropagation()}
          onContextMenu={(e) => e.preventDefault()}
          role="menu"
        >
          <button
            type="button"
            role="menuitem"
            className={menuItem}
            onClick={() => {
              if (!menuAsset.missing) onAddToTimeline(menuAsset);
              setMenu(null);
            }}
            disabled={menuAsset.missing}
          >
            Add to timeline
          </button>
          <button
            type="button"
            role="menuitem"
            className={menuItem}
            onClick={() => {
              setRenameValue(menuAsset.name);
              setRenamingId(menuAsset.id);
              setMenu(null);
            }}
          >
            Rename
          </button>
          <div className="relative">
            <button
              type="button"
              role="menuitem"
              aria-haspopup="true"
              className={menuItem}
              onClick={(e) => {
                e.stopPropagation();
                setMenuBinOpen((v) => !v);
              }}
            >
              Move to bin <span className="ml-auto text-zinc-500">▶</span>
            </button>
            {menuBinOpen && (
              <div className="absolute left-full top-0 z-50 ml-1 w-44 rounded-xl border border-zinc-700 bg-[#1e1e21] p-1.5 shadow-2xl">
                <button
                  type="button"
                  className={menuItem}
                  onClick={() => {
                    setBinOf(menuAsset.id, "");
                    setMenu(null);
                  }}
                >
                  {binDisplayName("")}
                  {(binsState.map[menuAsset.id] ?? "") === "" && <span className="ml-auto text-blue-400">✓</span>}
                </button>
                {binsState.bins.map((b) => (
                  <button
                    key={b}
                    type="button"
                    className={menuItem}
                    onClick={() => {
                      setBinOf(menuAsset.id, b);
                      setMenu(null);
                    }}
                  >
                    <span className="truncate">{b}</span>
                    {binsState.map[menuAsset.id] === b && <span className="ml-auto text-blue-400">✓</span>}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="my-1 border-t border-zinc-800" />
          <button
            type="button"
            role="menuitem"
            className={`${menuItem} text-red-400 hover:!bg-red-950`}
            onClick={() => {
              onRemoveAsset(menuAsset.id);
              setMenu(null);
            }}
          >
            Delete
          </button>
        </div>
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept="video/*,audio/*,image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          void onAddFiles(e.target.files ?? []);
          e.target.value = "";
        }}
      />
      <input
        ref={relinkRef}
        type="file"
        accept="video/*,audio/*,image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          onRelink(Array.from(e.target.files ?? []));
          e.target.value = "";
        }}
      />
    </div>
  );
}
