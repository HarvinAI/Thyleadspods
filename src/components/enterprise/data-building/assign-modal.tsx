"use client";

import { Dropdown } from "@/components/enterprise/data-building/dropdown";
import { useEffect, useState } from "react";
import { Avatar, cx } from "@/components/enterprise/head/kit";
import { GhostBtn, Modal, PrimaryBtn } from "@/components/enterprise/sdr/accounts/ui";
import { dbPost } from "@/components/enterprise/data-building/shared";
import type { Ctx } from "@/components/enterprise/data-building/data-building";

export type AssignRow = { projectId: string; domain: string; name?: string };
type Person = { email: string; name: string };
type UserRow = { email: string; name?: string; accountType?: string; entRole?: string; rosterOnly?: boolean; status?: string };

export function useMembers(actor: string): Person[] | null {
  const [people, setPeople] = useState<Person[] | null>(null);
  useEffect(() => {
    if (!actor) return;
    let off = false;
    fetch(`/api/users?actor=${encodeURIComponent(actor)}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { users?: UserRow[] } | null) => {
        if (off) return;
        const list = (j?.users || []).filter((u) => u.accountType === "enterprise" && u.entRole === "sdr" && !u.rosterOnly && u.status !== "rejected")
          .map((u) => ({ email: u.email.toLowerCase(), name: u.name || u.email }))
          .sort((a, b) => a.name.localeCompare(b.name));
        setPeople(list);
      })
      .catch(() => { if (!off) setPeople([]); });
    return () => { off = true; };
  }, [actor]);
  return people;
}

export default function AssignModal({ ctx, rows, onClose, onDone }: { ctx: Ctx; rows: AssignRow[]; onClose: () => void; onDone: () => void }) {
  const members = useMembers(ctx.actor);
  const [mode, setMode] = useState<"one" | "distribute">("one");
  const [pick, setPick] = useState("");
  const [team, setTeam] = useState<string[] | null>(null);
  const [notify, setNotify] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const owner = pick || members?.[0]?.email || "";
  const chosen = team ?? (members || []).map((m) => m.email);

  async function go() {
    setErr("");
    if (mode === "one" && !owner) { setErr("Select a team member."); return; }
    if (mode === "distribute" && chosen.length === 0) { setErr("Select at least one team member."); return; }
    setBusy(true);
    const r = await dbPost(ctx.actor, { action: "assign", mode, sdr: owner, sdrs: chosen, strategy: "balance", stakeholders: true, notify, items: rows.map((x) => ({ projectId: x.projectId, domain: x.domain, name: x.name || "" })) });
    setBusy(false);
    if (!r.ok) { setErr(String(r.json.error || "Couldn't assign these companies. Try again.")); return; }
    ctx.say(true, String(r.json.message || "Assigned."));
    onDone();
  }

  const count = `${rows.length.toLocaleString()} compan${rows.length === 1 ? "y" : "ies"}`;
  return (
    <Modal title={`Assign ${count}`} subtitle="Assigned companies appear on each member's Home page." onClose={onClose} width={560}
      footer={<><GhostBtn onClick={onClose}>Cancel</GhostBtn><PrimaryBtn busy={busy} onClick={go} disabled={!members?.length}>Assign</PrimaryBtn></>}>
      {members === null ? (
        <div className="space-y-2" aria-busy>{Array.from({ length: 3 }).map((_, i) => <div key={i} className="h-10 rounded-lg skln" />)}</div>
      ) : members.length === 0 ? (
        <p className="text-[13.5px] text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2.5">Your team has no members yet. Invite them from Team Settings first.</p>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_220px] gap-x-5 gap-y-3 items-center">
            <label className="flex items-center gap-3 cursor-pointer"><input type="radio" checked={mode === "one"} onChange={() => setMode("one")} className="w-[18px] h-[18px] accent-[var(--select)]" /><span className="text-[14px] font-medium text-slate-800">{rows.length === 1 ? "Assign to" : "Assign all to one member"}</span></label>
            <Dropdown value={owner} onChange={setPick} disabled={mode !== "one"} ariaLabel="Member" className="rounded-xl" options={[...members.map((m) => ({ value: m.email, label: m.name })), { value: "unassigned", label: "Unassigned" }]} />
            {rows.length > 1 && <label className="flex items-start gap-3 cursor-pointer sm:col-span-2"><input type="radio" checked={mode === "distribute"} onChange={() => setMode("distribute")} className="w-[18px] h-[18px] mt-0.5 accent-[var(--select)]" />
              <span><span className="block text-[14px] font-medium text-slate-800">Distribute across members</span><span className="block text-[12.5px] text-slate-500">Each company goes to the member with the fewest assigned</span></span></label>}
          </div>
          {mode === "distribute" && (
            <div className="flex flex-wrap gap-2">
              {members.map((m) => {
                const on = chosen.includes(m.email);
                return <button key={m.email} type="button" aria-pressed={on} onClick={() => setTeam(on ? chosen.filter((x) => x !== m.email) : [...chosen, m.email])}
                  className={cx("inline-flex items-center gap-2 h-9 pl-1.5 pr-3 rounded-full border text-[13px] font-medium", on ? "border-[#E9C3C8] bg-[var(--select-soft)] text-[var(--select)]" : "border-slate-200 text-slate-500")}>
                  <Avatar name={m.name} size={24} />{m.name}</button>;
              })}
            </div>
          )}
          <label className="flex items-center gap-2.5 text-[13px] text-slate-700 cursor-pointer">
            <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} className="w-4 h-4 accent-[var(--select)]" />
            Notify assigned members
          </label>
          {err && <p className="text-[12.5px] text-rose-600">{err}</p>}
        </div>
      )}
    </Modal>
  );
}
