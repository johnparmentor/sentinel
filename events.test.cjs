// SPDX-License-Identifier: Apache-2.0
"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const { generate } = require("./replay.js");
const SentinelEvents = require("./events.js");
const { detect } = SentinelEvents;

function row(...bins) {
  const samples = new Float32Array(8).fill(-90);
  for (const bin of bins) samples[bin] = -50;
  return samples;
}

function event(start, end, peakFrame, peakBin, peakDb, lowBin, highBin) {
  return { start, end, peakFrame, peakBin, peakDb, lowBin, highBin };
}

const timing = (events) => events.map(({ start, end }) => [start, end]);

test("exports the detector and finds the fixed fixture timing from raw bins alone", () => {
  assert.equal(globalThis.SentinelEvents, SentinelEvents);
  const { frames } = generate();
  const events = detect(frames);
  assert.equal(events.length, 15);
  assert.deepEqual(detect(frames, -65), events);

  assert.deepEqual(timing(events.filter((e) => e.peakBin === 102)), [
    [0, 148],
    [151, 480],
  ]);
  assert.deepEqual(timing(events.filter((e) => e.peakBin >= 366 && e.peakBin <= 436)), [
    [0, 148],
    [151, 480],
  ]);
  assert.deepEqual(timing(events.filter((e) => e.peakBin === 250)), [
    [0, 22],
    [80, 102],
    [160, 182],
    [240, 262],
    [320, 342],
    [400, 422],
  ]);
  assert.deepEqual(timing(events.filter((e) => e.peakBin === 548)), [
    [32, 41],
    [128, 137],
    [224, 233],
    [320, 329],
    [416, 425],
  ]);
  assert.deepEqual(
    events.filter((e) => e.start === 320).map((e) => [e.peakFrame, e.peakBin, e.peakDb]),
    [
      [320, 250, -31],
      [320, 548, -42],
    ],
  );
  assert.ok(events.every((e) => e.end <= 148 || e.start >= 151));
});

test("includes threshold equality and both bin edges, ordered by start and low bin", () => {
  const samples = new Float32Array(640).fill(-90);
  samples[0] = -65;
  samples[1] = -65;
  samples[639] = -60;
  assert.deepEqual(detect([samples]), [
    event(0, 1, 0, 0, -65, 0, 1),
    event(0, 1, 0, 639, -60, 639, 639),
  ]);
  assert.deepEqual(detect([samples], -64), [event(0, 1, 0, 639, -60, 639, 639)]);
  assert.deepEqual(detect([]), []);
});

test("uses the earliest frame and then the lowest bin for equal peaks", () => {
  assert.deepEqual(detect([row(2, 3), row(1), row(0)]), [event(0, 3, 0, 2, -50, 0, 3)]);
  const stronger = row(1);
  stronger[1] = -40;
  assert.deepEqual(detect([row(2, 3), stronger]), [event(0, 2, 1, 1, -40, 1, 3)]);
});

test("never connects across a null frame, a quiet frame, or a two-bin jump", () => {
  assert.deepEqual(detect([row(1), null, row(1), row(), row(1), row(3), row(4)]), [
    event(0, 1, 0, 1, -50, 1, 1),
    event(2, 3, 2, 1, -50, 1, 1),
    event(4, 5, 4, 1, -50, 1, 1),
    event(5, 7, 5, 3, -50, 3, 4),
  ]);
});

test("matches splits and merges one-to-one using only prior-frame bands", () => {
  const wide = row(1, 2, 3, 4, 5);
  assert.deepEqual(detect([wide, row(1, 5), wide, row(5), row(1)]), [
    event(0, 4, 0, 1, -50, 1, 5),
    event(1, 2, 1, 5, -50, 5, 5),
    event(4, 5, 4, 1, -50, 1, 1),
  ]);
});

test("rejects oversized fixture inputs and non-finite samples or thresholds", () => {
  assert.throws(() => detect(Array(481).fill(null)), TypeError);
  assert.throws(() => detect([new Float32Array(641)]), TypeError);
  assert.throws(() => detect([[NaN]]), TypeError);
  assert.throws(() => detect([], Infinity), TypeError);
});
