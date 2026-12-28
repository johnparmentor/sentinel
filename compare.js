// SPDX-License-Identifier: Apache-2.0
(function () {
  "use strict";

  const commonJS = typeof module === "object" && module && module.exports;
  const nodeEvents = commonJS ? require("./events.js") : null;
  const UTC_LIMIT_MS = 8640000000000000;
  const numeric = (a, b) => a - b;

  function median(values) {
    values.sort(numeric);
    const mid = Math.floor(values.length / 2);
    if (values.length % 2) return values[mid];
    const a = values[mid - 1],
      b = values[mid];
    const sum = a + b;
    return Number.isFinite(sum) ? sum / 2 : a / 2 + b / 2;
  }

  function finite(value) {
    if (!Number.isFinite(value)) throw new RangeError("Normalized power or threshold out of range");
    return value;
  }

  function describe(recording) {
    if (recording === null || typeof recording !== "object")
      throw new TypeError("Expected a recording");
    const { frames, lowHz, binHz, stepMs, startMs } = recording;
    if (!Array.isArray(frames) || frames.length < 1 || frames.length > 480) {
      throw new RangeError("Expected 1 to 480 frame slots per recording");
    }
    if (
      !Number.isFinite(lowHz) ||
      lowHz < 0 ||
      !Number.isFinite(binHz) ||
      binHz <= 0 ||
      !Number.isSafeInteger(stepMs) ||
      stepMs <= 0
    )
      throw new RangeError("Invalid frequency grid or cadence");
    const endMs = startMs + stepMs * frames.length;
    if (
      !Number.isSafeInteger(startMs) ||
      !Number.isSafeInteger(endMs) ||
      Math.abs(startMs) > UTC_LIMIT_MS ||
      Math.abs(endMs) > UTC_LIMIT_MS
    ) {
      throw new RangeError("Invalid UTC range");
    }
    return { frames, lowHz, binHz, stepMs, startMs, endMs };
  }

  function sharedGrid(a, b) {
    let present = null;
    for (const frames of [a.frames, b.frames]) {
      for (const row of frames) {
        if (row === null) continue;
        if (
          !(Array.isArray(row) || row instanceof Float32Array || row instanceof Float64Array) ||
          row.length < 16 ||
          row.length > 640
        )
          throw new TypeError("Expected 16 to 640 power bins per observed row");
        if (present === null) present = new Uint8Array(row.length).fill(1);
        if (row.length !== present.length)
          throw new TypeError("Recordings must have the same bin count in every observed row");
        for (let j = 0; j < row.length; j++) {
          if (row[j] === null) present[j] = 0;
          else if (!Number.isFinite(row[j]))
            throw new TypeError("Expected finite relative dB samples or null");
        }
      }
    }
    if (present === null)
      throw new RangeError("Cannot determine the bin grid without any observed rows");
    const bins = present.length;
    const shared = [];
    for (let j = 0; j < bins; j++) if (present[j]) shared.push(j);
    if (shared.length * 2 < bins)
      throw new RangeError(
        "At least half the band must be present in every observed frame of both recordings",
      );
    finite(a.lowHz + a.binHz * bins);
    return { bins, shared };
  }

  function normalize(frames, shared) {
    return frames.map((row) => {
      if (row === null) return null;
      const floor = median(shared.map((j) => row[j]));
      return Array.from(row, (value) => (value === null ? null : finite(value - floor)));
    });
  }

  function analyze(before, after, minRise = 6) {
    if (!Number.isFinite(minRise) || minRise < 0)
      throw new RangeError("Expected nonnegative finite minimum rise");
    const a = describe(before),
      b = describe(after);
    if (a.lowHz !== b.lowHz || a.binHz !== b.binHz || a.stepMs !== b.stepMs) {
      throw new RangeError("Recordings must have matching frequency grids and cadence");
    }
    if (a.endMs > b.startMs)
      throw new RangeError("Before must end at or before the UTC start of after");
    const { bins, shared } = sharedGrid(a, b);
    const earlier = normalize(a.frames, shared);
    const later = normalize(b.frames, shared);
    const rawMax = Array.from({ length: bins }, (_, j) =>
      Math.max(...a.frames.map((row) => row?.[j] ?? -Infinity)),
    );
    const kinds = new Array(bins).fill(null);
    const byBin = Array.from({ length: bins }, (_, bin) => {
      const values = [];
      let beforeMax = -Infinity,
        afterMax = -Infinity,
        afterCount = 0;
      for (const row of earlier) {
        if (row === null || row[bin] === null) continue;
        values.push(row[bin]);
        beforeMax = Math.max(beforeMax, row[bin]);
      }
      for (const row of later) {
        if (row === null || row[bin] === null) continue;
        afterMax = Math.max(afterMax, row[bin]);
        afterCount++;
      }
      const beforeCount = values.length;
      if (
        beforeCount < 8 ||
        afterCount < 8 ||
        beforeCount * 5 < earlier.length * 4 ||
        afterCount * 5 < later.length * 4
      ) {
        return {
          beforeCount,
          afterCount,
          beforeMedian: null,
          beforeMax: null,
          afterMax: null,
          threshold: null,
          hits: 0,
          kind: "insufficient",
        };
      }
      const beforeMedian = median(values);
      const mad = median(values.map((value) => finite(Math.abs(value - beforeMedian))));
      const threshold = finite(
        Math.max(beforeMax + 1, beforeMedian + Math.max(minRise, 6 * 1.4826 * mad), minRise),
      );
      kinds[bin] = beforeMax < minRise ? "new" : "stronger";
      return {
        beforeCount,
        afterCount,
        beforeMedian,
        beforeMax,
        afterMax,
        threshold,
        hits: 0,
        kind: "quiet",
      };
    });

    const detector = nodeEvents || globalThis.SentinelEvents;
    const events = [];
    // A hit must belong to a run of at least two adjacent slots in its own bin.
    // Only then may the detector connect bands across neighboring frequencies.
    const hit = (i, j, threshold) => {
      const value = later[i]?.[j];
      // A quieter surrounding band alone must not turn a constant bin into a hit.
      return value != null && value >= threshold && b.frames[i][j] >= rawMax[j] + 1;
    };
    for (const kind of ["new", "stronger"]) {
      const scores = later.map((row, i) =>
        row === null
          ? null
          : byBin.map((stats, j) => {
              if (
                kinds[j] !== kind ||
                !hit(i, j, stats.threshold) ||
                !(hit(i - 1, j, stats.threshold) || hit(i + 1, j, stats.threshold))
              )
                return null;
              stats.hits++;
              stats.kind = kind;
              return finite(row[j] - stats.beforeMedian);
            }),
      );
      for (const event of detector.detect(scores, 0)) {
        const { start, end, lowBin, highBin, peakFrame, peakBin, peakDb: riseDb } = event;
        events.push({ start, end, lowBin, highBin, peakFrame, peakBin, riseDb, kind });
      }
    }
    events.sort(
      (x, y) =>
        y.riseDb - x.riseDb ||
        x.start - y.start ||
        x.peakFrame - y.peakFrame ||
        x.peakBin - y.peakBin ||
        x.lowBin - y.lowBin,
    );
    const bandLevels = (frames) =>
      frames.map((row) => (row === null ? null : median(shared.map((j) => row[j]))));
    const beforeLevels = bandLevels(a.frames).filter(Number.isFinite);
    return {
      events,
      byBin,
      sharedBins: shared.length,
      rawMax,
      earlierBandMedian: beforeLevels.length ? median(beforeLevels) : null,
      laterBandLevels: bandLevels(b.frames),
    };
  }

  const SentinelCompare = { analyze };
  globalThis.SentinelCompare = SentinelCompare;
  if (commonJS) module.exports = SentinelCompare;
})();
