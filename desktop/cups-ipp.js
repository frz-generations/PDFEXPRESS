/*
 * FRZ PDF Express — local CUPS IPP capability discovery
 * Copyright (c) 2026 Faraz Ahammed CM / FRZ Generations. MIT License. SPDX-License-Identifier: MIT
 * Keep this notice and the original creator credit; see ../LICENSE and ../NOTICE.
 */
'use strict';

const http = require('node:http');
const fs = require('node:fs');
const { dimensionsForPaper, labelFor, SAFE_OPTION } = require('./print-capabilities');

const REQUESTED = [
  'media-supported', 'media-default',
  'media-type-supported', 'media-type-default', 'media-col-database',
  'printer-resolution-supported', 'printer-resolution-default',
  'print-quality-supported', 'print-quality-default',
];
const MAX_RESPONSE_BYTES = 512 * 1024;
const MAX_COLLECTION_DEPTH = 8;

function encodeAttr(tag, name, value, additional = false) {
  const n = Buffer.from(additional ? '' : name, 'utf8');
  const v = Buffer.isBuffer(value) ? value : Buffer.from(String(value), 'utf8');
  const head = Buffer.alloc(3 + n.length + 2);
  head[0] = tag;
  head.writeUInt16BE(n.length, 1);
  n.copy(head, 3);
  head.writeUInt16BE(v.length, 3 + n.length);
  return Buffer.concat([head, v]);
}

function createGetPrinterAttributesRequest(queueName, requestId = 1) {
  if (typeof queueName !== 'string' || !queueName.trim() || queueName.length > 255 || /[\0\r\n]/.test(queueName)) throw new TypeError('Invalid CUPS printer name.');
  const uri = 'ipp://localhost/printers/' + encodeURIComponent(queueName);
  const header = Buffer.alloc(8);
  header[0] = 2; header[1] = 0;
  header.writeUInt16BE(0x000b, 2);
  header.writeUInt32BE((Number(requestId) >>> 0) || 1, 4);
  const parts = [header, Buffer.from([0x01])];
  parts.push(encodeAttr(0x47, 'attributes-charset', 'utf-8'));
  parts.push(encodeAttr(0x48, 'attributes-natural-language', 'en'));
  parts.push(encodeAttr(0x45, 'printer-uri', uri));
  parts.push(encodeAttr(0x49, 'document-format', 'application/pdf'));
  REQUESTED.forEach((name, i) => parts.push(encodeAttr(0x44, 'requested-attributes', name, i > 0)));
  parts.push(Buffer.from([0x03]));
  return Buffer.concat(parts);
}

function readLength(buffer, offset) {
  if (offset + 2 > buffer.length) throw new Error('Truncated IPP message.');
  return buffer.readUInt16BE(offset);
}

function decodeValue(tag, value) {
  if (tag === 0x21 || tag === 0x23) {
    if (value.length !== 4) return null;
    return value.readInt32BE(0);
  }
  if (tag === 0x22) return value.length ? value[0] !== 0 : null;
  if (tag === 0x32) {
    if (value.length !== 9) return null;
    return { x: value.readInt32BE(0), y: value.readInt32BE(4), units: value[8] };
  }
  if (tag === 0x35 || tag === 0x36) {
    if (value.length < 4) return value.toString('utf8');
    const langLen = value.readUInt16BE(0), textLenAt = 2 + langLen;
    if (textLenAt + 2 > value.length) return '';
    const textLen = value.readUInt16BE(textLenAt);
    return value.subarray(textLenAt + 2, textLenAt + 2 + textLen).toString('utf8');
  }
  if (tag === 0x30) return value.toString('hex');
  return value.toString('utf8');
}

function readCollection(buffer, offset, depth = 0) {
  if (depth > MAX_COLLECTION_DEPTH) throw new Error('IPP collection nesting is too deep.');
  const result = Object.create(null);
  let memberName = '';
  while (offset < buffer.length) {
    const tag = buffer[offset++];
    if (tag === 0x37) {
      const nameLen = readLength(buffer, offset); offset += 2;
      const valueLen = readLength(buffer, offset); offset += 2 + valueLen;
      if (nameLen !== 0 || valueLen !== 0 || offset > buffer.length) throw new Error('Invalid IPP collection terminator.');
      return { value: result, offset };
    }
    const nameLen = readLength(buffer, offset); offset += 2;
    if (offset + nameLen > buffer.length) throw new Error('Truncated IPP collection member.');
    const fieldName = buffer.subarray(offset, offset + nameLen).toString('utf8'); offset += nameLen;
    const valueLen = readLength(buffer, offset); offset += 2;
    if (offset + valueLen > buffer.length) throw new Error('Truncated IPP collection value.');
    const raw = buffer.subarray(offset, offset + valueLen); offset += valueLen;
    if (tag === 0x4a) {
      memberName = raw.toString('utf8');
      continue;
    }
    const key = fieldName || memberName;
    if (!key) continue;
    let item;
    if (tag === 0x34) {
      if (valueLen !== 0) throw new Error('Invalid nested IPP collection.');
      const nested = readCollection(buffer, offset, depth + 1);
      item = nested.value; offset = nested.offset;
    } else item = decodeValue(tag, raw);
    if (!Object.prototype.hasOwnProperty.call(result, key)) result[key] = [];
    result[key].push(item);
  }
  throw new Error('Unterminated IPP collection.');
}

function parseIppResponse(input) {
  const buffer = Buffer.isBuffer(input) ? input : Buffer.from(input || []);
  if (buffer.length < 9) throw new Error('IPP response is too short.');
  const version = [buffer[0], buffer[1]];
  const statusCode = buffer.readUInt16BE(2);
  const requestId = buffer.readUInt32BE(4);
  const attributes = Object.create(null);
  let offset = 8, lastName = '';
  while (offset < buffer.length) {
    const tag = buffer[offset++];
    if (tag === 0x03) break;
    if (tag <= 0x0f) { lastName = ''; continue; }
    const nameLen = readLength(buffer, offset); offset += 2;
    if (offset + nameLen > buffer.length) throw new Error('Truncated IPP attribute name.');
    const suppliedName = buffer.subarray(offset, offset + nameLen).toString('utf8'); offset += nameLen;
    if (suppliedName) lastName = suppliedName;
    const name = suppliedName || lastName;
    const valueLen = readLength(buffer, offset); offset += 2;
    if (offset + valueLen > buffer.length) throw new Error('Truncated IPP attribute value.');
    const raw = buffer.subarray(offset, offset + valueLen); offset += valueLen;
    if (!name) continue;
    let value;
    if (tag === 0x34) {
      if (valueLen !== 0) throw new Error('Invalid IPP collection value.');
      const collection = readCollection(buffer, offset);
      value = collection.value; offset = collection.offset;
    } else value = decodeValue(tag, raw);
    if (!Object.prototype.hasOwnProperty.call(attributes, name)) attributes[name] = [];
    attributes[name].push(value);
  }
  return { version, statusCode, requestId, attributes };
}

function asArray(value) { return Array.isArray(value) ? value : value == null ? [] : [value]; }
function scalar(value) { return Array.isArray(value) ? value[0] : value; }
function defaultValue(attributes, key) {
  return String(scalar(attributes[key]) ?? '').toLowerCase();
}
function cleanValue(value) {
  if (typeof value === 'string' && SAFE_OPTION.test(value)) return value;
  if (typeof value === 'number' && Number.isInteger(value)) return String(value);
  return '';
}
function isGeneric(value, category) {
  const v = String(value).toLowerCase().replace(/[_\s]/g, '-');
  if (['auto', 'automatic', 'auto-select', 'automatic-feed', 'none', 'unknown', 'not-specified'].includes(v)) return true;
  return category === 'mediaType' && ['any', 'unspecified'].includes(v);
}
function readable(value, category) {
  const key = String(value).toLowerCase().replace(/_/g, '-');
  const special = {
    stationery: 'Plain paper', 'stationery-lightweight': 'Lightweight paper', 'stationery-heavyweight': 'Heavyweight paper',
    photographic: 'Photo paper', 'photographic-glossy': 'Photo paper (glossy)', 'photographic-matte': 'Photo paper (matte)',
    transparency: 'Transparency', envelope: 'Envelope', labels: 'Labels', cardstock: 'Cardstock', 'pre-printed': 'Pre-printed', letterhead: 'Letterhead',
  };
  if (special[key]) return special[key];
  return String(value).replace(/[_-]+/g, ' ').replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/\b\w/g, c => c.toUpperCase());
}
function optionList(values, defaultRaw, category) {
  const def = String(defaultRaw ?? '').toLowerCase();
  const seen = new Set(), out = [];
  for (const raw of values) {
    const value = cleanValue(raw);
    if (!value || isGeneric(value, category) || seen.has(value.toLowerCase())) continue;
    seen.add(value.toLowerCase());
    out.push({ value, label: readable(value, category), def: value.toLowerCase() === def });
  }
  return out;
}
function resolutionToken(r) {
  if (!r || !Number.isInteger(r.x) || !Number.isInteger(r.y) || r.x <= 0 || r.y <= 0) return null;
  const unit = r.units === 3 ? 'dpi' : r.units === 4 ? 'dpc' : '';
  if (!unit) return null;
  const value = r.x === r.y ? `${r.x}${unit}` : `${r.x}x${r.y}${unit}`;
  const label = r.x === r.y ? `${r.x} ${unit === 'dpi' ? 'dpi' : 'dpcm'}` : `${r.x} × ${r.y} ${unit === 'dpi' ? 'dpi' : 'dpcm'}`;
  return { value, label };
}
function mapIppCapabilities(response) {
  const attributes = response && response.attributes ? response.attributes : response || {};
  const vals = key => asArray(attributes[key]);
  const collections = vals('media-col-database').filter(v => v && typeof v === 'object');
  const collectionValues = key => collections.flatMap(c => asArray(c[key]).filter(v => v != null));
  const media = [...vals('media-supported'), ...collectionValues('media-size-name')];
  const mediaDefault = defaultValue(attributes, 'media-default');
  const paperSeen = new Set();
  const paperSizes = [];
  for (const raw of media) {
    const value = cleanValue(raw);
    if (!value || paperSeen.has(value.toLowerCase())) continue;
    paperSeen.add(value.toLowerCase());
    const dims = dimensionsForPaper(value) || {};
    paperSizes.push({ value, label: labelFor(value), ...dims, def: value.toLowerCase() === mediaDefault });
  }
  const types = [...vals('media-type-supported'), ...collectionValues('media-type')];
  const mediaTypes = optionList(types, defaultValue(attributes, 'media-type-default'), 'mediaType');
  const resolutions = vals('printer-resolution-supported').map(resolutionToken).filter(Boolean);
  const resolutionDefault = resolutionToken(scalar(attributes['printer-resolution-default']));
  const qualityValues = vals('print-quality-supported').filter(v => Number.isInteger(v) && v >= 3 && v <= 5);
  const qualityDefault = scalar(attributes['print-quality-default']);
  const quality = resolutions.length
    ? resolutions.map(r => ({ ...r, def: !!resolutionDefault && r.value === resolutionDefault.value }))
    : [...new Set(qualityValues)].map(v => ({ value: String(v), label: ({ 3: 'Draft', 4: 'Normal', 5: 'High' })[v] || `Quality ${v}`, def: Number(v) === qualityDefault }));
  return {
    direct: true, ipp: true, mediaType: mediaTypes,
    mediaTypeKey: 'media-type', quality, qualityKey: resolutions.length ? 'printer-resolution' : quality.length ? 'print-quality' : '',
    paperSizes,
  };
}

function mergeCapabilities(base, ipp) {
  const source = base || { direct: false, mediaType: [], quality: [], paperSizes: [] };
  const { tray: _tray, trayKey: _trayKey, autoTray: _autoTray, ...ppd } = source;
  if (!ipp || !ipp.ipp) return { ...ppd };
  const mergePaper = () => {
    const result = [], seen = new Map();
    for (const item of [...asArray(ppd.paperSizes), ...asArray(ipp.paperSizes)]) {
      if (!item || !item.value) continue;
      const key = String(item.value).toLowerCase();
      if (!seen.has(key)) { seen.set(key, result.length); result.push({ ...item }); }
      else {
        const old = result[seen.get(key)];
        if ((!old.widthMm || !old.heightMm) && item.widthMm && item.heightMm) Object.assign(old, { widthMm: item.widthMm, heightMm: item.heightMm });
        if (item.def) old.def = true;
      }
    }
    return result;
  };
  const result = { ...ppd, direct: true, ipp: true, paperSizes: mergePaper() };
  for (const key of ['mediaType', 'quality']) {
    if (Array.isArray(ipp[key]) && ipp[key].length) {
      result[key] = ipp[key];
      if (key === 'mediaType') result.mediaTypeKey = ipp.mediaTypeKey;
      if (key === 'quality') result.qualityKey = ipp.qualityKey;
    } else if (!Array.isArray(result[key])) result[key] = [];
  }
  return result;
}

function sendIppRequest(requestBody, options = {}) {
  return new Promise((resolve, reject) => {
    const socketPath = options.socketPath;
    const requestOptions = socketPath
      ? { socketPath, path: options.path, method: 'POST', headers: { Host: 'localhost:631', 'Content-Type': 'application/ipp', 'Content-Length': requestBody.length } }
      : { hostname: options.host || '127.0.0.1', port: options.port || 631, path: options.path, method: 'POST', headers: { 'Content-Type': 'application/ipp', 'Content-Length': requestBody.length } };
    const req = http.request(requestOptions, res => {
      const chunks = []; let size = 0;
      res.on('data', chunk => {
        size += chunk.length;
        if (size > MAX_RESPONSE_BYTES) { req.destroy(new Error('CUPS IPP response is too large.')); return; }
        chunks.push(chunk);
      });
      res.on('end', () => {
        if (res.statusCode !== 200) return reject(new Error(`CUPS returned HTTP ${res.statusCode || 'error'}.`));
        resolve(Buffer.concat(chunks));
      });
    });
    req.setTimeout(options.timeout || 900, () => req.destroy(new Error('CUPS capability request timed out.')));
    req.on('error', reject);
    req.end(requestBody);
  });
}

async function queryLocalPrinter(queueName, options = {}) {
  const requestBody = createGetPrinterAttributesRequest(queueName, options.requestId || Date.now());
  const path = '/printers/' + encodeURIComponent(queueName);
  const socketPath = Object.prototype.hasOwnProperty.call(options, 'socketPath')
    ? options.socketPath
    : ['/run/cups/cups.sock', '/var/run/cups/cups.sock'].find(p => fs.existsSync(p)) || '';
  let body;
  if (socketPath) {
    try { body = await sendIppRequest(requestBody, { ...options, socketPath, path }); } catch (e) { body = null; }
  }
  if (!body) body = await sendIppRequest(requestBody, { ...options, socketPath: '', path });
  const response = parseIppResponse(body);
  if (response.statusCode >= 0x0100) throw new Error(`CUPS IPP Get-Printer-Attributes returned status 0x${response.statusCode.toString(16)}.`);
  return mapIppCapabilities(response);
}

module.exports = {
  REQUESTED, createGetPrinterAttributesRequest, parseIppResponse,
  mapIppCapabilities, mergeCapabilities, queryLocalPrinter, resolutionToken,
};
