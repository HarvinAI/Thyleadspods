"use client";

import { useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, Copy, FlaskConical, MoreHorizontal, Pencil, Plus, Power, Route, Trash2 } from "lucide-react";
import { Avatar, Table, Td, cx } from "@/components/enterprise/head/kit";
import { PageLoader } from "@/components/page-loader";
import { useInbound, usePost } from "@/components/enterprise/inbound/api";
import { Btn, Confirm, Empty, ErrorBox, Label, Select, StatusBadge, Toggle, ago } from "@/components/enterprise/inbound/ui";
import { describe, type Condition } from "@/lib/enterprise/inbound/fields";
import type { Sdr, SettingsDto } from "@/lib/enterprise/inbound/route";
import type { InCtx } from "@/components/enterprise/inbound/inbound";

export type RuleRow = { id: string; name: string; order: number; status: string; conditions: Condition[]; sdrs: string[]; distribution: "round_robin" | "queue"; unavailable: "fallback" | "next_rule"; assigned30: number; updatedAt: string; updatedBy: string };
export type RoutingResp = { rules: RuleRow[]; settings: SettingsDto; sdrs: Array<Sdr & { assigned30: number }> };

export const DIST_LABEL = { round_robin: "Round robin", queue: "Queue (longest waiting)" } as const;

export default function Routing({ ctx }: { ctx: InCtx }) {
  const { data, error, loading } = useInbound<RoutingResp>(ctx.actor, { view: "routing" }, ctx.version);
  const post = usePost(ctx.actor);
  const [menu, setMenu] = useState("");
  const [confirm, setConfirm] = useState<{ kind: "enable" | "disable" | "delete"; r: RuleRow } | null>(null);
  const [busy, setBusy] = useState("");
  const [settings, setSettings] = useState<SettingsDto | null>(null);
  const s = settings || data?.settings || null;
  const dirty = !!settings && JSON.stringify(settings) !== JSON.stringify(data?.settings);
  const names = new Map((data?.sdrs || []).map((x) => [x.email, x.name]));

  const run = async () => {
    if (!confirm) return;
    setBusy("confirm");
    const r = confirm.kind === "delete" ? await post("deleteRule", { id: confirm.r.id }) : await post("ruleStatus", { id: confirm.r.id, status: confirm.kind === "enable" ? "enabled" : "disabled" });
    setBusy(""); setConfirm(null);
    ctx.say(!r.error, r.error || (confirm.kind === "delete" ? "Rule deleted" : confirm.kind === "enable" ? "Rule activated" : "Rule deactivated"));
    ctx.refresh();
  };
  const move = async (i: number, d: -1 | 1) => {
    if (!data) return;
    const ids = data.rules.map((r) => r.id);
    const j = i + d;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    setBusy(`move${i}`);
    const r = await post("reorderRules", { ids });
    setBusy("");
    if (r.error) ctx.say(false, r.error);
    ctx.refresh();
  };
  const dup = async (r: RuleRow) => { const x = await post<{ id?: string }>("duplicateRule", { id: r.id }); ctx.say(!x.error, x.error || "Rule duplicated as a draft"); ctx.refresh(); };
  const saveSettings = async () => {
    if (!settings) return;
    setBusy("settings");
    const r = await post("saveSettings", { settings });
    setBusy("");
    ctx.say(!r.error, r.error || "Routing settings saved");
    if (!r.error) { setSettings(null); ctx.refresh(); }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[18px] font-bold text-slate-900">Routing rules</h2>
          <p className="text-[13px] text-slate-500">Rules run from top to bottom. The first rule that matches a lead assigns its SDR.</p>
        </div>
        <div className="flex gap-2">
          <Btn icon={FlaskConical} onClick={() => ctx.go("routing", { test: "1" })}>Test routing</Btn>
          <Btn variant="primary" icon={Plus} onClick={() => ctx.go("routing", { rule: "new" })}>New rule</Btn>
        </div>
      </div>

      {error && <ErrorBox>{error}</ErrorBox>}
      <div className="bg-white rounded-2xl border border-slate-200/80">
        {loading && !data ? <div className="p-5"><PageLoader /></div> : !data?.rules.length ? (
          <Empty icon={Route} title="No routing rules yet" body="Create a rule such as “Region equals North India → Asha and Rahul, round robin”. Until then, qualified leads go to the fallback below."
            action={<Btn variant="primary" icon={Plus} onClick={() => ctx.go("routing", { rule: "new" })}>New rule</Btn>} />
        ) : (
          <Table head={["#", "Rule", "Conditions", "Eligible SDRs", "Distribution", "Status", "Assigned (30d)", "Last updated", ""]}>
            {data.rules.map((r, i) => (
              <tr key={r.id} className="hover:bg-slate-50 cursor-pointer" onClick={() => ctx.go("routing", { rule: r.id })}>
                <Td>
                  <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                    <span className="w-5 text-center font-bold text-slate-500 tabular-nums">{r.order}</span>
                    <div className="flex flex-col">
                      <button type="button" aria-label="Move up" disabled={i === 0 || !!busy} onClick={() => move(i, -1)} className="text-slate-400 hover:text-slate-800 disabled:opacity-30"><ArrowUp size={12} /></button>
                      <button type="button" aria-label="Move down" disabled={i === data.rules.length - 1 || !!busy} onClick={() => move(i, 1)} className="text-slate-400 hover:text-slate-800 disabled:opacity-30"><ArrowDown size={12} /></button>
                    </div>
                  </div>
                </Td>
                <Td className="font-semibold text-slate-800">{r.name}</Td>
                <Td className="whitespace-normal max-w-[300px] text-[12.5px]">{r.conditions.map(describe).join(" AND ") || <span className="text-slate-400">No conditions</span>}</Td>
                <Td>
                  <div className="flex items-center">
                    {r.sdrs.slice(0, 4).map((e) => <span key={e} title={names.get(e) || e} className="-ml-1.5 first:ml-0 ring-2 ring-white rounded-full"><Avatar name={names.get(e) || e} size={26} /></span>)}
                    <span className="ml-2 text-[12.5px] text-slate-600">{r.sdrs.length === 1 ? names.get(r.sdrs[0]) || r.sdrs[0] : `${r.sdrs.length} SDRs`}</span>
                  </div>
                </Td>
                <Td>{DIST_LABEL[r.distribution]}</Td>
                <Td><StatusBadge status={r.status} /></Td>
                <Td className="tabular-nums">{r.assigned30}</Td>
                <Td className="text-slate-500">{ago(r.updatedAt)}</Td>
                <Td className="text-right">
                  <div className="relative inline-block" onClick={(e) => e.stopPropagation()}>
                    <button type="button" aria-label="Actions" onClick={() => setMenu(menu === r.id ? "" : r.id)} className="w-8 h-8 rounded-lg grid place-items-center text-slate-500 hover:bg-slate-100"><MoreHorizontal size={16} /></button>
                    {menu === r.id && (
                      <>
                        <div className="fixed inset-0 z-30" onClick={() => setMenu("")} />
                        <div className="absolute right-0 z-40 mt-1 w-44 bg-white border border-slate-200 rounded-xl shadow-lg py-1 text-left">
                          <Item icon={Pencil} onClick={() => { setMenu(""); ctx.go("routing", { rule: r.id }); }}>Edit</Item>
                          <Item icon={Power} onClick={() => { setMenu(""); setConfirm({ kind: r.status === "enabled" ? "disable" : "enable", r }); }}>{r.status === "enabled" ? "Deactivate" : "Activate"}</Item>
                          <Item icon={Copy} onClick={() => { setMenu(""); dup(r); }}>Duplicate</Item>
                          <Item icon={Trash2} danger onClick={() => { setMenu(""); setConfirm({ kind: "delete", r }); }}>Delete</Item>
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

      {s && data && (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 items-start">
          <section className="bg-white rounded-2xl border border-slate-200/80 p-5 space-y-4">
            <div>
              <h3 className="text-[15px] font-bold text-slate-900">Owner match and fallback</h3>
              <p className="text-[12.5px] text-slate-500">Choose what happens to leads that no rule can place. Leads are never dropped.</p>
            </div>
            <label className="flex items-start gap-3 rounded-xl border border-slate-200 px-3.5 py-3">
              <Toggle on={s.ownerFirst} onChange={(v) => setSettings({ ...s, ownerFirst: v })} label="Existing account owner first" />
              <span><span className="block text-[13px] font-semibold text-slate-800">Route to the existing account owner first</span><span className="block text-[12px] text-slate-500">If the lead&apos;s company is already in an SDR&apos;s workspace, that SDR receives it before any rules run.</span></span>
            </label>
            <div>
              <Label hint="Used when no rule matches, or a matching rule has no available SDR.">Fallback</Label>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {([["manager_queue", "Manager queue", "Assign it manually from Enquiries"], ["sdr", "A specific SDR", "Send all unmatched leads to one SDR"]] as const).map(([k, l, d]) => (
                  <button key={k} type="button" onClick={() => setSettings({ ...s, fallback: k })}
                    className={cx("text-left rounded-xl border px-3.5 py-3", s.fallback === k ? "border-[var(--select-border)] bg-[var(--select-soft)]" : "border-slate-200 hover:border-slate-300")}>
                    <span className="block text-[13px] font-semibold text-slate-800">{l}</span><span className="block text-[12px] text-slate-500">{d}</span>
                  </button>
                ))}
              </div>
              {s.fallback === "sdr" && <Select className="mt-2" value={s.fallbackSdr} onChange={(v) => setSettings({ ...s, fallbackSdr: v })} placeholder="Choose the fallback SDR" options={data.sdrs.map((x) => ({ value: x.email, label: x.name }))} />}
            </div>
            <div className="flex justify-end gap-2">
              {dirty && <Btn onClick={() => setSettings(null)}>Discard</Btn>}
              <Btn variant="primary" disabled={!dirty} busy={busy === "settings"} onClick={saveSettings}>Save settings</Btn>
            </div>
          </section>

          <section className="bg-white rounded-2xl border border-slate-200/80 p-5">
            <div className="flex items-start justify-between gap-3 mb-3">
              <div>
                <h3 className="text-[15px] font-bold text-slate-900">SDR availability</h3>
                <p className="text-[12.5px] text-slate-500">Paused SDRs are skipped by all rules, such as while on leave. Save settings to apply changes.</p>
              </div>
            </div>
            {data.sdrs.length === 0 ? <p className="text-[13px] text-slate-500">No SDRs on your team yet. Invite them from Team settings.</p> : (
              <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                {data.sdrs.map((x) => {
                  const paused = s.pausedSdrs.includes(x.email);
                  return (
                    <li key={x.email} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                      <span className="flex items-center gap-3 min-w-0"><Avatar name={x.name} size={30} />
                        <span className="min-w-0"><span className="block text-[13px] font-semibold text-slate-800 truncate">{x.name}</span><span className="block text-[12px] text-slate-500 truncate">{[x.region, `${x.assigned30} inbound in 30 days`].filter(Boolean).join(" · ")}</span></span>
                      </span>
                      <label className="flex items-center gap-2 text-[12.5px] text-slate-600">{paused ? "Paused" : "Available"}
                        <Toggle on={!paused} onChange={(on) => setSettings({ ...s, pausedSdrs: on ? s.pausedSdrs.filter((e) => e !== x.email) : [...s.pausedSdrs, x.email] })} label={`${x.name} available`} /></label>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      )}

      <Confirm open={!!confirm} busy={busy === "confirm"} onClose={() => setConfirm(null)} onConfirm={run} tone={confirm?.kind === "enable" ? "primary" : "danger"}
        title={confirm?.kind === "enable" ? `Activate "${confirm.r.name}"?` : confirm?.kind === "disable" ? `Deactivate "${confirm?.r.name}"?` : `Delete "${confirm?.r.name}"?`}
        confirm={confirm?.kind === "enable" ? "Activate" : confirm?.kind === "disable" ? "Deactivate" : "Delete"}
        body={confirm?.kind === "enable" ? "Qualified leads that match this rule will be assigned to its SDRs immediately, and the SDRs will be notified." : confirm?.kind === "disable" ? "Leads that would have matched will go to the next rule or the fallback." : "This can't be undone. Leads already assigned by this rule stay with their SDRs."} />
    </div>
  );
}

function Item({ icon: Icon, children, onClick, danger }: { icon: typeof Pencil; children: ReactNode; onClick: () => void; danger?: boolean }) {
  return <button type="button" onClick={onClick} className={`flex w-full items-center gap-2.5 px-3.5 py-2 text-[13px] hover:bg-slate-50 ${danger ? "text-rose-600" : "text-slate-700"}`}><Icon size={14} />{children}</button>;
}
