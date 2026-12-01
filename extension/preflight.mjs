import { existsSync, readFileSync } from 'fs';

const fail = [];
const html = readFileSync('popup.html', 'utf8');
const js = readFileSync('popup.js', 'utf8');
const manifest = JSON.parse(readFileSync('manifest.json', 'utf8'));

if (!/<script[^>]+src=["']popup\.js["']/.test(html)) fail.push('popup.html never loads popup.js');
const ids = new Set([...html.matchAll(/id="([a-zA-Z0-9_-]+)"/g)].map((m) => m[1]));
const used = [...new Set([...js.matchAll(/\$\('([a-zA-Z0-9_-]+)'\)/g)].map((m) => m[1]))];
for (const id of used) if (!ids.has(id)) fail.push(`popup.js uses #${id}, which popup.html does not have`);
for (const m of js.matchAll(/VIEWS = \[([^\]]+)\]/g)) {
  for (const v of m[1].match(/'([^']+)'/g).map((x) => x.slice(1, -1))) if (!ids.has(v)) fail.push(`view #${v} is missing from popup.html`);
}
for (const f of ['popup.html', 'popup.css', 'popup.js', 'fonts/geist-latin.woff2']) if (!existsSync(f)) fail.push(`${f} is missing`);
for (const [size, p] of Object.entries(manifest.icons || {})) if (!existsSync(p)) fail.push(`icon ${size} missing: ${p}`);
for (const need of ['activeTab', 'scripting', 'storage']) if (!(manifest.permissions || []).includes(need)) fail.push(`manifest lacks the ${need} permission`);
if ((manifest.host_permissions || []).length) fail.push('manifest asks for host permissions, which sends the extension to in-depth review; the portal allows the extension via CORS instead');
if ((manifest.permissions || []).some((p) => !['activeTab', 'scripting', 'storage'].includes(p))) fail.push(`manifest asks for more than activeTab, scripting and storage: ${manifest.permissions.join(', ')}`);
if (manifest.background) fail.push('manifest declares a background worker, but the extension has none');

if (fail.length) {
  console.error(`preflight failed:\n  - ${fail.join('\n  - ')}`);
  process.exit(1);
}
console.log(`  OK  v${manifest.version} — popup wiring resolves (${used.length} ids), permissions minimal`);
