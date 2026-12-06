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
  assert.match(sw, /frz-pdf-express-v38/);
  assert.match(sw, /'\.\/pwa-launch\.js'/);
});

test('desktop default-viewer prompt rechecks after returning from system settings and closes on success', () => {
  const viewer = read('viewer.js');
  assert.match(viewer, /window\.addEventListener\('focus', verifyDefault\)/);
  assert.match(viewer, /document\.addEventListener\('visibilitychange', onVisibility\)/);
  assert.match(viewer, /if \(await d\.isDefaultPdf\(\)\)/);
  assert.match(viewer, /if \(r && r\.ok\) setTimeout\(close, 500\)/);
});
