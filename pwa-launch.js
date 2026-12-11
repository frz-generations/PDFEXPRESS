/*
 * FRZ PDF Express — PWA file launch helper
 * Copyright (c) 2026 Faraz Ahammed CM / FRZ Generations.
 * SPDX-License-Identifier: MIT
 * See LICENSE and NOTICE for the required creator credit.
 */
(function (root) {
  'use strict';

  async function processPdfLaunch(launchParams, openPdfs, onError) {
    const handles = launchParams && Array.isArray(launchParams.files) ? launchParams.files : [];
    if (!handles.length) return 0;
    if (typeof openPdfs !== 'function') throw new TypeError('A PDF viewer callback is required.');

    const files = [];
    for (const handle of handles) {
      try {
        if (!handle || typeof handle.getFile !== 'function') throw new TypeError('Invalid file handle.');
        files.push(await handle.getFile());
      } catch (error) {
        if (typeof onError === 'function') onError(error, handle);
      }
    }
    if (files.length) await openPdfs(files);
    return files.length;
  }

  if (typeof module === 'object' && module.exports) module.exports = processPdfLaunch;
  if (root) root.FRZProcessPdfLaunch = processPdfLaunch;
})(typeof window !== 'undefined' ? window : globalThis);
