'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL, fileURLToPath } = require('node:url');
const { BrowserWindow, net } = require('electron');

const MAX_IMAGE_BYTES = 25 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 15_000;

const MIME = {
  png: 'image/png',
  jpg: 'image/jpeg',
  gif: 'image/gif',
  bmp: 'image/bmp',
  webp: 'image/webp',
  avif: 'image/avif',
  svg: 'image/svg+xml',
};

/** Resolves an image reference from the Markdown to a URL; relative paths are relative to the document. */
function resolveImageUrl(src, baseDir) {
  if (!src) return null;
  try {
    const base = baseDir ? pathToFileURL(baseDir + path.sep) : undefined;
    const url = src.startsWith('//') ? new URL(`https:${src}`) : new URL(src, base);
    return ['file:', 'http:', 'https:', 'data:'].includes(url.protocol) ? url : null;
  } catch {
    return null; // relative path in an unsaved document, or not a URL at all
  }
}

function sniffType(buf) {
  if (buf.length >= 24 && buf.readUInt32BE(0) === 0x89504e47) return 'png';
  if (buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.length >= 10 && buf.toString('latin1', 0, 4) === 'GIF8') return 'gif';
  if (buf.length >= 26 && buf.toString('latin1', 0, 2) === 'BM') return 'bmp';
  if (buf.length >= 12 && buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  if (buf.length >= 12 && buf.toString('latin1', 4, 8) === 'ftyp' && /^avi[fs]$/.test(buf.toString('latin1', 8, 12))) return 'avif';
  if (/<svg[\s>]/i.test(buf.toString('utf8', 0, Math.min(buf.length, 2048)))) return 'svg';
  return null;
}

function jpegSize(buf) {
  let i = 2;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xff) return null;
    const marker = buf[i + 1];
    if (marker === 0xff) {
      i += 1; // fill byte
      continue;
    }
    // Start-of-frame markers carry the dimensions (C4, C8 and CC are not frames).
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
    }
    i += 2 + buf.readUInt16BE(i + 2);
  }
  return null;
}

/** Pixel size for the formats Word can embed directly; null for the rest. */
function pixelSize(buf, type) {
  switch (type) {
    case 'png':
      return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
    case 'gif':
      return { width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) };
    case 'bmp':
      return { width: buf.readInt32LE(18), height: Math.abs(buf.readInt32LE(22)) };
    case 'jpg':
      return jpegSize(buf);
    default:
      return null;
  }
}

async function readBytes(url) {
  if (url.protocol === 'data:') {
    const match = /^data:[^,]*?(;base64)?,(.*)$/s.exec(url.href);
    if (!match) return null;
    return match[1] ? Buffer.from(match[2], 'base64') : Buffer.from(decodeURIComponent(match[2]), 'utf8');
  }
  if (url.protocol === 'file:') {
    const file = fileURLToPath(url);
    const stat = await fs.stat(file);
    if (!stat.isFile() || stat.size > MAX_IMAGE_BYTES) return null;
    return fs.readFile(file);
  }
  const response = await net.fetch(url.href, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!response.ok) return null;
  const buf = Buffer.from(await response.arrayBuffer());
  return buf.length > MAX_IMAGE_BYTES ? null : buf;
}

/**
 * Loads an image referenced by the Markdown.
 * Resolves to { url, data, type, mime, size } or null if it can't be read.
 */
async function loadImage(src, baseDir) {
  const url = resolveImageUrl(src, baseDir);
  if (!url) return null;
  try {
    const data = await readBytes(url);
    const type = data && sniffType(data);
    if (!type) return null;
    return { url, data, type, mime: MIME[type], size: pixelSize(data, type) };
  } catch {
    return null;
  }
}

// Runs inside the hidden page: decode any image Chromium understands, return PNG.
function drawToPng(src) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const width = img.naturalWidth || 600;
      const height = img.naturalHeight || Math.round(width / 2);
      const scale = Math.min(2, 4000 / Math.max(width, height)); // sharp when printed, bounded in size
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve({ png: canvas.toDataURL('image/png'), width, height });
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/** Converts images Word can't embed (SVG, WebP, AVIF) to PNG using a hidden Chromium page. */
class Rasterizer {
  async toPng(image) {
    if (!this.win) {
      this.win = new BrowserWindow({
        show: false,
        webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
      });
      await this.win.loadURL('about:blank');
    }
    const dataUrl = `data:${image.mime};base64,${image.data.toString('base64')}`;
    const result = await this.win.webContents.executeJavaScript(`(${drawToPng})(${JSON.stringify(dataUrl)})`);
    if (!result) return null;
    return {
      type: 'png',
      mime: MIME.png,
      data: Buffer.from(result.png.slice(result.png.indexOf(',') + 1), 'base64'),
      size: { width: result.width, height: result.height },
    };
  }

  dispose() {
    this.win?.destroy();
    this.win = null;
  }
}

module.exports = { loadImage, resolveImageUrl, Rasterizer };
