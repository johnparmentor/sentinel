// SPDX-License-Identifier: Apache-2.0
(function () {
  "use strict";

  const MAX_BYTES = 1024 * 1024;
  const MIN_UTC = Date.UTC(2000, 0, 1) / 1000;
  const MAX_UTC = Date.UTC(2100, 0, 1) / 1000;
  const SETTINGS = Object.freeze({
    gain: "auto",
    lowHz: 98000000,
    highHz: 100000000,
    requestedBinHz: 8000,
    binHz: 7812.5,
    binCount: 256,
    stepMs: 1000,
  });
  // Connecting has no observed rows in listen.py and is not recordable.
  const STATES = new Set([
    "Receiving",
    "Stale or clock mismatch",
    "Capture ended",
    "Capture failed or incomplete",
  ]);
  const WARNINGS = new Set([
    "Tuner reported PLL unlock. Frequency accuracy unverified.",
    "Receiver diagnostic. Treat this capture as suspect.",
  ]);
  const SNAPSHOT_KEYS = ["state", "start", "rows", "warnings", "age"];
  const RECORD_KEYS = ["schemaVersion", "source", "settings", "seconds", ...SNAPSHOT_KEYS];

  function hasKeys(value, keys) {
    return (
      value !== null &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      Object.keys(value).length === keys.length &&
      keys.every((key) => Object.hasOwn(value, key))
    );
  }

  function validate(data, seconds) {
    if (!Number.isInteger(seconds) || seconds < 10 || seconds > 120) {
      throw new RangeError("Invalid requested duration");
    }
    const { rows, start, state, age, warnings } = data;
    if (
      !Array.isArray(rows) ||
      rows.length < 1 ||
      rows.length > 125 ||
      !Array.isArray(rows[0]) ||
      !Array.isArray(rows[rows.length - 1])
    ) {
      throw new TypeError("Expected observed first and last slots within 1–125 slots");
    }
    // Unix seconds; every report timestamp must fall within 2000–2099 UTC.
    if (!Number.isSafeInteger(start) || start < MIN_UTC || start + rows.length - 1 >= MAX_UTC) {
      throw new RangeError("Invalid recording UTC range");
    }
    if (
      !STATES.has(state) ||
      !Number.isFinite(age) ||
      age < 0 ||
      !Array.isArray(warnings) ||
      warnings.length > WARNINGS.size
    ) {
      throw new TypeError("Invalid capture diagnostics");
    }
    if (state === "Capture ended" && (rows.length < seconds || rows.includes(null))) {
      throw new TypeError("Inconsistent completed capture");
    }
    const seen = new Set();
    for (const warning of warnings) {
      if (!WARNINGS.has(warning) || seen.has(warning))
        throw new TypeError("Invalid capture warning");
      seen.add(warning);
    }
    for (const row of rows) {
      if (row === null) continue;
      if (!Array.isArray(row) || row.length !== SETTINGS.binCount)
        throw new TypeError("Invalid bin count");
      let observed = false;
      for (const value of row) {
        if (value === null) continue;
        if (!Number.isFinite(value) || value < -300 || value > 300)
          throw new RangeError("Invalid power sample");
        observed = true;
      }
      if (!observed) throw new TypeError("An observed row needs at least one power sample");
    }
  }

  function describe(data) {
    return data.warnings.map((w) => {
      if (!w.startsWith("Tuner reported")) return w;
      if (data.phase === "startup")
        return "PLL warning before first report. Absolute frequency unverified.";
      if (data.phase === "running")
        return "PLL warning during reception. Treat this capture as suspect.";
      return w;
    });
  }

  function validatePhase(data) {
    if (
      !["none", "startup", "running"].includes(data.phase) ||
      (data.phase !== "none") !== data.warnings.some((w) => w.startsWith("Tuner reported")) ||
      (data.state === "Capture ended" &&
        (data.phase === "running" ||
          data.warnings.some((w) => w.startsWith("Receiver diagnostic"))))
    ) {
      throw new TypeError("Inconsistent receiver diagnostics");
    }
  }

  function encode(data, seconds) {
    const timed = data && Object.hasOwn(data, "phase");
    if (!hasKeys(data, timed ? [...SNAPSHOT_KEYS, "phase"] : SNAPSHOT_KEYS))
      throw new TypeError("Invalid capture snapshot");
    validate(data, seconds);
    if (timed) validatePhase(data);
    const { state, start, rows, warnings, age } = data;
    const header = JSON.stringify({
      schemaVersion: timed ? 2 : 1,
      phase: data.phase,
      source: "rtl_power",
      settings: SETTINGS,
      seconds,
      state,
      start,
      warnings,
      age,
    });
    // JSON.stringify rounds -0 to 0. Emit the JSON number token explicitly.
    const rowText = rows.map((row) =>
      row === null
        ? "null"
        : "[" +
          row
            .map((value) => (value === null ? "null" : Object.is(value, -0) ? "-0" : String(value)))
            .join(",") +
          "]",
    );
    const text = header.slice(0, -1) + ',"rows":[' + rowText.join(",") + "]}";
    if (text.length > MAX_BYTES) throw new RangeError("Recording exceeds 1 MiB");
    return text;
  }

  function rejectDuplicateKeys(text) {
    // JSON.parse has already checked syntax. Only strings followed by a colon
    // can be member names; unescape those names before checking uniqueness.
    const tokens = /"(?:[^"\\]|\\.)*"|[{}]/gs;
    const scopes = [];
    for (const token of text.matchAll(tokens)) {
      if (token[0] === "{") {
        if (scopes.length === 2) throw new TypeError("Invalid recording object depth");
        scopes.push(new Set());
      } else if (token[0] === "}") {
        scopes.pop();
      } else {
        let end = token.index + token[0].length;
        while (/[ \t\r\n]/.test(text[end] ?? "")) end++;
        if (text[end] !== ":") continue;
        const key = JSON.parse(token[0]);
        const names = scopes[scopes.length - 1];
        if (names.has(key)) throw new TypeError("Duplicate recording field");
        names.add(key);
      }
    }
  }

  function decode(text) {
    // All fields and values in this format are ASCII, so code units equal bytes.
    if (
      typeof text !== "string" ||
      text.length < 1 ||
      text.length > MAX_BYTES ||
      /[^\x00-\x7f]/.test(text)
    ) {
      throw new TypeError("Expected an ASCII recording of at most 1 MiB");
    }
    const data = JSON.parse(text);
    const keys = Object.keys(SETTINGS);
    const timed = data?.schemaVersion === 2;
    if (
      !hasKeys(data, timed ? [...RECORD_KEYS, "phase"] : RECORD_KEYS) ||
      (!timed && data.schemaVersion !== 1) ||
      data.source !== "rtl_power" ||
      !hasKeys(data.settings, keys) ||
      !keys.every((key) => data.settings[key] === SETTINGS[key])
    ) {
      throw new TypeError("Unsupported recording format or receiver settings");
    }
    validate(data, data.seconds);
    rejectDuplicateKeys(text);
    if (timed) validatePhase(data);
    // Age describes only the original viewer snapshot, not the imported file.
    return {
      ...(timed ? { phase: data.phase } : {}),
      frames: data.rows,
      signals: [],
      startMs: data.start * 1000,
      stepMs: SETTINGS.stepMs,
      lowHz: SETTINGS.lowHz,
      binHz: SETTINGS.binHz,
      warnings: data.warnings,
      state: data.state,
      seconds: data.seconds,
    };
  }

  const SentinelRecording = { encode, decode, describe };
  globalThis.SentinelRecording = SentinelRecording;
  if (typeof module === "object" && module && module.exports) module.exports = SentinelRecording;
})();
