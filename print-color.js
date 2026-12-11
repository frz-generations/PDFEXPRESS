/*!
 * FRZ PDF Express — print color preparation
 * Copyright (c) 2026 Faraz Ahammed CM / FRZ Generations
 * Sole creators: Faraz Ahammed CM / FRZ Generations.
 * SPDX-License-Identifier: MIT
 * Keep this notice and the original creator credit; see ../LICENSE and ../NOTICE.
 */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.frzPrintColor = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  function resolveGrayscale(grayChecked, letPrinter) {
    const gray = Boolean(grayChecked) && !Boolean(letPrinter);
    return Object.freeze({ gray, grayPrinter: gray });
  }

  function grayscalePixels(rgba) {
    if (!rgba || typeof rgba.length !== 'number' || rgba.length % 4 !== 0) {
      throw new TypeError('Expected an RGBA pixel buffer.');
    }
    for (let i = 0; i < rgba.length; i += 4) {
      const luminance = 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
      rgba[i] = luminance;
      rgba[i + 1] = luminance;
      rgba[i + 2] = luminance;
    }
    return rgba;
  }

  return Object.freeze({ resolveGrayscale, grayscalePixels });
});
