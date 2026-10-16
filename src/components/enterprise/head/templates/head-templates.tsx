"use client";

import { useRouter } from "next/navigation";
import { openSdrWorkspace } from "@/lib/enterprise/open-sdr-workspace";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  Archive, CalendarDays, FileText, Filter, Folder, LayoutGrid, List, Mail, MoreHorizontal, Phone, Plus,
  Share2, Star, User, UserSquare, Users, X, LayoutList,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { isDemoCompanyUser } from "@/lib/enterprise/demo-company";
import { Avatar, Badge, Button, Page, PageHeader, SearchBox, SelectPill, Tabs, cx, type Tone } from "@/components/enterprise/head/kit";
import { personaOf, segmentOf } from "@/lib/template-grouping";
import { htmlToPlainPreview } from "@/lib/templates-helpers";
import { DEMO_HEAD_TEMPLATES, TEMPLATE_CATEGORIES, type HeadTemplateRow } from "@/lib/enterprise/head-demo-campaigns";

type LibraryTemplate = {
  id: string; clientName: string; name: string; subject: string; body: string; tags: string[]; status: "active" | "paused" | "draft";
  segment: string; persona: string; linkedCampaigns: unknown[]; stats: { sent: number; positiveRate: number };
  temperature: string; createdBy: string; updatedAt: string | null; createdAt: string | null;
};
type ProjectRef = { id: string; name: string; sdrEmail: string };
type GroupBy = "Persona" | "Segment" | "Client";
type Tool = "" | "mine" | "shared" | "favorites" | "archived";

const CATEGORY_TONE: Record<string, Tone> = {
  "Introduction": "pink", "Follow up": "purple", "Re-engagement": "sky", "Meeting request": "blue", "Nurture": "amber", "Breakup": "red",
};
const PERSONA_TONES: Tone[] = ["blue", "purple", "teal", "pink", "amber", "sky", "green", "orange"];
function personaTone(p: string): Tone {
  let h = 0;
  for (const ch of p) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PERSONA_TONES[h % PERSONA_TONES.length];
}

function categoryOf(name: string, subject: string, body: string): string {
  const t = `${name} ${subject}`.toLowerCase();
  if (/break.?up|last attempt|close (the|your) (loop|file)|permission to close/.test(t)) return "Breakup";
  if (/re-?engag|reconnect|revisit|win.?back|lost deal/.test(t)) return "Re-engagement";
  if (/meeting|demo|calendar|book|\bcall\b|briefing|15.?min/.test(t)) return "Meeting request";
  if (/nurture|insight|newsletter|benchmark|report|value add/.test(t)) return "Nurture";
  if (/follow|bump|circling|checking in|^re:|step [2-9]/.test(t) || /circling back|following up/i.test(body.slice(0, 200))) return "Follow up";
  return "Introduction";
}

function authorLabel(email: string): string {
  const e = (email || "").trim();
  if (!e || /smart\s*lead/i.test(e)) return "Auto Sync";
  const local = e.split("@")[0] || e;
  return local.split(/[._-]+/).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
}

function fmtDate(iso: string): string {
  if (!iso) return "—";
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00` : iso);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function fromLibrary(list: LibraryTemplate[], me: string): HeadTemplateRow[] {
  const ranked = [...list].filter((t) => t.stats?.sent > 0).sort((a, b) => (b.stats.positiveRate || 0) - (a.stats.positiveRate || 0));
  const featured = new Set(ranked.slice(0, 3).map((t) => t.id));
  return list.map((t) => {
    const preview = htmlToPlainPreview(t.body || "", 90);
    return {
      id: t.id, name: t.name || t.subject || "Untitled", preview, subject: t.subject, body: t.body,
      channel: "email" as const,
      category: categoryOf(t.name || "", t.subject || "", preview),
      persona: personaOf(t),
      segment: segmentOf(t),
      client: t.clientName || "",
      author: authorLabel(t.createdBy),
      used: Array.isArray(t.linkedCampaigns) ? t.linkedCampaigns.length : 0,
      status: t.status === "draft" ? "Draft" : t.status === "paused" ? "Archived" : "Active",
      updatedAt: t.updatedAt || t.createdAt || "",
      featured: featured.has(t.id),
      highPerforming: t.temperature === "hot",
      tags: [categoryOf(t.name || "", t.subject || "", preview), personaOf(t), segmentOf(t)].filter((x) => x && x !== "Unassigned"),
      mine: !!me && (t.createdBy || "").toLowerCase() === me,
      shared: !me || (t.createdBy || "").toLowerCase() !== me,
    } satisfies HeadTemplateRow;
  });
}

function ChannelIcon({ channel, size = 18 }: { channel: HeadTemplateRow["channel"]; size?: number }) {
  if (channel === "linkedin") return <span className="inline-grid place-items-center rounded bg-[#0A66C2] text-white" style={{ width: size + 4, height: size + 4 }}><span className="font-bold" style={{ fontSize: size - 6 }}>in</span></span>;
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
        active ? "bg-[#FEF3EE] text-[#C94C1E] font-semibold" : "text-slate-700 hover:bg-slate-50")}>
      <Icon size={16} className={active ? "text-[#C94C1E]" : "text-slate-500"} />
      <span className="flex-1 truncate">{label}</span>
      {count !== undefined && <span className={cx("text-[12px] tabular-nums", active ? "text-[#C94C1E]" : "text-slate-500")}>{count}</span>}
    </button>
  );
}

function FeaturedCard({ t, starred, onStar }: { t: HeadTemplateRow; starred: boolean; onStar: () => void }) {
  return (
    <article className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] flex flex-col">
      <div className="flex items-center gap-2">
        <span className="w-9 h-9 rounded-lg border border-slate-200 grid place-items-center"><ChannelIcon channel={t.channel} size={16} /></span>
        {t.highPerforming && <Badge tone="green">High performing</Badge>}
        <div className="flex-1" />
        <button type="button" onClick={(e) => { e.stopPropagation(); onStar(); }} title={starred ? "Remove from favorites" : "Add to favorites"}>
          <Star size={18} className={starred ? "text-amber-400 fill-amber-400" : "text-slate-400"} />
        </button>
        <MoreHorizontal size={18} className="text-slate-400" />
      </div>
      <h4 className="text-[14.5px] font-bold text-slate-900 mt-3">{t.name}</h4>
      <p className="text-[12.5px] text-slate-500 mt-1 whitespace-pre-line line-clamp-2">{t.preview}</p>
      <div className="flex flex-wrap gap-1.5 mt-3">
        {t.tags.slice(0, 3).map((tag, i) => <Badge key={tag + i} tone={i === 0 ? (CATEGORY_TONE[tag] || "pink") : personaTone(tag)}>{tag}</Badge>)}
      </div>
      <div className="flex items-center justify-between mt-4 text-[12.5px] text-slate-600">
        <span className="inline-flex items-center gap-2"><Avatar name={t.author} size={24} />{t.author}</span>
        <span className="inline-flex items-center gap-1.5 text-slate-500"><CalendarDays size={13} />{fmtDate(t.updatedAt)}</span>
      </div>
    </article>
  );
}

function Preview({ t, onClose }: { t: HeadTemplateRow; onClose: () => void }) {
  return (
    <>
      <div className="fixed inset-0 z-[70] bg-black/40" onClick={onClose} />
      <div className="fixed z-[70] top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-full max-w-2xl max-h-[80vh] overflow-y-auto bg-white rounded-2xl shadow-2xl border border-slate-200 p-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-[17px] font-bold text-slate-900">{t.name}</h3>
            <p className="text-[12.5px] text-slate-500 mt-1">{t.category} · {t.persona} · by {t.author} · updated {fmtDate(t.updatedAt)}</p>
          </div>
          <button type="button" onClick={onClose} className="p-1 rounded-lg text-slate-400 hover:bg-slate-100"><X size={18} /></button>
        </div>
        {t.subject && <p className="mt-4 text-[13.5px]"><span className="text-slate-500">Subject: </span><span className="font-semibold text-slate-800">{t.subject}</span></p>}
        <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50/60 p-4 text-[13.5px] text-slate-700 whitespace-pre-line leading-relaxed">
          {t.body && /<[a-z][\s\S]*>/i.test(t.body) ? htmlToPlainPreview(t.body, 4000) : t.body || t.preview}
        </div>
      </div>
    </>
  );
}

const FAV_KEY = "head_template_favorites";

export default function HeadTemplates() {
  const { user } = useAuth();
  const demo = isDemoCompanyUser(user);
  const router = useRouter();
  const me = (user?.email || "").toLowerCase();
  const [rows, setRows] = useState<HeadTemplateRow[] | null>(null);
  const [projects, setProjects] = useState<ProjectRef[]>([]);
  const [channelTab, setChannelTab] = useState("email");
  const [q, setQ] = useState("");
  const [segment, setSegment] = useState("All segments");
  const [persona, setPersona] = useState("All personas");
  const [author, setAuthor] = useState("All authors");
  const [status, setStatus] = useState("Any status");
  const [groupBy, setGroupBy] = useState<GroupBy>("Persona");
  const [category, setCategory] = useState("");
  const [tool, setTool] = useState<Tool>("");
  const [sort, setSort] = useState("Newest first");
  const [view, setView] = useState<"list" | "grid">("list");
  const [favs, setFavs] = useState<Set<string>>(() => {
    try {
      const raw = typeof window === "undefined" ? null : localStorage.getItem(FAV_KEY);
      return new Set(raw ? (JSON.parse(raw) as string[]) : []);
    } catch {
      return new Set();
    }
  });
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<HeadTemplateRow | null>(null);
  const [picker, setPicker] = useState(() => typeof window !== "undefined" && new URLSearchParams(window.location.search).get("new") === "1");

  useEffect(() => {
    if (!user?.email) return;
    let cancelled = false;
    Promise.all([
      fetch(`/api/templates/library?actor=${encodeURIComponent(user.email)}`, { cache: "no-store" }).then((r) => r.json()).catch(() => ({})),
      fetch(`/api/head/campaigns?actor=${encodeURIComponent(user.email)}`, { cache: "no-store" }).then((r) => r.json()).catch(() => ({})),
    ]).then(([lib, camp]: [{ templates?: LibraryTemplate[] }, { projects?: ProjectRef[] }]) => {
      if (cancelled) return;
      setProjects(camp.projects || []);
      const list = Array.isArray(lib.templates) ? lib.templates : [];
      if (list.length > 0) setRows(fromLibrary(list, me));
      else if (demo) {
        setRows(DEMO_HEAD_TEMPLATES);
        setFavs((prev) => (prev.size ? prev : new Set(DEMO_HEAD_TEMPLATES.filter((t) => t.starred).map((t) => t.id))));
      } else setRows([]);
    });
    return () => { cancelled = true; };
  }, [user?.email, me, demo]);

  function toggleFav(id: string) {
    setFavs((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      try { localStorage.setItem(FAV_KEY, JSON.stringify(Array.from(next))); } catch {}
      return next;
    });
  }

  const all = useMemo(() => rows || [], [rows]);
  const channelRows = useMemo(
    () => all.filter((t) => (channelTab === "linkedin" ? t.channel === "linkedin" : t.channel !== "linkedin")),
    [all, channelTab],
  );

  const opts = useMemo(() => ({
    segments: ["All segments", ...Array.from(new Set(all.map((t) => t.segment).filter(Boolean))).sort()],
    personas: ["All personas", ...Array.from(new Set(all.map((t) => t.persona).filter(Boolean))).sort()],
    authors: ["All authors", ...Array.from(new Set(all.map((t) => t.author).filter(Boolean))).sort()],
  }), [all]);

  const toolCounts = {
    mine: all.filter((t) => t.mine).length,
    shared: all.filter((t) => t.shared).length,
    favorites: all.filter((t) => favs.has(t.id)).length,
    archived: all.filter((t) => t.status === "Archived").length,
  };

  const filtered = useMemo(() => {
    const ql = q.trim().toLowerCase();
    let list = channelRows;
    if (ql) list = list.filter((t) => `${t.name} ${t.subject} ${t.preview} ${t.body}`.toLowerCase().includes(ql));
    if (segment !== "All segments") list = list.filter((t) => t.segment === segment);
    if (persona !== "All personas") list = list.filter((t) => t.persona === persona);
    if (author !== "All authors") list = list.filter((t) => t.author === author);
    if (status !== "Any status") list = list.filter((t) => t.status === status);
    if (category) list = list.filter((t) => t.category === category);
    if (tool === "mine") list = list.filter((t) => t.mine);
    if (tool === "shared") list = list.filter((t) => t.shared);
    if (tool === "favorites") list = list.filter((t) => favs.has(t.id));
    if (tool === "archived") list = list.filter((t) => t.status === "Archived");
    const by = [...list];
    if (sort === "Newest first") by.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    if (sort === "Oldest first") by.sort((a, b) => a.updatedAt.localeCompare(b.updatedAt));
    if (sort === "Most used") by.sort((a, b) => b.used - a.used);
    if (sort === "Name") by.sort((a, b) => a.name.localeCompare(b.name));
    return by;
  }, [channelRows, q, segment, persona, author, status, category, tool, favs, sort]);

  const grouped = useMemo(() => {
    const key = (t: HeadTemplateRow) => (groupBy === "Persona" ? t.persona : groupBy === "Segment" ? t.segment : t.client || "Unassigned");
    const m = new Map<string, HeadTemplateRow[]>();
    for (const t of filtered) {
      const k = key(t) || "Unassigned";
      if (!m.has(k)) m.set(k, []);
      m.get(k)!.push(t);
    }
    return Array.from(m.entries()).sort((a, b) => b[1].length - a[1].length);
  }, [filtered, groupBy]);

  const featured = channelRows.filter((t) => t.featured).slice(0, 3);
  const featuredShown = featured.length ? featured : [...channelRows].sort((a, b) => b.used - a.used).slice(0, 3);
  const catCount = (c: string) => channelRows.filter((t) => t.category === c).length;
  const allChecked = filtered.length > 0 && filtered.every((t) => selected.has(t.id));

  return (
    <Page>
      <PageHeader
        title="Templates"
        subtitle="Create, manage and share templates across your team. Use templates to drive consistent, high-quality outreach."
        right={<>
          <Button onClick={() => setPicker(true)}>Import templates</Button>
          <Button variant="primary" icon={Plus} onClick={() => setPicker(true)}>Create template</Button>
        </>}
      />

      <Tabs className="mb-5" value={channelTab} onChange={(k) => { setChannelTab(k); setCategory(""); }}
        tabs={[{ key: "email", label: "Email" }, { key: "linkedin", label: "LinkedIn" }]} />

      <div className="flex items-center gap-3 flex-wrap mb-5">
        <SearchBox className="flex-1 min-w-[280px]" placeholder="Search templates by name, subject or content..." value={q} onChange={setQ} />
        <SelectPill width={190} icon={LayoutGrid} options={opts.segments} value={segment} onChange={setSegment} />
        <SelectPill width={190} icon={UserSquare} options={opts.personas} value={persona} onChange={setPersona} />
        <SelectPill width={180} icon={User} options={opts.authors} value={author} onChange={setAuthor} />
        <SelectPill width={150} icon={Filter} options={["Any status", "Active", "Draft", "Archived"]} value={status} onChange={setStatus} />
      </div>

      <div className="grid grid-cols-1 @min-[820px]:grid-cols-[250px_1fr] gap-5">
        <aside className="space-y-4">
          <SideCard title="GROUP BY">
            <SideItem icon={UserSquare} label="Persona" active={groupBy === "Persona"} onClick={() => setGroupBy("Persona")} />
            <SideItem icon={LayoutList} label="Segment" active={groupBy === "Segment"} onClick={() => setGroupBy("Segment")} />
            <SideItem icon={Users} label="Client" active={groupBy === "Client"} onClick={() => setGroupBy("Client")} />
          </SideCard>
          <SideCard title="CATEGORIES">
            <SideItem icon={LayoutGrid} label="All templates" count={channelRows.length} active={!category} onClick={() => setCategory("")} />
            {TEMPLATE_CATEGORIES.map((c) => <SideItem key={c} icon={FileText} label={c} count={catCount(c)} active={category === c} onClick={() => setCategory(category === c ? "" : c)} />)}
          </SideCard>
          <SideCard title="TOOLS">
            <SideItem icon={User} label="My templates" count={toolCounts.mine} active={tool === "mine"} onClick={() => setTool(tool === "mine" ? "" : "mine")} />
            <SideItem icon={Share2} label="Shared with me" count={toolCounts.shared} active={tool === "shared"} onClick={() => setTool(tool === "shared" ? "" : "shared")} />
            <SideItem icon={Star} label="Favorites" count={toolCounts.favorites} active={tool === "favorites"} onClick={() => setTool(tool === "favorites" ? "" : "favorites")} />
            <SideItem icon={Archive} label="Archived" count={toolCounts.archived} active={tool === "archived"} onClick={() => setTool(tool === "archived" ? "" : "archived")} />
          </SideCard>
        </aside>

        <div className="min-w-0">
          {featuredShown.length > 0 && (
            <>
              <div className="flex items-end justify-between gap-3 mb-3">
                <div>
                  <h2 className="text-[18px] font-bold text-slate-900">Featured Templates</h2>
                  <p className="text-[13px] text-slate-500 mt-0.5">Quick access to your most used and high-performing templates.</p>
                </div>
                <button type="button" onClick={() => { setTool(""); setCategory(""); setSort("Most used"); }} className="text-[14px] font-semibold text-blue-600 hover:text-blue-700">View all</button>
              </div>
              <div className="grid grid-cols-1 @min-[620px]:grid-cols-3 gap-4 mb-6">
                {featuredShown.map((t) => <FeaturedCard key={t.id} t={t} starred={favs.has(t.id)} onStar={() => toggleFav(t.id)} />)}
              </div>
            </>
          )}

          <div className="flex items-center justify-between gap-3 mb-3">
            <h2 className="text-[18px] font-bold text-slate-900">All Templates <span className="font-medium text-slate-500">({filtered.length})</span></h2>
            <div className="flex items-center gap-2">
              <SelectPill width={210} options={["Newest first", "Oldest first", "Most used", "Name"]} value={sort} onChange={setSort} label={`Sort by: ${sort}`} />
              <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1">
                <button type="button" onClick={() => setView("grid")} className={cx("w-8 h-8 rounded-lg grid place-items-center", view === "grid" ? "bg-slate-800 text-white" : "text-slate-500")}><LayoutGrid size={15} /></button>
                <button type="button" onClick={() => setView("list")} className={cx("w-8 h-8 rounded-lg grid place-items-center", view === "list" ? "bg-slate-800 text-white" : "text-slate-500")}><List size={15} /></button>
              </div>
            </div>
          </div>

          {rows === null ? (
            <div className="space-y-2">{Array.from({ length: 6 }).map((_, i) => <div key={i} className="skln h-14 rounded-xl" />)}</div>
          ) : filtered.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white py-14 text-center text-[14px] text-slate-500">
              {rows.length === 0 ? (
                <>
                  <p className="text-[15px] font-semibold text-slate-800">No templates yet</p>
                  <p className="mt-1 text-[13px] text-slate-500">Create email and LinkedIn templates your SDRs can reuse across campaigns.</p>
                  <div className="mt-4 flex justify-center"><Button variant="primary" icon={Plus} onClick={() => setPicker(true)}>Create template</Button></div>
                </>
              ) : channelTab === "linkedin" ? "No LinkedIn templates yet." : "No templates match these filters."}
            </div>
          ) : view === "grid" ? (
            <div className="grid grid-cols-1 @min-[620px]:grid-cols-2 @min-[1060px]:grid-cols-3 gap-4">
              {filtered.map((t) => (
                <div key={t.id} role="button" tabIndex={0} onClick={() => setOpen(t)} onKeyDown={(e) => { if (e.key === "Enter") setOpen(t); }} className="text-left cursor-pointer">
                  <FeaturedCard t={t} starred={favs.has(t.id)} onStar={() => toggleFav(t.id)} />
                </div>
              ))}
            </div>
          ) : (
            <div className="bg-white rounded-2xl border border-slate-200/80 overflow-x-auto">
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="text-left text-[12.5px] font-semibold text-slate-600 border-b border-slate-200">
                    <th className="pl-4 pr-2 py-3 w-10">
                      <input type="checkbox" checked={allChecked} onChange={() => setSelected(allChecked ? new Set() : new Set(filtered.map((t) => t.id)))} className="w-4 h-4 rounded border-slate-300" />
                    </th>
                    {["Name", "Channel", "Category", "Persona", "Used", "Status", "Last updated", "Actions"].map((h) => <th key={h} className="px-3 py-3 whitespace-nowrap">{h}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {grouped.map(([group, items]) => (
                    <GroupRows key={group} group={grouped.length > 1 ? group : ""} groupBy={groupBy} items={items}
                      selected={selected} onToggle={(id) => setSelected((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; })}
                      onOpen={setOpen} />
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {open && <Preview t={open} onClose={() => setOpen(null)} />}
      {picker && (
        <>
          <div className="fixed inset-0 z-[70] bg-black/40" onClick={() => setPicker(false)} />
          <div className="fixed z-[70] top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200 p-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-[16px] font-bold text-slate-900">Choose a workspace</h3>
                <p className="text-[12.5px] text-slate-500 mt-1">Templates are created and imported inside an SDR workspace and shared with the team from there.</p>
              </div>
              <button type="button" onClick={() => setPicker(false)} className="p-1 rounded-lg text-slate-400 hover:bg-slate-100"><X size={18} /></button>
            </div>
            <ul className="mt-4 max-h-80 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-xl">
              {projects.length === 0 && <li className="px-4 py-6 text-center text-[13px] text-slate-500">No SDR workspaces yet. Add an SDR in Team Settings first.</li>}
              {projects.map((p) => (
                <li key={p.id}>
                  <button type="button" onClick={() => { setPicker(false); void openSdrWorkspace({ actor: user?.email || "", projectId: p.id, path: "/templates", navigate: (h) => router.push(h) }); }} className="w-full text-left px-4 py-3 hover:bg-slate-50 flex items-center gap-2.5">
                    <Folder size={16} className="text-slate-400" />
                    <span>
                      <span className="block text-[13.5px] font-semibold text-slate-800">{p.name}</span>
                      {p.sdrEmail && <span className="block text-[12px] text-slate-500">{p.sdrEmail}</span>}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </>
      )}
    </Page>
  );
}

function GroupRows({ group, groupBy, items, selected, onToggle, onOpen }: {
  group: string; groupBy: GroupBy; items: HeadTemplateRow[]; selected: Set<string>; onToggle: (id: string) => void; onOpen: (t: HeadTemplateRow) => void;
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
            <input type="checkbox" checked={selected.has(t.id)} onChange={() => onToggle(t.id)} className="w-4 h-4 rounded border-slate-300" />
          </td>
          <td className="px-3 py-3 min-w-[260px]">
            <p className="text-[13.5px] font-semibold text-slate-900">{t.name}</p>
            <p className="text-[12px] text-slate-500 truncate max-w-[340px]">{t.preview.split("\n").pop()}</p>
          </td>
          <td className="px-3 py-3"><ChannelIcon channel={t.channel} /></td>
          <td className="px-3 py-3"><Badge tone={CATEGORY_TONE[t.category] || "slate"}>{t.category}</Badge></td>
          <td className="px-3 py-3"><Badge tone={personaTone(t.persona)}>{t.persona}</Badge></td>
          <td className="px-3 py-3 tabular-nums text-slate-700">{t.used}</td>
          <td className="px-3 py-3"><Badge tone={t.status === "Active" ? "green" : t.status === "Draft" ? "slate" : "amber"}>{t.status}</Badge></td>
          <td className="px-3 py-3 whitespace-nowrap text-slate-700">{fmtDate(t.updatedAt)}</td>
          <td className="px-3 py-3" onClick={(e) => e.stopPropagation()}>
            <button type="button" onClick={() => onOpen(t)} className="p-1 rounded text-slate-500 hover:bg-slate-100"><MoreHorizontal size={18} /></button>
          </td>
        </tr>
      ))}
    </>
  );
}
