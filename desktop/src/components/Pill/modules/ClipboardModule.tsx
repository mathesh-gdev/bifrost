import { useState } from "react";
import {
  ClipboardCopy,
  EyeOff,
  PauseCircle,
  Pin,
  PlayCircle,
  Search,
  Send,
  Trash2,
} from "lucide-react";
import type { PeerSummary } from "../../../hooks/useBifrostLink";
import type { ClipboardVaultItem } from "../../../hooks/useClipboardVault";

interface ClipboardModuleProps {
  items: ClipboardVaultItem[];
  peers: PeerSummary[];
  syncEnabled: boolean;
  query: string;
  statusMessage: string | null;
  statusIsError?: boolean;
  onQueryChange: (q: string) => void;
  onToggleSync: () => void;
  onCopyItem: (id: string) => void;
  onPushToPhone: (text: string, peerId?: string | null) => void;
  onPinItem: (id: string, pinned: boolean) => void;
  onDeleteItem: (id: string) => void;
  onClearHistory: () => void;
}

export function ClipboardModule({
  items,
  peers,
  syncEnabled,
  query,
  statusMessage,
  statusIsError = false,
  onQueryChange,
  onToggleSync,
  onCopyItem,
  onPushToPhone,
  onPinItem,
  onDeleteItem,
  onClearHistory,
}: ClipboardModuleProps) {
  const [selectedPeerId, setSelectedPeerId] = useState<string>("");
  const onlinePhones = peers.filter((p) => p.online);
  const effectivePeerId = onlinePhones.some((p) => p.id === selectedPeerId)
    ? selectedPeerId
    : onlinePhones.length === 1
      ? onlinePhones[0].id
      : "";

  return (
    <div className="flex flex-col gap-2 text-zinc-100 h-full min-h-0">
      {/* Header + Privacy Toggle */}
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="font-display text-[11px] tracking-wider uppercase text-cyan-400">
            Clipboard Vault
          </h3>
          <p className="text-[10px] text-zinc-400">
            Encrypted local sync · OTPs auto-filtered
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onToggleSync}
            className={`h-7 px-2 rounded-md border text-[11px] font-medium flex items-center gap-1 transition-colors ${
              syncEnabled
                ? "border-cyan-400/40 bg-cyan-400/15 text-cyan-300"
                : "border-amber-400/40 bg-amber-400/15 text-amber-300"
            }`}
            title={syncEnabled ? "Pause clipboard sync" : "Resume clipboard sync"}
          >
            {syncEnabled ? (
              <>
                <PlayCircle className="w-3.5 h-3.5" />
                Live
              </>
            ) : (
              <>
                <PauseCircle className="w-3.5 h-3.5" />
                Paused
              </>
            )}
          </button>

          {items.length > 0 && (
            <button
              type="button"
              onClick={onClearHistory}
              className="h-7 px-2 rounded-md border border-white/10 bg-[#121216] hover:bg-red-500/20 text-zinc-400 hover:text-red-300 text-[10px]"
              title="Clear history"
            >
              Clear
            </button>
          )}
        </div>
      </div>

      {/* Search */}
      <div className="relative">
        <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          placeholder="Search synced clipboard..."
          className="w-full h-8 pl-8 pr-2.5 rounded-md border border-white/10 bg-[#121216] text-[11px] text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-cyan-400/50"
        />
      </div>

      {onlinePhones.length > 0 && (
        <div className="flex items-center justify-between gap-2 px-2 py-1 rounded-md border border-white/10 bg-[#121216]">
          <span className="text-[10px] text-zinc-400">Push target</span>
          <select
            aria-label="Target phone for clipboard push"
            value={effectivePeerId}
            onChange={(e) => setSelectedPeerId(e.target.value)}
            className="h-6 px-1.5 rounded bg-[#09090B] border border-white/10 text-[11px] text-zinc-100 focus:outline-none focus:border-cyan-400/50"
          >
            {onlinePhones.length > 1 && (
              <option value="">All online phones ({onlinePhones.length})</option>
            )}
            {onlinePhones.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
      )}

      {statusMessage && (
        <div
          className={`px-2 py-1 rounded border text-[10px] ${
            statusIsError
              ? "bg-red-500/10 border-red-500/30 text-red-300"
              : "bg-cyan-400/15 border-cyan-400/30 text-cyan-300"
          }`}
        >
          {statusMessage}
        </div>
      )}

      {!syncEnabled && (
        <div className="px-2.5 py-1.5 rounded-md border border-amber-400/30 bg-amber-400/10 text-amber-300 text-[10px] flex items-center gap-1.5">
          <EyeOff className="w-3.5 h-3.5 flex-shrink-0" />
          Privacy mode active: Windows copies are not sent to your phone.
        </div>
      )}

      {/* List */}
      <div className="flex-1 min-h-0 overflow-y-auto flex flex-col gap-1.5 pr-0.5">
        {items.length === 0 ? (
          <div className="rounded-lg border border-white/10 bg-[#121216] p-4 text-center">
            <p className="text-[12px] text-zinc-300">No clipboard items yet</p>
            <p className="text-[10px] text-zinc-500 mt-0.5">
              Copy text or images on Windows or Android to sync here.
            </p>
          </div>
        ) : (
          items.map((item) => (
            <div
              key={item.id}
              className="rounded-lg border border-white/10 bg-[#121216] p-2 flex flex-col gap-1.5 hover:border-white/20 transition-colors"
            >
              <div className="flex items-start justify-between gap-2">
                <p className="text-[11px] text-zinc-200 line-clamp-2 break-words flex-1 font-mono">
                  {item.kind === "image"
                    ? `[Image · ${item.mime ?? "image/png"}]`
                    : item.text}
                </p>
                <div className="flex items-center gap-1 flex-shrink-0">
                  <button
                    type="button"
                    onClick={() => onPinItem(item.id, !item.pinned)}
                    className={`p-1 rounded hover:bg-white/10 ${
                      item.pinned ? "text-amber-400" : "text-zinc-500"
                    }`}
                    title={item.pinned ? "Unpin" : "Pin"}
                  >
                    <Pin className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onCopyItem(item.id)}
                    className="p-1 rounded text-zinc-400 hover:text-cyan-300 hover:bg-white/10"
                    title="Copy to PC clipboard"
                  >
                    <ClipboardCopy className="w-3 h-3" />
                  </button>
                  {item.kind === "text" && item.text && (
                    <button
                      type="button"
                      onClick={() => onPushToPhone(item.text, effectivePeerId || null)}
                      className="p-1 rounded text-zinc-400 hover:text-cyan-300 hover:bg-white/10"
                      title={
                        effectivePeerId
                          ? "Push to selected phone"
                          : "Push to all online phones"
                      }
                    >
                      <Send className="w-3 h-3" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onDeleteItem(item.id)}
                    className="p-1 rounded text-zinc-500 hover:text-red-400 hover:bg-white/10"
                    title="Delete item"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              </div>
              <div className="flex items-center justify-between text-[10px] text-zinc-500">
                <span>
                  {item.incoming ? `From ${item.deviceName}` : `Sent to ${item.deviceName}`}
                </span>
                <span className="tabular-nums">
                  {new Date(item.timestamp * 1000).toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </span>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
