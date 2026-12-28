# SENTINEL

**Which frequencies changed unexpectedly?** SENTINEL compares a short spectrum recording with its own history. Use the [public simulation](https://johnparmentor.com/sentinel) or inspect a private recording offline.

[Roadmap to 1.0](ROADMAP.md) · [Release qualification](docs/qualification.md) · [Private radio setup](docs/receiver.md) · [Continuous monitoring](docs/monitor.md)

**Private receiver** — Run `python -ESBs listen.py user@host` with a provisioned receiver to follow real 98–100 MHz power, inspect a waterfall, measure bin occupancy and export a bounded session. The viewer stays on the local computer.

**Portable demo** — An offline spectrum replay dashboard for exploring how synthetic signals change over time. Open **index.html** in a modern browser. No server, account, package install or receiver is needed.

![SENTINEL paused on a wide burst and a drifting tone](docs/dashboard.png)

## Track changes over days

With a [provisioned monitor](docs/monitor.md), run `python -ESBs listen.py user@host --monitor`. The Pi checks each closed minute against the previous 24 hours, even with the viewer closed. Inspect hourly report coverage and candidate counts over seven days. Save an interesting minute for offline analysis. The public simulation and portable HTML never connect to a receiver.

## Try the research dashboard

Open [the public study](https://johnparmentor.com/sentinel) or choose **Signal research** in the portable viewer. Compare an 18 dB burst with a louder steady carrier. Select **Regular pulses**, then **Interrupted pattern** to see how a missing minute changes the conclusion. Move the slider to 12:25 UTC or export the synthetic CSV. The separate replay shows a different two-minute dataset.

The study runs a generated hour of 256-bin readings through the same minute summaries, baseline detector and recurrence analysis used by the private monitor. Only four synthetic traces and their statistics go into the browser. Rebuild with `python -ESBs build_research.py` and check with `python -ESBs -m unittest test_research`. No receiver or existing archive is required.

## Investigate a signal

In the private viewer select **Analyze archive**. Choose an hour, a day or a week and inspect ranked changes, returning activity or regularly spaced starts. Select any bin to see its timeline. Step through changes and save a recent minute to replay offline. [Interpret the evidence and install the reader](docs/investigation.md).

## Compare two recordings

In the portable dashboard, choose **Open recordings** and select two JSON files in either order. Or open one, then choose **Compare with…** to add another. The earlier recording becomes the reference and the later one opens for inspection. Times must not overlap. The receiver grid and report cadence must match. Use the same antenna and placement.

The public **Compare** example uses the first 30 seconds of the simulation as its reference. Select **New candidates**, then choose a row to jump to a peak. The drifting tone enters a previously quiet frequency. This shows why a new frequency does not establish a new transmitter.

- Blue and mint show the highest relative levels in each bin, earlier and later. Click the graph or use arrow keys for exact counts. Amber marks insufficient data.
- **New candidate** means the earlier relative peak was below the selected minimum. **Stronger** means it had already reached that level. Results count events, so a frequency can appear repeatedly.
- **Bins CSV** includes every bin. **Changes CSV** follows the selected category and includes the raw change from the earlier maximum and the shift in the band median. Both exports contain UTC times and diagnostics. Keep measured exports private.

### How comparison works

Each frame is centered on the median of frequencies present in every observed frame of both recordings. At least half the grid must be shared. An eligible bin needs eight readings and 80% coverage of saved slots on each side. Partial recordings can qualify. Check the requested durations and warnings before drawing conclusions.

The later relative level must reach all three limits — the selected minimum, the earlier relative maximum plus 1 dB, and the earlier relative median plus the larger of the minimum or six scaled median absolute deviations. The raw sample must also beat its earlier raw maximum by at least 1 dB. Two consecutive qualifying samples at the same bin are required. Gaps break persistence. Adjacent qualifying bins are grouped within each category. The ranking uses the relative rise above the earlier median.

This screens for localized changes. Common gain shifts are reduced, but antenna changes, drift and interference can still produce candidates. Short bursts, broadband shifts and weak returns can be missed. A longer baseline has more chances to include a rare peak.

## Investigate a change

Open **Anomalies** and select the strongest candidate to pause at its peak. The small plot shows positive rises above that bin’s median. Mint marks the event, white its peak and amber a gap. Use **Occupancy** to see what happened before and after. **Candidates CSV** includes the full ranked list, including entries beyond the first 100 shown.

**Events** finds power above an absolute threshold on the recording's relative scale. **Anomalies** asks whether a reading is unusually high for that bin. A steady carrier can be an event throughout the recording without being anomalous. A weaker burst can stand out against a quiet baseline.

For each bin with at least eight observations, the baseline is the session median. The required rise is the larger of your selected minimum (default 6 dB) and six times 1.4826 times the median absolute deviation. Missing readings never count. Adjacent hits are grouped using the Events rules and ranked by the greatest rise in dB. This is a screening heuristic, with no probability or transmitter identity attached. Automatic gain changes, interference and receiver artifacts can all produce candidates. Persistent signals may blend into the baseline. No comparison is made across files.

## Replay a private recording

1. In the [local receiver viewer](docs/receiver.md), choose **Save recording** after capture ends. Saving earlier takes a partial snapshot. Keep the resulting JSON private.
2. Open the portable **SENTINEL.html** or local **index.html** and choose **Open recordings**. No receiver, network or upload is required for replay. The public portfolio demo continues to use synthetic data.
3. Select a frequency in the 98–100 MHz spectrum. Use **Occupancy** for the entire recording or a 30-second window, including a shorter final window. **Find peak** selects the earliest maximum. **View in replay** jumps there. **Events** lists intervals at the shared threshold, initially 6 relative dB for recordings.
4. **Back to demo** resets playback and thresholds. CSV exports use the source label `rtl_power-v2` (or `rtl_power-v1` for earlier files) for recordings. Keep the original JSON for settings and warnings. CSV files are analysis outputs and cannot be reopened as sessions.

Recorded levels depend on automatic gain and are uncalibrated. Frequency accuracy is unverified if the receiver reports a PLL warning. The relative scales of the demo and receiver are independent. [Recording format and limits](docs/receiver.md#recording-format)

## Try the replay

1. Press **Play**. The replay starts paused at 12:01:21.500 UTC, when all four programmed tracks are active. Scrub to the left edge to start at the beginning.
2. Choose **Drifting tone** and zoom in. The inspector follows its programmed center. Click the spectrum to pin a specific bin instead. Use the left and right arrows on a focused plot to inspect neighboring bins.
3. Click the waterfall to revisit a time and frequency. The newest samples are at the top. Enable **Peak hold** for the maximum observed in each bin from the start through the selected frame. Rewinding removes future peaks.
4. Choose **1 gap** to jump to the missing interval. Advance three frames to see the data return. A quiet interval still contains noise. A missing frame has no sample or CSV export.
5. **Export CSV** saves 640 rows for the current frame. The source field identifies the synthetic fixture. Frame and bin indices are zero-based in data. The frame counter in the footer is one-based.

## Explore occupancy and history

Open **Occupancy** to compare the entire two-minute replay or one of four 30-second windows. Each opening starts with the full replay and the frequency currently under inspection. The threshold is shared with Events and persists until you reload.

![Occupancy, frequency over time, and bin power for a synthetic burst](docs/occupancy.png)

1. Start at **905.1250 MHz** and **−65 relative dB**. The selected bin is occupied for 132 of 477 observed frames (27.7%). A sample exactly at the threshold counts.
2. Select **30–60 s**. The amber stripe marks three missing frames. Coverage is 117/120 (97.5%). These frames contribute neither occupied nor quiet samples.
3. Choose a bin in the top plot, or click the history map to choose both time and frequency. Horizontal time labels are seconds from 12:00 UTC. The lower trace shows power at a fixed frequency, including when a drifting tone moves away. The amber dashed line is the threshold.
4. **Find peak** selects the strongest observed sample in that bin, even if every observation was quiet. Ties use the earliest sample. **View in replay** pins that bin and pauses on the selected frame. Escape returns without moving the replay.

For precise selection use arrow keys on the top or bottom plot. Home and End select the first or last value. Page Up and Page Down move ten steps. On small screens several bins may share a pixel. Use keyboard controls or the CSV files for exact values.

**Time occupied** divides the selected bin’s hits by observed frames. **Band occupancy** divides all hits by observed frames × 640 bins. **Coverage** divides observed frames by scheduled frames. This interpretation assumes the fixed time and frequency spacing of the synthetic fixture. It does not estimate transmitter airtime or identify a source.

**Bins CSV** exports each frequency's counts, occupancy ratio (0 to 1), peak and UTC bounds. The end time is exclusive. **History CSV** exports every scheduled frame for the selected bin with the occupied bin count across the band. Missing frames retain their UTC times and have blank power and count fields.

## Find an event

Open **Events** and choose a relative power threshold. At −65 dB there are 15 events. Set it to −35 dB to isolate the six strongest bursts. Sort by start time, duration or peak power and choose a row to pause on its strongest sample. The event CSV includes the selected threshold, UTC interval, peak and frequency extent.

![Synthetic event list](docs/events.png)

The detector uses the power samples directly. Each frame contributes contiguous groups of bins at or above the threshold. Groups can continue from the preceding frame if their ranges overlap or touch by one bin. Matching is one-to-one from lower to higher frequencies. A split continues the leftmost eligible child and a merge keeps the leftmost eligible predecessor. Tied peaks use the earliest frame and then the lowest bin. A gap or quiet frame ends an event. Duration includes the last observed slot and excludes the end timestamp. Frequency bounds cover the whole event, including drift.

These are threshold crossings in a simulation, not transmitter identifications.

## What the data means

The deterministic `synthetic-v1` fixture starts at 2026-01-01T12:00:00.000Z. It spans two minutes in 480 slots spaced 250 ms apart. Each populated slot contains 640 samples beginning at 902,000,000 Hz with 12,500 Hz spacing. The final bin is 909,987,500 Hz. The upper display edge is 910 MHz. Three missing frames occupy [12:00:37.000, 12:00:37.750) UTC.

Power values are uncalibrated relative dB. Track labels describe generated features. They do not identify real emitters. The portable dashboard has no radio control, live API, database connection or telemetry. All state is local to the tab. Reload to reset.

## Development

The runtime uses plain JavaScript and Canvas. The generator in `replay.js` is independent of the presentation in `dashboard.js`. The generator and portable build use Node.js built-ins only.

```sh
node --test compare.test.cjs anomalies.test.cjs recording.test.cjs measured.test.cjs replay.test.cjs events.test.cjs occupancy.test.cjs occupancy-crosscheck.test.cjs
node pack.cjs
```

The portable build writes `dist/SENTINEL.html` with embedded assets and a content security policy that permits the bundled scripts and styles by hash. Copy that file to use it offline.

For optional browser regression tests, provide `playwright-core` in the development environment and a local Edge installation, then run `node --test browser.test.cjs` after packaging. Set `BROWSER_CHANNEL=chrome` for an installed Chrome browser. The tests run offline and check both the desktop source and mobile-sized portable copy.

## Scope

The receiver runs separately. Both recorded and simulated data use the same offline analysis tools. Run `python -ESBs -m unittest test_power test_listen test_health test_recovery test_monitor_analysis test_monitor test_investigate test_recurrence test_research` for receiver tests without hardware. It makes no hardware qualification or sustained acquisition claim. Keep real recordings, receiver identifiers, private endpoints and credentials out of examples and bug reports.

## License

Copyright 2026 John Armentor. Licensed under [Apache 2.0](LICENSE).
