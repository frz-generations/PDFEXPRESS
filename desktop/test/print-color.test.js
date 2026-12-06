/*
 * FRZ PDF Express — print color regression tests
 * Copyright (c) 2026 Faraz Ahammed CM / FRZ Generations
 * Sole creators: Faraz Ahammed CM / FRZ Generations.
 * SPDX-License-Identifier: MIT
 * Keep this notice and the original creator credit; see ../LICENSE and ../NOTICE.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { resolveGrayscale, grayscalePixels } = require('../../print-color');

const printSource = fs.readFileSync(path.join(__dirname, '../../print.js'), 'utf8');

test('grayscale conversion makes colored RGBA pixels neutral and preserves alpha', () => {
  const pixels = new Uint8ClampedArray([
    255, 0, 0, 255,
    0, 255, 0, 128,
    0, 0, 255, 64,
    0, 0, 0, 255,
    255, 255, 255, 0,
  ]);
  assert.equal(grayscalePixels(pixels), pixels);
  for (let i = 0; i < pixels.length; i += 4) {
    assert.equal(pixels[i], pixels[i + 1]);
    assert.equal(pixels[i + 1], pixels[i + 2]);
  }
  assert.deepEqual([...pixels], [76, 76, 76, 255, 150, 150, 150, 128, 29, 29, 29, 64, 0, 0, 0, 255, 255, 255, 255, 0]);
});

test('grayscale checkbox prepares monochrome data and preserves the explicit printer-color override', () => {
  assert.deepEqual(resolveGrayscale(true, false), { gray: true, grayPrinter: true });
  assert.deepEqual(resolveGrayscale(false, false), { gray: false, grayPrinter: false });
  assert.deepEqual(resolveGrayscale(true, true), { gray: false, grayPrinter: false });
});

test('direct Windows and CUPS printing use the same grayscale policy and retain driver request', () => {
  assert.match(printSource, /window\.frzPrintColor\.resolveGrayscale\(g\('prGray'\)\.checked,\s*dlg\._pp\.letPrinter\)/);
  assert.match(printSource, /if \(o\.gray\) window\.frzPrintColor\.grayscalePixels\(a\)/);
  assert.match(printSource, /color:\s*!o\.grayPrinter/);
  assert.match(printSource, /!o\.gray\s*&&\s*!o\.ink/);
  assert.doesNotMatch(printSource, /gray:\s*g\('prGray'\)\.checked\s*&&\s*!direct/);
});
