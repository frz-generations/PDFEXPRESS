/*
 * FRZ PDF Express — progressive local page rendering helper
 * Copyright (c) 2026 Faraz Ahammed CM / FRZ Generations. All rights reserved except as granted by the MIT License.
 * SPDX-License-Identifier: MIT
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.FRZPdfRender = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  async function renderPagesProgressively(pdfDoc, options) {
    const opts = options || {};
    const pages = Array.isArray(opts.pageNumbers) ? opts.pageNumbers.slice() : [];
    if (typeof opts.renderPage !== 'function') throw new TypeError('renderPage must be a function');
    const requested = Number(opts.concurrency) || 2;
    const concurrency = Math.max(1, Math.min(4, Math.floor(requested)));
    let cursor = 0;
    let completed = 0;
    let errors = 0;

    async function worker() {
      while (!opts.signal?.aborted) {
        const position = cursor++;
        if (position >= pages.length) return;
        const pageNumber = pages[position];
        try {
          const result = await opts.renderPage(pdfDoc, pageNumber, opts.scale, opts.signal);
          if (opts.signal?.aborted) return;
          if (typeof opts.onPage === 'function') await opts.onPage(pageNumber, result);
          completed++;
        } catch (error) {
          if (opts.signal?.aborted) return;
          errors++;
          if (typeof opts.onError === 'function') await opts.onError(pageNumber, error);
        }
      }
    }

    await Promise.all(Array.from({ length: Math.min(concurrency, pages.length) }, () => worker()));
    return { completed, errors, aborted: !!opts.signal?.aborted, total: pages.length };
  }

  return { renderPagesProgressively };
});
