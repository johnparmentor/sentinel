// SPDX-License-Identifier: Apache-2.0
"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const SentinelRecording = require("./recording.js");
const { encode, decode } = SentinelRecording;

const START = Date.UTC(2026, 0, 1, 12) / 1000;
const WARNING = "Tuner reported PLL unlock. Frequency accuracy unverified.";
const DIAGNOSTIC = "Receiver diagnostic. Treat this capture as suspect.";
const row = (value = -65.12345678901234) => Array(256).fill(value);
const snapshot = (overrides = {}) => ({
  state: "Capture failed or incomplete",
  start: START,
  rows: [row(), null, row(2.09)],
  warnings: [WARNING, DIAGNOSTIC],
  age: 0.125,
  ...overrides,
});
const wire = (overrides = {}) => JSON.parse(encode(snapshot(overrides), 10));

function changed(mutate) {
  const data = wire();
  mutate(data);
  assert.throws(() => decode(JSON.stringify(data)));
}

test("round trips precision, negative zero, gaps, settings and diagnostics", () => {
  assert.equal(globalThis.SentinelRecording, SentinelRecording);
  const data = snapshot();
  data.rows[0][0] = -0;
  data.rows[0][1] = null;
  data.rows[0][2] = -300;
  data.rows[2][255] = 300;
  const text = encode(data, 10);
  const fields = JSON.parse(text);
  assert.equal(fields.schemaVersion, 1);
  assert.equal(fields.source, "rtl_power");
  assert.deepEqual(fields.settings, {
    gain: "auto",
    lowHz: 98000000,
    highHz: 100000000,
    requestedBinHz: 8000,
    binHz: 7812.5,
    binCount: 256,
    stepMs: 1000,
  });
  assert.equal(fields.age, data.age);
  assert.deepEqual(decode(text), {
    frames: data.rows,
    signals: [],
    startMs: START * 1000,
    stepMs: 1000,
    lowHz: 98000000,
    binHz: 7812.5,
    warnings: data.warnings,
    state: data.state,
    seconds: 10,
  });
  assert.equal(encode(data, 10), text);
});

test("accepts the slot and requested-duration boundaries without inferring completeness", () => {
  for (const state of ["Receiving", "Stale or clock mismatch", "Capture failed or incomplete"]) {
    const frames = [row()];
    assert.deepEqual(
      decode(encode(snapshot({ state, rows: frames, warnings: [] }), 120)).frames,
      frames,
    );
  }
  const complete = { state: "Capture ended", rows: Array.from({ length: 10 }, () => row()) };
  assert.equal(decode(encode(snapshot(complete), 10)).frames.length, 10);
  assert.throws(() => encode(snapshot(complete), 11));
  complete.rows[3] = null;
  assert.throws(() => encode(snapshot(complete), 10));
  const rows = Array.from({ length: 125 }, () => row());
  const last = Date.UTC(2100, 0, 1) / 1000 - rows.length;
  assert.equal(decode(encode(snapshot({ start: last, rows }), 120)).frames.length, 125);
  const first = Date.UTC(2000, 0, 1) / 1000;
  assert.equal(decode(encode(snapshot({ start: first }), 10)).startMs, first * 1000);
});

test("rejects changes to format, non-fixed settings, extra metadata and duplicates", () => {
  changed((d) => {
    d.schemaVersion = 2;
  });
  changed((d) => {
    d.source = "other";
  });
  changed((d) => {
    delete d.settings;
  });
  changed((d) => {
    d.host = "unexpected";
  });
  for (const key of Object.keys(wire().settings)) {
    changed((d) => {
      d.settings[key] = "unexpected";
    });
  }
  changed((d) => {
    d.settings.serial = "unexpected";
  });
  const text = encode(snapshot(), 10);
  assert.throws(() => decode('{"schemaVersion":1,' + text.slice(1)), /Duplicate/);
  assert.throws(
    () => decode(text.replace('"gain":"auto"', '"g\\u0061in":"auto","gain":"auto"')),
    /Duplicate/,
  );
  assert.throws(() => encode({ ...snapshot(), host: "unexpected" }, 10));
});

test("bounds input text before parsing and rejects invalid duration or UTC", () => {
  const text = encode(snapshot(), 10);
  assert.throws(() => decode(" ".repeat(1024 * 1024) + text), /1 MiB/);
  assert.throws(() => decode(new Uint8Array()), TypeError);
  assert.throws(() => decode("{"), SyntaxError);
  assert.throws(() => decode(text.replace("rtl_power", "rø_power")), TypeError);
  for (const seconds of [9, 121, 10.5, "10", NaN]) assert.throws(() => encode(snapshot(), seconds));
  changed((d) => {
    d.seconds = 121;
  });
  for (const start of [
    Date.UTC(1999, 11, 31) / 1000,
    START + 0.5,
    "1767268800",
    Date.UTC(2100, 0, 1) / 1000 - 1,
    Number.MAX_SAFE_INTEGER,
  ]) {
    assert.throws(() => encode(snapshot({ start }), 10));
  }
});

test("rejects invented diagnostics, malformed slots and out-of-bounds power", () => {
  for (const state of ["Connecting", "Disconnected", null])
    assert.throws(() => encode(snapshot({ state }), 10));
  for (const warnings of [["raw stderr"], [WARNING, WARNING], [null], WARNING]) {
    assert.throws(() => encode(snapshot({ warnings }), 10));
  }
  for (const age of [null, Infinity, -1, "0.125"])
    assert.throws(() => encode(snapshot({ age }), 10));
  for (const rows of [
    [],
    [null, null],
    [null, row()],
    [row(), null],
    [row(), row(null), row()],
    [row().slice(1)],
    [row().concat(-60)],
    [new Array(256)],
    Array(126).fill(row()),
  ]) {
    assert.throws(() => encode(snapshot({ rows }), 10));
  }
  for (const value of [300.1, -300.1, NaN, Infinity, "-65", undefined, true]) {
    const invalid = row();
    invalid[1] = value;
    assert.throws(() => encode(snapshot({ rows: [invalid] }), 10));
  }
  changed((d) => {
    d.rows[0][0] = 301;
  });
  changed((d) => {
    d.rows[0].fill(null);
  });
  const overflow = encode(snapshot(), 10).replace('"start":' + START, '"start":1e999');
  assert.throws(() => decode(overflow), RangeError);
});

test("timed receiver diagnostics retain phase and reject conflicting status", () => {
  const clean = snapshot({
    rows: Array.from({ length: 10 }, () => row()),
    state: "Capture ended",
    warnings: [WARNING],
    phase: "startup",
  });
  const text = encode(clean, 10);
  assert.equal(JSON.parse(text).schemaVersion, 2);
  assert.equal(decode(text).phase, "startup");
  assert.match(SentinelRecording.describe(decode(text))[0], /before first report/);
  for (const phase of ["none", "running", "other"])
    assert.throws(() => decode(text.replace("startup", phase)));
  const partial = decode(
    encode({ ...clean, state: "Capture failed or incomplete", phase: "running" }, 10),
  );
  assert.match(SentinelRecording.describe(partial)[0], /during reception/);
  assert.throws(() => encode({ ...clean, warnings: [WARNING, DIAGNOSTIC] }, 10));
  assert.equal(decode(encode(snapshot(), 10)).phase, undefined);
});
