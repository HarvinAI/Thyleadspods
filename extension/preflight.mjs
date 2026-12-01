// Checks the things that break an extension without producing an error anywhere:
// a popup whose script is never loaded, a handler bound to an element that does not
// exist, a manifest that points at a missing file.
import { readFileSync, existsSync } from 'fs';

const fail = [];
const html = readFileSync('popup.html', 'utf8');
const js = readFileSync('popup.js', 'utf8');
const manifest = JSON.parse(readFileSync('manifest.json', 'utf8'));

if (!/<script[^>]+src=["']popup\.js["']/.test(html)) fail.push('popup.html never loads popup.js');
if (!/icons\/icon48\.png/.test(html)) fail.push('popup.html does not show the Harvin logo');
if (!/id="site-url"/.test(html)) fail.push('popup.html has no site-url in the header');
// icons.js defines getIconUrl, which popup.js calls while rendering — loaded after it,
// the stack column renders letters and nothing says why.
if (!/<script[^>]+src=["']icons\.js["']/.test(html)) fail.push('popup.html never loads icons.js');
if (html.indexOf('icons.js') > html.indexOf('popup.js')) fail.push('icons.js must load before popup.js');

const htmlIds = new Set([...html.matchAll(/id="([a-zA-Z0-9_-]+)"/g)].map((m) => m[1]));
for (const m of js.matchAll(/\$\('([a-zA-Z0-9_-]+)'\)/g)) {
  if (!htmlIds.has(m[1])) fail.push(`popup.js uses #${m[1]}, which popup.html does not have`);
}

for (const f of ['popup.html', 'popup.js', 'popup.css', manifest.background?.service_worker]) {
  if (f && !existsSync(f)) fail.push(`manifest references ${f}, which is missing`);
}
for (const [size, path] of Object.entries(manifest.icons || {})) {
  if (!existsSync(path)) fail.push(`icon ${size} missing: ${path}`);
}
for (const need of ['tabs', 'scripting', 'storage', 'alarms']) {
  if (!(manifest.permissions || []).includes(need)) fail.push(`manifest is missing the "${need}" permission`);
}

/**
 * Undefined identifiers, which `node --check` cannot see.
 *
 * A reference that does not exist is valid syntax and only throws when the line runs — so
 * a helper dropped during a refactor passes every check and then fails inside a try/catch
 * at runtime. That happened: `sleep` went missing, every page visit threw, each throw was
 * swallowed by the per-item handler, and a whole run reported "0 checked" with no error
 * anywhere. This is the check that would have caught it.
 */
let eslintOut = '';
try {
  const { execFileSync } = await import('child_process');
  eslintOut = execFileSync('npx', ['eslint', '--format', 'json', 'background.js', 'popup.js', 'icons.js'],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
} catch (e) {
  // eslint exits non-zero when it finds problems, and the report is still on stdout.
  eslintOut = e.stdout || '';
  if (!eslintOut) fail.push(`could not run eslint: ${e.message}`);
}
if (eslintOut) {
  try {
    for (const file of JSON.parse(eslintOut)) {
      for (const m of file.messages || []) {
        if (m.ruleId === 'no-undef') {
          fail.push(`${file.filePath.split('/').pop()}:${m.line} ${m.message}`);
        }
      }
    }
  } catch { fail.push('eslint output was not readable'); }
}

if (fail.length) { console.log(fail.map((f) => `  FAIL  ${f}`).join('\n')); process.exit(1); }
console.log(`  OK  v${manifest.version} — popup loads its script, ${htmlIds.size} ids all resolve, worker + permissions declared`);
