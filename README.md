# SENTINEL

**Which frequencies changed, and how much of the interval did we observe?** SENTINEL explores spectrum power through offline replay, recording comparison and private receive-only monitoring.

[v1.0.0-rc.1 is published](https://github.com/johnparmentor/sentinel/releases/tag/v1.0.0-rc.1). The seven-day hardware trial is active. Stable 1.0 is pending.

[Public simulation](https://johnparmentor.com/sentinel) · [Roadmap](ROADMAP.md) · [Release qualification](docs/qualification.md) · [Receiver setup](docs/receiver.md) · [Private monitor](docs/monitor.md)

## Explore the simulation

Open the public simulation, the release's portable **SENTINEL.html**, or **index.html** from a checkout. The portable dashboard works offline without a server, account or receiver. It has no live receiver connection, uploads or telemetry.

![SENTINEL paused on a wide burst and a drifting tone](docs/dashboard.png)

- **Signal research** shows one synthetic hour with a burst, regular pulses, interrupted coverage and a steady carrier. Select a case, move the minute slider or export the synthetic CSV. In **Interrupted pattern**, inspect 12:25 UTC to see how missing coverage breaks recurrence.
- **Replay** shows a deterministic two-minute fixture with 640 bins at 12.5 kHz spacing and 250 ms slots. Play, scrub or click the waterfall to seek. Select a track to follow it or click the spectrum to pin a bin. Arrow keys inspect a focused plot. **Peak hold** uses only samples through the current frame. **1 gap** jumps to the missing interval.
- **Occupancy** measures threshold hits over valid observations. Use the full replay or a 30-second window. At 905.1250 MHz and −65 relative dB, 132 of 477 observed frames count. **Find peak** selects the earliest maximum and **View in replay** jumps to it. Missing samples reduce coverage and stay out of the occupancy denominator. See the [occupancy view](docs/occupancy.png).
- **Events** groups adjacent threshold crossings over time and splits at gaps. Select a row to jump to its peak. At −65 dB the fixture shows 15 events. See the [event list](docs/events.png).
- **Anomalies** ranks rises above each bin's session median. A bin needs at least eight observations. The required rise is the larger of the selected minimum (6 dB by default) and six scaled median absolute deviations (scale 1.4826). Select a candidate to inspect its peak. **Candidates CSV** includes results beyond the first 100 shown.

## Capture and monitor privately

Follow the [receiver setup](docs/receiver.md) before running `python -ESBs listen.py user@host --seconds 60`. Timed sessions request 10–120 seconds of power readings over 98–100 MHz, with 256 bins at 7,812.5 Hz spacing and one-second UTC slots. The viewer serves only on local loopback. Keep its URL and measured exports private.

Use a trusted SSH destination with a verified host key and narrowly scoped noninteractive privileges. Run `python -ESBs listen.py user@host --check` before a timed session and require explicit idle. The receiver uses an exclusive lease. Ctrl+C interrupts local collection and keeps valid partial readings available. It does not prove the remote capture stopped. Confirm idle before trying again. Follow the [attended handoff procedure](docs/qualification.md#receiver-interruption-and-resumption) when the monitor holds the lease. Do not remove lock files or broaden `sudo` access.

Run `python -ESBs listen.py user@host --monitor` with a [provisioned monitor](docs/monitor.md). The Pi collects independently of the viewer and compares each closed minute against up to 24 hours of usable history. The private archive keeps seven days of summaries and 24 hours of per-second power relative to the latest successful commit. Expiry pauses during downtime.

Choose **Analyze archive** to examine an hour, a day or a week. Inspect ranked group peaks, returns after observed quiet and regularly spaced starts. Missing or excluded minutes break sequences. Use the timeline, **Previous change**, **Next change** and **Save selected minute** to inspect the evidence. See the [investigation guide](docs/investigation.md) for ranking, recurrence and export details.

## Replay and compare recordings offline

Use **Save recording** in the private viewer to export JSON with UTC slots, missing values, capture state and warnings. Open it with **Open recordings** in the portable dashboard. Imports are limited to 1 MiB per file. CSV exports are for analysis, not replay. See the [recording format and limits](docs/receiver.md#recording-format).

Select two JSON files in either order or add a second with **Compare with…**. The earlier recording is the reference. Use matching frequency grids and cadence, non-overlapping times and the same receiver and antenna placement. Select a change to move to its later peak. **Bins CSV** includes all bins and **Changes CSV** follows the selected category.

Comparison centers each frame on the median of bins observed throughout both recordings. At least half the band must be shared. Each eligible bin needs eight observations and 80% coverage of saved slots in each recording. A candidate needs two consecutive qualifying samples at the same bin. Its normalized level must reach the selected minimum, the earlier maximum plus 1 dB, and the earlier median plus the larger of the minimum or six scaled median absolute deviations. Raw power must also beat the earlier raw maximum by at least 1 dB. A **New candidate** had an earlier normalized peak below the selected minimum. **Stronger** means it was already at or above that minimum. Partial recordings can qualify, so check requested duration, coverage and warnings.

## Interpret the evidence

Power is uncalibrated relative dB, not dBm. Absolute frequency accuracy is unverified. A startup PLL warning marks uncertainty, and a running unlock stops acceptance of further readings. Gain, antenna placement, drift and interference can affect results. Candidates and recurring patterns are research leads, not emitter identifications or estimates of transmitter airtime.

SENTINEL records receive-only power measurements and summaries. It does not record raw IQ or audio, decode payloads, change tuning remotely or publish live receiver data. Keep real recordings, receiver identifiers, private endpoints and credentials out of public material. See the [security policy](SECURITY.md).

## Build and test offline

Use Python 3.10+ with SQLite and a current Node.js release. The following commands need no receiver. The research generator uses a temporary synthetic archive. The portable build embeds its assets in `dist/SENTINEL.html`.

```sh
python -ESBs -m unittest discover
python -ESBs build_research.py
git diff --exit-code -- research-data.js
node --test compare.test.cjs anomalies.test.cjs recording.test.cjs measured.test.cjs replay.test.cjs events.test.cjs occupancy.test.cjs occupancy-crosscheck.test.cjs
node pack.cjs
```

With `playwright-core` and local Edge installed, run `node --test browser.test.cjs` after packaging. Set `BROWSER_CHANNEL=chrome` to use Chrome. The [qualification guide](docs/qualification.md#rebuild-and-reproduce) covers release checks and monitor builds.

## License

Copyright 2026 John Armentor. Licensed under [Apache 2.0](LICENSE).
