// SPDX-License-Identifier: Apache-2.0
(function () {
  "use strict";

  const MAX_FRAMES = 480;
  const MAX_BINS = 640;

  function bandsAt(row, threshold) {
    const bands = [];
    let band = null;
    for (let bin = 0; bin < row.length; bin++) {
      const db = row[bin];
      if (db === null) {
        band = null;
        continue;
      }
      if (!Number.isFinite(db)) throw new TypeError("Expected finite relative dB samples");
      if (db < threshold) {
        band = null;
      } else if (band === null) {
        band = { lowBin: bin, highBin: bin, peakBin: bin, peakDb: db };
        bands.push(band);
      } else {
        band.highBin = bin;
        if (db > band.peakDb) {
          band.peakBin = bin;
          band.peakDb = db;
        }
      }
    }
    return bands;
  }

  // Missing values break a band. Match eligible bands in low-to-high order:
  // at a split the leftmost eligible child inherits the event; at a merge the
  // leftmost eligible predecessor continues. A predecessor is used at most once.
  function detect(frames, threshold = -65) {
    if (!Array.isArray(frames) || frames.length > MAX_FRAMES) {
      throw new TypeError("Expected at most 480 frames");
    }
    if (!Number.isFinite(threshold)) throw new TypeError("Expected a finite threshold");

    const events = [];
    let previous = [];
    for (let i = 0; i < frames.length; i++) {
      const row = frames[i];
      if (row === null) {
        previous = [];
        continue;
      }
      if (
        !(Array.isArray(row) || row instanceof Float32Array || row instanceof Float64Array) ||
        row.length > MAX_BINS
      ) {
        throw new TypeError("Expected at most 640 raw bins per frame, or null");
      }
      const bands = bandsAt(row, threshold);
      let p = 0;
      for (const band of bands) {
        while (p < previous.length && previous[p].highBin + 1 < band.lowBin) p++;
        if (p < previous.length && previous[p].lowBin <= band.highBin + 1) {
          const event = previous[p++].event;
          event.end = i + 1;
          event.lowBin = Math.min(event.lowBin, band.lowBin);
          event.highBin = Math.max(event.highBin, band.highBin);
          // Samples are scanned by frame and then bin; keep the first equal peak.
          if (band.peakDb > event.peakDb) {
            event.peakFrame = i;
            event.peakBin = band.peakBin;
            event.peakDb = band.peakDb;
          }
          band.event = event;
        } else {
          band.event = {
            start: i,
            end: i + 1,
            peakFrame: i,
            peakBin: band.peakBin,
            peakDb: band.peakDb,
            lowBin: band.lowBin,
            highBin: band.highBin,
          };
          events.push(band.event);
        }
      }
      previous = bands;
    }
    return events.sort((a, b) => a.start - b.start || a.lowBin - b.lowBin);
  }

  const SentinelEvents = { detect };
  globalThis.SentinelEvents = SentinelEvents;
  if (typeof module === "object" && module && module.exports) module.exports = SentinelEvents;
})();
