// SPDX-License-Identifier: Apache-2.0
"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const { generate } = require("./replay.js");
const SentinelAnomalies = require("./anomalies.js");
const { analyze } = SentinelAnomalies;

const timing = (events) => events.map((e) => [e.start, e.end, e.peakFrame, e.peakBin]);

test("groups injected transients and ranks by rise, then time, not absolute power", () => {
  assert.equal(globalThis.SentinelAnomalies, SentinelAnomalies);
  const frames = Array.from({ length: 16 }, () => [-90, -30, -60]);
  frames[2][2] = -40;
  frames[6][1] = -22;
  frames[9][0] = -72;
  frames[10][0] = -70;
  frames[13][1] = -100;
  const result = analyze(frames);
  assert.equal(result.eligibleBins, 3);
  assert.deepEqual(timing(result.events), [
    [2, 3, 2, 2],
    [9, 11, 10, 0],
    [6, 7, 6, 1],
  ]);
  assert.deepEqual(result.events[1], {
    start: 9,
    end: 11,
    peakFrame: 10,
    peakBin: 0,
    peakDb: -70,
    lowBin: 0,
    highBin: 0,
    baselineDb: -90,
    requiredDb: 6,
    observations: 16,
    riseDb: 20,
  });
  assert.deepEqual(analyze(frames), result);
});

test("uses scaled MAD to gate noise but chooses a band's largest raw rise", () => {
  const noisy = [-82, -82, -82, -82, -82, -80, -80, -78, -78, -78, -72, -78, -60];
  const frames = noisy.map((db, i) => [db, i === 12 ? -68 : -80]);
  const { events, eligibleBins } = analyze(frames);
  assert.equal(eligibleBins, 2);
  assert.deepEqual(events, [
    {
      start: 12,
      end: 13,
      peakFrame: 12,
      peakBin: 0,
      peakDb: -60,
      lowBin: 0,
      highBin: 1,
      baselineDb: -80,
      requiredDb: 6 * 1.4826 * 2,
      observations: 13,
      riseDb: 20,
    },
  ]);
});

test("a null slot or bin splits hits; seven samples do not qualify a bin", () => {
  const frames = Array.from({ length: 15 }, (_, i) => [-90, i < 7 ? -10 : null]);
  frames[4][0] = -80;
  frames[5][0] = null;
  frames[6][0] = -80;
  frames[7] = null;
  frames[8][0] = -80;
  const { events, eligibleBins } = analyze(frames);
  assert.equal(eligibleBins, 1);
  assert.deepEqual(timing(events), [
    [4, 5, 4, 0],
    [6, 7, 6, 0],
    [8, 9, 8, 0],
  ]);
  assert.ok(events.every((event) => event.observations === 13));
});

test("eight observations qualify, threshold equality counts and ties keep the earliest lowest bin", () => {
  const frames = Array.from({ length: 8 }, () => new Float32Array([-40, -80]));
  frames[5].set([-34, -74]);
  frames[6].set([-34, -74]);
  const { events, eligibleBins } = analyze(frames);
  assert.equal(eligibleBins, 2);
  assert.deepEqual(timing(events), [[5, 7, 5, 0]]);
  assert.deepEqual([events[0].lowBin, events[0].highBin, events[0].riseDb], [0, 1, 6]);
  assert.deepEqual(analyze(frames, 7).events, []);
});

test("ignores steady carriers, low variation and negative excursions", () => {
  const frames = Array.from({ length: 16 }, (_, i) => [-40, -90 + (i % 3), i === 7 ? -110 : -60]);
  assert.deepEqual(analyze(frames), { events: [], eligibleBins: 3 });
  assert.deepEqual(
    analyze(
      frames.map((row) => [row[0], row[2]]),
      0,
    ),
    { events: [], eligibleBins: 2 },
  );
  assert.deepEqual(analyze([null, [null], null]), { events: [], eligibleBins: 0 });
});

test("runs on replay without using programmed signal metadata", () => {
  const { frames } = generate();
  const { events, eligibleBins } = analyze(frames);
  assert.equal(eligibleBins, 640);
  assert.ok(events.length > 0);
  assert.ok(events.every((e) => (e.end <= 148 || e.start >= 151) && e.peakBin !== 102));
});

test("rejects malformed inputs and nonfinite or negative minimum rises", () => {
  for (const value of [-1, NaN, Infinity, "6"]) assert.throws(() => analyze([], value), RangeError);
  for (const frames of [
    Array(481).fill(null),
    [[-1], [-2, -3]],
    [[NaN]],
    [[undefined]],
    [new Float32Array(641)],
  ])
    assert.throws(() => analyze(frames), TypeError);
});
