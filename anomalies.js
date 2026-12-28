// SPDX-License-Identifier: Apache-2.0
(function () {
  "use strict";

  const isCommonJS = typeof module === "object" && module && module.exports;
  const eventModule = isCommonJS ? require("./events.js") : null;
  const MAX_FRAMES = 480;
  const MAX_BINS = 640;
  const MIN_OBSERVATIONS = 8;
  const numericOrder = (a, b) => a - b;

  function median(sorted) {
    const mid = Math.floor(sorted.length / 2);
    if (sorted.length % 2) return sorted[mid];
    const a = sorted[mid - 1],
      b = sorted[mid];
    const sum = a + b;
    return Number.isFinite(sum) ? sum / 2 : a / 2 + b / 2;
  }

  function analyze(frames, minRise = 6) {
    if (!Array.isArray(frames) || frames.length > MAX_FRAMES)
      throw new TypeError("Expected at most 480 frames");
    if (!Number.isFinite(minRise) || minRise < 0)
      throw new RangeError("Expected nonnegative finite minimum rise");

    let columns = null;
    for (const row of frames) {
      if (row === null) continue;
      if (
        !(Array.isArray(row) || row instanceof Float32Array || row instanceof Float64Array) ||
        row.length < 1 ||
        row.length > MAX_BINS
      )
        throw new TypeError("Invalid bin row");
      if (columns === null) columns = Array.from({ length: row.length }, () => []);
      if (row.length !== columns.length) throw new TypeError("Expected uniform bin width");
      for (let bin = 0; bin < row.length; bin++) {
        const value = row[bin];
        if (value === null) continue;
        if (!Number.isFinite(value)) throw new TypeError("Expected finite relative dB samples");
        columns[bin].push(value);
      }
    }
    if (columns === null) return { events: [], eligibleBins: 0 };

    let eligibleBins = 0;
    const models = columns.map((samples) => {
      if (samples.length < MIN_OBSERVATIONS) return null;
      const baselineDb = median(samples.sort(numericOrder));
      const deviations = samples.map((value) => Math.abs(value - baselineDb));
      if (deviations.some((value) => !Number.isFinite(value)))
        throw new RangeError("dB rise out of range");
      const mad = median(deviations.sort(numericOrder));
      const requiredDb = Math.max(minRise, 6 * 1.4826 * mad);
      if (!Number.isFinite(requiredDb)) throw new RangeError("MAD threshold out of range");
      eligibleBins++;
      return { baselineDb, requiredDb, observations: samples.length };
    });
    if (!eligibleBins) return { events: [], eligibleBins };

    const scores = frames.map((row) =>
      row === null
        ? null
        : models.map((model, bin) => {
            if (!model || row[bin] === null) return null;
            const rise = row[bin] - model.baselineDb;
            const excess = rise - model.requiredDb;
            // Threshold on the excess, but keep the unadjusted rise as the hit score
            // so detect chooses the strongest rise, not the largest margin over MAD.
            return rise > 0 && excess >= 0 ? rise : -1;
          }),
    );
    const detector = eventModule || globalThis.SentinelEvents;
    const events = detector.detect(scores, 0).map((event) => {
      const { start, end, peakFrame, peakBin, lowBin, highBin } = event;
      return {
        start,
        end,
        peakFrame,
        peakBin,
        peakDb: frames[peakFrame][peakBin],
        lowBin,
        highBin,
        ...models[peakBin],
        riseDb: event.peakDb,
      };
    });
    events.sort(
      (a, b) =>
        b.riseDb - a.riseDb ||
        a.start - b.start ||
        a.peakFrame - b.peakFrame ||
        a.peakBin - b.peakBin ||
        a.lowBin - b.lowBin,
    );
    return { events, eligibleBins };
  }

  const SentinelAnomalies = { analyze };
  globalThis.SentinelAnomalies = SentinelAnomalies;
  if (isCommonJS) module.exports = SentinelAnomalies;
})();
