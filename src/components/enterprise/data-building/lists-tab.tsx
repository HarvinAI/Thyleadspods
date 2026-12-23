"use client";

import { createPortal } from "react-dom";
import { useSearchParams } from "next/navigation";
import { ListChecks } from "lucide-react";
import BuildWizard from "@/components/enterprise/data-building/build-wizard";
import type { Ctx } from "@/components/enterprise/data-building/data-building";

export default function ListsTab({ ctx }: { ctx: Ctx }) {
  const params = useSearchParams();
  const list = params.get("list") || "";
  const view = params.get("view") || "";
  return (
    <section>
      {ctx.headerLeft && createPortal(
        <h1 className="flex items-center gap-2 text-[20px] leading-tight font-semibold tracking-tight text-slate-900"><ListChecks size={19} />Lists</h1>, ctx.headerLeft)}
      <BuildWizard key={`${list}:${view}`} ctx={ctx} embedded listsOnly journey="generate" onExit={() => ctx.go("overview")} onStarted={(id) => ctx.go("builds", { list: id })} />
    </section>
  );
}
