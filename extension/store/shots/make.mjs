import { execFileSync } from 'child_process';
import { readFileSync, writeFileSync, rmSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import { createRequire } from 'module';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(here, '../../../package.json'));
const sharp = require('sharp');
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const SCENES = ['contact', 'people-wl', 'company', 'company-wl', 'contact-dark'];

const panel = readFileSync(join(here, '../../panel.html'), 'utf8')
  .replace('href="panel.css"', 'href="../../panel.css"')
  .replaceAll('src="icons/', 'src="../../icons/')
  .replace('<script src="panel.js"></script>', '<script src="stub.js"></script>\n  <script src="../../panel.js"></script>');
writeFileSync(join(here, 'panel-shot.html'), panel);

for (const [i, scene] of SCENES.entries()) {
  const raw = join(here, `.raw-${scene}.png`);
  execFileSync(CHROME, [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--allow-file-access-from-files', '--force-device-scale-factor=1',
    '--window-size=1280,800', '--virtual-time-budget=9000', `--screenshot=${raw}`,
    `${pathToFileURL(join(here, 'frame.html')).href}?scene=${scene}`,
  ], { stdio: 'ignore' });
  const out = join(here, `${i + 1}-${scene}.png`);
  await sharp(raw).resize(1280, 800, { fit: 'cover', position: 'top' }).flatten({ background: '#ffffff' }).removeAlpha().png().toFile(out);
  rmSync(raw, { force: true });
  console.log(out);
}
rmSync(join(here, 'panel-shot.html'), { force: true });
