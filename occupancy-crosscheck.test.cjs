// SPDX-License-Identifier: Apache-2.0
"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { analyze } = require("./occupancy.js");
const { frames } = require("./replay.js").generate();

test("all dashboard thresholds and windows match independent column counts", () => {
  const thresholds = [-75, -65, -55, -45, -35, -30];
  for (const [start, end] of [
    [0, 480],
    [0, 120],
    [120, 240],
    [240, 360],
    [360, 480],
  ]) {
    const rows = frames.slice(start, end);
    const observed = rows.filter((row) => row !== null);
    const columns = Array.from({ length: 640 }, (_, j) => observed.map((row) => row[j]));
    for (const threshold of thresholds) {
      const report = analyze(frames, threshold, start, end);
      let total = 0;
      for (const [j, column] of columns.entries()) {
        const hits = column.filter((value) => value >= threshold).length;
        const peakDb = Math.max(...column);
        const peakFrame = start + rows.findIndex((row) => row?.[j] === peakDb);
        total += hits;
        assert.deepEqual(report.byBin[j], {
          hits,
          ratio: hits / observed.length,
          peakDb,
          peakFrame,
        });
      }
      assert.equal(report.occupiedCells, total);
      assert.equal(report.totalCells, observed.length * 640);
      assert.deepEqual(
        report.byFrame,
        rows.map((row) => (row === null ? null : row.filter((db) => db >= threshold).length)),
      );
    }
  }
});
