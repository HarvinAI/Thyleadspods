"use client";

import { Fragment, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { datedLine, parseBody, placeholderValues, segments, type Block, type Contract, type ContractParty, type ContractSigner } from "@/lib/hr-letters/contract";
import { Mark, type Assets } from "./documents";

type Item =
  | { k: "title" }
  | { k: "dated" }
  | { k: "parties" }
  | { k: "heading"; text: string }
  | { k: "block"; b: Block }
  | { k: "sign" };

const MM = 96 / 25.4;
const PAGE_H = 297;
const TOP = 20;
const BOTTOM = 22;
const USABLE = (PAGE_H - TOP - BOTTOM) * MM;

function Inline({ text, values }: { text: string; values: Record<string, string> }) {
  return (
    <>
      {segments(text, values).map((s, i) => {
        const node = s.ph ? <span className="hr-blank">[{s.text}]</span> : s.text;
        return s.bold ? <b key={i} className="font-semibold">{node}</b> : <Fragment key={i}>{node}</Fragment>;
      })}
    </>
  );
}

function PartyCell({ label, role, p }: { label: string; role: string; p: ContractParty }) {
  return (
    <div className="flex flex-col items-center px-[5mm] py-[4.5mm] text-center leading-[1.45]">
      <p className="text-[8pt] font-semibold tracking-[0.16em] text-[#6800FF]">{label}</p>
      <p className="mt-[2.5mm] text-[10pt] font-bold">{p.name.trim() ? p.name.toUpperCase() : <span className="hr-blank">[{label === "CLIENT" ? "Client legal name" : "Contractor legal name"}]</span>}</p>
      {p.operatingAs.trim() && <p className="font-semibold">(operating as {p.operatingAs.trim()})</p>}
      <p className="mt-[1.5mm] font-semibold">{p.gst.trim() ? `(GST: ${p.gst.trim()})` : <span className="hr-blank">[GST number]</span>}</p>
      <p className="mt-[1.5mm] text-[9pt] text-[#3d3a46]">{p.address.trim() || <span className="hr-blank">[Registered address]</span>}</p>
      <p className="mt-auto pt-[2.5mm] font-semibold">(the &ldquo;{role}&rdquo;)</p>
    </div>
  );
}

function PartiesBox({ c }: { c: Contract }) {
  return (
    <div className="mb-[5mm] grid grid-cols-2 divide-x divide-[#D9CCFB] rounded-[1.5mm] border border-[#CDBDF5] bg-[#FBF9FF]">
      <PartyCell label="CLIENT" role="Client" p={c.client} />
      <PartyCell label="CONTRACTOR" role="Contractor" p={c.contractor} />
    </div>
  );
}

function SignCell({ label, p, s, a }: { label: string; p: ContractParty; s: ContractSigner; a?: Assets }) {
  return (
    <div className="flex flex-col px-[5mm] py-[4.5mm] leading-[1.45]">
      <p className="text-[8pt] font-semibold tracking-[0.16em] text-[#6800FF]">{label}</p>
      <p className="mt-[2mm] font-bold">{p.name.trim() ? p.name.toUpperCase() : "____________________"}</p>
      {p.operatingAs.trim() && <p className="font-semibold">(operating as {p.operatingAs.trim()})</p>}
      {p.gst.trim() && <p className="font-semibold">(GST: {p.gst.trim()})</p>}
      <div className="mt-auto pt-[3mm]">
      <p className="text-[#3d3a46]">Authorized Signatory:</p>
      <div className="relative h-[20mm]">
        {a?.signature && <img src={a.signature} alt="" className="absolute left-0 top-[3mm] h-[14mm]" />}
        {a?.stamp && <img src={a.stamp} alt="" className="absolute left-[28mm] top-0 h-[20mm] opacity-90" />}
      </div>
      <div className="border-t border-[#1d1b24] pt-[1.5mm]">
        <p><span className="text-[#5b5866]">Name:</span> {s.name.trim() || "____________________"}</p>
        <p><span className="text-[#5b5866]">Designation:</span> {s.designation.trim() || "____________________"}</p>
        <p><span className="text-[#5b5866]">Date:</span> ____________________</p>
      </div>
      </div>
    </div>
  );
}

function ItemView({ it, c, values, a }: { it: Item; c: Contract; values: Record<string, string>; a: Assets }) {
  switch (it.k) {
    case "title":
      return <h1 className="pb-[5mm] text-center text-[13pt] font-bold tracking-[0.02em]">{c.title}</h1>;
    case "dated": {
      const dl = datedLine(c);
      return (
        <p className="pb-[5mm] text-justify font-semibold">
          THIS {c.title} (the &ldquo;Agreement&rdquo;) is dated this {dl.day || <span className="hr-blank">[__]</span>} day of {dl.rest}.
        </p>
      );
    }
    case "parties":
      return <PartiesBox c={c} />;
    case "heading":
      return <p className="pb-[1.5mm] pt-[3.5mm] font-bold">{it.text}</p>;
    case "sign":
      return (
        <div className="pt-[8mm]">
          <p className="pb-[3mm] text-justify"><b className="font-semibold">IN WITNESS WHEREOF</b> the Parties have executed this Agreement through their authorised signatories on the date first written above.</p>
          <div className="grid grid-cols-2 divide-x divide-[#D9CCFB] rounded-[1.5mm] border border-[#CDBDF5] bg-[#FBF9FF]">
            <SignCell label="CLIENT" p={c.client} s={c.clientSigner} />
            <SignCell label="CONTRACTOR" p={c.contractor} s={c.signer} a={a} />
          </div>
        </div>
      );
    case "block": {
      const b = it.b;
      if (b.t === "num" || b.t === "letter") {
        return (
          <div className="flex gap-[3mm] pb-[2.2mm] text-justify">
            <span className="w-[6mm] shrink-0">{b.t === "num" ? `${b.n}.` : `${b.mark}.`}</span>
            <p className="min-w-0 flex-1"><Inline text={b.text} values={values} /></p>
          </div>
        );
      }
      if (b.t === "li") {
        return (
          <div className={`flex gap-[2.5mm] pb-[1.2mm] text-justify ${b.level ? "pl-[17mm]" : "pl-[9mm]"}`}>
            <span className="shrink-0">{b.level ? "◦" : "•"}</span>
            <p className="min-w-0 flex-1"><Inline text={b.text} values={values} /></p>
          </div>
        );
      }
      if (b.t === "sub") {
        return (
          <div className="flex gap-[2.5mm] pb-[0.8mm] pl-[9mm] pt-[1mm] font-semibold">
            <span className="shrink-0">•</span>
            <p><Inline text={b.text} values={values} /></p>
          </div>
        );
      }
      return <p className="pb-[2.2mm] pl-[9mm] text-justify"><Inline text={b.text} values={values} /></p>;
    }
  }
}

function buildItems(c: Contract): Item[] {
  const items: Item[] = [
    { k: "title" },
    { k: "dated" },
    { k: "parties" },
  ];
  let n = 0;
  for (const s of c.sections) {
    if (s.heading.trim()) items.push({ k: "heading", text: s.heading.trim() });
    const { blocks, next } = parseBody(s.body, n);
    n = next;
    for (const b of blocks) items.push({ k: "block", b });
  }
  items.push({ k: "sign" });
  return items;
}

const BODY_CLS = "w-[170mm] text-[9.6pt] leading-[1.55] text-[#1d1b24] font-[family-name:Poppins,sans-serif]";

function paginate(items: Item[], heights: number[]): number[][] {
  const pages: number[][] = [[]];
  let used = 0;
  for (let i = 0; i < items.length; i++) {
    const h = heights[i] || 0;
    const sticky = items[i].k === "heading" || (items[i].k === "block" && (items[i] as { b: Block }).b.t === "sub");
    const need = sticky && i + 1 < items.length ? h + (heights[i + 1] || 0) : h;
    if (used > 0 && used + need > USABLE) {
      pages.push([]);
      used = 0;
    }
    pages[pages.length - 1].push(i);
    used += h;
  }
  return pages;
}

export function ContractPages({ c, a }: { c: Contract; a: Assets }) {
  const items = useMemo(() => buildItems(c), [c]);
  const values = useMemo(() => placeholderValues(c), [c]);
  const measureRef = useRef<HTMLDivElement>(null);
  const [layout, setLayout] = useState<{ items: Item[]; pages: number[][] }>(() => ({ items, pages: [items.map((_, i) => i)] }));
  const pages = layout.items === items ? layout.pages : [items.map((_, i) => i)];
  const mounted = typeof document !== "undefined";

  useLayoutEffect(() => {
    const el = measureRef.current;
    if (!el) return;
    const run = () => {
      const kids = Array.from(el.children) as HTMLElement[];
      const heights = kids.map((k) => k.getBoundingClientRect().height);
      setLayout({ items, pages: paginate(items, heights) });
    };
    run();
    const fonts = (document as Document & { fonts?: FontFaceSet }).fonts;
    fonts?.ready.then(run).catch(() => {});
  }, [items, values, a]);

  return (
    <>
      {mounted && createPortal(
        <div aria-hidden className="theme-static pointer-events-none fixed left-[-10000px] top-0 invisible">
          <div ref={measureRef} className={BODY_CLS}>
            {items.map((it, i) => <div key={i} className="flow-root"><ItemView it={it} c={c} values={values} a={a} /></div>)}
          </div>
        </div>,
        document.body,
      )}
      {pages.map((idxs, p) => (
        <div key={p} className="hr-sheet theme-static relative h-[297mm] w-[210mm] overflow-hidden bg-[#ffffff] text-[#1d1b24]">
          <div className="absolute inset-x-[20mm] top-[9mm] flex items-center justify-between text-[7pt] tracking-[0.12em] text-[#8a8794]">
            <span>{c.title}</span>
            <span className="flex items-center gap-[1.5mm] text-[8pt] font-semibold tracking-normal text-[#2B1A55]">
              <span className="flex h-[4.5mm] w-[4.5mm] items-center justify-center rounded-[1mm] bg-[#6800FF]"><Mark className="h-[2.8mm] w-[2.8mm] text-[#ffffff]" /></span>
              Thyleads
            </span>
          </div>
          <div className={`absolute left-[20mm] ${BODY_CLS}`} style={{ top: `${TOP}mm` }}>
            {idxs.map((i) => <div key={i} className="flow-root"><ItemView it={items[i]} c={c} values={values} a={a} /></div>)}
          </div>
          <div className="absolute inset-x-[20mm] bottom-[9mm] flex items-center justify-between border-t border-[#d9d6e0] pt-[2mm] text-[7pt] text-[#6b6875]">
            <span>Thyleads Pvt Ltd.</span>
            <span>Page {p + 1} of {pages.length}</span>
          </div>
        </div>
      ))}
    </>
  );
}
