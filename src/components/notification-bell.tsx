"use client";

import { useState, useRef } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { Bell, Check, X, AlertTriangle, ArrowRight } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { useNotifications } from "@/lib/notification-context";

export default function NotificationBell() {
  const { user } = useAuth();
  const { notifications, unreadCount, markAllRead, clearAll, resolveNotification } = useNotifications();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"all" | "unread" | "important">("all");
  const btnRef = useRef<HTMLButtonElement>(null);
  const [pos, setPos] = useState({ top: 0, right: 0 });

  if (!user) return null;

  const role = user.role === "superadmin" || user.role === "client" ? "admin" : user.role;
  const podId = user.podId;
  const count = unreadCount(role, podId);

  const myEmail = (user.email || "").toLowerCase();
  const myNotifs = notifications.filter((n) => {
    if (n.forUserEmail && n.forUserEmail.toLowerCase() === myEmail) return true;
    if (role === "admin") return n.forRole === "admin" || n.forRole === "superadmin";
    if (role === "pod") {
      if (n.forRole !== "pod") return false;
      if (n.forPodId && n.forPodId !== podId) return false;
      return true;
    }
    return false;
  });

  const importantNotifs = myNotifs.filter((n) => n.important && !n.resolved);
  const importantCount = importantNotifs.length;

  const displayed = tab === "unread" ? myNotifs.filter((n) => !n.read) : tab === "important" ? importantNotifs : myNotifs;

  function toggle() {
    if (!open && btnRef.current) {
      const rect = btnRef.current.getBoundingClientRect();
      setPos({ top: rect.bottom + 8, right: window.innerWidth - rect.right });
      if (importantCount > 0) setTab("important");
    }
    setOpen(!open);
  }

  function formatTime(date: Date) {
    return date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true }).toLowerCase();
  }
  function formatDate(date: Date) {
    return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  }
  function getDayLabel(date: Date) {
    const days = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
    return days[date.getDay()];
  }

  function onSolve(id: string, actionUrl?: string) {
    resolveNotification(id);
    setOpen(false);
    if (actionUrl) {
      if (/^https?:\/\//i.test(actionUrl)) window.open(actionUrl, "_blank", "noopener,noreferrer");
      else router.push(actionUrl);
    }
  }

  return (
    <>
      <button
        ref={btnRef}
        onClick={toggle}
        className="relative p-2 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-all"
      >
        <Bell size={20} />
        {importantCount > 0 ? (
          <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] flex items-center justify-center px-1 bg-rose-600 text-white text-[10px] font-bold rounded-full ring-2 ring-white">
            {importantCount}
          </span>
        ) : count > 0 ? (
          <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] flex items-center justify-center px-1 bg-[#8B2E3A] text-white text-[10px] font-bold rounded-full">
            {count}
          </span>
        ) : null}
      </button>

      {open && createPortal(
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div
            className="fixed z-50 w-[440px] max-h-[80vh] bg-white rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden"
            style={{ top: pos.top, right: pos.right }}
          >
            <div className="px-6 pt-5 pb-0">
              <div className="flex items-center justify-between mb-5">
                <h3 className="text-xl font-bold text-slate-900">Notifications</h3>
                <button onClick={() => setOpen(false)} className="p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors">
                  <X size={20} />
                </button>
              </div>

              <div className="flex items-center gap-6 border-b border-slate-200">
                {importantCount > 0 && (
                  <button
                    onClick={() => setTab("important")}
                    className={`pb-3 text-sm font-semibold transition-colors relative inline-flex items-center gap-1.5 ${tab === "important" ? "text-rose-700" : "text-rose-500/80 hover:text-rose-600"}`}
                  >
                    <AlertTriangle size={14} /> Important for you
                    <span className="min-w-[18px] h-[18px] inline-flex items-center justify-center px-1 bg-rose-600 text-white text-[10px] font-bold rounded-full">{importantCount}</span>
                    {tab === "important" && <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-rose-600 rounded-full" />}
                  </button>
                )}
                <button
                  onClick={() => setTab("all")}
                  className={`pb-3 text-sm font-medium transition-colors relative ${tab === "all" ? "text-slate-900" : "text-slate-400 hover:text-slate-600"}`}
                >
                  View all
                  {tab === "all" && <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-slate-900 rounded-full" />}
                </button>
                <button
                  onClick={() => setTab("unread")}
                  className={`pb-3 text-sm font-medium transition-colors relative ${tab === "unread" ? "text-slate-900" : "text-slate-400 hover:text-slate-600"}`}
                >
                  Unread ({count})
                  {tab === "unread" && <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-slate-900 rounded-full" />}
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto">
              {displayed.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-16 text-slate-400">
                  <Bell size={32} className="mb-2 text-slate-200" />
                  <p className="text-sm font-medium">{tab === "unread" ? "All caught up!" : tab === "important" ? "Nothing needs your attention" : "No notifications yet"}</p>
                </div>
              ) : (
                displayed.map((n) => {
                  const isImportant = !!n.important && !n.resolved;
                  return (
                    <div
                      key={n.id}
                      className={`px-6 py-4 border-b border-slate-100 last:border-0 flex items-start gap-3.5 transition-colors ${isImportant ? "bg-rose-50/60 hover:bg-rose-50" : "hover:bg-slate-50/50"}`}
                    >
                      <div className="relative shrink-0">
                        <div className={`w-11 h-11 rounded-full flex items-center justify-center ${isImportant ? "bg-rose-100 text-rose-600" : n.read ? "bg-slate-100 text-slate-400" : "bg-[#FAEFF1] text-[#8B2E3A]"}`}>
                          {isImportant ? <AlertTriangle size={17} /> : <Bell size={16} />}
                        </div>
                      </div>
                      <div className="flex-1 min-w-0">
                        {isImportant && <p className="text-[10px] font-bold uppercase tracking-wider text-rose-600 mb-0.5">Important for you</p>}
                        <p className={`text-[13px] leading-relaxed ${isImportant ? "text-slate-800 font-medium" : n.read ? "text-slate-500" : "text-slate-800 font-medium"}`}>
                          {n.message}
                        </p>
                        <div className="flex items-center gap-3 mt-1.5">
                          <span className="text-xs text-slate-400">{getDayLabel(n.timestamp)} {formatTime(n.timestamp)}</span>
                          <span className="text-xs text-slate-400">{formatDate(n.timestamp)}</span>
                        </div>
                        {isImportant && (
                          <button
                            onClick={() => onSolve(n.id, n.actionUrl)}
                            className="mt-2.5 inline-flex items-center gap-1.5 px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white text-[12px] font-semibold rounded-lg transition-colors"
                          >
                            {n.actionLabel || "Solve the Problem"} <ArrowRight size={13} />
                          </button>
                        )}
                      </div>
                      {!n.read && !isImportant && <span className="w-2.5 h-2.5 rounded-full bg-[#8B2E3A] shrink-0 mt-1" />}
                    </div>
                  );
                })
              )}
            </div>

            {myNotifs.length > 0 && (
              <div className="px-6 py-3.5 border-t border-slate-200 flex items-center justify-between bg-slate-50/50">
                <button
                  onClick={() => markAllRead(role, podId)}
                  className="flex items-center gap-2 text-sm text-slate-500 hover:text-slate-700 transition-colors"
                >
                  <Check size={16} />
                  Mark all as read
                </button>
                <button
                  onClick={() => { clearAll(role, podId); }}
                  className="px-4 py-1.5 bg-slate-900 hover:bg-slate-800 text-white text-sm font-medium rounded-lg transition-colors"
                  title={importantCount > 0 ? "Important items stay until you solve them" : undefined}
                >
                  Clear all
                </button>
              </div>
            )}
          </div>
        </>,
        document.body
      )}
    </>
  );
}
