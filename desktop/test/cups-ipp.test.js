/*
 * FRZ PDF Express — CUPS IPP discovery regression tests
 * Copyright (c) 2026 Faraz Ahammed CM / FRZ Generations
 * Sole creators: Faraz Ahammed CM / FRZ Generations.
 * SPDX-License-Identifier: MIT
 * Keep this notice and the original creator credit; see ../../LICENSE and ../../NOTICE.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const {
  createGetPrinterAttributesRequest, parseIppResponse, mapIppCapabilities,
  mergeCapabilities, queryLocalPrinter,
} = require('../cups-ipp');
const { buildLpArgs } = require('../print-capabilities');

function valueBytes(tag, value) {
  if (Buffer.isBuffer(value)) return value;
  if ((tag === 0x21 || tag === 0x23) && Number.isInteger(value)) {
    const b = Buffer.alloc(4); b.writeInt32BE(value); return b;
  }
  return Buffer.from(String(value), 'utf8');
}
function attr(tag, name, value, additional = false) {
  const n = Buffer.from(additional ? '' : name, 'utf8'), v = valueBytes(tag, value);
  const h = Buffer.alloc(3 + n.length + 2); h[0] = tag; h.writeUInt16BE(n.length, 1); n.copy(h, 3); h.writeUInt16BE(v.length, 3 + n.length);
  return Buffer.concat([h, v]);
}
function values(tag, name, list) { return Buffer.concat(list.map((v, i) => attr(tag, name, v, i > 0))); }
function collection(name, members) {
  const parts = [attr(0x34, name, Buffer.alloc(0))];
  for (const [member, tag, value] of members) {
    parts.push(attr(0x4a, '', member));
    parts.push(attr(tag, '', value, true));
  }
  parts.push(Buffer.from([0x37, 0, 0, 0, 0]));
  return Buffer.concat(parts);
}
function resolution(x, y = x, units = 3) {
  const b = Buffer.alloc(9); b.writeInt32BE(x, 0); b.writeInt32BE(y, 4); b[8] = units; return b;
}
function responseFixture() {
  const h = Buffer.alloc(8); h[0] = 2; h[1] = 0; h.writeUInt16BE(0, 2); h.writeUInt32BE(1, 4);
  return Buffer.concat([
    h, Buffer.from([0x04]),
    values(0x44, 'media-source-supported', ['auto', 'main', 'rear']),
    attr(0x44, 'media-source-default', 'rear'),
    values(0x44, 'media-type-supported', ['stationery', 'photographic-glossy']),
    attr(0x44, 'media-type-default', 'stationery'),
    values(0x44, 'media-supported', ['iso_a4_210x297mm', 'na_letter_8.5x11in']),
    attr(0x44, 'media-default', 'iso_a4_210x297mm'),
    collection('media-col-database', [
      ['media-source', 0x44, 'main'],
      ['media-type', 0x44, 'envelope'],
      ['media-size-name', 0x44, 'iso_a5_148x210mm'],
    ]),
    values(0x32, 'printer-resolution-supported', [resolution(300), resolution(600)]),
    attr(0x32, 'printer-resolution-default', resolution(600)),
    values(0x23, 'print-quality-supported', [3, 4, 5]),
    attr(0x23, 'print-quality-default', 4),
    Buffer.from([0x03]),
  ]);
}

test('Get-Printer-Attributes requests the PDF queue capabilities used by this print flow', () => {
  const request = createGetPrinterAttributesRequest('Office Queue', 23);
  assert.equal(request.readUInt16BE(2), 0x000b);
  assert.equal(request.readUInt32BE(4), 23);
  const text = request.toString('latin1');
  assert.match(text, /ipp:\/\/localhost\/printers\/Office%20Queue/);
  assert.match(text, /application\/pdf/);
  for (const name of ['media-type-supported', 'media-col-database', 'printer-resolution-supported', 'print-quality-supported']) assert.ok(text.includes(name), `request must include ${name}`);
  assert.equal(text.includes('media-source-supported'), false, 'request must not discover tray/source options');
  assert.throws(() => createGetPrinterAttributesRequest('Bad\nQueue'), /Invalid CUPS printer name/);
});

test('IPP response parser ignores tray data but exposes paper types, sizes, defaults and resolutions', () => {
  const parsed = parseIppResponse(responseFixture());
  assert.equal(parsed.statusCode, 0);
  const caps = mapIppCapabilities(parsed);
  assert.equal(Object.hasOwn(caps, 'tray'), false);
  assert.deepEqual(caps.mediaType.map(x => x.value), ['stationery', 'photographic-glossy', 'envelope']);
  assert.equal(caps.mediaType.find(x => x.def).value, 'stationery');
  assert.deepEqual(caps.paperSizes.map(x => x.value), ['iso_a4_210x297mm', 'na_letter_8.5x11in', 'iso_a5_148x210mm']);
  assert.equal(caps.paperSizes.find(x => x.def).value, 'iso_a4_210x297mm');
  assert.equal(caps.paperSizes[0].label, 'A4');
  assert.deepEqual(caps.quality.map(x => x.value), ['300dpi', '600dpi']);
  assert.equal(caps.quality.find(x => x.def).value, '600dpi');
  assert.equal(Object.hasOwn(caps, 'trayKey'), false);
  assert.equal(caps.mediaTypeKey, 'media-type');
  assert.equal(caps.qualityKey, 'printer-resolution');
});

test('driverless IPP options replace placeholders without exposing or submitting a tray override', () => {
  const parsed = parseIppResponse(responseFixture());
  const ipp = mapIppCapabilities(parsed);
  const caps = mergeCapabilities({ direct: true, tray: [{ value: 'Auto', label: 'Auto' }], trayKey: 'InputSlot', mediaType: [], quality: [], paperSizes: [] }, ipp);
  assert.equal(caps.ipp, true);
  assert.equal(Object.hasOwn(caps, 'tray'), false);
  assert.equal(Object.hasOwn(caps, 'trayKey'), false);
  assert.ok(caps.mediaType.some(x => x.value === 'photographic-glossy'));
  const args = buildLpArgs({
    printer: 'Office Queue', copies: 1, sides: 'one', paperSize: 'iso_a4_210x297mm',
    tray: 'rear', trayKey: 'media-source', mediaType: 'photographic-glossy', mediaTypeKey: caps.mediaTypeKey,
    quality: '600dpi', qualityKey: caps.qualityKey,
  });
  assert.equal(args.some(arg => /^(?:InputSlot|InputBin|media-source)=/i.test(arg)), false);
  assert.ok(args.includes('media-type=photographic-glossy'));
  assert.ok(args.includes('printer-resolution=600dpi'));
  assert.ok(args.includes('media=iso_a4_210x297mm'));
});

test('local CUPS query posts an IPP request to the selected queue and returns parsed capabilities', async t => {
  let seenPath = '', seenType = '', seenRequest = Buffer.alloc(0);
  const server = http.createServer((req, res) => {
    seenPath = req.url; seenType = req.headers['content-type'];
    const chunks = [];
    req.on('data', chunk => chunks.push(chunk));
    req.on('end', () => {
      seenRequest = Buffer.concat(chunks);
      res.writeHead(200, { 'Content-Type': 'application/ipp' });
      res.end(responseFixture());
    });
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  t.after(() => new Promise(resolve => server.close(resolve)));
  const caps = await queryLocalPrinter('Office Queue', { host: '127.0.0.1', port: server.address().port, socketPath: null, requestId: 41, timeout: 1000 });
  assert.equal(seenPath, '/printers/Office%20Queue');
  assert.equal(seenType, 'application/ipp');
  assert.equal(seenRequest.readUInt16BE(2), 0x000b);
  assert.equal(caps.direct, true);
  assert.equal(Object.hasOwn(caps, 'tray'), false);
});

test('malformed IPP responses fail closed', () => {
  assert.throws(() => parseIppResponse(Buffer.from([2, 0, 0])), /too short/);
  const bad = Buffer.alloc(9); bad[0] = 2; bad[1] = 0; bad[8] = 0x44;
  assert.throws(() => parseIppResponse(bad), /Truncated/);
});
