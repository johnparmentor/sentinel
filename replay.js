// SPDX-License-Identifier: Apache-2.0
(function () {
  "use strict";

  const FRAME_COUNT = 480;
  const BIN_COUNT = 640;
  const START_MS = Date.UTC(2026, 0, 1, 12);
  const STEP_MS = 250;
  const LOW_HZ = 902000000;
  const BIN_HZ = 12500;
  const TAU = 2 * Math.PI;

  function generate() {
    const signals = [
      { name: "Carrier", binAt: () => 102, activeAt: () => true },
      { name: "Burst", binAt: () => 250, activeAt: (i) => i % 80 < 22 },
      {
        name: "Drift",
        binAt: (i) => 401 + Math.round(35 * Math.sin((TAU * (i - 320)) / 240)),
        activeAt: () => true,
      },
      { name: "Beacon", binAt: () => 548, activeAt: (i) => (i + 64) % 96 < 9 },
    ];
    const peaks = [-40, -31, -49, -42];
    const widths = [1.2, 8.0, 1.75, 0.85];
    const periods = [91, 38, 163, 29];
    const frames = new Array(FRAME_COUNT);
    let state = 0x4e6f6973;

    function noise() {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state / 0x80000000 - 1;
    }

    const texture = Float64Array.from(
      { length: BIN_COUNT },
      (_, bin) => 1.3 * Math.sin(bin * 0.057) + 0.7 * Math.cos(bin * 0.19) + 0.9 * noise(),
    );
    for (let i = 0; i < FRAME_COUNT; i++) {
      // A missing observation does not change the programmed signal schedule.
      if (i >= 148 && i <= 150) {
        frames[i] = null;
        continue;
      }
      const frame = new Float32Array(BIN_COUNT);
      const floorOffset = 0.7 * Math.sin(i * 0.047);
      let previous = noise();
      for (let bin = 0; bin < BIN_COUNT; bin++) {
        const sample = noise();
        frame[bin] =
          -93 +
          texture[bin] +
          floorOffset +
          0.9 * Math.sin(bin * 0.025 - i * 0.033) +
          1.7 * sample +
          0.8 * previous;
        previous = sample;
      }

      for (let s = 0; s < signals.length; s++) {
        const { binAt, activeAt } = signals[s];
        if (!activeAt(i)) continue;
        const center = binAt(i);
        const phase = Math.sin((TAU * (i - 320)) / periods[s]);
        const peak = peaks[s] - 1.4 * phase * phase;
        const power = 10 ** (peak / 10);
        const width = widths[s] * (1 + 0.1 * phase);
        const radius = Math.ceil(6 * width);
        for (
          let bin = Math.max(0, center - radius);
          bin <= Math.min(BIN_COUNT - 1, center + radius);
          bin++
        ) {
          const distance = (bin - center) / width;
          const weight = Math.exp(-0.5 * distance * distance);
          // Blend in relative power, not dB, for smooth skirts into the floor.
          const floor = 10 ** (frame[bin] / 10);
          frame[bin] = 10 * Math.log10(floor + weight * (power - floor));
        }
      }
      frames[i] = frame;
    }

    return { frames, signals, startMs: START_MS, stepMs: STEP_MS, lowHz: LOW_HZ, binHz: BIN_HZ };
  }

  const Replay = { generate };
  globalThis.Replay = Replay;
  if (typeof module === "object" && module && module.exports) module.exports = Replay;
})();
