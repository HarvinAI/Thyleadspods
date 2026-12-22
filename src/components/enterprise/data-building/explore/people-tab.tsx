"use client";

import { useCallback, useState } from "react";
import DbLeads, { type Lead } from "@/components/enterprise/data-building/db-leads";
import type { Ctx } from "@/components/enterprise/data-building/data-building";
import CompanyPanel from "@/components/enterprise/data-building/explore/company-panel";
import PersonPanel from "@/components/enterprise/data-building/explore/person-panel";
import { Drawer } from "@/components/enterprise/data-building/explore/explore";

type Open = { kind: "company"; domain: string; name: string } | { kind: "person"; lead: Lead } | null;

export default function PeopleTab({ ctx }: { ctx: Ctx }) {
  const [open, setOpen] = useState<Open>(null);
  const close = useCallback(() => setOpen(null), []);
  const openCompany = (r: { domain: string; name: string }) => { if (r.domain) setOpen({ kind: "company", domain: r.domain, name: r.name }); };
  return (
    <>
      <DbLeads ctx={ctx} onOpenPerson={(l) => setOpen({ kind: "person", lead: l })} onOpenCompany={openCompany}
        selected={open?.kind === "person" ? `${open.lead.projectId}:${open.lead.id}` : undefined} />
      {open && (
        <Drawer onClose={close}>
          {open.kind === "company"
            ? <CompanyPanel key={open.domain} actor={ctx.actor} domain={open.domain} fallbackName={open.name} layout="drawer" onClose={close}
                onOpenCompany={(r) => openCompany(r)} onUseLookalike={(c) => { close(); ctx.go("overview", { how: "lookalike", lookalike: c.domain }); }} />
            : <PersonPanel actor={ctx.actor} lead={open.lead} onClose={close} onOpenCompany={openCompany} />}
        </Drawer>
      )}
    </>
  );
}
