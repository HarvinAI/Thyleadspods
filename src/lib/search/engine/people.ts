import fs from "node:fs";
import path from "node:path";
import { DatabaseSync, type StatementSync } from "node:sqlite";
import { DECISION_MAKERS, seniorityOf } from "@/lib/search/engine/text";
import type { PersonHit } from "@/lib/search/engine/types";

export type PersonSrc = { key: string; fullName?: string; firstName?: string; lastName?: string; title?: string; domain?: string; company?: string; linkedinKey?: string; email?: string; emailStatus?: string; phone?: string; updatedAt?: Date | string | null };

const RANK: Record<string, number> = { founder: 0, c_level: 1, vp: 2, head: 3, director: 4, manager: 5, staff: 6, "": 7 };
const ROLE_RX: Record<string, RegExp> = {
  cto: /\b(cto|chief technology officer|chief technical officer)\b/i, ceo: /\b(ceo|chief executive officer)\b/i, cfo: /\b(cfo|chief financial officer)\b/i,
  cmo: /\b(cmo|chief marketing officer)\b/i, coo: /\b(coo|chief operating officer)\b/i, cio: /\b(cio|chief information officer)\b/i,
  ciso: /\b(ciso|chief information security officer)\b/i, cro: /\b(cro|chief revenue officer)\b/i, cpo: /\b(cpo|chief product officer)\b/i,
  founder: /\b(co-?founder|founder)\b/i,
};

function titleRx(t: string): RegExp {
  if (ROLE_RX[t]) return ROLE_RX[t];
  const words = t.toLowerCase().replace(/\b(of|the|and)\b/g, " ").split(/\s+/).filter(Boolean).map((w) => (w === "vp" ? "(vp|vice president)" : w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  return new RegExp(words.map((w) => `(?=.*\\b${w})`).join(""), "i");
}

export class PeopleStore {
  private db: DatabaseSync;
  private st: Record<string, StatementSync> = {};
  constructor(dir: string) {
    fs.mkdirSync(dir, { recursive: true });
    this.db = new DatabaseSync(path.join(dir, "people.db"));
    this.db.exec(`
      PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA cache_size=-32768;
      CREATE TABLE IF NOT EXISTS person(key TEXT PRIMARY KEY, name TEXT, title TEXT, seniority TEXT, domain TEXT, company TEXT, linkedin TEXT, has_email INTEGER, has_phone INTEGER, updated_at INTEGER) WITHOUT ROWID;
      CREATE INDEX IF NOT EXISTS person_domain ON person(domain, seniority);
      CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, v TEXT);
    `);
    this.st.up = this.db.prepare(`INSERT INTO person(key, name, title, seniority, domain, company, linkedin, has_email, has_phone, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(key) DO UPDATE SET name=excluded.name, title=excluded.title, seniority=excluded.seniority, domain=excluded.domain, company=excluded.company, linkedin=excluded.linkedin, has_email=excluded.has_email, has_phone=excluded.has_phone, updated_at=excluded.updated_at`);
    this.st.byDomain = this.db.prepare("SELECT key, name, title, seniority, domain, company, linkedin, has_email, has_phone FROM person WHERE domain = ? LIMIT 500");
    this.st.count = this.db.prepare("SELECT count(*) n FROM person");
    this.st.getMeta = this.db.prepare("SELECT v FROM meta WHERE k = ?");
    this.st.setMeta = this.db.prepare("INSERT INTO meta(k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v");
  }

  meta(k: string): string | null { const r = this.st.getMeta.get(k) as { v: string } | undefined; return r ? r.v : null; }
  setMeta(k: string, v: string) { this.st.setMeta.run(k, v); }
  count(): number { return (this.st.count.get() as { n: number }).n; }

  upsert(rows: PersonSrc[]) {
    this.db.exec("BEGIN");
    try {
      for (const p of rows) {
        const domain = String(p.domain || "").toLowerCase().trim();
        if (!p.key || !domain) continue;
        const name = String(p.fullName || `${p.firstName || ""} ${p.lastName || ""}`).trim();
        const title = String(p.title || "").trim();
        const hasEmail = !!p.email && !/invalid|bounce|not_found/i.test(String(p.emailStatus || ""));
        const linkedin = p.linkedinKey ? `https://www.linkedin.com/in/${String(p.linkedinKey).replace(/^.*\/in\//, "").replace(/\/+$/, "")}` : "";
        this.st.up.run(p.key, name, title, seniorityOf(title), domain, String(p.company || ""), linkedin, hasEmail ? 1 : 0, p.phone ? 1 : 0, p.updatedAt ? new Date(p.updatedAt).getTime() : 0);
      }
      this.db.exec("COMMIT");
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }

  forCompanies(domains: string[], o: { titles?: string[]; seniorities?: string[]; perCompany?: number }): Record<string, PersonHit[]> {
    const rxs = (o.titles || []).map(titleRx);
    const sen = new Set(o.seniorities?.length ? o.seniorities : rxs.length ? [] : DECISION_MAKERS);
    const per = Math.max(1, Math.min(25, o.perCompany || 5));
    const out: Record<string, PersonHit[]> = {};
    for (const d of Array.from(new Set(domains.filter(Boolean)))) {
      const rows = this.st.byDomain.all(d) as Array<{ key: string; name: string; title: string; seniority: string; domain: string; company: string; linkedin: string; has_email: number; has_phone: number }>;
      const picked = rows.filter((r) => rxs.some((rx) => rx.test(r.title)) || sen.has(r.seniority))
        .sort((a, b) => {
          const ta = rxs.findIndex((rx) => rx.test(a.title)), tb = rxs.findIndex((rx) => rx.test(b.title));
          return (ta < 0 ? 99 : ta) - (tb < 0 ? 99 : tb) || (RANK[a.seniority] ?? 9) - (RANK[b.seniority] ?? 9) || b.has_email - a.has_email;
        })
        .slice(0, per);
      if (picked.length) out[d] = picked.map((r) => ({ key: r.key, name: r.name, title: r.title, seniority: r.seniority, domain: r.domain, company: r.company, linkedin: r.linkedin, hasEmail: !!r.has_email, hasPhone: !!r.has_phone }));
    }
    return out;
  }

  close() { this.db.close(); }
}
