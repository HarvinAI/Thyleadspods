"use client";

import { createContext, useContext, useState, useCallback, useEffect, useRef, useMemo } from "react";
import { useAuth } from "./auth-context";

export interface Notification {
  id: string;
  message: string;
  timestamp: Date;
  read: boolean;
  forRole: "admin" | "pod" | "superadmin";
  forPodId?: string;
  forUserEmail?: string;
  important?: boolean;
  kind?: string;
  actionLabel?: string;
  actionUrl?: string;
  meta?: Record<string, unknown>;
  resolved?: boolean;
}

interface NotificationContextType {
  notifications: Notification[];
  unreadCount: (role: "admin" | "pod", podId?: string) => number;
  addNotification: (message: string, forRole: "admin" | "pod" | "superadmin", forPodId?: string, forUserEmail?: string) => void;
  markAllRead: (role: "admin" | "pod", podId?: string) => void;
  clearAll: (role: "admin" | "pod", podId?: string) => void;
  resolveNotification: (id: string) => void;
  flashes: Notification[];
  dismissFlash: (id: string) => void;
}

const NotificationContext = createContext<NotificationContextType | null>(null);

const POLL_MS = 30_000;

export function NotificationProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [flashes, setFlashes] = useState<Notification[]>([]);
  const prevCountRef = useRef(0);
  const seenIdsRef = useRef<Set<string>>(new Set());

  const dismissFlash = useCallback((id: string) => {
    setFlashes((prev) => prev.filter((f) => f.id !== id));
  }, []);

  const email = (user?.email || "").toLowerCase();
  const role = user?.role || "";
  const podId = user?.podId || "";

  const notifyDesktop = useCallback((message?: string) => {
    try {
      if (typeof window !== "undefined" && "Notification" in window && window.Notification.permission === "granted" && document.hidden) {
        new window.Notification("Thyleads — Notification", {
          body: message || "You have a new notification",
          icon: "/logo.png",
          tag: "thyleads-notification",
        });
      }
    } catch {}
  }, []);

  useEffect(() => {
    if (typeof window !== "undefined" && "Notification" in window && window.Notification.permission === "default") {
      window.Notification.requestPermission();
    }
  }, []);

  const fetchNotifications = useCallback(async () => {
    if (!email) return;
    try {
      const qs = new URLSearchParams({ role, podId, email });
      const res = await fetch(`/api/notifications?${qs.toString()}`, { cache: "no-store" });
      const data = await res.json();
      const incoming: Notification[] = (data.notifications || []).map((n: Notification & { timestamp: string }) => ({
        ...n,
        timestamp: new Date(n.timestamp),
      }));
      const prevIds = new Set<string>(notifications.map((n) => n.id));
      const newOnes = incoming.filter((n) => !prevIds.has(n.id));
      if (prevCountRef.current > 0 && newOnes.some((n) => !n.read)) {
        notifyDesktop(newOnes[0]?.message);
        const freshUnread = newOnes.filter((n) => !n.read && !seenIdsRef.current.has(n.id));
        for (const n of freshUnread) seenIdsRef.current.add(n.id);
        if (freshUnread.length > 0) {
          setFlashes((prev) => [...freshUnread, ...prev].slice(0, 5));
        }
      } else if (prevCountRef.current === 0) {
        for (const n of incoming) seenIdsRef.current.add(n.id);
      }
      prevCountRef.current = incoming.length;
      setNotifications(incoming);
    } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [email, role, podId, notifyDesktop]);

  useEffect(() => {
    if (!email) {
      setNotifications([]);
      prevCountRef.current = 0;
      return;
    }
    void fetchNotifications();
    const iv = setInterval(() => { if (!document.hidden) void fetchNotifications(); }, POLL_MS);
    const onFocus = () => void fetchNotifications();
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      clearInterval(iv);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [email, fetchNotifications]);

  const addNotification = useCallback((message: string, forRole: "admin" | "pod" | "superadmin", forPodId?: string, forUserEmail?: string) => {
    const optimistic: Notification = {
      id: `tmp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      message,
      timestamp: new Date(),
      read: false,
      forRole,
      forPodId,
      forUserEmail,
    };
    setNotifications((prev) => [optimistic, ...prev]);
    void fetch("/api/notifications", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ forRole, forPodId: forPodId || "", forUserEmail: forUserEmail || "", message }),
    }).then(() => fetchNotifications());
  }, [fetchNotifications]);

  const unreadCount = useCallback((filterRole: "admin" | "pod", filterPodId?: string) => {
    return notifications.filter((n) => {
      if (n.read) return false;
      if (filterRole === "admin") {
        return n.forRole === "admin" || n.forRole === "superadmin";
      }
      if (filterRole === "pod") {
        if (n.forRole !== "pod") return false;
        if (n.forPodId && n.forPodId !== filterPodId) return false;
        return true;
      }
      return false;
    }).length;
  }, [notifications]);

  const markAllRead = useCallback((filterRole: "admin" | "pod", filterPodId?: string) => {
    if (!email) return;
    setNotifications((prev) => prev.map((n) => {
      if (filterRole === "admin" && (n.forRole === "admin" || n.forRole === "superadmin")) return { ...n, read: true };
      if (filterRole === "pod" && n.forRole === "pod" && (!n.forPodId || n.forPodId === filterPodId)) return { ...n, read: true };
      return n;
    }));
    void fetch("/api/notifications", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, role, podId: filterPodId || podId, all: true }),
    });
  }, [email, role, podId]);

  const clearAll = useCallback((filterRole: "admin" | "pod", filterPodId?: string) => {
    if (!email) return;
    setNotifications((prev) => prev.filter((n) => {
      const mine = (filterRole === "admin" && (n.forRole === "admin" || n.forRole === "superadmin"))
        || (filterRole === "pod" && n.forRole === "pod" && (!n.forPodId || n.forPodId === filterPodId));
      if (!mine) return true;
      // Unresolved important notifications must persist until "Solve the Problem".
      if (n.important && !n.resolved) return true;
      return false;
    }));
    const qs = new URLSearchParams({ role, podId: filterPodId || podId, email });
    void fetch(`/api/notifications?${qs.toString()}`, { method: "DELETE" }).then(() => fetchNotifications());
  }, [email, role, podId, fetchNotifications]);

  const resolveNotification = useCallback((id: string) => {
    if (!email) return;
    setNotifications((prev) => prev.map((n) => n.id === id ? { ...n, resolved: true, read: true } : n));
    void fetch("/api/notifications", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, resolveIds: [id] }),
    }).then(() => fetchNotifications());
  }, [email, fetchNotifications]);

  const value = useMemo(() => ({ notifications, unreadCount, addNotification, markAllRead, clearAll, resolveNotification, flashes, dismissFlash }), [notifications, unreadCount, addNotification, markAllRead, clearAll, resolveNotification, flashes, dismissFlash]);

  return (
    <NotificationContext.Provider value={value}>
      {children}
    </NotificationContext.Provider>
  );
}

export function useNotifications() {
  const ctx = useContext(NotificationContext);
  if (!ctx) throw new Error("useNotifications must be used within NotificationProvider");
  return ctx;
}
