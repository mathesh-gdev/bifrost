import { useEffect, useMemo, useState } from "react";
import { motion } from "motion/react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Delete,
  Headphones,
  Loader2,
  Phone,
  PhoneCall,
  PhoneMissed,
  PhoneOff,
  RefreshCw,
  Search,
  User,
  Users,
  History,
} from "lucide-react";
import type { ActiveCallInfo } from "../../../hooks/useBifrostLink";
import { extractPrimaryNumber, usePhoneCalls } from "../../../hooks/usePhoneCalls";

interface CallsModuleProps {
  activePeerId: string | null;
  activeCall: ActiveCallInfo | null;
  accentColor?: string;
}

type CallsSubTab = "dialer" | "contacts" | "history";

const DIALPAD_KEYS: Array<{ digit: string; sub: string }> = [
  { digit: "1", sub: "" },
  { digit: "2", sub: "ABC" },
  { digit: "3", sub: "DEF" },
  { digit: "4", sub: "GHI" },
  { digit: "5", sub: "JKL" },
  { digit: "6", sub: "MNO" },
  { digit: "7", sub: "PQRS" },
  { digit: "8", sub: "TUV" },
  { digit: "9", sub: "WXYZ" },
  { digit: "*", sub: "" },
  { digit: "0", sub: "+" },
  { digit: "#", sub: "" },
];

function formatDuration(secs: number): string {
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

function formatCallTime(epochMs: number): string {
  try {
    return new Date(epochMs).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  } catch {
    return "";
  }
}

export function CallsModule({ activePeerId, activeCall, accentColor = "#22D3EE" }: CallsModuleProps) {
  const [subTab, setSubTab] = useState<CallsSubTab>("dialer");
  const [dialInput, setDialInput] = useState("");
  const [contactSearch, setContactSearch] = useState("");
  const [dialing, setDialing] = useState(false);

  const {
    contacts,
    callLogs,
    callAudioOnPc,
    loadingContacts,
    loadingLogs,
    error,
    fetchContacts,
    fetchCallLogs,
    dial,
    answerCall,
    rejectCall,
    endCall,
    toggleCallAudioOnPc,
  } = usePhoneCalls(activePeerId);

  useEffect(() => {
    if (!activePeerId) return;
    if (subTab === "contacts" && contacts.length === 0) {
      void fetchContacts();
    } else if (subTab === "history" && callLogs.length === 0) {
      void fetchCallLogs();
    }
  }, [activePeerId, subTab, contacts.length, callLogs.length, fetchContacts, fetchCallLogs]);

  const matchingContact = useMemo(() => {
    const clean = dialInput.replace(/\D/g, "");
    if (clean.length < 3) return null;
    return (
      contacts.find((c) => {
        const num = extractPrimaryNumber(c).replace(/\D/g, "");
        return num.includes(clean);
      }) ?? null
    );
  }, [contacts, dialInput]);

  const filteredContacts = useMemo(() => {
    const q = contactSearch.trim().toLowerCase();
    if (!q) return contacts;
    return contacts.filter((c) => {
      const num = extractPrimaryNumber(c).toLowerCase();
      return c.name.toLowerCase().includes(q) || num.includes(q);
    });
  }, [contacts, contactSearch]);

  const handleDialSubmit = async (targetNumber?: string) => {
    const num = (targetNumber ?? dialInput).trim();
    if (!num || !activePeerId || dialing) return;
    setDialing(true);
    try {
      await dial(num);
    } finally {
      setDialing(false);
    }
  };

  if (!activePeerId) {
    return (
      <div className="flex flex-col items-center justify-center gap-2 py-8 text-center">
        <div className="w-10 h-10 rounded-lg bg-white/[0.06] border border-white/10 flex items-center justify-center">
          <Phone className="w-5 h-5 text-zinc-400" strokeWidth={1.75} />
        </div>
        <p className="text-[12px] font-medium text-zinc-200">No phone connected</p>
        <p className="text-[11px] text-zinc-400 max-w-[260px]">
          Connect your Android phone in the Link tab to dial numbers, view contacts, and take calls on this PC.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2.5 text-zinc-100 h-full">
      {/* Live call banner when ringing or active */}
      {activeCall && activeCall.state !== "ended" && (
        <div
          className="rounded-lg border px-3 py-2 flex items-center justify-between gap-2 bg-[#111217]"
          style={{ borderColor: `color-mix(in srgb, ${accentColor} 45%, transparent)` }}
        >
          <div className="min-w-0">
            <div className="text-[12px] font-semibold text-white truncate">
              {activeCall.name || activeCall.number || "Active Call"}
            </div>
            <div className="text-[10px] text-zinc-400 tabular-nums">
              {activeCall.state === "ringing" ? "Incoming call..." : "Call in progress"}
            </div>
          </div>
          <div className="flex items-center gap-1.5 flex-shrink-0">
            <button
              type="button"
              onClick={() => void toggleCallAudioOnPc()}
              title={callAudioOnPc ? "Switch audio back to phone" : "Use PC mic & speaker for this call"}
              className={`h-8 px-2 rounded-md border text-[10px] font-medium flex items-center gap-1 transition-colors ${
                callAudioOnPc
                  ? "border-cyan-400/50 bg-cyan-400/20 text-cyan-300"
                  : "border-white/10 bg-white/5 text-zinc-300 hover:bg-white/10"
              }`}
            >
              <Headphones className="w-3.5 h-3.5" strokeWidth={1.75} />
              {callAudioOnPc ? "PC Audio On" : "PC Audio"}
            </button>
            {activeCall.state === "ringing" ? (
              <>
                <button
                  type="button"
                  onClick={() => void answerCall(activeCall.id)}
                  className="h-8 px-2.5 rounded-md bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 text-[11px] font-medium hover:bg-emerald-500/30"
                >
                  Answer
                </button>
                <button
                  type="button"
                  onClick={() => void rejectCall(activeCall.id)}
                  className="h-8 px-2.5 rounded-md bg-rose-500/20 border border-rose-400/40 text-rose-300 text-[11px] font-medium hover:bg-rose-500/30"
                >
                  Decline
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => void endCall(activeCall.id)}
                className="h-8 px-2.5 rounded-md bg-rose-500/25 border border-rose-400/40 text-rose-200 text-[11px] font-medium flex items-center gap-1 hover:bg-rose-500/35"
              >
                <PhoneOff className="w-3.5 h-3.5" strokeWidth={1.75} />
                End
              </button>
            )}
          </div>
        </div>
      )}

      {/* Top Navigation & PC Audio Toggle */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1 bg-[#111216] border border-white/10 rounded-lg p-0.5">
          {(
            [
              { id: "dialer", label: "Dialer", icon: PhoneCall },
              { id: "contacts", label: "Contacts", icon: Users },
              { id: "history", label: "Recent", icon: History },
            ] as const
          ).map(({ id, label, icon: Icon }) => {
            const selected = subTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setSubTab(id)}
                className={`h-7 px-2.5 rounded-md text-[11px] font-medium flex items-center gap-1.5 transition-colors ${
                  selected
                    ? "bg-white/15 text-white"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                <Icon className="w-3 h-3" strokeWidth={1.75} />
                {label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => void toggleCallAudioOnPc()}
          className={`h-7 px-2 rounded-md border text-[10px] font-medium flex items-center gap-1 transition-colors ${
            callAudioOnPc
              ? "border-cyan-400/45 bg-cyan-400/15 text-cyan-300"
              : "border-white/10 bg-[#111216] text-zinc-400 hover:text-zinc-200"
          }`}
          title="Route phone call audio to this PC"
        >
          <Headphones className="w-3 h-3" strokeWidth={1.75} />
          <span>{callAudioOnPc ? "PC Audio: On" : "PC Audio: Off"}</span>
        </button>
      </div>

      {error && (
        <div className="rounded-md border border-rose-400/30 bg-rose-500/10 px-2.5 py-1.5 flex items-center justify-between text-[11px] text-rose-200">
          <span className="truncate">{error}</span>
          <button
            type="button"
            onClick={() => {
              if (subTab === "contacts") void fetchContacts();
              else if (subTab === "history") void fetchCallLogs();
            }}
            className="text-[10px] underline ml-2 flex-shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {/* Sub-tab Content */}
      {subTab === "dialer" && (
        <div className="flex flex-col gap-2">
          {/* Number Display */}
          <div className="rounded-lg border border-white/10 bg-[#111216] px-3 py-2 flex items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <input
                type="tel"
                value={dialInput}
                onChange={(e) => setDialInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void handleDialSubmit();
                }}
                placeholder="Enter phone number"
                className="w-full bg-transparent text-[17px] font-semibold tracking-wide text-white placeholder:text-zinc-600 focus:outline-none tabular-nums"
              />
              {matchingContact && (
                <div className="text-[10px] text-cyan-300 truncate">{matchingContact.name}</div>
              )}
            </div>
            {dialInput && (
              <button
                type="button"
                onClick={() => setDialInput((prev) => prev.slice(0, -1))}
                aria-label="Backspace"
                className="w-8 h-8 rounded-md bg-white/[0.06] hover:bg-white/15 flex items-center justify-center text-zinc-300"
              >
                <Delete className="w-4 h-4" strokeWidth={1.75} />
              </button>
            )}
          </div>

          {/* 3x4 Real Numbered Keypad */}
          <div className="grid grid-cols-3 gap-1.5">
            {DIALPAD_KEYS.map(({ digit, sub }) => (
              <motion.button
                key={digit}
                type="button"
                whileTap={{ scale: 0.94 }}
                onClick={() => setDialInput((prev) => prev + digit)}
                className="h-11 rounded-md border border-white/10 bg-[#141418] hover:bg-white/[0.1] flex flex-col items-center justify-center transition-colors select-none"
              >
                <span className="text-[15px] font-semibold text-white tabular-nums leading-none">
                  {digit}
                </span>
                {sub && (
                  <span className="text-[8px] tracking-widest text-zinc-500 mt-0.5 leading-none">
                    {sub}
                  </span>
                )}
              </motion.button>
            ))}
          </div>

          {/* Call Action */}
          <button
            type="button"
            disabled={!dialInput.trim() || dialing}
            onClick={() => void handleDialSubmit()}
            className="h-10 w-full rounded-md bg-emerald-500/20 hover:bg-emerald-500/30 disabled:opacity-40 border border-emerald-400/40 text-emerald-200 font-medium text-[12px] flex items-center justify-center gap-2 transition-colors"
          >
            {dialing ? (
              <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.75} />
            ) : (
              <Phone className="w-4 h-4" strokeWidth={1.75} />
            )}
            <span>{dialing ? "Calling..." : "Call from Phone"}</span>
          </button>
        </div>
      )}

      {subTab === "contacts" && (
        <div className="flex flex-col gap-2 min-h-0 flex-1">
          <div className="flex items-center gap-1.5">
            <div className="flex-1 flex items-center gap-1.5 rounded-md border border-white/10 bg-[#111216] px-2.5 h-8">
              <Search className="w-3.5 h-3.5 text-zinc-500" strokeWidth={1.75} />
              <input
                type="text"
                value={contactSearch}
                onChange={(e) => setContactSearch(e.target.value)}
                placeholder="Search contacts..."
                className="w-full bg-transparent text-[11px] text-white placeholder:text-zinc-500 focus:outline-none"
              />
            </div>
            <button
              type="button"
              onClick={() => void fetchContacts(contactSearch)}
              disabled={loadingContacts}
              className="h-8 px-2.5 rounded-md border border-white/10 bg-[#111216] hover:bg-white/10 text-zinc-300 flex items-center justify-center"
              title="Refresh contacts"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingContacts ? "animate-spin" : ""}`} strokeWidth={1.75} />
            </button>
          </div>

          <div className="flex flex-col gap-1 max-h-[220px] overflow-y-auto pr-0.5">
            {loadingContacts && contacts.length === 0 ? (
              [0, 1, 2].map((i) => (
                <div key={i} className="h-11 rounded-md bg-white/[0.05] animate-pulse border border-white/5" />
              ))
            ) : filteredContacts.length === 0 ? (
              <div className="py-8 text-center text-[11px] text-zinc-500">
                No contacts found. Tap Refresh to sync from phone.
              </div>
            ) : (
              filteredContacts.slice(0, 60).map((contact) => {
                const number = extractPrimaryNumber(contact);
                return (
                  <div
                    key={contact.id}
                    className="rounded-md border border-white/10 bg-[#111216] px-2.5 py-1.5 flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="w-7 h-7 rounded-md bg-white/[0.06] border border-white/10 flex items-center justify-center flex-shrink-0">
                        <User className="w-3.5 h-3.5 text-zinc-400" strokeWidth={1.75} />
                      </div>
                      <div className="min-w-0">
                        <div className="text-[11px] font-medium text-white truncate">{contact.name}</div>
                        <div className="text-[10px] text-zinc-400 tabular-nums truncate">
                          {number || "No number"}
                        </div>
                      </div>
                    </div>
                    {number && (
                      <button
                        type="button"
                        onClick={() => void handleDialSubmit(number)}
                        className="h-7 px-2.5 rounded-md bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/30 text-emerald-300 text-[10px] font-medium flex items-center gap-1 flex-shrink-0"
                      >
                        <Phone className="w-3 h-3" strokeWidth={1.75} />
                        Call
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {subTab === "history" && (
        <div className="flex flex-col gap-2 min-h-0 flex-1">
          <div className="flex items-center justify-between">
            <span className="text-[10px] uppercase tracking-wider text-zinc-500 font-medium">
              Call History
            </span>
            <button
              type="button"
              onClick={() => void fetchCallLogs()}
              disabled={loadingLogs}
              className="h-7 px-2 rounded-md border border-white/10 bg-[#111216] hover:bg-white/10 text-[10px] text-zinc-300 flex items-center gap-1"
            >
              <RefreshCw className={`w-3 h-3 ${loadingLogs ? "animate-spin" : ""}`} strokeWidth={1.75} />
              Refresh
            </button>
          </div>

          <div className="flex flex-col gap-1 max-h-[220px] overflow-y-auto pr-0.5">
            {loadingLogs && callLogs.length === 0 ? (
              [0, 1, 2].map((i) => (
                <div key={i} className="h-11 rounded-md bg-white/[0.05] animate-pulse border border-white/5" />
              ))
            ) : callLogs.length === 0 ? (
              <div className="py-8 text-center text-[11px] text-zinc-500">
                No recent calls recorded.
              </div>
            ) : (
              callLogs.slice(0, 60).map((entry) => {
                const dir = entry.direction.toLowerCase();
                const isMissed = dir.includes("missed") || dir.includes("rejected");
                const isIncoming = dir.includes("incoming");
                return (
                  <div
                    key={entry.id}
                    className="rounded-md border border-white/10 bg-[#111216] px-2.5 py-1.5 flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <div
                        className={`w-7 h-7 rounded-md border flex items-center justify-center flex-shrink-0 ${
                          isMissed
                            ? "border-rose-400/30 bg-rose-500/10 text-rose-300"
                            : "border-white/10 bg-white/[0.06] text-zinc-300"
                        }`}
                      >
                        {isMissed ? (
                          <PhoneMissed className="w-3.5 h-3.5" strokeWidth={1.75} />
                        ) : isIncoming ? (
                          <ArrowDownLeft className="w-3.5 h-3.5 text-emerald-300" strokeWidth={1.75} />
                        ) : (
                          <ArrowUpRight className="w-3.5 h-3.5 text-cyan-300" strokeWidth={1.75} />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="text-[11px] font-medium text-white truncate">
                          {entry.name || entry.number}
                        </div>
                        <div className="text-[10px] text-zinc-400 tabular-nums truncate">
                          {formatCallTime(entry.date)}
                          {entry.duration > 0 ? ` · ${formatDuration(entry.duration)}` : ""}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleDialSubmit(entry.number)}
                      className="h-7 px-2.5 rounded-md bg-white/[0.06] hover:bg-emerald-500/20 border border-white/10 hover:border-emerald-400/30 text-zinc-200 hover:text-emerald-200 text-[10px] font-medium flex items-center gap-1 flex-shrink-0 transition-colors"
                    >
                      <Phone className="w-3 h-3" strokeWidth={1.75} />
                      Call
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
