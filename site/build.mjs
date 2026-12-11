// SPDX-License-Identifier: MPL-2.0
// Assemble static GitHub Pages showcase & embed bundle into site/dist/.

import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SITE_DIR = join(ROOT, 'site');
const DIST_DIR = join(SITE_DIR, 'dist');

rmSync(DIST_DIR, { recursive: true, force: true });
mkdirSync(DIST_DIR, { recursive: true });

for (const file of ['index.html', 'styles.css', 'app.js', 'sprite-stage.js']) {
  cpSync(join(SITE_DIR, file), join(DIST_DIR, file));
}
// Shared normal-map lighting, also used by the headless renderer's sprite layers.
cpSync(join(ROOT, 'src', 'browser', 'sprite-light.js'), join(DIST_DIR, 'sprite-light.js'));

mkdirSync(join(DIST_DIR, 'embed'), { recursive: true });
// VizardSource: vizard scenes as a live texture/light source for other renderers. In the repo it imports
// ../../vendor/; on the site it sits in embed/ beside vendor/, one level up.
writeFileSync(
  join(DIST_DIR, 'embed', 'vizard-source.js'),
  readFileSync(join(ROOT, 'src', 'browser', 'vizard-source.js'), 'utf8').replaceAll("'../../vendor/", "'../vendor/"),
  'utf8',
);
cpSync(join(ROOT, 'src', 'browser', 'name-tables.js'), join(DIST_DIR, 'embed', 'name-tables.js'));

if (existsSync(join(SITE_DIR, 'embed'))) {
  cpSync(join(SITE_DIR, 'embed'), join(DIST_DIR, 'embed'), { recursive: true });
}
if (existsSync(join(SITE_DIR, 'assets'))) {
  cpSync(join(SITE_DIR, 'assets'), join(DIST_DIR, 'assets'), { recursive: true });
}

// Copy unmodified MPL-2.0 upstream VizardFM browser modules into site/dist/vendor/vizardfm/bbs/src/
const vendorDest = join(DIST_DIR, 'vendor', 'vizardfm', 'bbs', 'src');
mkdirSync(dirname(vendorDest), { recursive: true });
cpSync(join(ROOT, 'vendor', 'vizardfm', 'bbs', 'src'), vendorDest, { recursive: true });
cpSync(join(ROOT, 'vendor', 'vizardfm', 'LICENSE'), join(DIST_DIR, 'vendor', 'vizardfm', 'LICENSE'));

// Disable Jekyll processing on GitHub Pages
writeFileSync(join(DIST_DIR, '.nojekyll'), '', 'utf8');

console.log(`Built agent-vizard static showcase -> ${DIST_DIR}`);
