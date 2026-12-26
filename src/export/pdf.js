'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { app, BrowserWindow } = require('electron');
const { escapeHtml } = require('./html');

// As md2pdf: the document's title at the left of every page, "page / pages"
// at the right, small and grey.
const footer = (title) => `<div style="width:100%;font-family:'Segoe UI',Arial,sans-serif;font-size:8px;color:#6e7781;padding:0 0.65in;display:flex;justify-content:space-between;">
  <span>${escapeHtml(title)}</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span>
</div>`;

/** Prints a complete HTML document (see buildHtml with forPrint) to PDF using Chromium. */
async function renderPdf(html, { paper, title }) {
  // A real file rather than a data: URL, so the page may load images from disk.
  const tempFile = path.join(app.getPath('temp'), `markdown-export-${crypto.randomUUID()}.html`);
  await fs.writeFile(tempFile, html, 'utf8');

  const win = new BrowserWindow({
    show: false,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event) => event.preventDefault());

  try {
    await win.loadFile(tempFile);
    await win.webContents.executeJavaScript('document.fonts.ready.then(() => true)');
    return await win.webContents.printToPDF({
      pageSize: paper,
      printBackground: true,
      margins: { top: 0.7, bottom: 0.75, left: 0.75, right: 0.75 }, // inches
      displayHeaderFooter: true,
      headerTemplate: '<span></span>',
      footerTemplate: footer(title),
      generateDocumentOutline: true, // headings become PDF bookmarks
      generateTaggedPDF: true,
    });
  } finally {
    win.destroy();
    await fs.rm(tempFile, { force: true });
  }
}

module.exports = { renderPdf };
