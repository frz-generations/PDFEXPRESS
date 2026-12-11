/*
 * FRZ PDF Express — PDF merge regression tests
 * Copyright (c) 2026 Faraz Ahammed CM / FRZ Generations. MIT License.
 * SPDX-License-Identifier: MIT
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { PDFDocument } = require('../../vendor/pdf-lib.min.js');
const { mergePdfDocuments } = require('../../merge.js');

function asFile(name, bytes) {
  const copy = Uint8Array.from(bytes);
  return {
    name,
    arrayBuffer: async () => copy.buffer.slice(copy.byteOffset, copy.byteOffset + copy.byteLength),
  };
}

async function makePdf(width, height, count = 1) {
  const pdf = await PDFDocument.create();
  for (let i = 0; i < count; i++) pdf.addPage([width + i, height + i]);
  return pdf.save();
}

test('merge preserves the selected file order and copies all pages', async () => {
  const first = await makePdf(120, 240, 2);
  const second = await makePdf(360, 480);
  const merged = await mergePdfDocuments(PDFDocument, [asFile('first.pdf', first), asFile('second.pdf', second)]);
  const pages = merged.getPages();
  assert.equal(pages.length, 3);
  assert.deepEqual(pages.map(page => [page.getWidth(), page.getHeight()]), [[120, 240], [121, 241], [360, 480]]);
});

test('merge retries a page-copy failure after a local compatibility save', async () => {
  class FakeDocument {
    constructor(kind) { this.kind = kind; this.pages = []; }
    static async create() { return new FakeDocument('output'); }
    static async load(bytes) { return new FakeDocument(new Uint8Array(bytes)[0] === 2 ? 'normalized' : 'source'); }
    getPageIndices() { return this.kind === 'output' ? [] : [0]; }
    getPageCount() { return this.kind === 'output' ? this.pages.length : 1; }
    async save() { return Uint8Array.of(2); }
    async copyPages(source, indices) {
      if (source.kind === 'source') throw new Error('source structure not portable');
      return indices.map(index => ({ source: source.kind, index }));
    }
    addPage(page) { this.pages.push(page); }
  }
  const progress = [];
  const merged = await mergePdfDocuments(FakeDocument, [asFile('quirky.pdf', Uint8Array.of(1)), asFile('normal.pdf', Uint8Array.of(3))], text => progress.push(text));
  assert.equal(merged.pages.length, 2);
  assert.equal(merged.pages[0].source, 'normalized');
  assert.match(progress.join('\n'), /compatibility copy/);
});

function brokenPageTreeLibrary() {
  return class BrokenPageTreeDocument {
    constructor(kind) { this.kind = kind; this.pages = []; }
    static async create() { return new BrokenPageTreeDocument('output'); }
    static async load(bytes) {
      const tag = new Uint8Array(bytes)[0];
      return new BrokenPageTreeDocument(tag === 1 ? 'broken' : tag === 2 ? 'normalized-broken' : 'healthy');
    }
    getPageIndices() {
      if (this.kind === 'broken' || this.kind === 'normalized-broken') throw new Error('Expected instance of e, but got instance of undefined');
      return this.kind === 'output' ? [] : [0];
    }
    getPageCount() { return this.kind === 'output' ? this.pages.length : 1; }
    async save() { return Uint8Array.of(2); }
    async copyPages(source, indices) { return indices.map(index => ({ source: source.kind, index })); }
    addPage(page) { this.pages.push(page); }
  };
}

test('page-tree enumeration failure reaches explicit, per-file raster fallback after normalization also fails', async () => {
  const FakeDocument = brokenPageTreeLibrary();
  let consentCalls = 0, rasterCalls = 0;
  const merged = await mergePdfDocuments(FakeDocument, [asFile('bad-page-tree.pdf', Uint8Array.of(1)), asFile('healthy.pdf', Uint8Array.of(3))], null, {
    confirmRasterize: async (name, original, retry) => {
      consentCalls++;
      assert.equal(name, 'bad-page-tree.pdf');
      assert.match(original.message, /Expected instance of e/);
      assert.match(retry.message, /Expected instance of e/);
      return true;
    },
    rasterizeFile: async (bytes, output, name) => { rasterCalls++; output.addPage({ rasterFallback: name, firstByte: new Uint8Array(bytes)[0] }); },
  });
  assert.equal(consentCalls, 1);
  assert.equal(rasterCalls, 1);
  assert.equal(merged.pages.length, 2);
  assert.deepEqual(merged.pages[0], { rasterFallback: 'bad-page-tree.pdf', firstByte: 1 });
  assert.equal(merged.pages[1].source, 'healthy');
});

test('page-image fallback is not used when the user declines consent', async () => {
  const FakeDocument = brokenPageTreeLibrary();
  let rasterCalls = 0;
  await assert.rejects(
    mergePdfDocuments(FakeDocument, [asFile('bad-page-tree.pdf', Uint8Array.of(1)), asFile('healthy.pdf', Uint8Array.of(3))], null, {
      confirmRasterize: async () => false,
      rasterizeFile: async () => { rasterCalls++; },
    }),
    /Could not import “bad-page-tree\.pdf” as vector pages.*No image conversion was performed/
  );
  assert.equal(rasterCalls, 0);
});

test('merge reports the specific unavailable file instead of a generic undefined-document error', async () => {
  await assert.rejects(
    mergePdfDocuments(PDFDocument, [{ name: 'missing.pdf' }, asFile('other.pdf', await makePdf(100, 100))]),
    /Could not read “missing\.pdf”/
  );
});

test('invalid PDF errors name the file that could not be opened', async () => {
  await assert.rejects(
    mergePdfDocuments(PDFDocument, [asFile('broken.pdf', Uint8Array.of(1, 2, 3)), asFile('valid.pdf', await makePdf(100, 100))]),
    /Could not import “broken\.pdf” as vector pages/
  );
});
