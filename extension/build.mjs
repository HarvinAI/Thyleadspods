import { execFileSync } from 'child_process';
import { mkdirSync, readFileSync, rmSync } from 'fs';

const { version } = JSON.parse(readFileSync('manifest.json', 'utf8'));
const out = `dist/harvin-extension-${version}.zip`;
const files = ['manifest.json', 'background.js', 'popup.html', 'popup.css', 'popup.js', 'icons.js', 'icons', 'fonts'];

mkdirSync('dist', { recursive: true });
rmSync(out, { force: true });
execFileSync('zip', ['-r', '-X', '-q', out, ...files, '-x', '*.DS_Store'], { stdio: 'inherit' });
console.log(`Built ${out}`);
