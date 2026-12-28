// SPDX-License-Identifier: Apache-2.0
"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const Replay = require("./replay.js");
const replay = Replay.generate();

function closeTo(value, expected) {
  assert.ok(Math.abs(value - expected) < 0.0001, `${value} != ${expected}`);
}

test("exports the replay API and covers the exact time and frequency grid", () => {
  assert.equal(globalThis.Replay, Replay);
  const { frames, startMs, stepMs, lowHz, binHz } = replay;
  assert.deepEqual(Object.keys(replay).sort(), [
    "binHz",
    "frames",
    "lowHz",
    "signals",
    "startMs",
    "stepMs",
  ]);
  assert.equal(startMs, Date.parse("2026-01-01T12:00:00Z"));
  assert.equal(stepMs, 250);
  assert.equal(frames.length, 480);
  assert.equal(startMs + frames.length * stepMs, Date.parse("2026-01-01T12:02:00Z"));
  assert.equal(lowHz, 902000000);
  assert.equal(binHz, 12500);

  const gaps = [];
  for (let i = 0; i < frames.length; i++) {
    if (frames[i] === null) {
      gaps.push(i);
      continue;
    }
    assert.ok(frames[i] instanceof Float32Array);
    assert.equal(frames[i].length, 640);
    assert.ok(frames[i].every(Number.isFinite));
  }
  assert.deepEqual(gaps, [148, 149, 150]);
});

test("generations repeat exactly without sharing frame buffers", () => {
  const second = Replay.generate();
  assert.deepEqual(second.frames, replay.frames);
  assert.notEqual(second.frames[0].buffer, replay.frames[0].buffer);
  for (let s = 0; s < replay.signals.length; s++) {
    for (let i = 0; i < replay.frames.length; i++) {
      assert.equal(second.signals[s].binAt(i), replay.signals[s].binAt(i));
      assert.equal(second.signals[s].activeAt(i), replay.signals[s].activeAt(i));
    }
  }
});

test("keeps four distinct centers and programmed activity schedules", () => {
  const { signals, frames } = replay;
  assert.deepEqual(
    signals.map((signal) => signal.name),
    ["Carrier", "Burst", "Drift", "Beacon"],
  );
  for (const signal of signals) {
    assert.deepEqual(Object.keys(signal).sort(), ["activeAt", "binAt", "name"]);
    for (let i = 0; i < frames.length; i++) {
      const center = signal.binAt(i);
      assert.ok(Number.isInteger(center) && center >= 0 && center < 640);
      assert.equal(typeof signal.activeAt(i), "boolean");
    }
  }
  const [carrier, burst, drift, beacon] = signals;
  assert.equal(carrier.activeAt(149), true);
  assert.equal(drift.activeAt(149), true);
  assert.equal(burst.activeAt(319), false);
  assert.equal(beacon.activeAt(319), false);
  assert.equal(burst.activeAt(320), true);
  assert.equal(beacon.activeAt(320), true);
  assert.equal(beacon.activeAt(329), false);
  assert.equal(burst.activeAt(342), false);
  assert.equal(drift.binAt(260), 366);
  assert.equal(drift.binAt(380), 436);
  assert.ok(frames[260][366] > -51 && frames[380][436] > -51);
});

test("draws the expected peaks and skirts above a textured relative noise floor", () => {
  const frame = replay.frames[320];
  const centers = replay.signals.map((signal) => signal.binAt(320));
  assert.deepEqual(centers, [102, 250, 401, 548]);
  for (const [index, peak] of [-40, -31, -49, -42].entries()) {
    const bin = centers[index];
    closeTo(frame[bin], peak);
    assert.ok(frame[bin] > frame[bin + 1] && frame[bin + 1] > frame[bin + 2]);
    assert.ok(frame[bin] > frame[bin - 1] && frame[bin - 1] > frame[bin - 2]);
  }
  assert.ok(frame[258] > -36, "the burst stays strong eight bins from center");
  assert.ok(frame[556] < -85, "the beacon is narrow");
  assert.ok(replay.frames[319][250] < -85 && replay.frames[319][548] < -85);

  const floor = replay.frames.filter((row) => row !== null).map((row) => row[20]);
  assert.ok(floor.every((level) => level >= -100 && level <= -86));
  assert.ok(Math.max(...floor) - Math.min(...floor) > 3);
});
