// Draws MD++'s Android launcher icons from the desktop icon (scripts/icon/
// draw.html): the adaptive icon's foreground (the page, small enough to
// survive any mask: circle, squircle, rounded square) for each density, the
// older full icons, and a contact sheet to look at.
// Run: npm run icons (in mobile/), or electron scripts/icons.cjs [background]
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const MOBILE = path.resolve(__dirname, '..');
const ROOT = path.resolve(MOBILE, '..');
const RES = path.join(MOBILE, 'android', 'app', 'src', 'main', 'res');
const BACKGROUND = process.argv.find((arg) => /^#[0-9a-f]{6}$/i.test(arg)) ?? '#2f5fd0';
const DENSITIES = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
const font = (rel) => pathToFileURL(path.join(ROOT, 'node_modules', rel)).href;

app.setPath('userData', path.join(os.tmpdir(), 'md-plus-plus-icons'));
app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { webSecurity: false } });
  await win.loadFile(path.join(ROOT, 'scripts', 'icon', 'draw.html'));
  await win.webContents.executeJavaScript(`globalThis.FONTS = ${JSON.stringify({
    literata: font('@fontsource-variable/literata/files/literata-latin-wght-normal.woff2'),
    plex: font('@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-700-normal.woff2'),
  })}; render([16]).then(() => true)`); // loads the fonts
  const out = await win.webContents.executeJavaScript(`(() => {
    const background = ${JSON.stringify(BACKGROUND)};
    const png = (canvas) => canvas.toDataURL('image/png');
    // The page in the middle of a 108dp square: its farthest corner 0.625 of
    // its size from the centre, inside the 66dp circle every mask keeps.
    function foreground(px) {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = px;
      const size = Math.round(px * 0.48);
      canvas.getContext('2d').drawImage(draw(size), (px - size) / 2, (px - size) / 2);
      return canvas;
    }
    const result = { foreground: {}, legacy: {} };
    for (const [name, scale] of Object.entries(${JSON.stringify(DENSITIES)})) {
      result.foreground[name] = png(foreground(Math.round(108 * scale)));
      result.legacy[name] = png(draw(Math.round(48 * scale)));
    }
    // How launchers show it: masked to a circle and a rounded square, on light and dark.
    const sheet = document.createElement('canvas');
    sheet.width = 760; sheet.height = 260;
    const c = sheet.getContext('2d');
    [['#f3f3f3', 0], ['#202020', 380]].forEach(([bg, x0]) => {
      c.fillStyle = bg; c.fillRect(x0, 0, 380, 260);
      [['circle', 20], ['squircle', 200]].forEach(([shape, dx]) => {
        const x = x0 + dx, y = 50, s = 160;
        c.save();
        c.beginPath();
        if (shape === 'circle') c.arc(x + s / 2, y + s / 2, s / 2, 0, Math.PI * 2);
        else c.roundRect(x, y, s, s, 38);
        c.clip();
        // the adaptive icon is 108dp, the mask shows the middle 72dp
        const full = s * 108 / 72, off = (full - s) / 2;
        c.fillStyle = background; c.fillRect(x - off, y - off, full, full);
        c.drawImage(foreground(432), x - off, y - off, full, full);
        c.restore();
      });
    });
    result.sheet = png(sheet);
    return result;
  })()`);
  const write = (file, dataUrl) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, Buffer.from(dataUrl.split(',')[1], 'base64'));
  };
  const sheetOnly = process.argv.includes('--sheet');
  if (!sheetOnly) {
    for (const name of Object.keys(DENSITIES)) {
      write(path.join(RES, `mipmap-${name}`, 'ic_launcher_foreground.png'), out.foreground[name]);
      write(path.join(RES, `mipmap-${name}`, 'ic_launcher.png'), out.legacy[name]);
      write(path.join(RES, `mipmap-${name}`, 'ic_launcher_round.png'), out.legacy[name]);
    }
    fs.writeFileSync(
      path.join(RES, 'values', 'ic_launcher_background.xml'),
      `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">${BACKGROUND.toUpperCase()}</color>\n</resources>\n`,
    );
  }
  const sheetFile = process.argv.find((arg) => arg.endsWith('.png')) ?? path.join(MOBILE, 'icon-sheet.png');
  write(sheetFile, out.sheet);
  console.log(sheetOnly ? `sheet: ${sheetFile}` : `icons written (background ${BACKGROUND}), sheet: ${sheetFile}`);
  app.quit();
});
