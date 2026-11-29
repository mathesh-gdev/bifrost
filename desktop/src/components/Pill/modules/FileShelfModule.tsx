import { useState } from "react";
import {
  ExternalLink,
  File as FileIcon,
  Folder,
  FolderOpen,
  Plus,
  Send,
  Share2,
  Trash2,
} from "lucide-react";
import type { PeerSummary, TransferProgressItem } from "../../../hooks/useBifrostLink";
import type { ShareTarget, ShelfItem } from "../../../hooks/useFileShelf";

interface FileShelfModuleProps {
  items: ShelfItem[];
  targets: ShareTarget[];
  peers: PeerSummary[];
  latestTransfer: TransferProgressItem | null;
  isDraggingFile: boolean;
  recentDroppedPaths?: string[];
  onDismissRecentDrop?: () => void;
  error: string | null;
  onSendToPhone: (paths: string[], deviceId?: string) => void;
  onRemoveItem: (id: string) => void;
  onClearShelf: () => void;
  onShareNative: (paths: string[]) => void;
  onSendToTarget: (targetId: string, paths: string[]) => void;
  onSaveTarget: (target: ShareTarget) => void;
  onRemoveTarget: (id: string) => void;
  onOpenDownloads: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function FileShelfModule({
  items,
  targets,
  peers,
  latestTransfer,
  isDraggingFile,
  recentDroppedPaths = [],
  onDismissRecentDrop,
  error,
  onSendToPhone,
  onRemoveItem,
  onClearShelf,
  onShareNative,
  onSendToTarget,
  onSaveTarget,
  onRemoveTarget,
  onOpenDownloads,
}: FileShelfModuleProps) {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectedPeerId, setSelectedPeerId] = useState<string>("");
  const [showAddTarget, setShowAddTarget] = useState(false);
  const [targetLabel, setTargetLabel] = useState("");
  const [targetKind, setTargetKind] = useState<"uri" | "exe">("exe");
  const [targetValue, setTargetValue] = useState("");

  const onlinePhones = peers.filter((p) => p.online);
  const effectivePeerId =
    selectedPeerId || onlinePhones[0]?.id || peers[0]?.id || undefined;
  const quickSendPeer =
    onlinePhones.length === 1
      ? onlinePhones[0]
      : onlinePhones.length === 0
        ? peers[0]
        : peers.find((p) => p.id === effectivePeerId) ?? onlinePhones[0] ?? peers[0];
  const showInstantSendBanner =
    recentDroppedPaths.length > 0 &&
    !!quickSendPeer &&
    (onlinePhones.length === 1 || (onlinePhones.length === 0 && peers.length > 0));
  const droppedLeadName =
    recentDroppedPaths[0]?.split(/[/\\]/).pop() ?? "Dropped file";

  const activePaths =
    selectedIds.length > 0
      ? items.filter((i) => selectedIds.includes(i.id)).map((i) => i.path)
      : items.map((i) => i.path);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleAddTarget = () => {
    if (!targetLabel.trim() || !targetValue.trim()) return;
    onSaveTarget({
      id: `custom-${Date.now()}`,
      label: targetLabel.trim(),
      kind: targetKind,
      target: targetValue.trim(),
    });
    setTargetLabel("");
    setTargetValue("");
    setShowAddTarget(false);
  };

  return (
    <div className="flex flex-col gap-2 text-zinc-100 h-full min-h-0">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3
            className="font-display text-[11px] tracking-wider uppercase"
            style={{ color: "var(--bifrost-accent, #22D3EE)" }}
          >
            Drop &amp; File Shelf
          </h3>
          <p className="text-[10px] text-zinc-400">
            Saved in Downloads\Bifrost · Push to Phone
          </p>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap justify-end">
          <button
            type="button"
            onClick={onOpenDownloads}
            title="Open Windows Downloads\Bifrost folder where incoming phone files are saved"
            className="h-7 px-2 rounded-md border border-white/10 bg-[#121216] hover:bg-white/10 text-zinc-300 text-[10px] font-medium flex items-center gap-1"
          >
            <FolderOpen className="w-3 h-3" style={{ color: "var(--bifrost-accent, #22D3EE)" }} />
            Downloads
          </button>
          {items.length > 0 && (
            <>
              <button
                type="button"
                disabled={!effectivePeerId}
                onClick={() => onSendToPhone(activePaths, effectivePeerId)}
                title={
                  effectivePeerId
                    ? "Push staged files directly to your phone's Downloads/Bifrost"
                    : "Pair and connect a phone first"
                }
                style={{
                  backgroundColor: "var(--bifrost-accent, #22D3EE)",
                  borderColor: "var(--bifrost-accent, #22D3EE)",
                  color: "#09090B",
                }}
                className="h-7 px-2.5 rounded-md border hover:opacity-90 disabled:opacity-40 text-[11px] font-semibold flex items-center gap-1"
              >
                <Send className="w-3 h-3" />
                Send to Phone
              </button>
              <button
                type="button"
                onClick={() => onShareNative(activePaths)}
                className="h-7 px-2 rounded-md border border-cyan-400/40 bg-cyan-400/15 hover:bg-cyan-400/25 text-cyan-300 text-[11px] font-medium flex items-center gap-1"
              >
                <Share2 className="w-3 h-3" />
                Share Sheet
              </button>
              <button
                type="button"
                onClick={onClearShelf}
                className="h-7 px-2 rounded-md border border-white/10 bg-[#121216] hover:bg-red-500/20 text-zinc-400 hover:text-red-300 text-[10px]"
              >
                Clear
              </button>
            </>
          )}
        </div>
      </div>

      {showInstantSendBanner && quickSendPeer && (
        <div
          className="px-2.5 py-2 rounded-lg border flex items-center justify-between gap-2"
          style={{
            borderColor: "color-mix(in srgb, var(--bifrost-accent, #22D3EE) 45%, transparent)",
            backgroundColor: "color-mix(in srgb, var(--bifrost-accent, #22D3EE) 12%, transparent)",
          }}
        >
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-medium text-white truncate">
              {recentDroppedPaths.length === 1
                ? droppedLeadName
                : `${recentDroppedPaths.length} files ready`}
            </div>
            <div className="text-[10px] text-zinc-400 truncate">
              {quickSendPeer.online
                ? `Ready to send to ${quickSendPeer.name}`
                : `${quickSendPeer.name} is offline — send when connected`}
            </div>
          </div>
          <div className="flex items-center gap-1 flex-shrink-0">
            <button
              type="button"
              onClick={() => {
                onSendToPhone(recentDroppedPaths, quickSendPeer.id);
                onDismissRecentDrop?.();
              }}
              style={{
                backgroundColor: "var(--bifrost-accent, #22D3EE)",
                color: "#09090B",
              }}
              className="h-7 px-2.5 rounded-md text-[11px] font-semibold flex items-center gap-1 hover:opacity-90"
            >
              <Send className="w-3 h-3" />
              Send to {quickSendPeer.name}
            </button>
            {onDismissRecentDrop && (
              <button
                type="button"
                onClick={onDismissRecentDrop}
                aria-label="Dismiss quick send"
                className="h-7 w-6 rounded-md text-zinc-400 hover:text-white hover:bg-white/10 text-[12px] flex items-center justify-center"
              >
                ×
              </button>
            )}
          </div>
        </div>
      )}

      {latestTransfer && (
        <div className="px-2.5 py-1.5 rounded-md border border-cyan-400/30 bg-cyan-400/10 text-[11px] text-cyan-200 flex items-center justify-between gap-2 tabular-nums">
          <span className="truncate">
            {latestTransfer.direction === "outgoing"
              ? latestTransfer.status === "done"
                ? `Sent ${latestTransfer.names[0] ?? "file"} to phone (Downloads/Bifrost)`
                : `Sending ${latestTransfer.names[0] ?? "file"} (${latestTransfer.status})...`
              : latestTransfer.status === "done"
                ? `Received ${latestTransfer.names[0] ?? "file"} into Downloads\\Bifrost`
                : `Receiving ${latestTransfer.names[0] ?? "file"}...`}
          </span>
        </div>
      )}

      {onlinePhones.length > 1 && (
        <div className="flex items-center justify-between gap-2 px-2 py-1 rounded-md border border-white/10 bg-[#121216]">
          <span className="text-[10px] text-zinc-400">Target Phone</span>
          <select
            value={effectivePeerId ?? ""}
            onChange={(e) => setSelectedPeerId(e.target.value)}
            className="h-6 px-1.5 rounded bg-[#09090B] border border-white/10 text-[11px] text-zinc-100"
          >
            {peers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} {p.online ? "(Online)" : "(Offline)"}
              </option>
            ))}
          </select>
        </div>
      )}

      {error && (
        <div className="px-2 py-1 rounded border border-red-500/30 bg-red-500/10 text-red-300 text-[10px]">
          {error}
        </div>
      )}

      {/* Primary Dropzone */}
      <div
        className={`rounded-lg border border-dashed px-3 py-2 text-center transition-colors ${
          isDraggingFile
            ? "border-cyan-400 bg-cyan-400/15 text-cyan-200"
            : "border-white/15 bg-[#121216] text-zinc-400"
        }`}
      >
        <p className="text-[11px]">
          {isDraggingFile
            ? "Release to stage for Send to Phone, File Shelf, or Share Sheet"
            : "Drop files here to Send to Phone (Downloads/Bifrost) or Windows Share"}
        </p>
      </div>

      {/* Staged Items */}
      <div className="flex-1 min-h-0 overflow-y-auto flex flex-col gap-1 pr-0.5">
        {items.map((item) => {
          const isSelected = selectedIds.includes(item.id);
          return (
            <div
              key={item.id}
              onClick={() => toggleSelect(item.id)}
              className={`rounded-md border px-2.5 py-1.5 flex items-center gap-2 cursor-pointer transition-colors ${
                isSelected
                  ? "border-cyan-400/50 bg-cyan-400/10"
                  : "border-white/10 bg-[#121216] hover:border-white/20"
              }`}
            >
              {item.iconDataUrl ? (
                <img src={item.iconDataUrl} alt="" className="w-5 h-5 flex-shrink-0" />
              ) : item.isDir ? (
                <Folder className="w-4 h-4 text-amber-400 flex-shrink-0" />
              ) : (
                <FileIcon className="w-4 h-4 text-cyan-400 flex-shrink-0" />
              )}

              <div className="flex-1 min-w-0">
                <div className="text-[11px] text-zinc-100 font-medium truncate">
                  {item.name}
                </div>
                <div className="text-[10px] text-zinc-500 truncate tabular-nums">
                  {item.isDir ? "Folder" : formatBytes(item.sizeBytes)} · {item.path}
                </div>
              </div>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onRemoveItem(item.id);
                }}
                className="p-1 rounded text-zinc-500 hover:text-red-400"
                title="Remove from shelf"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          );
        })}
      </div>

      {/* Quick Share Targets */}
      <div className="border-t border-white/10 pt-2 flex flex-col gap-1.5">
        <div className="flex items-center justify-between">
          <span className="text-[10px] uppercase tracking-wider text-zinc-500">
            Quick Targets
          </span>
          <button
            type="button"
            onClick={() => setShowAddTarget((v) => !v)}
            className="text-[10px] text-cyan-400 hover:text-cyan-300 flex items-center gap-0.5"
          >
            <Plus className="w-3 h-3" />
            Add App
          </button>
        </div>

        {showAddTarget && (
          <div className="rounded-md border border-white/10 bg-[#121216] p-2 flex flex-col gap-1.5">
            <div className="flex gap-1.5">
              <input
                type="text"
                placeholder="Label (e.g. Discord)"
                value={targetLabel}
                onChange={(e) => setTargetLabel(e.target.value)}
                className="flex-1 h-7 px-2 rounded bg-[#09090B] border border-white/10 text-[11px] text-zinc-100"
              />
              <select
                value={targetKind}
                onChange={(e) => setTargetKind(e.target.value as "exe" | "uri")}
                className="h-7 px-1.5 rounded bg-[#09090B] border border-white/10 text-[11px] text-zinc-100"
              >
                <option value="exe">.exe</option>
                <option value="uri">URI</option>
              </select>
            </div>
            <div className="flex gap-1.5">
              <input
                type="text"
                placeholder={
                  targetKind === "exe"
                    ? "C:\\Path\\To\\App.exe"
                    : "whatsapp://send?text={text}"
                }
                value={targetValue}
                onChange={(e) => setTargetValue(e.target.value)}
                className="flex-1 h-7 px-2 rounded bg-[#09090B] border border-white/10 text-[11px] text-zinc-100"
              />
              <button
                type="button"
                onClick={handleAddTarget}
                className="h-7 px-2.5 rounded bg-cyan-400/20 border border-cyan-400/40 text-cyan-300 text-[11px]"
              >
                Save
              </button>
            </div>
          </div>
        )}

        <div className="flex flex-wrap gap-1.5">
          {targets.map((target) => (
            <div
              key={target.id}
              className="inline-flex items-center rounded-md border border-white/10 bg-[#121216] overflow-hidden"
            >
              <button
                type="button"
                disabled={activePaths.length === 0}
                onClick={() => onSendToTarget(target.id, activePaths)}
                className="h-7 px-2 text-[11px] text-zinc-200 hover:bg-cyan-400/15 hover:text-cyan-300 disabled:opacity-40 flex items-center gap-1"
              >
                <ExternalLink className="w-3 h-3" />
                {target.label}
              </button>
              <button
                type="button"
                onClick={() => onRemoveTarget(target.id)}
                className="h-7 px-1 text-zinc-600 hover:text-red-400 text-[10px]"
                title="Remove target"
              >
                ×
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
