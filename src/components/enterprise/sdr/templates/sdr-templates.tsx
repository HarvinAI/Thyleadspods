"use client";

import SelectBox from "@/components/enterprise/select-box";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  Archive, ArchiveRestore, CalendarDays, Check, ChevronDown, Copy, FileText, Filter, LayoutGrid, LayoutList, List, Mail, MoreHorizontal,
  Pencil, Phone, Plus, Rocket, Search, Share2, Star, User, UserSquare, Users, X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { Avatar, Badge, DemoNote, cx, type Tone } from "@/components/enterprise/head/kit";
import { DEMO_HEAD_TEMPLATES } from "@/lib/enterprise/head-demo-campaigns";
import { isDemoCompanyUser } from "@/lib/enterprise/demo-company";
import { LinkedInGlyph, Modal, Toast, fmtDate, useOutside } from "@/components/enterprise/sdr/campaigns/campaign-ui";
import TemplateEditor, { CATEGORIES, type TemplateChannel, type TemplateDraft } from "./template-editor";

type Row = {
  id: string; projectId: string; name: string; subject: string; text: string; preview: string; channel: TemplateChannel;
  category: string; persona: string; segment: string; rawPersona: string; rawSegment: string; client: string; author: string;
  used: number; status: "Active" | "Draft" | "Archived"; updatedAt: string; favorite: boolean; mine: boolean; highPerforming: boolean; demo?: boolean;
};
type GroupBy = "Persona" | "Segment" | "Client";
type Tool = "" | "mine" | "shared" | "favorites" | "archived";
type Project = { id: string; name: string };
type MenuAction = "edit" | "duplicate" | "archive" | "unarchive" | "use" | "copy";

const CATEGORY_TONE: Record<string, Tone> = {
  "Introduction": "pink", "Follow up": "purple", "Re-engagement": "sky", "Meeting request": "blue", "Nurture": "amber", "Breakup": "red",
};
const PERSONA_TONES: Tone[] = ["blue", "purple", "teal", "pink", "amber", "sky", "green", "orange"];
function personaTone(p: string): Tone {
  let h = 0;
  for (const ch of p) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PERSONA_TONES[h % PERSONA_TONES.length];
}

const DEMO_FAV_KEY = "sdr_template_demo_favorites";
const SORTS = ["Newest first", "Oldest first", "Most used", "Name A–Z"];

function demoRows(): Row[] {
  return DEMO_HEAD_TEMPLATES.map((t) => ({
    id: `demo-${t.id}`, projectId: "", name: t.name, subject: t.subject, text: t.body, preview: t.preview.replace(/\n/g, " "), channel: t.channel,
    category: t.category, persona: t.persona, segment: t.segment, rawPersona: t.persona, rawSegment: t.segment, client: t.client, author: t.author,
    used: t.used, status: t.status, updatedAt: t.updatedAt, favorite: !!t.starred, mine: !!t.mine, highPerforming: !!t.highPerforming, demo: true,
  }));
}

function ChannelIcon({ channel, size = 18 }: { channel: TemplateChannel; size?: number }) {
  if (channel === "linkedin") return <LinkedInGlyph size={size + 4} rounded="rounded" />;
  if (channel === "call") return <Phone size={size} className="text-slate-600" />;
  return <Mail size={size} className="text-slate-600" />;
}

function SideCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="bg-white rounded-2xl border border-slate-200/80 p-3">
      <p className="px-2 pt-1 pb-2 text-[11px] font-bold tracking-wider text-slate-500">{title}</p>
      <div className="space-y-0.5">{children}</div>
    </section>
  );
}

function SideItem({ icon: Icon, label, count, active, onClick }: { icon: LucideIcon; label: string; count?: number; active?: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick}
      className={cx("w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13.5px] text-left",
        active ? "bg-[var(--select-soft)] text-[var(--select)] font-semibold" : "text-slate-700 hover:bg-slate-50")}>
      <Icon size={16} className={active ? "text-[var(--select)]" : "text-slate-500"} />
      <span className="flex-1 truncate">{label}</span>
      {count !== undefined && <span className={cx("text-[12px] tabular-nums", active ? "text-[var(--select)]" : "text-slate-500")}>{count}</span>}
    </button>
  );
}

function Dropdown({ icon: Icon, value, options, onChange, className }: { icon?: LucideIcon; value: string; options: string[]; onChange: (v: string) => void; className?: string }) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const ref = useOutside<HTMLDivElement>(open, close);
  return (
    <div ref={ref} className={cx("relative min-w-0", className)}>
      <button type="button" onClick={() => setOpen((o) => !o)}
        className="w-full h-10 px-3.5 rounded-xl border border-slate-200 bg-white flex items-center justify-between gap-2 text-[13px] text-slate-700 hover:border-slate-300">
        <span className="inline-flex items-center gap-2 min-w-0">{Icon && <Icon size={14} className="text-slate-500 shrink-0" />}<span className="truncate">{value}</span></span>
        <ChevronDown size={14} className="text-slate-400 shrink-0" />
      </button>
      {open && (
        <div className="absolute z-40 mt-1 right-0 min-w-full w-max max-w-[280px] bg-white border border-slate-200 rounded-xl shadow-lg py-1 max-h-72 overflow-auto">
          {options.map((o) => (
            <button key={o} type="button" onClick={() => { onChange(o); close(); }}
              className={cx("w-full flex items-center justify-between gap-3 px-3.5 py-2 text-left text-[13px] hover:bg-slate-50", value === o || value.endsWith(`: ${o}`) ? "font-semibold text-slate-900" : "text-slate-700")}>
              <span className="truncate">{o}</span>{(value === o || value.endsWith(`: ${o}`)) && <Check size={14} className="text-[#8B2E3A] shrink-0" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function RowMenu({ t, onAction }: { t: Row; onAction: (t: Row, a: MenuAction) => void }) {
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const close = useCallback(() => setPos(null), []);
  const ref = useOutside<HTMLDivElement>(!!pos, close);
  useEffect(() => {
    if (!pos) return;
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => { window.removeEventListener("scroll", close, true); window.removeEventListener("resize", close); };
  }, [pos, close]);
  const items: Array<{ key: MenuAction; label: string; icon: LucideIcon; danger?: boolean }> = [
    { key: "edit", label: t.demo ? "Edit as my template" : "Edit", icon: Pencil },
    { key: "duplicate", label: "Duplicate", icon: Copy },
    t.status === "Archived" ? { key: "unarchive", label: "Restore", icon: ArchiveRestore } : { key: "archive", label: "Archive", icon: Archive, danger: true },
    t.channel === "call" ? { key: "copy", label: "Copy script", icon: FileText } : { key: "use", label: "Use in campaign", icon: Rocket },
  ];
  return (
    <div ref={ref} className="inline-block" onClick={(e) => e.stopPropagation()}>
      <button type="button" aria-label="Template actions"
        onClick={(e) => {
          if (pos) { close(); return; }
          const r = e.currentTarget.getBoundingClientRect();
          const below = window.innerHeight - r.bottom > 200;
          setPos({ top: below ? r.bottom + 4 : r.top - 4 - 176, left: Math.max(8, r.right - 200) });
        }}
        className="w-8 h-8 rounded-lg grid place-items-center text-slate-500 hover:bg-slate-100 hover:text-slate-800"><MoreHorizontal size={18} /></button>
      {pos && (
        <div className="fixed z-[60] w-[200px] bg-white border border-slate-200 rounded-xl shadow-lg py-1.5" style={{ top: pos.top, left: pos.left }}>
          {items.map((it) => (
            <button key={it.key} type="button" onClick={() => { close(); onAction(t, it.key); }}
              className={cx("w-full flex items-center gap-2.5 px-3.5 py-2 text-left text-[13px] hover:bg-slate-50", it.danger ? "text-rose-600" : "text-slate-700")}>
              <it.icon size={15} className={it.danger ? "text-rose-500" : "text-slate-400"} />{it.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function TemplateCard({ t, onStar, onOpen, onAction }: { t: Row; onStar: () => void; onOpen: () => void; onAction: (t: Row, a: MenuAction) => void }) {
  return (
    <article role="button" tabIndex={0} onClick={onOpen} onKeyDown={(e) => { if (e.key === "Enter") onOpen(); }}
      className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] flex flex-col min-w-0 cursor-pointer hover:border-slate-300 transition-colors">
      <div className="flex items-center gap-2 min-w-0">
        <span className="w-9 h-9 rounded-lg border border-slate-200 grid place-items-center shrink-0"><ChannelIcon channel={t.channel} size={16} /></span>
        {t.highPerforming && <Badge tone="green">High performing</Badge>}
        {t.status !== "Active" && <Badge tone={t.status === "Draft" ? "slate" : "amber"}>{t.status}</Badge>}
        <div className="flex-1" />
        <button type="button" onClick={(e) => { e.stopPropagation(); onStar(); }} aria-label={t.favorite ? "Remove from favorites" : "Add to favorites"} className="p-1 rounded-md hover:bg-slate-50">
          <Star size={18} className={t.favorite ? "text-amber-400 fill-amber-400" : "text-slate-400"} />
        </button>
        <RowMenu t={t} onAction={onAction} />
      </div>
      <h4 className="text-[14.5px] font-bold text-slate-900 mt-3 line-clamp-1">{t.name}</h4>
      <p className="text-[12.5px] text-slate-500 mt-1 line-clamp-2 min-h-[36px]">{t.preview || t.subject}</p>
      <div className="flex flex-wrap gap-1.5 mt-3">
        <Badge tone={CATEGORY_TONE[t.category] || "pink"}>{t.category}</Badge>
        {t.persona && <Badge tone={personaTone(t.persona)}>{t.persona}</Badge>}
        {t.segment && t.segment !== "Unassigned" && <Badge tone={personaTone(t.segment)}>{t.segment}</Badge>}
      </div>
      <div className="flex items-center justify-between gap-3 mt-4 text-[12.5px] text-slate-600">
        <span className="inline-flex items-center gap-2 min-w-0"><Avatar name={t.author} size={24} /><span className="truncate">{t.author}</span></span>
        <span className="inline-flex items-center gap-1.5 text-slate-500 shrink-0"><CalendarDays size={13} />{fmtDate(t.updatedAt)}</span>
      </div>
    </article>
  );
}

function Preview({ t, onClose, onAction }: { t: Row; onClose: () => void; onAction: (t: Row, a: MenuAction) => void }) {
  return (
    <Modal title={t.name} subtitle={`${t.category} · ${t.persona} · by ${t.author} · updated ${fmtDate(t.updatedAt)}`} onClose={onClose} width="max-w-2xl">
      {t.subject && <p className="text-[13.5px] mb-3"><span className="text-slate-500">Subject: </span><span className="font-semibold text-slate-800">{t.subject}</span></p>}
      <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 text-[13.5px] text-slate-700 whitespace-pre-line leading-relaxed max-h-[46vh] overflow-y-auto">
        {t.text || t.preview}
      </div>
      <div className="flex items-center justify-end gap-2 mt-5 flex-wrap">
        <button type="button" onClick={() => { onClose(); onAction(t, "duplicate"); }} className="inline-flex items-center gap-2 h-10 px-4 rounded-xl border border-slate-200 text-[13.5px] font-semibold text-slate-700 hover:bg-slate-50"><Copy size={15} />Duplicate</button>
        <button type="button" onClick={() => { onClose(); onAction(t, "edit"); }} className="inline-flex items-center gap-2 h-10 px-4 rounded-xl border border-slate-200 text-[13.5px] font-semibold text-slate-700 hover:bg-slate-50"><Pencil size={15} />Edit</button>
        {t.channel === "call"
          ? <button type="button" onClick={() => onAction(t, "copy")} className="inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-[#8B2E3A] text-white text-[13.5px] font-semibold hover:bg-[#70232E]"><FileText size={15} />Copy script</button>
          : <button type="button" onClick={() => { onClose(); onAction(t, "use"); }} className="inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-[#8B2E3A] text-white text-[13.5px] font-semibold hover:bg-[#70232E]"><Rocket size={15} />Use in campaign</button>}
      </div>
    </Modal>
  );
}

export default function SdrTemplates() {
  const { user } = useAuth();
  const router = useRouter();
  const actor = user?.email || "";
  const demoCompany = isDemoCompanyUser(user);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [demo, setDemo] = useState(false);
  const [projects, setProjects] = useState<Project[]>([]);
  const [error, setError] = useState("");
  const [tick, setTick] = useState(0);
  const [channelTab, setChannelTab] = useState<TemplateChannel>("email");
  const [q, setQ] = useState("");
  const [segment, setSegment] = useState("All segments");
  const [persona, setPersona] = useState("All personas");
  const [status, setStatus] = useState("Any status");
  const [groupBy, setGroupBy] = useState<GroupBy>("Persona");
  const [category, setCategory] = useState("");
  const [tool, setTool] = useState<Tool>("");
  const [sort, setSort] = useState(SORTS[0]);
  const [view, setView] = useState<"list" | "grid">("list");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<Row | null>(null);
  const [editor, setEditor] = useState<{ draft: TemplateDraft; title: string; save: string } | null>(null);
  const [toast, setToast] = useState<{ msg: string; tone: "ok" | "err" } | null>(null);
  const notify = useCallback((msg: string, tone: "ok" | "err" = "ok") => setToast({ msg, tone }), []);
  const clearToast = useCallback(() => setToast(null), []);

  useEffect(() => {
    if (!actor) return;
    let cancelled = false;
    fetch(`/api/sdr/templates?actor=${encodeURIComponent(actor)}`, { cache: "no-store" })
      .then(async (r) => {
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(r.status === 403 ? "Templates are available to SDRs with an assigned workspace." : (j.error || "Couldn't load templates. Try again."));
        return j as { templates: Row[]; projects: Project[] };
      })
      .then((j) => {
        if (cancelled) return;
        setError("");
        setProjects(j.projects || []);
        if ((j.templates || []).length || !demoCompany) { setRows(j.templates || []); setDemo(false); return; }
        let favs: string[] | null = null;
        try { const raw = localStorage.getItem(DEMO_FAV_KEY); favs = raw ? (JSON.parse(raw) as string[]) : null; } catch {}
        setRows(demoRows().map((t) => (favs ? { ...t, favorite: favs.includes(t.id) } : t)));
        setDemo(true);
      })
      .catch((e) => { if (!cancelled) { setError(e instanceof Error ? e.message : "Couldn't load templates. Try again."); setRows([]); } });
    return () => { cancelled = true; };
  }, [actor, tick, demoCompany]);

  const post = useCallback(async (body: Record<string, unknown>): Promise<{ ok: boolean; id?: string; error?: string }> => {
    const r = await fetch("/api/sdr/templates", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, ...body }) });
    const j = await r.json().catch(() => ({}));
    return r.ok ? { ok: true, id: j.id } : { ok: false, error: j.error || "Something went wrong. Try again." };
  }, [actor]);

  const patchRow = (id: string, p: Partial<Row>) => setRows((prev) => (prev ? prev.map((t) => (t.id === id ? { ...t, ...p } : t)) : prev));

  const toggleFav = useCallback(async (t: Row) => {
    const on = !t.favorite;
    patchRow(t.id, { favorite: on });
    if (t.demo) {
      setRows((prev) => {
        const next = prev || [];
        try { localStorage.setItem(DEMO_FAV_KEY, JSON.stringify(next.filter((x) => (x.id === t.id ? on : x.favorite)).map((x) => x.id))); } catch {}
        return next;
      });
      return;
    }
    const res = await post({ op: "favorite", id: t.id, on });
    if (!res.ok) { patchRow(t.id, { favorite: !on }); notify(res.error || "Couldn't update favorites. Try again.", "err"); }
  }, [post, notify]);

  const blankDraft = useCallback((): TemplateDraft => ({
    projectId: projects[0]?.id || "", name: "", channel: channelTab, category: "", persona: "", segment: "", subject: "", text: "", status: "active",
  }), [projects, channelTab]);

  const onAction = useCallback(async (t: Row, a: MenuAction) => {
    if (a === "edit") {
      setEditor({
        draft: {
          id: t.demo ? undefined : t.id, projectId: t.projectId || projects[0]?.id || "", name: t.name, channel: t.channel,
          category: CATEGORIES.includes(t.category) ? t.category : "", persona: t.rawPersona, segment: t.rawSegment,
          subject: t.subject, text: t.text, status: t.status === "Draft" ? "draft" : "active",
        },
        title: t.demo ? "Save as my template" : "Edit template",
        save: t.demo ? "Save template" : "Save changes",
      });
      return;
    }
    if (a === "use") {
      router.push(t.channel === "linkedin" ? "/campaigns?ch=linkedin&new=1" : `/campaigns?new=1${t.demo ? "" : `&template=${encodeURIComponent(t.id)}`}`);
      return;
    }
    if (a === "copy") {
      try { await navigator.clipboard.writeText(t.text || t.preview); notify("Script copied to clipboard."); } catch { notify("Couldn't copy the script. Select the text in the preview instead.", "err"); }
      return;
    }
    if (t.demo) {
      if (a === "duplicate") {
        if (!projects.length) { notify("No workspace is assigned to you yet.", "err"); return; }
        const res = await post({ op: "create", projectId: projects[0].id, name: `${t.name} (copy)`, channel: t.channel, category: t.category, persona: t.persona, segment: t.segment, subject: t.subject, text: t.text, status: "draft" });
        if (!res.ok) { notify(res.error || "Couldn't duplicate the template. Try again.", "err"); return; }
        notify("Saved a copy to your templates.");
        setTick((x) => x + 1);
      } else {
        patchRow(t.id, { status: a === "archive" ? "Archived" : "Active" });
        notify(a === "archive" ? "Template archived." : "Template restored.");
      }
      return;
    }
    const res = await post({ op: a, id: t.id });
    if (!res.ok) { notify(res.error || "Something went wrong. Try again.", "err"); return; }
    if (a === "duplicate") { notify("Template duplicated as a draft."); setTick((x) => x + 1); }
    else { patchRow(t.id, { status: a === "archive" ? "Archived" : "Active" }); notify(a === "archive" ? "Template archived." : "Template restored."); }
  }, [projects, post, router, notify]);

  const saveDraft = useCallback(async (d: TemplateDraft): Promise<string | null> => {
    const res = await post({ op: d.id ? "update" : "create", ...d });
    if (!res.ok) return res.error || "Couldn't save the template. Try again.";
    setEditor(null);
    notify(d.id ? "Template updated." : "Template created.");
    if (d.channel !== channelTab) setChannelTab(d.channel);
    setTick((x) => x + 1);
    return null;
  }, [post, notify, channelTab]);

  const all = useMemo(() => rows || [], [rows]);
  const channelRows = useMemo(() => all.filter((t) => t.channel === channelTab), [all, channelTab]);
  const liveRows = useMemo(() => channelRows.filter((t) => t.status !== "Archived"), [channelRows]);

  const opts = useMemo(() => ({
    segments: ["All segments", ...Array.from(new Set(channelRows.map((t) => t.segment).filter(Boolean))).sort()],
    personas: ["All personas", ...Array.from(new Set(channelRows.map((t) => t.persona).filter(Boolean))).sort()],
  }), [channelRows]);

  const toolCounts = {
    mine: liveRows.filter((t) => t.mine).length,
    shared: liveRows.filter((t) => !t.mine).length,
    favorites: liveRows.filter((t) => t.favorite).length,
    archived: channelRows.filter((t) => t.status === "Archived").length,
  };

  const filtered = useMemo(() => {
    const ql = q.trim().toLowerCase();
    const wantArchived = tool === "archived" || status === "Archived";
    let list = wantArchived ? channelRows : liveRows;
    if (ql) list = list.filter((t) => `${t.name} ${t.subject} ${t.text} ${t.preview}`.toLowerCase().includes(ql));
    if (segment !== "All segments") list = list.filter((t) => t.segment === segment);
    if (persona !== "All personas") list = list.filter((t) => t.persona === persona);
    if (status !== "Any status") list = list.filter((t) => t.status === status);
    if (category) list = list.filter((t) => t.category === category);
    if (tool === "mine") list = list.filter((t) => t.mine);
    if (tool === "shared") list = list.filter((t) => !t.mine);
    if (tool === "favorites") list = list.filter((t) => t.favorite);
    if (tool === "archived") list = list.filter((t) => t.status === "Archived");
    const by = [...list];
    if (sort === "Newest first") by.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    if (sort === "Oldest first") by.sort((a, b) => a.updatedAt.localeCompare(b.updatedAt));
    if (sort === "Most used") by.sort((a, b) => b.used - a.used);
    if (sort === "Name A–Z") by.sort((a, b) => a.name.localeCompare(b.name));
    return by;
  }, [channelRows, liveRows, q, segment, persona, status, category, tool, sort]);

  const grouped = useMemo(() => {
    const key = (t: Row) => (groupBy === "Persona" ? t.persona : groupBy === "Segment" ? t.segment : t.client || "Unassigned");
    const m = new Map<string, Row[]>();
    for (const t of filtered) {
      const k = key(t) || "Unassigned";
      if (!m.has(k)) m.set(k, []);
      m.get(k)!.push(t);
    }
    return Array.from(m.entries()).sort((a, b) => b[1].length - a[1].length);
  }, [filtered, groupBy]);

  const featured = useMemo(() => [...liveRows]
    .sort((a, b) => Number(b.highPerforming) - Number(a.highPerforming) || Number(b.favorite) - Number(a.favorite) || b.used - a.used)
    .slice(0, 3), [liveRows]);
  const catCount = (c: string) => liveRows.filter((t) => t.category === c).length;
  const selectedRows = filtered.filter((t) => selected.has(t.id));

  async function bulk(a: "archive" | "duplicate") {
    const list = selectedRows.filter((t) => (a === "archive" ? t.status !== "Archived" : true));
    for (const t of list) await onAction(t, a);
    setSelected(new Set());
  }

  function resetFilters() {
    setQ(""); setSegment("All segments"); setPersona("All personas"); setStatus("Any status"); setCategory(""); setTool("");
  }

  return (
    <div className="px-8 pt-2 pb-10 max-w-[1680px]">
      <div className="flex items-start justify-between gap-5 flex-wrap mb-5">
        <div className="min-w-0">
          <h1 className="text-[28px] leading-tight font-bold text-slate-900 tracking-tight">Templates</h1>
          <p className="text-[14px] text-slate-500 mt-1">Build and share approved templates so every rep sends consistent outreach.</p>
        </div>
        <button type="button" onClick={() => {
          if (!projects.length) { notify("No workspace is assigned to you yet. Ask your SDR head to assign one.", "err"); return; }
          setEditor({ draft: blankDraft(), title: "Create template", save: "Create template" });
        }}
          className="inline-flex items-center gap-2 h-11 px-5 rounded-xl bg-[#8B2E3A] text-white text-[14px] font-semibold hover:bg-[#70232E] shadow-sm">
          <Plus size={17} />Create template
        </button>
      </div>

      <div className="flex items-center gap-8 border-b border-slate-200 mb-5">
        {([["email", "Email"], ["linkedin", "LinkedIn"], ["call", "Cold call"]] as Array<[TemplateChannel, string]>).map(([k, l]) => (
          <button key={k} type="button" onClick={() => { setChannelTab(k); setCategory(""); setSelected(new Set()); setSegment("All segments"); setPersona("All personas"); }}
            className={cx("relative pb-3 text-[14.5px] font-semibold transition-colors", channelTab === k ? "text-[var(--select)]" : "text-slate-600 hover:text-slate-900")}>
            {l}
            {channelTab === k && <span className="absolute left-0 right-0 -bottom-px h-[2px] bg-[#8B2E3A] rounded" />}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 @min-[820px]:grid-cols-[minmax(0,1fr)_auto] gap-3 mb-5">
        <label className="flex items-center gap-2 h-10 px-3.5 rounded-xl border border-slate-200 bg-white min-w-0">
          <Search size={15} className="text-slate-400 shrink-0" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name, subject or content..."
            className="flex-1 min-w-0 bg-transparent text-[13px] text-slate-800 placeholder:text-slate-400 focus:outline-none" />
          {q && <button type="button" aria-label="Clear search" onClick={() => setQ("")} className="text-slate-400 hover:text-slate-700"><X size={14} /></button>}
        </label>
        <div className="grid grid-cols-1 @min-[620px]:grid-cols-3 gap-3 @min-[820px]:w-[600px]">
          <Dropdown icon={LayoutGrid} value={segment} options={opts.segments} onChange={setSegment} />
          <Dropdown icon={UserSquare} value={persona} options={opts.personas} onChange={setPersona} />
          <Dropdown icon={Filter} value={status} options={["Any status", "Active", "Draft", "Archived"]} onChange={setStatus} />
        </div>
      </div>

      {error && <div className="rounded-2xl border border-rose-200 bg-rose-50 px-5 py-4 text-[14px] text-rose-700 mb-5">{error}</div>}

      <div className="grid grid-cols-1 @min-[1060px]:grid-cols-[250px_minmax(0,1fr)] gap-5">
        <aside className="grid grid-cols-1 @min-[620px]:grid-cols-3 @min-[1060px]:grid-cols-1 gap-4 content-start">
          <SideCard title="GROUP BY">
            <SideItem icon={UserSquare} label="Persona" active={groupBy === "Persona"} onClick={() => setGroupBy("Persona")} />
            <SideItem icon={LayoutList} label="Segment" active={groupBy === "Segment"} onClick={() => setGroupBy("Segment")} />
            <SideItem icon={Users} label="Client" active={groupBy === "Client"} onClick={() => setGroupBy("Client")} />
          </SideCard>
          <SideCard title="CATEGORIES">
            <SideItem icon={LayoutGrid} label="All templates" count={liveRows.length} active={!category} onClick={() => setCategory("")} />
            {CATEGORIES.map((c) => <SideItem key={c} icon={FileText} label={c} count={catCount(c)} active={category === c} onClick={() => setCategory(category === c ? "" : c)} />)}
          </SideCard>
          <SideCard title="TOOLS">
            <SideItem icon={User} label="My templates" count={toolCounts.mine} active={tool === "mine"} onClick={() => setTool(tool === "mine" ? "" : "mine")} />
            <SideItem icon={Share2} label="Shared with me" count={toolCounts.shared} active={tool === "shared"} onClick={() => setTool(tool === "shared" ? "" : "shared")} />
            <SideItem icon={Star} label="Favorites" count={toolCounts.favorites} active={tool === "favorites"} onClick={() => setTool(tool === "favorites" ? "" : "favorites")} />
            <SideItem icon={Archive} label="Archived" count={toolCounts.archived} active={tool === "archived"} onClick={() => setTool(tool === "archived" ? "" : "archived")} />
          </SideCard>
        </aside>

        <div className="min-w-0">
          {rows !== null && featured.length > 0 && (
            <>
              <div className="flex items-end justify-between gap-3 mb-3">
                <div className="min-w-0">
                  <h2 className="text-[18px] font-bold text-slate-900">Featured templates</h2>
                  <p className="text-[13px] text-slate-500 mt-0.5">Your most used and best-performing templates.</p>
                </div>
                <button type="button" onClick={() => { resetFilters(); setSort("Most used"); setView("grid"); }} className="text-[14px] font-semibold text-blue-600 hover:text-blue-700 shrink-0">View all</button>
              </div>
              <div className="grid grid-cols-1 @min-[820px]:grid-cols-2 @min-[1100px]:grid-cols-3 gap-4 mb-6">
                {featured.map((t) => <TemplateCard key={t.id} t={t} onStar={() => void toggleFav(t)} onOpen={() => setOpen(t)} onAction={(x, a) => void onAction(x, a)} />)}
              </div>
            </>
          )}

          <div className="flex items-center justify-between gap-3 flex-wrap mb-3">
            <h2 className="text-[18px] font-bold text-slate-900">All templates <span className="font-medium text-slate-500">({filtered.length})</span></h2>
            <div className="flex items-center gap-2">
              <Dropdown className="w-[210px]" value={`Sort by: ${sort}`} options={SORTS} onChange={setSort} />
              <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 shrink-0">
                <button type="button" aria-label="Grid view" onClick={() => setView("grid")} className={cx("w-8 h-8 rounded-lg grid place-items-center", view === "grid" ? "bg-slate-800 text-white" : "text-slate-500 hover:text-slate-800")}><LayoutGrid size={15} /></button>
                <button type="button" aria-label="List view" onClick={() => setView("list")} className={cx("w-8 h-8 rounded-lg grid place-items-center", view === "list" ? "bg-slate-800 text-white" : "text-slate-500 hover:text-slate-800")}><List size={15} /></button>
              </div>
            </div>
          </div>

          {selectedRows.length > 0 && (
            <div className="flex items-center gap-3 flex-wrap mb-3 px-4 py-2.5 rounded-xl border border-[#F2D6DA] bg-[#FAEFF1] text-[13px]">
              <span className="font-semibold text-[#8B2E3A]">{selectedRows.length} selected</span>
              <button type="button" onClick={() => void bulk("duplicate")} className="inline-flex items-center gap-1.5 font-semibold text-slate-700 hover:text-slate-900"><Copy size={14} />Duplicate</button>
              <button type="button" onClick={() => void bulk("archive")} className="inline-flex items-center gap-1.5 font-semibold text-rose-600 hover:text-rose-700"><Archive size={14} />Archive</button>
              <div className="flex-1" />
              <button type="button" onClick={() => setSelected(new Set())} className="font-semibold text-slate-500 hover:text-slate-800">Clear</button>
            </div>
          )}

          {rows === null ? (
            <div className="space-y-2">{Array.from({ length: 6 }).map((_, i) => <div key={i} className="skln h-14 rounded-xl" />)}</div>
          ) : filtered.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white py-14 text-center">
              <p className="text-[14px] font-semibold text-slate-700">{channelRows.length === 0 ? `No ${channelTab === "call" ? "cold call" : channelTab === "linkedin" ? "LinkedIn" : "email"} templates yet.` : "No templates match your filters."}</p>
              {channelRows.length === 0
                ? <button type="button" onClick={() => projects.length ? setEditor({ draft: blankDraft(), title: "Create template", save: "Create template" }) : notify("No workspace is assigned to you yet.", "err")} className="mt-2 text-[13px] font-semibold text-[#8B2E3A] hover:text-[#70232E]">Create template</button>
                : <button type="button" onClick={resetFilters} className="mt-2 text-[13px] font-semibold text-[#8B2E3A] hover:text-[#70232E]">Clear filters</button>}
            </div>
          ) : view === "grid" ? (
            <div className="grid grid-cols-1 @min-[820px]:grid-cols-2 @min-[1100px]:grid-cols-3 gap-4">
              {filtered.map((t) => <TemplateCard key={t.id} t={t} onStar={() => void toggleFav(t)} onOpen={() => setOpen(t)} onAction={(x, a) => void onAction(x, a)} />)}
            </div>
          ) : (
            <div className="bg-white rounded-2xl border border-slate-200/80 overflow-x-auto">
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="text-left text-[12.5px] font-semibold text-slate-600 border-b border-slate-200">
                    <th className="pl-4 pr-2 py-3 w-10"><SelectBox noun="templates" rows={filtered} total={filtered.length} all={filtered} isPicked={(r) => selected.has(r.id)} count={selected.size}
                    onPick={(list, replace) => setSelected((m) => { const n = new Set(replace ? [] : m); for (const r of list) n.add(r.id); return n; })} onClear={() => setSelected(new Set())} /></th>
                    {["Name", "Channel", "Category", "Persona", "Used", "Status", "Last updated", "Actions"].map((h) => <th key={h} className="px-3 py-3 whitespace-nowrap">{h}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {grouped.map(([group, items]) => (
                    <GroupRows key={group} group={grouped.length > 1 ? group : ""} groupBy={groupBy} items={items}
                      selected={selected} onToggle={(id) => setSelected((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; })}
                      onOpen={setOpen} onAction={(x, a) => void onAction(x, a)} />
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {demo && <DemoNote>Sample templates. They are replaced when you create your first template.</DemoNote>}
        </div>
      </div>

      {open && <Preview t={open} onClose={() => setOpen(null)} onAction={(x, a) => void onAction(x, a)} />}
      {editor && <TemplateEditor initial={editor.draft} projects={projects} title={editor.title} saveLabel={editor.save} onClose={() => setEditor(null)} onSave={saveDraft} />}
      {toast && <Toast msg={toast.msg} tone={toast.tone} onDone={clearToast} />}
    </div>
  );
}

function GroupRows({ group, groupBy, items, selected, onToggle, onOpen, onAction }: {
  group: string; groupBy: GroupBy; items: Row[]; selected: Set<string>; onToggle: (id: string) => void; onOpen: (t: Row) => void; onAction: (t: Row, a: MenuAction) => void;
}) {
  return (
    <>
      {group && (
        <tr className="bg-slate-50/70">
          <td colSpan={9} className="px-4 py-2 text-[11.5px] font-bold tracking-wider text-slate-500 uppercase">{groupBy}: {group} <span className="font-medium">({items.length})</span></td>
        </tr>
      )}
      {items.map((t) => (
        <tr key={t.id} className="border-b border-slate-100 last:border-0 hover:bg-slate-50/60 cursor-pointer" onClick={() => onOpen(t)}>
          <td className="pl-4 pr-2 py-3" onClick={(e) => e.stopPropagation()}>
            <input type="checkbox" aria-label={`Select ${t.name}`} checked={selected.has(t.id)} onChange={() => onToggle(t.id)} className="w-4 h-4 rounded border-slate-300 accent-[var(--select)]" />
          </td>
          <td className="px-3 py-3 min-w-[240px] max-w-[380px]">
            <p className="text-[13.5px] font-semibold text-slate-900 truncate flex items-center gap-1.5">
              {t.favorite && <Star size={13} className="text-amber-400 fill-amber-400 shrink-0" />}<span className="truncate">{t.name}</span>
            </p>
            <p className="text-[12px] text-slate-500 truncate">{t.preview || t.subject}</p>
          </td>
          <td className="px-3 py-3"><ChannelIcon channel={t.channel} /></td>
          <td className="px-3 py-3"><Badge tone={CATEGORY_TONE[t.category] || "slate"}>{t.category}</Badge></td>
          <td className="px-3 py-3 max-w-[160px]"><span className="inline-block max-w-full truncate align-middle"><Badge tone={personaTone(t.persona)}>{t.persona}</Badge></span></td>
          <td className="px-3 py-3 tabular-nums text-slate-700">{t.used}</td>
          <td className="px-3 py-3"><Badge tone={t.status === "Active" ? "green" : t.status === "Draft" ? "slate" : "amber"}>{t.status}</Badge></td>
          <td className="px-3 py-3 whitespace-nowrap text-slate-700">{fmtDate(t.updatedAt)}</td>
          <td className="px-3 py-3"><RowMenu t={t} onAction={onAction} /></td>
        </tr>
      ))}
    </>
  );
}
