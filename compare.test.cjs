// SPDX-License-Identifier: Apache-2.0
"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const SentinelCompare = require("./compare.js");
const { analyze } = SentinelCompare;

const UTC = Date.UTC(2026, 0, 1);
const recording = (frames, startMs = UTC) => ({
  frames,
  startMs,
  lowHz: 98000000,
  binHz: 7812.5,
  stepMs: 1000,
});
const rows = (n, value = -90) => Array.from({ length: n }, () => new Float32Array(16).fill(value));
const compare = (a, b, minRise) =>
  analyze(recording(a), recording(b, UTC + a.length * 1000), minRise);

function event(start, end, lowBin, highBin, peakFrame, peakBin, riseDb, kind) {
  return { start, end, lowBin, highBin, peakFrame, peakBin, riseDb, kind };
}

function stats(beforeCount, afterCount, beforeMedian, beforeMax, afterMax, threshold, hits, kind) {
  return { beforeCount, afterCount, beforeMedian, beforeMax, afterMax, threshold, hits, kind };
}

test("removes common-mode shifts and separates adjacent new and stronger signals", () => {
  assert.equal(globalThis.SentinelCompare, SentinelCompare);
  const a = rows(11),
    b = rows(14);
  for (const row of [...a, ...b]) {
    row[2] = -55;
    row[4] = -65;
  }
  for (const row of b) for (let j = 0; j < row.length; j++) row[j] += 12;
  for (const i of [6, 7]) {
    b[i][4] = -40;
    b[i][5] = -67;
  }
  const result = compare(a, b);
  assert.equal(result.sharedBins, 16);
  assert.deepEqual(result.events, [
    event(6, 8, 4, 4, 6, 4, 13, "stronger"),
    event(6, 8, 5, 5, 6, 5, 11, "new"),
  ]);
  assert.deepEqual(result.byBin[2], stats(11, 14, 35, 35, 35, 41, 0, "quiet"));
  assert.deepEqual(result.byBin[4], stats(11, 14, 25, 25, 38, 31, 2, "stronger"));
  assert.deepEqual(result.byBin[5], stats(11, 14, 0, 0, 11, 6, 2, "new"));
  assert.deepEqual(compare(a, b), result);
});

test("requires the earlier maximum plus one and honors scaled MAD and threshold equality", () => {
  const a = rows(12),
    b = rows(12);
  a[0][1] = -80;
  for (let i = 0; i < 12; i++) a[i][3] = i % 2 === 0 ? -92 : -88;
  for (const i of [0, 1]) {
    b[i][1] = -79.5;
    b[i][3] = -74;
  }
  for (const i of [5, 6]) {
    b[i][1] = -79;
    b[i][3] = -70;
  }
  const result = compare(a, b);
  assert.deepEqual(result.events, [
    event(5, 7, 3, 3, 5, 3, 20, "new"),
    event(5, 7, 1, 1, 5, 1, 11, "stronger"),
  ]);
  assert.deepEqual(result.byBin[1], stats(12, 12, 0, 10, 11, 11, 2, "stronger"));
  assert.deepEqual(result.byBin[3], stats(12, 12, 0, 2, 20, 6 * 1.4826 * 2, 2, "new"));
});

test("uses all slots for coverage, but excludes missing samples from normalization and peaks", () => {
  const a = rows(10).map((row) => Array.from(row));
  const b = rows(10).map((row) => Array.from(row));
  a[0] = null;
  b[0] = null;
  a[1][5] = null;
  b[1][5] = null;
  a[1][6] = a[2][6] = null;
  b[5][5] = b[6][5] = -80;
  const result = compare(a, b);
  assert.equal(result.sharedBins, 14);
  assert.deepEqual(result.byBin[5], stats(8, 8, 0, 0, 10, 6, 2, "new"));
  assert.deepEqual(result.byBin[6], stats(7, 9, null, null, null, null, 0, "insufficient"));
  assert.deepEqual(
    compare(rows(11), b.slice(0, 8)).byBin[5],
    stats(11, 6, null, null, null, null, 0, "insufficient"),
  );

  const partial = rows(11);
  const later = rows(11);
  later[0] = later[1] = later[2] = null;
  assert.deepEqual(
    compare(partial, later).byBin[0],
    stats(11, 8, null, null, null, null, 0, "insufficient"),
  );
});

test("one-frame spikes and frequency hops do not establish persistence, and gaps split runs", () => {
  const a = rows(16),
    b = rows(16).map((row) => Array.from(row));
  b[1][7] = -70;
  b[2][8] = -70;
  b[3][7] = -60;
  for (const i of [4, 5, 7, 8, 10, 11]) b[i][3] = -80;
  b[6] = null;
  b[9][3] = null;
  const result = compare(a, b);
  assert.deepEqual(result.events, [
    event(4, 6, 3, 3, 4, 3, 10, "new"),
    event(7, 9, 3, 3, 7, 3, 10, "new"),
    event(10, 12, 3, 3, 10, 3, 10, "new"),
  ]);
  assert.equal(result.byBin[3].hits, 6);
  assert.deepEqual(result.byBin[7], stats(16, 15, 0, 0, 30, 6, 0, "quiet"));
});

test("accepts exactly half of the band as shared and requires positive temporal coverage for findings", () => {
  const a = rows(9),
    b = rows(9).map((row) => Array.from(row));
  b[0].fill(null, 8);
  assert.equal(compare(a, b).sharedBins, 8);
  b[0][7] = null;
  assert.throws(() => compare(a, b), /At least half/);
  assert.deepEqual(
    compare(a, Array(9).fill(null)).byBin[0],
    stats(9, 0, null, null, null, null, 0, "insufficient"),
  );
  assert.throws(() => compare([null], [null]), /without any observed rows/);
});

test("rejects invalid grids, cadence, UTC ranges and frame data", () => {
  const a = recording(rows(10));
  const b = recording(rows(10), UTC + 10000);
  for (const overrides of [
    { lowHz: b.lowHz + 1 },
    { binHz: 0 },
    { binHz: b.binHz + 1 },
    { stepMs: 250 },
    { startMs: UTC - 10000 },
    { startMs: UTC + 9999 },
    { startMs: NaN },
    { startMs: 8640000000000001 },
    { frames: [] },
    { frames: rows(481) },
    { frames: [new Float32Array(15)] },
    { frames: [new Float32Array(17)] },
    { frames: [new Float32Array(641)] },
  ]) {
    assert.throws(() => analyze(a, { ...b, ...overrides }));
  }
  assert.throws(() => compare(rows(10), [[NaN, ...Array(15).fill(-90)]]), /finite/);
  assert.throws(() => analyze(a, b, -1), RangeError);
  assert.doesNotThrow(() => analyze(a, b));
});

test("falling band power alone cannot promote an unchanged bin", () => {
  const a = rows(10),
    b = rows(10, -108);
  for (const row of b) row[3] = -90;
  assert.deepEqual(compare(a, b).events, []);
  b[2][3] = b[3][3] = -89;
  const result = compare(a, b);
  assert.equal(result.events.length, 1);
  assert.equal(result.laterBandLevels[2] - result.earlierBandMedian, -18);
  assert.equal(result.rawMax[3], -90);
});
