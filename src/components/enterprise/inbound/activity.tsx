"use client";

import { useState } from "react";
import { History } from "lucide-react";
import { Pagination, cx } from "@/components/enterprise/head/kit";
import { PageLoader } from "@/components/page-loader";
import { useInbound } from "@/components/enterprise/inbound/api";
import { Empty, ErrorBox, stamp } from "@/components/enterprise/inbound/ui";
import type { InCtx } from "@/components/enterprise/inbound/inbound";

type Item = { id: string; kind: string; title: string; detail: string; actor: string; enquiryId: string; at: string };
type Resp = { total: number; page: number; pages: number; items: Item[] };

const DOT: Record<string, string> = { assigned: "bg-emerald-500", qualified: "bg-emerald-500", queue: "bg-amber-500", review: "bg-amber-500", error: "bg-rose-500", disqualified: "bg-slate-400", retry: "bg-sky-500" };

export default function Activity({ ctx }: { ctx: InCtx }) {
  const [kind, setKind] = useState("");
  const [page, setPage] = useState(1);
  const { data, error, loading } = useInbound<Resp>(ctx.actor, { view: "activity", kind, page }, ctx.version);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-1.5">
        {[["", "Everything"], ["leads", "Lead outcomes"], ["config", "Configuration changes"]].map(([k, l]) => (
          <button key={k} type="button" onClick={() => { setKind(k); setPage(1); }} className={cx("h-8 px-3 rounded-lg text-[12.5px] font-semibold border", kind === k ? "bg-slate-900 text-white border-slate-900" : "bg-white text-slate-600 border-slate-200 hover:border-slate-300")}>{l}</button>
        ))}
      </div>
      {error && <ErrorBox>{error}</ErrorBox>}
      <div className="bg-white rounded-2xl border border-slate-200/80">
        {loading && !data ? <div className="p-5"><PageLoader /></div> : !data?.items.length ? (
          <Empty icon={History} title="No activity yet" body="Assignments, reviews, failures and every change to profiles, rules and lead sources are recorded here." />
        ) : (
          <>
            <ul className="divide-y divide-slate-100">
              {data.items.map((a) => (
                <li key={a.id} className="flex items-start gap-3 px-5 py-3">
                  <span className={cx("mt-1.5 w-2 h-2 rounded-full shrink-0", DOT[a.kind] || "bg-slate-300")} />
                  <div className="min-w-0 flex-1">
                    <p className="text-[13.5px] font-semibold text-slate-800">{a.title}</p>
                    {a.detail && <p className="text-[12.5px] text-slate-500">{a.detail}</p>}
                    <p className="text-[11.5px] text-slate-400 mt-0.5">{stamp(a.at)}{a.actor ? ` · ${a.actor}` : " · automatic"}</p>
                  </div>
                  {a.enquiryId && <button type="button" onClick={() => ctx.go("enquiries", { enquiry: a.enquiryId })} className="text-[12.5px] font-semibold text-[#C94C1E] hover:underline shrink-0">Open enquiry</button>}
                </li>
              ))}
            </ul>
            <div className="px-4 pb-3"><Pagination page={data.page} pages={data.pages} onChange={setPage} summary={`${data.total.toLocaleString()} events`} /></div>
          </>
        )}
      </div>
    </div>
  );
}
