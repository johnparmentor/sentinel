// SPDX-License-Identifier: Apache-2.0
"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const { generate } = require("./replay.js");
const SentinelOccupancy = require("./occupancy.js");
const { analyze } = SentinelOccupancy;

function bin(hits, ratio, peakDb, peakFrame) {
  return { hits, ratio, peakDb, peakFrame };
}

const sum = (values) => values.reduce((total, n) => total + n, 0);

test("counts threshold equality, includes quiet observations and keeps the earliest tied peak", () => {
  assert.equal(globalThis.SentinelOccupancy, SentinelOccupancy);
  const frames = [
    new Float32Array([-65, -80, -62]),
    null,
    new Float64Array([-65, -76, -54]),
    [-90, -76, -100],
  ];
  assert.deepEqual(analyze(frames), {
    start: 0,
    end: 4,
    threshold: -65,
    observed: 3,
    missing: 1,
    byBin: [bin(2, 2 / 3, -65, 0), bin(0, 0, -76, 2), bin(2, 2 / 3, -54, 2)],
    byFrame: [2, null, 2, 0],
    occupiedCells: 4,
    totalCells: 9,
  });
  assert.deepEqual(analyze(frames, -40).byBin, [
    bin(0, 0, -65, 0),
    bin(0, 0, -76, 2),
    bin(0, 0, -54, 2),
  ]);
});

test("uses half-open frame windows and absolute peak indices", () => {
  const frames = [[-10, -5], null, [-65, -80], [-60, -90], [-20, -1]];
  assert.deepEqual(analyze(frames, -65, 1, 4), {
    start: 1,
    end: 4,
    threshold: -65,
    observed: 2,
    missing: 1,
    byBin: [bin(2, 1, -60, 3), bin(0, 0, -80, 2)],
    byFrame: [null, 1, 1],
    occupiedCells: 2,
    totalCells: 4,
  });
  assert.deepEqual(analyze(frames, -65, 2).byFrame, [1, 1, 2]);
});

test("retains bin width in gap-only and empty windows and defaults to 640 with no rows", () => {
  const frames = [null, null, [-55, -67]];
  const unknown = bin(0, null, null, null);
  const blank = analyze(frames, -65, 0, 2);
  assert.deepEqual(blank, {
    start: 0,
    end: 2,
    threshold: -65,
    observed: 0,
    missing: 2,
    byBin: [unknown, unknown],
    byFrame: [null, null],
    occupiedCells: 0,
    totalCells: 0,
  });
  assert.notEqual(blank.byBin[0], blank.byBin[1]);
  const empty = analyze(frames, -65, 3, 3);
  assert.deepEqual(empty.byFrame, []);
  assert.deepEqual(empty.byBin, [unknown, unknown]);
  assert.equal(empty.missing, 0);
  for (const recording of [[null, null], []]) {
    const result = analyze(recording);
    assert.equal(result.observed, 0);
    assert.equal(result.missing, recording.length);
    assert.equal(result.totalCells, 0);
    assert.deepEqual(result.byFrame, recording);
    assert.deepEqual(result.byBin, Array(640).fill(unknown));
  }
});

test("matches the synthetic fixture schedule and reconciles frame and bin totals", () => {
  const { frames } = generate();
  const result = analyze(frames);
  assert.equal(result.observed, 477);
  assert.equal(result.missing, 3);
  assert.equal(result.totalCells, 477 * 640);
  assert.deepEqual(result.byBin[102].hits, 477);
  assert.deepEqual(result.byBin[250].hits, 132);
  assert.deepEqual(result.byBin[548].hits, 45);
  assert.deepEqual(
    result.byFrame.flatMap((hits, i) => (hits === null ? [i] : [])),
    [148, 149, 150],
  );
  assert.equal(sum(result.byFrame.filter((hits) => hits !== null)), result.occupiedCells);
  assert.equal(sum(result.byBin.map(({ hits }) => hits)), result.occupiedCells);

  const window = analyze(frames, -65, 147, 152);
  const count = (row) => row.reduce((n, db) => n + Number(db >= -65), 0);
  assert.deepEqual(window.byFrame, [count(frames[147]), null, null, null, count(frames[151])]);
  assert.deepEqual([window.observed, window.missing, window.totalCells], [2, 3, 1280]);
  assert.equal(window.byBin[102].ratio, 1);
  const one = analyze(frames, -65, 320, 321);
  assert.deepEqual(one.byBin[250], bin(1, 1, -31, 320));
  assert.deepEqual(analyze(frames, -65, 320, 321), one);
});

test("rejects invalid windows, nonfinite data and out-of-bounds or inconsistent shapes", () => {
  const frames = [[-50], [-60]];
  for (const [start, end] of [
    [-1, 1],
    [0, 3],
    [1, 0],
    [0.5, 2],
    [0, NaN],
  ]) {
    assert.throws(() => analyze(frames, -65, start, end), RangeError);
  }
  for (const threshold of [NaN, Infinity, "-65"]) {
    assert.throws(() => analyze(frames, threshold), TypeError);
  }
  for (const bad of [
    {},
    Array(481).fill(null),
    [new Float32Array(641)],
    [[]],
    [[0], [0, 0]],
    [undefined],
    [[NaN]],
    [[Infinity]],
    [["-60"]],
    [new Array(1)],
  ])
    assert.throws(() => analyze(bad), TypeError);
  assert.throws(() => analyze([[NaN], [-50]], -65, 1, 2), TypeError);
});
