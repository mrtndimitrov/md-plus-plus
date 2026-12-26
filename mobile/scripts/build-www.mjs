// Builds mobile/www, the page the Android app shows: the desktop's page
// (src/renderer, src/shared) with only the files of node_modules it loads,
// and the Android parts (web/mobile-api.js, web/mobile.css, Capacitor's
// runtime) added to index.html.
// Run: npm run www (in mobile/)
import * as fs from 'node:fs';
import * as path from 'node:path';

const MOBILE = path.resolve(import.meta.dirname, '..');
const ROOT = path.resolve(MOBILE, '..');
const RENDERER = path.join(ROOT, 'src', 'renderer');
const WWW = path.join(MOBILE, 'www');

fs.rmSync(WWW, { recursive: true, force: true });
fs.mkdirSync(WWW, { recursive: true });

function copy(from, to) {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
}

// The desktop page refers to ../../node_modules/X and ../shared/X; in www
// they are node_modules/X and shared/X, next to index.html.
function mapped(ref) {
  if (ref.startsWith('../../node_modules/')) return { from: path.join(ROOT, ref.slice(6)), to: ref.slice(6) };
  if (ref.startsWith('../shared/')) return { from: path.join(ROOT, 'src', ref.slice(3)), to: ref.slice(3) };
  return { from: path.join(RENDERER, ref), to: ref };
}

// A stylesheet and what it loads (fonts), each copied once.
const copied = new Set();
function copyWithDependencies(from, to) {
  if (copied.has(to)) return;
  copied.add(to);
  copy(from, path.join(WWW, to));
  if (!from.endsWith('.css')) return;
  const css = fs.readFileSync(from, 'utf8');
  for (const [, quoted] of css.matchAll(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g).map((m) => [m[0], m[2]])) {
    if (/^(data:|https?:|#)/.test(quoted)) continue;
    const clean = quoted.split(/[?#]/)[0];
    const source = path.resolve(path.dirname(from), clean);
    if (!fs.existsSync(source)) continue; // a fallback the browser won't need
    copyWithDependencies(source, path.posix.join(path.posix.dirname(to), clean));
  }
}

let html = fs.readFileSync(path.join(RENDERER, 'index.html'), 'utf8');
html = html.replace(/(href|src)="([^"#:]+)"/g, (whole, attribute, ref) => {
  const { from, to } = mapped(ref);
  copyWithDependencies(from, to);
  return `${attribute}="${to}"`;
});

// The Android parts.
const capacitorRuntime = path.join(MOBILE, 'node_modules', '@capacitor', 'core', 'dist', 'capacitor.js');
copy(capacitorRuntime, path.join(WWW, 'capacitor.js'));
copyWithDependencies(path.join(ROOT, 'src', 'shared', 'read-aloud.js'), 'shared/read-aloud.js');
copy(path.join(MOBILE, 'web', 'mobile-api.js'), path.join(WWW, 'mobile-api.js'));
copy(path.join(MOBILE, 'web', 'mobile.css'), path.join(WWW, 'mobile.css'));
copy(path.join(MOBILE, 'web', 'theme.js'), path.join(WWW, 'theme.js'));

const insert = (before, text) => {
  if (!html.includes(before)) throw new Error(`index.html has no ${before}`);
  html = html.replace(before, `${text}${before}`);
};
insert('    <title>', '    <meta name="viewport" content="width=device-width, initial-scale=1" />\n');
insert('  </head>', '    <link rel="stylesheet" href="mobile.css" />\n    <script src="theme.js"></script>\n');
insert(
  '    <script src="app.js"></script>',
  '    <script src="capacitor.js"></script>\n    <script src="shared/read-aloud.js"></script>\n    <script src="mobile-api.js"></script>\n',
);
// Pictures from the web; nothing from files (there are no file paths here).
html = html.replace("img-src 'self' file: data: https: http:", "img-src 'self' data: blob: https: http:").replace("media-src 'self' file: https: blob:", "media-src 'self' https: blob:");
fs.writeFileSync(path.join(WWW, 'index.html'), html);

const files = fs.readdirSync(WWW, { recursive: true }).filter((f) => fs.statSync(path.join(WWW, f)).isFile());
const bytes = files.reduce((sum, f) => sum + fs.statSync(path.join(WWW, f)).size, 0);
console.log(`www: ${files.length} files, ${(bytes / 1024 / 1024).toFixed(1)} MB`);
