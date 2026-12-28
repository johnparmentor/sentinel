// SPDX-License-Identifier: Apache-2.0
(function () {
  "use strict";

  const MAX_FRAMES = 480;
  const MAX_BINS = 640;

  // Analyze raw relative dB samples. The half-open window uses absolute frame
  // indices; missing slots are never part of an occupancy denominator.
  function analyze(frames, threshold = -65, start = 0, end = frames.length) {
    if (!Array.isArray(frames) || frames.length > MAX_FRAMES) {
      throw new TypeError("Expected at most 480 frames");
    }
    if (!Number.isFinite(threshold)) throw new TypeError("Expected a finite threshold");
    if (
      !Number.isInteger(start) ||
      !Number.isInteger(end) ||
      start < 0 ||
      start > end ||
      end > frames.length
    ) {
      throw new RangeError("Expected a valid half-open frame range");
    }

    const byFrame = new Array(end - start).fill(null);
    const makeBins = (width) =>
      Array.from({ length: width }, () => ({
        hits: 0,
        ratio: null,
        peakDb: null,
        peakFrame: null,
      }));
    let byBin = null;
    let observed = 0;
    let occupiedCells = 0;
    let totalCells = 0;

    // Validate shape and samples for the entire recording, even when the window
    // has no data. Its bin width still comes from the recording's observed rows.
    for (let i = 0; i < frames.length; i++) {
      const row = frames[i];
      if (row === null) continue;
      if (
        !(Array.isArray(row) || row instanceof Float32Array || row instanceof Float64Array) ||
        row.length < 1 ||
        row.length > MAX_BINS
      ) {
        throw new TypeError("Expected 1 to 640 raw bins per frame, or null");
      }
      if (byBin === null) byBin = makeBins(row.length);
      if (row.length !== byBin.length) throw new TypeError("Expected uniform bin width");
      const inWindow = i >= start && i < end;
      let hits = 0;
      for (let j = 0; j < row.length; j++) {
        const db = row[j];
        if (db === null) {
          if (inWindow) byBin[j].missing = (byBin[j].missing || 0) + 1;
          continue;
        }
        if (!Number.isFinite(db)) throw new TypeError("Expected finite relative dB samples");
        if (!inWindow) continue;
        totalCells++;
        const bin = byBin[j];
        if (db >= threshold) {
          hits++;
          bin.hits++;
        }
        if (bin.peakFrame === null || db > bin.peakDb) {
          bin.peakDb = db;
          bin.peakFrame = i;
        }
      }
      if (inWindow) {
        observed++;
        occupiedCells += hits;
        byFrame[i - start] = hits;
      }
    }

    if (byBin === null) byBin = makeBins(MAX_BINS);
    for (const bin of byBin) {
      const samples = observed - (bin.missing || 0);
      if (samples) bin.ratio = bin.hits / samples;
    }
    return {
      start,
      end,
      threshold,
      observed,
      missing: end - start - observed,
      byBin,
      byFrame,
      occupiedCells,
      totalCells,
    };
  }

  const SentinelOccupancy = { analyze };
  globalThis.SentinelOccupancy = SentinelOccupancy;
  if (typeof module === "object" && module && module.exports) module.exports = SentinelOccupancy;
})();
