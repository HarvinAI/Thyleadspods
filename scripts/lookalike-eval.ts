import { findLookalikes } from "@/lib/search/lookalike";
import { solrConfigured, solrFetch } from "@/lib/search/solr";

const CASES: Record<string, string[]> = {
  "razorpay.com": ["payu.in", "cashfree.com", "ccavenue.com", "instamojo.com", "juspay.in", "stripe.com", "billdesk.com", "easebuzz.in", "paytm.com", "phonepe.com"],
  "freshworks.com": ["zendesk.com", "zoho.com", "hubspot.com", "salesforce.com", "intercom.com", "servicenow.com", "helpscout.com", "kayako.com", "freshdesk.com", "gorgias.com"],
  "keka.com": ["darwinbox.com", "greythr.com", "sumhr.com", "factohr.com", "bamboohr.com", "gusto.com", "rippling.com", "peoplestrong.com", "zimyo.com", "hrone.cloud"],
  "nykaa.com": ["purplle.com", "myntra.com", "sugarcosmetics.com", "mamaearth.in", "tirabeauty.com", "sephora.com", "plumgoodness.com", "lakmeindia.com", "ulta.com", "beautybebo.com"],
  "zerodha.com": ["groww.in", "upstox.com", "angelone.in", "5paisa.com", "dhan.co", "icicidirect.com", "kotaksecurities.com", "motilaloswal.com", "sharekhan.com", "paytmmoney.com"],
  "chargebee.com": ["recurly.com", "zuora.com", "chargify.com", "paddle.com", "maxio.com", "billsby.com", "stripe.com", "fastspring.com", "lago.dev", "orb.com"],
  "lenskart.com": ["titaneyeplus.com", "warbyparker.com", "coolwinks.com", "specsmakers.in", "zennioptical.com", "glassesusa.com", "eyebuydirect.com", "johnjacobseyewear.com", "vincentchase.com", "framesdirect.com"],
  "boat-lifestyle.com": ["gonoise.com", "boultaudio.com", "jbl.com", "skullcandy.com", "ptron.in", "mivi.in", "zebronics.com", "fire-boltt.com", "sennheiser.com", "realme.com"],
};

const TOP = 50;

async function baseline(domain: string): Promise<string[]> {
  const q = new URLSearchParams({ q: `domain_s:"${domain}"`, rows: "1", fl: "id", sort: "emp_eff_i desc", wt: "json" });
  const seed = await solrFetch("/select", { method: "POST", body: q.toString(), headers: { "Content-Type": "application/x-www-form-urlencoded" } });
  const id = ((seed.response as { docs?: Array<{ id: string }> })?.docs || [])[0]?.id;
  if (!id) return [];
  const p = new URLSearchParams({ q: `{!mlt qf=kw_txtm,spec_txtm,ind_txtm,site_txtm,about_txtm mintf=1 mindf=5 maxqt=40}${id}`, rows: String(TOP), fl: "domain_s", wt: "json" });
  p.append("fq", "-junk_b:true");
  p.append("fq", "{!collapse field=domain_s nullPolicy=ignore sort='emp_eff_i desc'}");
  const j = await solrFetch("/select", { method: "POST", body: p.toString(), headers: { "Content-Type": "application/x-www-form-urlencoded" } });
  return ((j.response as { docs?: Array<{ domain_s?: string }> })?.docs || []).map((d) => d.domain_s || "").filter(Boolean);
}

async function main() {
  if (!solrConfigured()) { console.log("SOLR_URL is not set"); process.exit(1); }
  let oldTotal = 0, newTotal = 0, all = 0;
  for (const [seed, peers] of Object.entries(CASES)) {
    const t0 = Date.now();
    const [old, fresh] = await Promise.all([baseline(seed).catch((): string[] => []), findLookalikes({ domain: seed }, { limit: TOP }).catch((e) => { console.log(seed, e instanceof Error ? e.message : e); return null; })]);
    const got = (fresh?.companies || []).map((c) => c.domain);
    const o = peers.filter((p) => old.includes(p)).length;
    const n = peers.filter((p) => got.includes(p)).length;
    oldTotal += o; newTotal += n; all += peers.length;
    console.log(`${seed.padEnd(20)} old ${o}/${peers.length}  new ${n}/${peers.length}  (${((Date.now() - t0) / 1000).toFixed(1)}s)  top new: ${(fresh?.companies || []).slice(0, 5).map((c) => `${c.domain} ${c.match ?? ""}%`).join(", ")}`);
  }
  console.log(`\nKnown peers in the top ${TOP}: old ${oldTotal}/${all}  new ${newTotal}/${all}`);
  process.exit(0);
}

main();
