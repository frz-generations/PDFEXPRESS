/*!
 * FRZ PDF Express — local PDF merge helper
 * Copyright (c) 2026 Faraz Ahammed CM / FRZ Generations. MIT License. SPDX-License-Identifier: MIT
 */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.frzMergePdfDocuments = api.mergePdfDocuments;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const errorText = error => error && error.message ? error.message : String(error || 'Unknown PDF error');
  const report = (callback, message) => { try { callback?.(message); } catch (_) {} };

  function pageIndices(document) {
    const indices = document.getPageIndices();
    const count = document.getPageCount();
    if (!Array.isArray(indices) || !indices.length) throw new Error('This PDF has no readable pages.');
    if (indices.some(index => !Number.isInteger(index) || index < 0 || index >= count)) {
      throw new Error('This PDF contains an invalid page index.');
    }
    return indices;
  }

  function validateCopies(copiedPages, expectedCount) {
    if (!Array.isArray(copiedPages) || copiedPages.length !== expectedCount || copiedPages.some(page => !page)) {
      throw new Error('The PDF library returned an incomplete page copy.');
    }
  }

  function appendPages(output, pages) {
    pages.forEach(page => output.addPage(page));
  }

  async function mergePdfDocuments(PDFDocument, files, onProgress, recovery = {}) {
    if (!PDFDocument || typeof PDFDocument.create !== 'function' || typeof PDFDocument.load !== 'function') {
      throw new Error('The PDF merge library is unavailable. Reload the app and try again.');
    }
    if (!Array.isArray(files) || files.length < 2) throw new Error('Choose at least two PDF files.');

    const output = await PDFDocument.create();
    if (!(output instanceof PDFDocument)) throw new Error('The PDF library did not create a valid output document.');

    for (let fileIndex = 0; fileIndex < files.length; fileIndex++) {
      const file = files[fileIndex];
      const name = String(file?.name || `file ${fileIndex + 1}`);
      if (!file || typeof file.arrayBuffer !== 'function') {
        throw new Error(`Could not read “${name}”: the selected file is no longer available. Add it again and retry.`);
      }
      report(onProgress, `Reading file ${fileIndex + 1} of ${files.length}: ${name}…`);

      let bytes;
      try {
        bytes = await file.arrayBuffer();
      } catch (error) {
        throw new Error(`Could not read “${name}”: ${errorText(error)}`);
      }

      let source = null;
      let originalError = null;
      let copiedPages = null;
      try {
        source = await PDFDocument.load(bytes, { ignoreEncryption: true });
        if (!(source instanceof PDFDocument)) throw new Error('The PDF library returned an invalid source document.');
        const indices = pageIndices(source);
        copiedPages = await output.copyPages(source, indices);
        validateCopies(copiedPages, indices.length);
      } catch (error) {
        originalError = error;
      }
      if (!originalError) {
        try { appendPages(output, copiedPages); }
        catch (error) { throw new Error(`Could not attach pages from “${name}” to the merge output: ${errorText(error)}`); }
        continue;
      }

      let retryError = null;
      let normalizedPages = null;
      if (source instanceof PDFDocument) {
        try {
          report(onProgress, `Preparing a local compatibility copy of “${name}”…`);
          const normalizedBytes = await source.save({ useObjectStreams: false });
          const normalized = await PDFDocument.load(normalizedBytes, { ignoreEncryption: true, updateMetadata: false });
          if (!(normalized instanceof PDFDocument)) throw new Error('The compatibility copy could not be reopened.');
          const indices = pageIndices(normalized);
          normalizedPages = await output.copyPages(normalized, indices);
          validateCopies(normalizedPages, indices.length);
        } catch (error) {
          retryError = error;
        }
      }
      if (!retryError && normalizedPages) {
        try { appendPages(output, normalizedPages); }
        catch (error) { throw new Error(`Could not attach pages from the local compatibility copy of “${name}”: ${errorText(error)}`); }
        report(onProgress, `Recovered “${name}” using a local compatibility copy.`);
        continue;
      }

      if (typeof recovery.confirmRasterize === 'function' && typeof recovery.rasterizeFile === 'function') {
        let accepted = false;
        try { accepted = await recovery.confirmRasterize(name, originalError, retryError); } catch (_) {}
        if (accepted) {
          try {
            report(onProgress, `Adding “${name}” as page images…`);
            await recovery.rasterizeFile(bytes, output, name, onProgress);
            continue;
          } catch (error) {
            throw new Error(`Could not add “${name}” as page images: ${errorText(error)}`);
          }
        }
      }

      const retryText = retryError ? ` The local compatibility retry also failed (${errorText(retryError)}).` : '';
      throw new Error(`Could not import “${name}” as vector pages (${errorText(originalError)}).${retryText} No image conversion was performed. Use the Repair PDF tool or retry and explicitly allow the page-image fallback.`);
    }
    return output;
  }

  return { mergePdfDocuments };
});
