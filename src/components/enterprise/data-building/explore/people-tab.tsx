"use client";

import { useCallback, useState, type ReactNode } from "react";
import DbLeads, { type Lead } from "@/components/enterprise/data-building/db-leads";
import type { Ctx } from "@/components/enterprise/data-building/data-building";
import CompanyPanel from "@/components/enterprise/data-building/explore/company-panel";
import PersonPanel from "@/components/enterprise/data-building/explore/person-panel";
import { Drawer } from "@/components/enterprise/data-building/explore/drawer";

type Open = { kind: "company"; domain: string; name: string } | { kind: "person"; lead: Lead } | null;

export default function PeopleTab({ ctx, title, lists, side }: { ctx: Ctx; title: string; lists: string; side: ReactNode }) {
  const [open, setOpen] = useState<Open>(null);
  const close = useCallback(() => setOpen(null), []);
  const openCompany = (r: { domain: string; name: string }) => { if (r.domain) setOpen({ kind: "company", domain: r.domain, name: r.name }); };
  return (
    <>
      <DbLeads ctx={ctx} title={title} lists={lists} side={side} onOpenPerson={(l) => setOpen({ kind: "person", lead: l })} onOpenCompany={openCompany}
        selected={open?.kind === "person" ? `${open.lead.projectId}:${open.lead.id}` : undefined} />
      {open && (
        <Drawer onClose={close}>
          {open.kind === "company"
            ? <CompanyPanel key={open.domain} actor={ctx.actor} domain={open.domain} fallbackName={open.name} layout="drawer" onClose={close}
                onOpenCompany={(r) => openCompany(r)} />
            : <PersonPanel actor={ctx.actor} lead={open.lead} onClose={close} onOpenCompany={openCompany} />}
        </Drawer>
      )}
    </>
  );
}
