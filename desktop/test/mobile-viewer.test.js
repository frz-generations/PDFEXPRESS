/*
 * FRZ PDF Express — phone viewer and PWA file-launch regression tests
 * Copyright (c) 2026 Faraz Ahammed CM / FRZ Generations.
 * SPDX-License-Identifier: MIT
 * See LICENSE and NOTICE for the required creator credit.
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const processPdfLaunch = require('../../pwa-launch.js');
const root = path.resolve(__dirname, '../..');
const read = name => fs.readFileSync(path.join(root, name), 'utf8');

test('PWA file launch sends every successfully-read PDF to the existing multi-file viewer', async () => {
  const first = { name: 'first.pdf' }, second = { name: 'second.pdf' }, errors = [];
  const received = [];
  const count = await processPdfLaunch({ files: [
    { getFile: async () => first },
    { getFile: async () => { throw new Error('unavailable'); } },
    { getFile: async () => second },
  ] }, async files => received.push(...files), error => errors.push(error.message));
  assert.equal(count, 2);
  assert.deepEqual(received, [first, second]);
  assert.deepEqual(errors, ['unavailable']);
});

test('PWA launch with no files is a no-op and does not call the viewer', async () => {
  let called = false;
  assert.equal(await processPdfLaunch({ files: [] }, () => { called = true; }), 0);
  assert.equal(called, false);
  assert.equal(await processPdfLaunch(null, () => { called = true; }), 0);
});

test('phone viewer uses a horizontally accessible toolbar and large, always-visible page actions', () => {
  const viewer = read('viewer.js');
  assert.match(viewer, /#vwDoc \.vw-bar\{[^}]*flex-wrap:nowrap!important;overflow-x:auto/s);
  assert.match(viewer, /#vwDoc \.vw-bar button\{[^}]*min-width:44px;min-height:44px/s);
  assert.match(viewer, /@media \(pointer:coarse\)\{\.vw-more\{width:44px;height:44px;opacity:1\}\}/);
  assert.match(viewer, /\.vw-pmenu button\{[^}]*min-height:44px/s);
  assert.match(viewer, /#panel-viewer\.active \.workspace\{[^}]*min-height:0;height:auto/s);
  assert.match(viewer, /#vwDoc\{[^}]*flex:1 1 auto;[^}]*height:auto;min-height:0/s);
});

test('full-page tool previews fit phone slots, support pinch zoom, and preserve intrinsic edit coordinates', () => {
  const app = read('app.html');
  const zoom = read('pdf-page-zoom.js');
  const sw = read('sw.js');
  assert.match(app, /id="annStack"/);
  assert.match(app, /id="ffStack"/);
  assert.equal((app.match(/slot\.className = 'page-slot'/g) || []).length, 2);
  assert.match(app, /function rectToPoints\(a, pageData\)/);
  assert.match(app, /const scale = Number\(pageData\.wrap\.dataset\.frzZoomScale\) \|\| 1/);
  assert.match(app, /const w = a\.w \/ RENDER_SCALE/);
  assert.match(app, /const fontSize = 13 \/ RENDER_SCALE/);
  assert.match(app, /<script src="pdf-page-zoom\.js"><\/script>/);
  assert.match(zoom, /Pinch with two fingers to zoom/);
  assert.match(zoom, /addEventListener\('touchstart'/);
  assert.match(zoom, /addEventListener\('touchmove'/);
  assert.match(zoom, /Fit page to preview width/);
  assert.match(zoom, /const MIN_ZOOM = 0\.5/);
  assert.match(sw, /frz-pdf-express-v42/);
  assert.match(sw, /'\.\/pdf-page-zoom\.js'/);
  assert.match(zoom, /classList\.contains\('page-slot'\)/);
  assert.match(zoom, /wrap\.style\.transform = `scale\(\$\{scale\}\)`/);
  assert.match(zoom, /wrap\.dataset\.frzZoomScale = String\(scale\)/);
  assert.doesNotMatch(zoom, /suppressClickUntil|stopImmediatePropagation\(\)/);
});

test('watermark tool previews the first page and updates placement, opacity, size, text, and image live', () => {
  const app = read('app.html');
  assert.match(app, /id="wmPreviewCanvas"/);
  assert.match(app, /id="wmPreviewOverlay"/);
  assert.match(app, /id="wmPosition"[\s\S]*?value="bottom-right"/);
  assert.match(app, /function drawWatermarkPreview\(\)/);
  assert.match(app, /\[textInput, opacityInput, sizeInput, positionInput\]\.forEach\(control => control\.addEventListener\('input', drawWatermarkPreview\)\)/);
  assert.match(app, /positionWatermark\(width, height, textWidth, size, position\)/);
  assert.match(app, /positionWatermark\(width, height, imageWidth, imageHeight, position\)/);
  assert.match(app, /function textWatermarkSize\(pageWidth, pageHeight, label, measureWidth\)/);
  assert.match(app, /measuredWidth > maximumWidth\) fontSize \*= maximumWidth \/ measuredWidth/);
  assert.match(app, /font\.widthOfTextAtSize\(value, fontSize\)/);
  assert.match(app, /id="wmText"[^>]*maxlength="160"/);
});

test('active viewer places text and images, redraws them, and exports them in a separate edited PDF copy', () => {
  const app = read('app.html');
  const viewer = read('viewer.js');
  assert.match(viewer, /id="vwAddTextInput"[^>]*placeholder="Name or text"/);
  assert.match(viewer, /id="vwAddImageInput" accept="image\/png,image\/jpeg"/);
  assert.match(viewer, /list\.push\(\{ k: 'tx', text: addPlacement\.text/);
  assert.match(viewer, /list\.push\(\{ k: 'im', imageId: addPlacement\.imageId/);
  assert.match(viewer, /if \(a\.k === 'tx'\)[\s\S]*?vw-added-text/);
  assert.match(viewer, /if \(a\.k === 'im'\)[\s\S]*?vw-added-image/);
  assert.match(viewer, /async function drawAnnotationsPdf/);
  assert.match(viewer, /async function drawAnnotationsRaster/);
  assert.match(viewer, /await drawAnnotationsRaster\(t, e, cx, K, list\)/);
  assert.match(viewer, /PDFDocument\.load\(await getBytes\(t\), \{ updateMetadata: false \}\)/);
  assert.match(viewer, /const bytes = await buildEdited\(t\)/);
  assert.doesNotMatch(app, /id="viewerPlaceText"|id="viewerSaveEdits"/);
});

test('Copy area selection uses primary pointer input and clears canceled touch gestures', () => {
  const viewer = read('viewer.js');
  assert.match(viewer, /addEventListener\('pointerdown'/);
  assert.match(viewer, /addEventListener\('pointermove'/);
  assert.match(viewer, /addEventListener\('pointerup'/);
  assert.match(viewer, /addEventListener\('pointercancel'/);
  assert.match(viewer, /!e\.isPrimary/);
  assert.match(viewer, /\.vw-area \.vw-page\{cursor:crosshair;touch-action:none\}/);
});

test('PWA helper is loaded and precached with all received handles passed to the viewer', () => {
  const app = read('app.html');
  const sw = read('sw.js');
  assert.match(app, /<script src="pwa-launch\.js"><\/script>/);
  assert.match(app, /FRZProcessPdfLaunch\(launchParams, files =>[\s\S]*FRZOpenPdfInViewer\(files\)/);
  assert.match(sw, /frz-pdf-express-v42/);
  assert.match(sw, /'\.\/pwa-launch\.js'/);
});

test('generated downloads use a visible user-tapped iOS link across all PDF tools', () => {
  const app = read('app.html');
  assert.match(app, /function queueIOSDownload\(blob, filename\)/);
  assert.match(app, /if \(appleMobile && !window\.frzDesktop\)\{ queueIOSDownload\(blob, name\)/);
  assert.match(app, /link\.download = filename/);
  assert.match(app, /Tap the download button to save this file in your browser/);
  for (const name of ['converters.js', 'advanced-tools.js', 'scan-phone.js', 'print.js', 'viewer.js']) {
    assert.match(read(name), /window\.frzDownloadFile/);
    assert.doesNotMatch(read(name), /\.download\s*=/);
  }
  assert.doesNotMatch(app, /navigator\.share/);
});

test('desktop default-viewer prompt rechecks after returning from system settings and closes on success', () => {
  const viewer = read('viewer.js');
  assert.match(viewer, /window\.addEventListener\('focus', verifyDefault\)/);
  assert.match(viewer, /document\.addEventListener\('visibilitychange', onVisibility\)/);
  assert.match(viewer, /if \(await d\.isDefaultPdf\(\)\)/);
  assert.match(viewer, /if \(r && r\.ok\) setTimeout\(close, 500\)/);
});
