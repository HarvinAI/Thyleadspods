#!/usr/bin/env node
/**
 * Which API routes can name the tenant they are answering for, and which cannot.
 *
 * Isolation is currently a habit rather than a rule: a route imports a model and is
 * trusted to remember its own filter. This counts where that trust is being placed, so
 * the conversion has a list instead of a feeling. Report-only — it changes nothing.
 *
 * A route is "scoped" if it goes through the tenant accessor. "Filters by hand" means it
 * mentions a tenant key itself, which is better than nothing and still a place the filter
 * can be forgotten. "Unscoped" means it opens a model and never mentions either.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const ROOT = "src/app/api";
const files = [];
(function walk(dir) {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) walk(p);
    else if (e === "route.ts") files.push(p);
  }
})(ROOT);

const scoped = [], byHand = [], unscoped = [], noModel = [];
for (const f of files) {
  const src = readFileSync(f, "utf8");
  const opensModel = /from "@\/lib\/models\//.test(src);
  const usesAccessor = /from "@\/lib\/tenant"/.test(src);
  const handRolled = /AGENCY_PROJECTS|clientOwnsProject|actorTabAccess|projectId|companyId|clientAccess/.test(src);
  if (!opensModel) noModel.push(f);
  else if (usesAccessor) scoped.push(f);
  else if (handRolled) byHand.push(f);
  else unscoped.push(f);
}

const pct = (n) => ((n / files.length) * 100).toFixed(1) + "%";
console.log(`route files                : ${files.length}`);
console.log(`  through the accessor     : ${scoped.length}  (${pct(scoped.length)})`);
console.log(`  filter by hand           : ${byHand.length}  (${pct(byHand.length)})`);
console.log(`  open a model, no scoping : ${unscoped.length}  (${pct(unscoped.length)})  <-- the risk`);
console.log(`  touch no model at all    : ${noModel.length}  (${pct(noModel.length)})`);
if (process.argv.includes("--list")) {
  console.log("\nunscoped:");
  for (const f of unscoped.sort()) console.log("  " + f);
}
