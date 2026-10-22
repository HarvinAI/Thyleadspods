"use client";

import { useState, type ReactNode } from "react";
import { ClipboardCheck, Copy, MoreHorizontal, Pencil, Plus, Power, ShieldBan, Trash2 } from "lucide-react";
import { Table, Td } from "@/components/enterprise/head/kit";
import { PageLoader } from "@/components/page-loader";
import { useInbound, usePost } from "@/components/enterprise/inbound/api";
import { Btn, Confirm, Empty, ErrorBox, Label, Modal, StatusBadge, TextArea, ago } from "@/components/enterprise/inbound/ui";
import type { InCtx } from "@/components/enterprise/inbound/inbound";

type P = { id: string; name: string; description: string; status: string; summary: string; conditions: number; evaluated: number; qualified: number; updatedBy: string; updatedAt: string };
type Resp = { profiles: P[]; settings: { customers: string[]; dnc: string[] } };

export default function Qualification({ ctx }: { ctx: InCtx }) {
  const { data, error, loading } = useInbound<Resp>(ctx.actor, { view: "profiles" }, ctx.version);
  const post = usePost(ctx.actor);
  const [menu, setMenu] = useState("");
  const [confirm, setConfirm] = useState<{ kind: "activate" | "deactivate" | "delete"; p: P } | null>(null);
  const [busy, setBusy] = useState(false);
  const [lists, setLists] = useState<{ customers: string; dnc: string } | null>(null);

  const run = async () => {
    if (!confirm) return;
    setBusy(true);
    const r = confirm.kind === "delete" ? await post("deleteProfile", { id: confirm.p.id }) : await post("profileStatus", { id: confirm.p.id, status: confirm.kind === "activate" ? "active" : "inactive" });
    setBusy(false);
    setConfirm(null);
    ctx.say(!r.error, r.error || (confirm.kind === "delete" ? "Profile deleted" : confirm.kind === "activate" ? "Profile is live. New enquiries are evaluated against it." : "Profile deactivated"));
    ctx.refresh();
  };
  const dup = async (p: P) => { const r = await post<{ id?: string }>("duplicateProfile", { id: p.id }); ctx.say(!r.error, r.error || "Copied as a draft"); if (r.id) ctx.go("qualification", { profile: r.id, edit: "1" }); };
  const active = data?.profiles.filter((p) => p.status === "active") || [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[18px] font-bold text-slate-900">Qualification profiles</h2>
          <p className="text-[13px] text-slate-500">Each enquiry is scored against the profile chosen on its lead source, or the most recently activated one.</p>
        </div>
        <div className="flex gap-2">
          <Btn icon={ShieldBan} onClick={() => setLists({ customers: (data?.settings.customers || []).join("\n"), dnc: (data?.settings.dnc || []).join("\n") })}>Customer & DNC lists</Btn>
          <Btn variant="primary" icon={Plus} onClick={() => ctx.go("qualification", { profile: "new" })}>New Qualification Profile</Btn>
        </div>
      </div>

      {error && <ErrorBox>{error}</ErrorBox>}
      <div className="bg-white rounded-2xl border border-slate-200/80">
        {loading && !data ? <div className="p-5"><PageLoader /></div> : !data?.profiles.length ? (
          <Empty icon={ClipboardCheck} title="No qualification profiles yet" body="A profile decides which enquiries are worth an SDR's time, for example a business email, a company over 50 people and a Director or above."
            action={<Btn variant="primary" icon={Plus} onClick={() => ctx.go("qualification", { profile: "new" })}>New Qualification Profile</Btn>} />
        ) : (
          <Table head={["Profile", "Criteria", "Rules", "Status", "Evaluated", "Last updated", ""]}>
            {data.profiles.map((p) => (
              <tr key={p.id} className="hover:bg-slate-50 cursor-pointer" onClick={() => ctx.go("qualification", { profile: p.id })}>
                <Td className="whitespace-normal max-w-[260px]"><span className="block font-semibold text-slate-800">{p.name}</span><span className="block text-[12px] text-slate-500 line-clamp-2">{p.description || "No description"}</span></Td>
                <Td className="whitespace-normal max-w-[380px]"><span className="text-[12.5px] text-slate-600 line-clamp-2" title={p.summary}>{p.summary}</span></Td>
                <Td className="tabular-nums">{p.conditions}</Td>
                <Td><StatusBadge status={p.status} /></Td>
                <Td className="tabular-nums">{p.evaluated ? <>{p.evaluated} <span className="text-slate-400">· {Math.round((p.qualified / p.evaluated) * 100)}% qualified</span></> : <span className="text-slate-400">—</span>}</Td>
                <Td className="text-slate-500"><span className="block">{ago(p.updatedAt)}</span>{p.updatedBy && <span className="block text-[11.5px] text-slate-400">{p.updatedBy}</span>}</Td>
                <Td className="text-right">
                  <div className="relative inline-block" onClick={(e) => e.stopPropagation()}>
                    <button type="button" aria-label="Actions" onClick={() => setMenu(menu === p.id ? "" : p.id)} className="w-8 h-8 rounded-lg grid place-items-center text-slate-500 hover:bg-slate-100"><MoreHorizontal size={16} /></button>
                    {menu === p.id && (
                      <>
                        <div className="fixed inset-0 z-30" onClick={() => setMenu("")} />
                        <div className="absolute right-0 z-40 mt-1 w-48 bg-white border border-slate-200 rounded-xl shadow-lg py-1 text-left">
                          <MenuItem icon={Pencil} onClick={() => { setMenu(""); ctx.go("qualification", { profile: p.id, edit: "1" }); }}>Edit</MenuItem>
                          <MenuItem icon={ClipboardCheck} onClick={() => { setMenu(""); ctx.go("qualification", { profile: p.id }); }}>Test profile</MenuItem>
                          <MenuItem icon={Power} onClick={() => { setMenu(""); setConfirm({ kind: p.status === "active" ? "deactivate" : "activate", p }); }}>{p.status === "active" ? "Deactivate" : "Activate"}</MenuItem>
                          <MenuItem icon={Copy} onClick={() => { setMenu(""); dup(p); }}>Duplicate</MenuItem>
                          {p.status !== "active" && <MenuItem icon={Trash2} danger onClick={() => { setMenu(""); setConfirm({ kind: "delete", p }); }}>Delete</MenuItem>}
                        </div>
                      </>
                    )}
                  </div>
                </Td>
              </tr>
            ))}
          </Table>
        )}
      </div>

      <Confirm open={!!confirm} busy={busy} onClose={() => setConfirm(null)} onConfirm={run}
        tone={confirm?.kind === "activate" ? "primary" : "danger"}
        title={confirm?.kind === "activate" ? `Activate "${confirm.p.name}"?` : confirm?.kind === "deactivate" ? `Deactivate "${confirm?.p.name}"?` : `Delete "${confirm?.p.name}"?`}
        confirm={confirm?.kind === "activate" ? "Activate" : confirm?.kind === "deactivate" ? "Deactivate" : "Delete"}
        body={confirm?.kind === "activate" ? <>New enquiries will be qualified with this profile from now on{active.length ? <>. {active.map((a) => `"${a.name}"`).join(", ")} stay{active.length === 1 ? "s" : ""} active for the lead sources that use {active.length === 1 ? "it" : "them"}</> : ""}. Enquiries already received are not re-scored.</>
          : confirm?.kind === "deactivate" ? <>Lead sources using this profile will fall back to another active profile. If none is active, new enquiries wait in the manager queue for a review.</>
            : <>This can&apos;t be undone. Enquiries already scored with it keep their result.</>} />

      <Modal open={!!lists} onClose={() => setLists(null)} title="Customer and Do Not Contact lists" subtitle="Used by the basic checks in every profile." width={620}
        footer={<><Btn onClick={() => setLists(null)}>Cancel</Btn><Btn variant="primary" busy={busy} onClick={async () => {
          setBusy(true); const r = await post("saveSettingsLists", { customers: lists?.customers, dnc: lists?.dnc }); setBusy(false);
          ctx.say(!r.error, r.error || "Lists saved"); if (!r.error) { setLists(null); ctx.refresh(); }
        }}>Save lists</Btn></>}>
        {lists && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <label><Label hint="One company domain per line. Leads from these companies fail 'Not an existing customer'.">Existing customers</Label>
              <TextArea rows={10} value={lists.customers} onChange={(v) => setLists({ ...lists, customers: v })} placeholder={"acme.com\nglobex.io"} mono /></label>
            <label><Label hint="Domains or exact email addresses. Accounts marked DNC or junk in your SDR workspaces are checked automatically.">Do Not Contact</Label>
              <TextArea rows={10} value={lists.dnc} onChange={(v) => setLists({ ...lists, dnc: v })} placeholder={"competitor.com\nsomeone@example.com"} mono /></label>
          </div>
        )}
      </Modal>
    </div>
  );
}

function MenuItem({ icon: Icon, children, onClick, danger }: { icon: typeof Pencil; children: ReactNode; onClick: () => void; danger?: boolean }) {
  return (
    <button type="button" onClick={onClick} className={`flex w-full items-center gap-2.5 px-3.5 py-2 text-[13px] hover:bg-slate-50 ${danger ? "text-rose-600" : "text-slate-700"}`}>
      <Icon size={14} />{children}
    </button>
  );
}
