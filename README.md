# SENTINEL

An offline spectrum replay dashboard for exploring how synthetic signals change over time. Open **index.html** in a modern browser. No server, account, package install or receiver is needed.

![SENTINEL paused on a wide burst and a drifting tone](docs/dashboard.png)

## Try the replay

1. Press **Play**. The replay starts paused at 12:01:21.500 UTC, when all four programmed tracks are active. Scrub to the left edge to start at the beginning.
2. Choose **Drifting tone** and zoom in. The inspector follows its programmed center. Click the spectrum to pin a specific bin instead. Use the left and right arrows on a focused plot to inspect neighboring bins.
3. Click the waterfall to revisit a time and frequency. The newest samples are at the top. Enable **Peak hold** for the maximum observed in each bin from the start through the selected frame. Rewinding removes future peaks.
4. Choose **1 gap** to jump to the missing interval. Advance three frames to see the data return. A quiet interval still contains noise. A missing frame has no sample or CSV export.
5. **Export CSV** saves 640 rows for the current frame. The source field identifies the synthetic fixture. Frame and bin indices are zero-based in data. The frame counter in the footer is one-based.

## Find an event

Open **Events** and choose a relative power threshold. At −65 dB there are 15 events. Set it to −35 dB to isolate the six strongest bursts. Sort by start time, duration or peak power and choose a row to pause on its strongest sample. The event CSV includes the selected threshold, UTC interval, peak and frequency extent.

![Synthetic event list](docs/events.png)

The detector uses the power samples directly. Each frame contributes contiguous groups of bins at or above the threshold. Groups can continue from the preceding frame if their ranges overlap or touch by one bin. Matching is one-to-one from lower to higher frequencies. A split continues the leftmost eligible child and a merge keeps the leftmost eligible predecessor. Tied peaks use the earliest frame and then the lowest bin. A gap or quiet frame ends an event. Duration includes the last observed slot and excludes the end timestamp. Frequency bounds cover the whole event, including drift.

These are threshold crossings in a simulation, not transmitter identifications.

## What the data means

The deterministic `synthetic-v1` fixture starts at 2026-01-01T12:00:00.000Z. It spans two minutes in 480 slots spaced 250 ms apart. Each populated slot contains 640 samples beginning at 902,000,000 Hz with 12,500 Hz spacing. The final bin is 909,987,500 Hz. The upper display edge is 910 MHz. Three missing frames occupy [12:00:37.000, 12:00:37.750) UTC.

Power values are uncalibrated relative dB. Track labels describe generated features. They do not identify real emitters. The dashboard has no radio control, live API, capture import, database connection or telemetry. All state is local to the tab. Reload to reset.

## Development

The runtime uses plain JavaScript and Canvas. The generator in `replay.js` is independent of the presentation in `dashboard.js`. The generator and portable build use Node.js built-ins only.

```sh
node --test replay.test.cjs events.test.cjs
node pack.cjs
```

The portable build writes `dist/SENTINEL.html` with embedded assets and a content security policy that permits the bundled scripts and styles by hash. Copy that file to use it offline.

For optional browser regression tests, provide `playwright-core` in the development environment and a local Edge installation, then run `node --test browser.test.cjs` after packaging. Set `BROWSER_CHANNEL=chrome` for an installed Chrome browser. The tests run offline and check both the desktop source and mobile-sized portable copy.

## Scope

This first standalone milestone exercises synthetic replay and interaction. It makes no hardware qualification or sustained acquisition claim. Keep real recordings, receiver identifiers, private endpoints and credentials out of examples and bug reports.

## License

Copyright 2026 John Armentor. Licensed under [Apache 2.0](LICENSE).
