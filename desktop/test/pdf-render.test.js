/*
 * FRZ PDF Express — progressive page renderer regression tests
 * Copyright (c) 2026 Faraz Ahammed CM / FRZ Generations. MIT License.
 * SPDX-License-Identifier: MIT
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { renderPagesProgressively } = require('../../pdf-render.js');

test('progressively renders every requested page with bounded workers and reports completion', async () => {
  let active = 0;
  let peak = 0;
  const rendered = [];
  const result = await renderPagesProgressively({ id: 'local-doc' }, {
    pageNumbers: [1, 2, 3, 4, 5, 6],
    scale: 0.32,
    concurrency: 2,
    renderPage: async (doc, page, scale) => {
      assert.equal(doc.id, 'local-doc');
      assert.equal(scale, 0.32);
      active++;
      peak = Math.max(peak, active);
      await new Promise(resolve => setTimeout(resolve, page % 2 ? 3 : 1));
      active--;
      return { page };
    },
    onPage: async (page, result) => rendered.push([page, result.page]),
  });
  assert.equal(peak, 2);
  assert.equal(result.completed, 6);
  assert.equal(result.errors, 0);
  assert.equal(result.aborted, false);
  assert.deepEqual(rendered.map(([page]) => page).sort((a, b) => a - b), [1, 2, 3, 4, 5, 6]);
});

test('a failed page is reported without preventing other pages from rendering', async () => {
  const failures = [];
  const successes = [];
  const result = await renderPagesProgressively({}, {
    pageNumbers: [1, 2, 3],
    renderPage: async (_doc, page) => {
      if (page === 2) throw new Error('synthetic render failure');
      return page;
    },
    onPage: page => successes.push(page),
    onError: (page, error) => failures.push([page, error.message]),
  });
  assert.deepEqual(successes.sort(), [1, 3]);
  assert.deepEqual(failures, [[2, 'synthetic render failure']]);
  assert.equal(result.completed, 2);
  assert.equal(result.errors, 1);
});

test('an aborted render queue does not request additional pages', async () => {
  const controller = new AbortController();
  const started = [];
  const resultPromise = renderPagesProgressively({}, {
    pageNumbers: [1, 2, 3, 4],
    concurrency: 1,
    signal: controller.signal,
    renderPage: async (_doc, page) => {
      started.push(page);
      controller.abort();
      return page;
    },
    onPage: () => assert.fail('aborted render must not update a view'),
  });
  const result = await resultPromise;
  assert.deepEqual(started, [1]);
  assert.equal(result.aborted, true);
  assert.equal(result.completed, 0);
});
