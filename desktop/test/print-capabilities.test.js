/*
 * FRZ PDF Express — printer capability regression tests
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
const { parseLpOptions, buildLpArgs, dimensionsForPaper, mapWindowsCapabilities } = require('../print-capabilities');

test('CUPS output exposes paper, media and quality choices but no tray selector', () => {
  const caps = parseLpOptions([
    'PageSize/Media Size: *iso_a4_210x297mm iso_a3_297x420mm na_letter_8.5x11in',
    'InputSlot/Media Source: *Auto Tray1 PhotoTray',
    'MediaType/Media Type: *Plain Glossy',
    'Resolution/Output Resolution: *300dpi 600dpi 1200dpi',
    'OutputMode/Output Mode: *Color Gray',
  ].join('\n'));
  assert.deepEqual(caps.paperSizes.map(x => x.value), ['iso_a4_210x297mm', 'iso_a3_297x420mm', 'na_letter_8.5x11in']);
  assert.equal(Object.hasOwn(caps, 'tray'), false);
  assert.equal(Object.hasOwn(caps, 'trayKey'), false);
  assert.deepEqual(caps.mediaType.map(x => x.value), ['Plain', 'Glossy']);
  assert.deepEqual(caps.quality.map(x => x.value), ['300dpi', '600dpi', '1200dpi']);
  assert.equal(caps.qualityKey, 'Resolution');
  assert.equal(caps.paperSizes[0].def, true);
  assert.equal(caps.paperSizes[1].def, false);
  assert.deepEqual(dimensionsForPaper('iso_a4_210x297mm'), { widthMm: 210, heightMm: 297 });
  assert.deepEqual(dimensionsForPaper('na_letter_8.5x11in'), { widthMm: 215.9, heightMm: 279.4 });
});

test('CUPS parser ignores input-slot data, does not mislabel color mode or accept unsafe options', () => {
  const caps = parseLpOptions([
    'OutputMode/Output Mode: *Color Gray',
    'InputSlot/Media Source: *Auto Bad$(command) Tray_2',
    'media-source/Media source: *auto main rear',
    'PageSize/Media Size: *A4;touch',
  ].join('\n'));
  assert.deepEqual(caps.quality, []);
  assert.equal(Object.hasOwn(caps, 'tray'), false);
  assert.equal(Object.hasOwn(caps, 'trayKey'), false);
  assert.deepEqual(caps.paperSizes, []);
});

test('CUPS parser recognizes standard media-type and quality option names without source options', () => {
  const caps = parseLpOptions([
    'InputSlot/Legacy source: *Auto',
    'media-source/Media source: *auto main rear',
    'MediaType/Legacy media: *Plain Glossy',
    'media-type/Media type: *stationery photographic-glossy',
    'printer-resolution/Resolution: *300dpi 600dpi',
  ].join('\n'));
  assert.equal(Object.hasOwn(caps, 'tray'), false);
  assert.equal(Object.hasOwn(caps, 'trayKey'), false);
  assert.deepEqual(caps.mediaType.map(x => x.value), ['stationery', 'photographic-glossy']);
  assert.equal(caps.mediaTypeKey, 'media-type');
  assert.deepEqual(caps.quality.map(x => x.value), ['300dpi', '600dpi']);
  assert.equal(caps.qualityKey, 'printer-resolution');
});

test('CUPS job arguments ignore any injected tray/source choice and preserve other selected options', () => {
  const args = buildLpArgs({
    printer: 'Office Printer', copies: 3, sides: 'long', paperSize: 'iso_a4_210x297mm',
    tray: 'Tray1', trayKey: 'InputSlot', mediaType: 'Glossy', quality: '600dpi', qualityKey: 'Resolution',
    color: false, title: 'Quarterly report',
  });
  assert.deepEqual(args, [
    '-d', 'Office Printer', '-n', '3', '-o', 'sides=two-sided-long-edge',
    '-o', 'media=iso_a4_210x297mm', '-o', 'MediaType=Glossy',
    '-o', 'Resolution=600dpi', '-o', 'print-color-mode=monochrome', '-t', 'Quarterly report',
  ]);
  assert.equal(args.some(arg => /^(?:InputSlot|InputBin|media-source)=/i.test(arg)), false);
});

test('unsafe option values are ignored and copy count is bounded', () => {
  const args = buildLpArgs({
    printer: 'Queue', copies: 900, sides: 'unknown', paperSize: 'A4; rm -rf', tray: 'Tray 1',
    trayKey: 'media-source', mediaType: 'Plain', quality: '600dpi', qualityKey: 'Resolution', qualityLevel: 'draft',
  });
  assert.deepEqual(args, [
    '-d', 'Queue', '-n', '99', '-o', 'sides=one-sided', '-o', 'MediaType=Plain',
    '-o', 'Resolution=600dpi',
  ]);
  assert.equal(args.some(arg => /^(?:InputSlot|InputBin|media-source)=/i.test(arg)), false);
});

test('Windows capabilities retain paper, media and quality but never map input-bin features', () => {
  const caps = mapWindowsCapabilities([
    { name: 'psk:PageMediaSize', uri: 'psk-uri', options: [
      { name: 'psk:ISOA4', uri: 'psk-uri', widthMm: 210, heightMm: 297, def: true },
      { name: 'psk:NorthAmericaLetter', uri: 'psk-uri', widthMm: 215.9, heightMm: 279.4 },
      { name: 'psk:CustomMediaSize', uri: 'psk-uri', widthMm: 0, heightMm: 0 },
    ] },
    { name: 'psk:PageInputBin', uri: 'psk-uri', options: [{ name: 'psk:Tray2', display: 'Rear tray', uri: 'psk-uri' }, { name: 'psk:AutoSelect' }] },
    { name: 'psk:JobInputBin', options: [{ name: 'psk:AutoSelect' }, { name: 'psk:MultipurposeTray' }] },
    { name: 'psk:DocumentInputBin', options: [{ name: 'psk:Tray3' }] },
    { name: 'psk:PageMediaType', uri: 'psk-uri', options: [{ name: 'psk:Plain', display: 'Plain paper' }] },
    { name: 'psk:PageOutputQuality', uri: 'psk-uri', options: [{ name: 'psk:Draft' }, { name: 'psk:High' }] },
  ]);
  assert.equal(caps.win, true);
  assert.deepEqual(caps.paperSizes.map(x => [x.value, x.label, x.def]), [['psk:ISOA4', 'A4', true], ['psk:NorthAmericaLetter', 'Letter', false]]);
  assert.equal(caps.feats.paperSize.feature, 'psk:PageMediaSize');
  assert.equal(caps.meta['paperSize|psk:ISOA4'], 'psk-uri');
  assert.equal(Object.hasOwn(caps, 'tray'), false);
  assert.equal(caps.feats.tray, undefined);
  assert.deepEqual(caps.mediaType.map(x => x.value), ['psk:Plain']);
  assert.deepEqual(caps.quality.map(x => x.value), ['psk:Draft', 'psk:High']);
  assert.equal(caps.qualityKey, 'ticket');
});

test('Windows delta ticket clones selected capability options and declares only referenced namespaces', () => {
  const source = fs.readFileSync(path.join(__dirname, '../winprint.js'), 'utf8');
  assert.match(source, /\$capsStream = \$q\.GetPrintCapabilitiesAsXml\(\)/);
  assert.match(source, /\$ticketDoc\.ImportNode\(\$sourceOption, \$true\)/);
  assert.match(source, /Copy-ReferencedNamespaces \$sourceFeature \$ticketRoot \$capNs/);
  assert.match(source, /Copy-ReferencedNamespaces \$sourceOption \$ticketRoot \$capNs \$true/);
  assert.doesNotMatch(source, /Copy-InScopeNamespaces \$capsDoc\.DocumentElement/);
  assert.match(source, /GetNamespaceOfPrefix\(\$prefix\)/);
  assert.match(source, /GetNamespaceOfPrefix\(''\)/);
  assert.match(source, /if \(\$a\.LocalName -eq 'name'\) \{ Add-QNameNamespace/);
  assert.match(source, /if \(\$a\.LocalName -eq 'constrained'\) \{ Add-QNameNamespace/);
  assert.match(source, /if \(\$a\.LocalName -eq 'type' -and \$a\.NamespaceURI -eq \$xsiNs\) \{ Add-QNameNamespace/);
  assert.match(source, /ancestor-or-self::psf:Property/);
  assert.match(source, /if \(\$uri -eq 'http:\/\/schemas\.microsoft\.com\/windows\/2003\/08\/printing\/printschemakeywords'\) \{ \$uri = 'https:\/\/schemas\.microsoft\.com\/windows\/2003\/08\/printing\/printschemakeywords' \}/);
  assert.match(source, /IsWellFormedUriString\(\$uri, \[System\.UriKind\]::Absolute\)/);
  assert.match(source, /invalid namespace URI for prefix/);
  assert.match(source, /CreateAttribute\('xmlns', \$prefix, \$xmlnsNs\)/);
  assert.match(source, /Conflicting namespace binding for prefix/);
  assert.match(source, /SelectNodes\('\.\/\/psf:Property', \$ticketNs\)/);
  assert.match(source, /\$property\.ParentNode\.RemoveChild\(\$property\)/);
  assert.match(source, /\$ticketStream\.CopyTo\(\$ticketFile\)/);
  assert.match(source, /diagnosticPath = \$ticketDiagnosticPath/);
  assert.doesNotMatch(source, /Append\('<psf:Feature name="' \+ \$fe \+ '".*<psf:Option name=/);
});

test('Windows PrintTicket merge rejection returns a pre-submit fallback result to the Electron renderer', () => {
  const source = fs.readFileSync(path.join(__dirname, '../winprint.js'), 'utf8');
  assert.match(source, /\$delta = \$null/);
  assert.match(source, /\$requestedFeatures\.Count -gt 0/);
  assert.match(source, /\$q\.MergeAndValidatePrintTicket\(\$pt0, \$delta\)/);
  assert.match(source, /fallbackRequired = \$true; stage = 'pre-submit'/);
  assert.match(source, /\$pt\.GetXmlStream\(\)/);
  assert.match(source, /if \(-not \$matched\)/);
  assert.match(source, /\$printStage = 'submitting'/);
  assert.match(source, /\$safeFallback = \(\$printStage -eq 'pre-submit'\)/);
  assert.doesNotMatch(source, /\$dlg\.ShowDialog\(\)/);
  assert.match(source, /Windows print helper exited without returning a result/);
  assert.match(source, /Windows PowerShell could not be started/);
});

test('Windows direct printing uses the queue default ticket and filters input-bin overrides', () => {
  const source = fs.readFileSync(path.join(__dirname, '../winprint.js'), 'utf8');
  assert.match(source, /\$base = \$q\.DefaultPrintTicket/);
  assert.match(source, /if \(-not \$base\) \{ throw "Windows did not return this queue's DefaultPrintTicket/);
  assert.doesNotMatch(source, /\$q\.UserPrintTicket/);
  assert.match(source, /\$requestedFeatures = @\(\$j\.features \| Where-Object \{[\s\S]*?InputBin\$'/);
});

test('pre-submit Windows failures keep FRZ open and make the system dialog optional; ambiguous failures retain the queue check', () => {
  const source = fs.readFileSync(path.join(__dirname, '../../print.js'), 'utf8');
  assert.match(source, /if \(wr && wr\.fallbackRequired === true && wr\.stage === 'pre-submit'\)[\s\S]*?else \{[\s\S]*?const continueFallback = window\.confirm\([\s\S]*?if \(!continueFallback\)/);
  assert.match(source, /await doSystemPrint\(part\)/);
  assert.match(source, /id="prSystemPrint" hidden>System print dialog…<\/button>/);
  assert.match(source, /g\('prSystemPrint'\)\.hidden = false/);
  assert.match(source, /wr\.diagnosticPath[\s\S]*?rejected PrintTicket XML was saved locally/);
  assert.doesNotMatch(source, /id="(?:prTray|pyTray)"/);
  assert.doesNotMatch(source, /addFeature\('tray'|pick\('tray'|trayKey:|autoTray/);
  assert.match(source, /id="prPaper"/);
  assert.match(source, /id="prMType"/);
  assert.match(source, /id="prQual"/);
  const preSubmitStart = source.indexOf("if (wr && wr.fallbackRequired === true && wr.stage === 'pre-submit')");
  const preSubmitEnd = source.indexOf('} else {', preSubmitStart);
  const preSubmit = source.slice(preSubmitStart, preSubmitEnd);
  assert.ok(preSubmitStart >= 0 && preSubmitEnd > preSubmitStart, 'pre-submit fallback branch exists');
  assert.match(preSubmit, /FRZ print window stays open/);
  assert.match(preSubmit, /no job was submitted by this attempt/);
  assert.match(preSubmit, /click System print dialog/);
  assert.match(preSubmit, /return false/);
  assert.doesNotMatch(preSubmit, /doSystemPrint/);
  assert.match(source, /Windows direct printing reported a failure' \+ \(failure \? ': ' \+ failure/);
  assert.match(source, /if \(dialogOpened && !\(o\.sides === 'manual' && part === 'front'\)\)/);
  assert.match(source, /try \{\s*wr = await D\.printImages\([\s\S]*?\} catch \(e\) \{\s*wr = \{ ok: false/);
  const confirm = source.indexOf("window.confirm('The system print dialog has closed.");
  const decline = source.indexOf('if (!confirmed)', confirm);
  const manualState = source.indexOf('dlg._systemPrint = true', confirm);
  assert.ok(confirm >= 0 && decline > confirm && manualState > decline, 'manual back-side flow must follow an explicit confirmation');
});

test('Windows queue-default jobs use PrintDocument without overriding the default paper source', () => {
  const renderer = fs.readFileSync(path.join(__dirname, '../../print.js'), 'utf8');
  const helper = fs.readFileSync(path.join(__dirname, '../winprint.js'), 'utf8');
  assert.match(renderer, /const paperIsDefault = o\.paper === 'same' \|\| !hasPaperCapability \|\| !!\(selectedPaper && selectedPaper\.def\)/);
  assert.match(renderer, /const useQueueDefaults = !dlg\._devmode && !g\('prMType'\)\.value && !g\('prQual'\)\.value && paperIsDefault && feats\.length === 0/);
  assert.match(renderer, /paper: paperIsDefault \? '' : o\.paper[\s\S]*useQueueDefaults/);
  assert.match(helper, /const useQueueDefaults = o\.useQueueDefaults === true;\s*const mode = dm \|\| useQueueDefaults \? 'printdm' : 'print';/);
  assert.match(helper, /if \(\$Mode -eq 'printdm'\)/);
  assert.match(helper, /\$ps\.Duplex = \[System\.Drawing\.Printing\.Duplex\]::Simplex/);
  assert.match(helper, /\$pd\.DefaultPageSettings\.Color = \[bool\]\$j\.color/);
  assert.match(helper, /without a paper-source override; unselected paper, media and quality use queue defaults/);
  assert.doesNotMatch(helper, /JobInputBin/);
});
