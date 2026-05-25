"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ClipboardCheck, FileText, Download, Trash2, Loader2, Check, FilePlus, FolderOpen, AlertCircle, FileSpreadsheet, FileImage, File as FileIcon, CheckCircle2 } from "lucide-react";

export type OnboardingStatus = "draft" | "sent" | "in_progress" | "submitted";

export type ProjectDocument = {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  category: string;
  description: string;
  uploadedBy: string;
  uploadedByRole: string;
  uploadedAt: string;
  updatedAt: string;
};

const DOC_CATEGORIES = [
  { value: "contract", label: "Contract / MSA", color: "violet" },
  { value: "brief", label: "Project Brief", color: "sky" },
  { value: "icp", label: "ICP / Targeting", color: "emerald" },
  { value: "collateral", label: "Sales Collateral", color: "amber" },
  { value: "branding", label: "Branding", color: "rose" },
  { value: "general", label: "Other", color: "slate" },
] as const;

function categoryStyle(cat: string): { bg: string; text: string; border: string; dot: string } {
  const found = DOC_CATEGORIES.find((c) => c.value === cat);
  const color = found?.color || "slate";
  const map: Record<string, { bg: string; text: string; border: string; dot: string }> = {
    violet: { bg: "bg-violet-50", text: "text-violet-700", border: "border-violet-200", dot: "bg-violet-500" },
    sky: { bg: "bg-sky-50", text: "text-sky-700", border: "border-sky-200", dot: "bg-sky-500" },
    emerald: { bg: "bg-emerald-50", text: "text-emerald-700", border: "border-emerald-200", dot: "bg-emerald-500" },
    amber: { bg: "bg-amber-50", text: "text-amber-700", border: "border-amber-200", dot: "bg-amber-500" },
    rose: { bg: "bg-rose-50", text: "text-rose-700", border: "border-rose-200", dot: "bg-rose-500" },
    slate: { bg: "bg-slate-50", text: "text-slate-700", border: "border-slate-200", dot: "bg-slate-400" },
  };
  return map[color];
}

function fileIconFor(mime: string) {
  if (!mime) return FileIcon;
  if (mime.startsWith("image/")) return FileImage;
  if (mime.includes("spreadsheet") || mime.includes("excel") || mime.includes("csv")) return FileSpreadsheet;
  if (mime === "application/pdf" || mime.includes("word") || mime.includes("document") || mime.startsWith("text/")) return FileText;
  return FileIcon;
}

function fmtBytes(n: number): string {
  if (!n) return "0 B";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}

function fmtDate(iso: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export default function ClientOnboardingTab({
  projectId,
  clientName,
  actorEmail,
  intakeStatus,
  onOpenIntake,
  intakeFlash,
  formContent,
}: {
  projectId: string;
  clientName: string;
  actorEmail: string;
  intakeStatus: OnboardingStatus | null;
  onOpenIntake?: () => void;
  intakeFlash?: string;
  formContent?: React.ReactNode;
}) {
  const [documents, setDocuments] = useState<ProjectDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const [category, setCategory] = useState<string>("general");
  const [description, setDescription] = useState("");
  const [deleting, setDeleting] = useState<string | null>(null);
  const [view, setView] = useState<"onboarding" | "documents">("onboarding");
  const inputRef = useRef<HTMLInputElement | null>(null);

  const fetchDocs = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/portal/documents?projectId=${encodeURIComponent(projectId)}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) { setError(json.error || "Failed to load documents"); return; }
      setDocuments(json.documents || []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Network error");
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => { void fetchDocs(); }, [fetchDocs]);

  async function uploadFiles(files: FileList | File[]) {
    setUploadError("");
    const arr = Array.from(files);
    if (arr.length === 0) return;
    setUploading(true);
    try {
      for (const file of arr) {
        const fd = new FormData();
        fd.set("projectId", projectId);
        fd.set("actor", actorEmail);
        fd.set("category", category);
        fd.set("description", description);
        fd.set("file", file);
        const res = await fetch("/api/portal/documents", { method: "POST", body: fd });
        const json = await res.json();
        if (!res.ok) {
          setUploadError(json.error || `Upload failed for ${file.name}`);
          break;
        }
      }
      setDescription("");
      await fetchDocs();
    } catch (e) {
      setUploadError(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  }

  async function deleteDoc(id: string) {
    if (!confirm("Delete this document? This cannot be undone.")) return;
    setDeleting(id);
    try {
      const res = await fetch(`/api/portal/documents/${id}`, { method: "DELETE" });
      if (res.ok) setDocuments((prev) => prev.filter((d) => d.id !== id));
    } finally {
      setDeleting(null);
    }
  }

  return (
    <div className="space-y-4">
      {/* Compact Salesforce-style header with sub-nav */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-3.5 flex items-center gap-4 border-b border-slate-100">
          <div className="w-10 h-10 rounded-lg bg-[#6800FF] text-white flex items-center justify-center shrink-0">
            <ClipboardCheck size={16} />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Documents / Details</p>
            <h2 className="text-[16px] font-bold text-slate-900 truncate">{clientName}</h2>
          </div>
          <div className="hidden md:flex items-center gap-2 shrink-0">
            <Stat label="Form" value={intakeStatus === "submitted" ? "Submitted" : intakeStatus === "in_progress" ? "In progress" : "Not started"} tone={intakeStatus === "submitted" ? "emerald" : intakeStatus === "in_progress" ? "amber" : "slate"} />
            <Stat label="Docs" value={`${documents.length}`} tone={documents.length > 0 ? "violet" : "slate"} />
          </div>
        </div>
        <div className="px-3 py-2 bg-slate-50/60 flex items-center gap-1">
          <SubNav active={view === "onboarding"} onClick={() => setView("onboarding")} icon={ClipboardCheck} label="Onboarding" />
          <SubNav active={view === "documents"} onClick={() => setView("documents")} icon={FolderOpen} label="Project Document Upload" badge={documents.length} />
        </div>
      </section>

      {intakeFlash && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[12px] text-emerald-800 flex items-center gap-2">
          <CheckCircle2 size={13} /> {intakeFlash}
        </div>
      )}

      {view === "onboarding" ? (
        formContent ?? <OnboardingFormSection intakeStatus={intakeStatus} onOpenIntake={onOpenIntake || (() => undefined)} />
      ) : (
        <DocumentsSection
          documents={documents}
          loading={loading}
          error={error}
          uploading={uploading}
          uploadError={uploadError}
          dragOver={dragOver}
          setDragOver={setDragOver}
          category={category}
          setCategory={setCategory}
          description={description}
          setDescription={setDescription}
          deleting={deleting}
          onUpload={uploadFiles}
          onDelete={deleteDoc}
          inputRef={inputRef}
        />
      )}
    </div>
  );
}

function SubNav({ active, onClick, icon: Icon, label, badge }: {
  active: boolean;
  onClick: () => void;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  label: string;
  badge?: number;
}) {
  return (
    <button
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold rounded-md transition-colors ${
        active ? "bg-white text-[#6800FF] shadow-sm border border-slate-200" : "text-slate-600 hover:text-slate-900 hover:bg-white/70"
      }`}
    >
      <Icon size={13} />
      {label}
      {badge !== undefined && badge > 0 && (
        <span className={`text-[10px] font-bold tabular-nums px-1.5 py-0.5 rounded-full ${active ? "bg-[#f0e6ff] text-[#6800FF]" : "bg-slate-200 text-slate-600"}`}>
          {badge}
        </span>
      )}
    </button>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone: "emerald" | "amber" | "violet" | "slate" }) {
  const cls =
    tone === "emerald" ? "bg-emerald-50 text-emerald-700 border-emerald-200" :
    tone === "amber" ? "bg-amber-50 text-amber-700 border-amber-200" :
    tone === "violet" ? "bg-violet-50 text-[#6800FF] border-violet-200" :
    "bg-slate-50 text-slate-600 border-slate-200";
  return (
    <div className={`rounded-lg border ${cls} px-3 py-1.5 min-w-[110px]`}>
      <p className="text-[9.5px] font-bold uppercase tracking-wider opacity-70">{label}</p>
      <p className="text-[13px] font-bold leading-none mt-0.5">{value}</p>
    </div>
  );
}

function OnboardingFormSection({ intakeStatus, onOpenIntake }: { intakeStatus: OnboardingStatus | null; onOpenIntake: () => void }) {
  const submitted = intakeStatus === "submitted";
  const inProgress = intakeStatus === "in_progress";
  return (
    <section className="bg-white border border-slate-200 rounded-xl">
      <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
        <div>
          <h3 className="text-[14px] font-bold text-slate-900 flex items-center gap-2">
            <ClipboardCheck size={14} className="text-[#6800FF]" /> Onboarding Form
          </h3>
          <p className="text-[11.5px] text-slate-500 mt-0.5">
            {submitted ? "You've submitted your form. Click below to review or update." : "A short multi-section intake. Section A is ~30 min; Sections B & C can be filled over the next 1-2 weeks."}
          </p>
        </div>
        <button
          onClick={onOpenIntake}
          className={`inline-flex items-center gap-1.5 px-4 py-2 text-[12.5px] font-semibold rounded-lg shrink-0 transition-colors ${
            submitted ? "text-emerald-700 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100" : "text-white bg-[#6800FF] hover:bg-[#5800DD]"
          }`}
        >
          {submitted ? <><Check size={13} /> Review answers</> : inProgress ? "Continue form" : "Open form"}
        </button>
      </div>
      <div className="p-6 space-y-3">
        <FormRow icon={ClipboardCheck} title="Section A — Essentials" sub="Company, contacts, GTM motion, ICP basics. ~30 min." />
        <FormRow icon={FileText} title="Section B — Detailed targeting" sub="Personas, geographies, sequencing preferences. ~1 hour." />
        <FormRow icon={CheckCircle2} title="Section C — Operational handoff" sub="Mailbox preferences, CRM connection, weekly cadence. ~30 min." />
      </div>
    </section>
  );
}

function FormRow({ icon: Icon, title, sub }: { icon: React.ComponentType<{ size?: number; className?: string }>; title: string; sub: string }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50/50 p-3.5 flex items-start gap-3">
      <div className="w-8 h-8 rounded-md bg-[#6800FF] text-white flex items-center justify-center shrink-0">
        <Icon size={14} />
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-[12.5px] font-bold text-slate-800">{title}</p>
        <p className="text-[11.5px] text-slate-500 leading-relaxed mt-0.5">{sub}</p>
      </div>
    </div>
  );
}

function DocumentsSection(props: {
  documents: ProjectDocument[];
  loading: boolean;
  error: string;
  uploading: boolean;
  uploadError: string;
  dragOver: boolean;
  setDragOver: (v: boolean) => void;
  category: string;
  setCategory: (v: string) => void;
  description: string;
  setDescription: (v: string) => void;
  deleting: string | null;
  onUpload: (files: FileList | File[]) => void | Promise<void>;
  onDelete: (id: string) => void;
  inputRef: React.RefObject<HTMLInputElement | null>;
}) {
  const { documents, loading, error, uploading, uploadError, dragOver, setDragOver, category, setCategory, description, setDescription, deleting, onUpload, onDelete, inputRef } = props;
  return (
    <section className="bg-white border border-slate-200 rounded-xl">
      <div className="px-5 py-4 border-b border-slate-100">
        <h3 className="text-[14px] font-bold text-slate-900 flex items-center gap-2">
          <FolderOpen size={14} className="text-[#6800FF]" /> Project Documents
          <span className="text-[11px] font-medium text-slate-400">({documents.length})</span>
        </h3>
        <p className="text-[11.5px] text-slate-500 mt-0.5">Contracts, briefs, ICP, branding. Max 10 MB per file.</p>
      </div>

      <div className="px-5 pt-4 pb-3 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF]"
          >
            {DOC_CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>{c.label}</option>
            ))}
          </select>
          <input
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Description (optional)"
            className="md:col-span-2 w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF]"
          />
        </div>

        <div
          onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            if (e.dataTransfer.files.length > 0) void onUpload(e.dataTransfer.files);
          }}
          onClick={() => inputRef.current?.click()}
          className={`border-2 border-dashed rounded-xl px-6 py-8 text-center cursor-pointer transition-colors ${
            dragOver ? "border-[#6800FF] bg-violet-50" : "border-slate-300 bg-slate-50/40 hover:border-[#6800FF] hover:bg-violet-50/40"
          }`}
        >
          <div className="w-12 h-12 rounded-xl bg-[#f0e6ff] text-[#6800FF] flex items-center justify-center mx-auto mb-2">
            {uploading ? <Loader2 size={18} className="animate-spin" /> : <FilePlus size={18} />}
          </div>
          <p className="text-[13px] font-semibold text-slate-800">
            {uploading ? "Uploading…" : "Drop files here or click to browse"}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">PDF · Word · Excel · images · up to 10 MB each</p>
          <input
            ref={inputRef}
            type="file"
            multiple
            className="hidden"
            onChange={(e) => { if (e.target.files) { void onUpload(e.target.files); e.target.value = ""; } }}
          />
        </div>

        {uploadError && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[12px] text-rose-700 flex items-center gap-2">
            <AlertCircle size={13} /> {uploadError}
          </div>
        )}
      </div>

      <div className="border-t border-slate-100">
        {loading ? (
          <div className="px-5 py-10 text-center text-sm text-slate-400">
            <Loader2 size={14} className="animate-spin inline mr-2" /> Loading…
          </div>
        ) : error ? (
          <div className="m-4 p-3 text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-lg">{error}</div>
        ) : documents.length === 0 ? (
          <div className="px-5 py-10 text-center">
            <FolderOpen size={24} className="text-slate-300 mx-auto mb-1.5" />
            <p className="text-[12px] font-semibold text-slate-700">No documents yet</p>
            <p className="text-[10.5px] text-slate-500 mt-0.5">Upload your first file above.</p>
          </div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {documents.map((d) => {
              const Icon = fileIconFor(d.mimeType);
              const s = categoryStyle(d.category);
              const catLabel = (DOC_CATEGORIES.find((c) => c.value === d.category)?.label) || "Other";
              return (
                <li key={d.id} className="px-5 py-3 flex items-start gap-2.5 hover:bg-slate-50/60 transition-colors">
                  <div className="w-8 h-8 rounded-lg bg-violet-50 text-[#6800FF] flex items-center justify-center shrink-0">
                    <Icon size={14} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-[12.5px] font-semibold text-slate-900 truncate" title={d.name}>{d.name}</p>
                    <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                      <span className={`inline-flex items-center gap-1 text-[9.5px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded border ${s.bg} ${s.text} ${s.border}`}>
                        <span className={`w-1 h-1 rounded-full ${s.dot}`} />
                        {catLabel}
                      </span>
                      <span className="text-[10px] text-slate-400">{fmtBytes(d.size)}</span>
                    </div>
                    {d.description && <p className="text-[11px] text-slate-600 mt-1 line-clamp-2">{d.description}</p>}
                    <p className="text-[10px] text-slate-400 mt-1 truncate">
                      {d.uploadedBy || "—"} · {fmtDate(d.uploadedAt)}
                    </p>
                  </div>
                  <div className="flex flex-col items-end gap-1 shrink-0">
                    <a
                      href={`/api/portal/documents/${d.id}?download=1`}
                      className="inline-flex items-center justify-center w-7 h-7 rounded-md text-slate-500 hover:text-[#6800FF] hover:bg-violet-50"
                      title="Download"
                    >
                      <Download size={13} />
                    </a>
                    <button
                      onClick={() => onDelete(d.id)}
                      disabled={deleting === d.id}
                      className="inline-flex items-center justify-center w-7 h-7 rounded-md text-slate-500 hover:text-rose-600 hover:bg-rose-50 disabled:opacity-50"
                      title="Delete"
                    >
                      {deleting === d.id ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
