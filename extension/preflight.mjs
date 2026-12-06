import { existsSync, readFileSync } from 'fs';

const fail = [];
const html = readFileSync('panel.html', 'utf8');
const js = readFileSync('panel.js', 'utf8');
const manifest = JSON.parse(readFileSync('manifest.json', 'utf8'));

const PERMISSIONS = ['sidePanel', 'activeTab', 'scripting', 'storage'];
const HOSTS = ['https://www.linkedin.com/*'];

if (!/<script[^>]+src=["']panel\.js["']/.test(html)) fail.push('panel.html never loads panel.js');
const ids = new Set([...html.matchAll(/id="([a-zA-Z0-9_-]+)"/g)].map((m) => m[1]));
const used = [...new Set([...js.matchAll(/\$\('([a-zA-Z0-9_-]+)'\)/g)].map((m) => m[1]))];
for (const id of used) if (!ids.has(id)) fail.push(`panel.js uses #${id}, which panel.html does not have`);
for (const m of js.matchAll(/VIEWS = \[([^\]]+)\]/g)) {
  for (const v of m[1].match(/'([^']+)'/g).map((x) => x.slice(1, -1))) if (!ids.has(v)) fail.push(`view #${v} is missing from panel.html`);
}
for (const f of ['panel.html', 'panel.css', 'panel.js', 'background.js', 'fonts/geist-latin.woff2']) if (!existsSync(f)) fail.push(`${f} is missing`);
for (const [size, p] of Object.entries(manifest.icons || {})) if (!existsSync(p)) fail.push(`icon ${size} missing: ${p}`);
if (manifest.side_panel) fail.push('manifest must not set side_panel: it opens the panel on every tab; background.js opens it per tab on icon click');
if (!readFileSync('background.js', 'utf8').includes("path: 'panel.html'")) fail.push('background.js must open panel.html for the clicked tab');
if (manifest.background?.service_worker !== 'background.js') fail.push('manifest background.service_worker must be background.js');
if (manifest.action?.default_popup) fail.push('manifest still sets a popup, so clicking the icon will not open the side panel');
for (const need of PERMISSIONS) if (!(manifest.permissions || []).includes(need)) fail.push(`manifest lacks the ${need} permission`);
const extra = (manifest.permissions || []).filter((p) => !PERMISSIONS.includes(p));
if (extra.length) fail.push(`manifest asks for permissions beyond ${PERMISSIONS.join(', ')}: ${extra.join(', ')}`);
const hosts = manifest.host_permissions || [];
if (hosts.some((h) => !HOSTS.includes(h)) || hosts.length !== HOSTS.length) fail.push(`host_permissions must be exactly ${HOSTS.join(', ')}`);

const optional = manifest.optional_host_permissions || [];
if (optional.some((h) => !['https://*/*', 'http://*/*'].includes(h))) fail.push('optional_host_permissions may only be https://*/* and http://*/* (asked for when you first look up a website)');

if (fail.length) {
  console.error(`preflight failed:\n  - ${fail.join('\n  - ')}`);
  process.exit(1);
}
console.log(`  OK  v${manifest.version} — panel wiring resolves (${used.length} ids), permissions as expected`);
