// SPDX-License-Identifier: Apache-2.0
"use strict";
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { analyze } = require("./occupancy.js");
const { detect } = require("./events.js");

test("missing bins are neither occupied nor quiet, including at negative thresholds", () => {
  const rows = [[-2, null, null], null, [-1, -5, null], [null, -1, null]];
  const r = analyze(rows, -2);
  assert.equal(r.totalCells, 4);
  assert.equal(r.occupiedCells, 3);
  assert.deepEqual(r.byFrame, [1, null, 1, 1]);
  assert.deepEqual(
    r.byBin.map((b) => b.ratio),
    [1, 0.5, null],
  );
  assert.equal(r.byBin[2].peakFrame, null);
  assert.equal(r.byBin[0].peakFrame, 2);
  assert.equal(analyze(rows, -2, 2, 4).byBin[0].ratio, 1);
  const events = detect(rows, -2);
  assert.equal(events.length, 2);
  assert.deepEqual(
    events.map((e) => [e.start, e.end, e.peakBin]),
    [
      [0, 1, 0],
      [2, 4, 0],
    ],
  );
});

test("measured grid totals reconcile across partial windows and per-bin dropouts", () => {
  const rows = Array.from({ length: 65 }, (_, i) =>
    i % 13 === 1
      ? null
      : Array.from({ length: 256 }, (_, b) => ((i + b) % 7 ? ((i * 13 + b * 5) % 17) - 4 : null)),
  );
  for (const threshold of [-3, 0, 6, 11]) {
    for (const [lo, hi] of [
      [0, 65],
      [0, 30],
      [30, 60],
      [60, 65],
    ]) {
      const report = analyze(rows, threshold, lo, hi);
      const window = rows.slice(lo, hi);
      const all = window.flat().filter(Number.isFinite);
      assert.equal(report.totalCells, all.length);
      assert.equal(report.occupiedCells, all.filter((v) => v >= threshold).length);
      report.byBin.forEach((bin, j) => {
        const samples = window.map((row) => row?.[j]).filter(Number.isFinite);
        const hits = samples.filter((n) => n >= threshold).length;
        assert.equal(bin.hits, hits);
        assert.equal(bin.ratio, samples.length ? hits / samples.length : null);
        assert.equal(report.observed - (bin.missing || 0), samples.length);
      });
    }
  }
});
