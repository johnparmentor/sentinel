# Changelog

## 1.0.0 release candidate 1

- Report missing minutes and individual reports across the last seven days of UTC, including leading and trailing outages. Check retention metadata without exporting power measurements.
- Keep history totals and their end timestamp in a single SQLite snapshot.
- Document timed receiver recovery, private evidence checks and the sustained hardware trial. Extend offline browser tests across all four research studies.
- The full hardware week is pending. Absolute frequency accuracy remains unverified.

## 0.9.0 preview 1

- Explore four synthetic signal histories with the same ranking and recurrence logic as the private monitor.
- Inspect individual minutes and download the evidence as CSV. Switch between the hour-long study and the separate two-minute replay.
- Rebuild the public data from a temporary synthetic archive. No collector or reader update is required.

## 0.8.0 preview 1

- Find returns after quiet minutes and equally spaced activity starts in private receiver history.
- Rank each recorded peak bin by its strongest change over one hour, one day or seven days.
- Inspect the evidence minute by minute, navigate changes and export rankings, timelines or recent recordings. The optional reader works against the existing 0.7 database.

## 0.7.0 preview 1

- Monitor the fixed broadcast band continuously with a private systemd worker.
- Compare sustained bin levels with rolling history, track hourly coverage and inspect new or stronger candidates.
- Export recent minutes for offline replay. The portable simulation is unchanged.

## 0.6.0 preview 1

- Compare two recordings offline or try the time-window example in the simulation.
- Inspect relative peaks, filter new and stronger candidates, jump into replay and export supporting evidence.
- Check coverage, consecutive hits and raw power alongside changes relative to the band median.

## 0.5.0 preview 1

- Added ranked power-rise candidates with local baselines, time plots, peak navigation and CSV evidence.
- Added a receiver availability check, bounded recovery monitoring and partial recordings after terminal cancellation.
- Distinguished startup PLL diagnostics from warnings during reception. Version 2 recordings carry the timing and the reader still supports version 1. Absolute frequency remains unverified.

## 0.4.0 preview 1

- Added a private receiver viewer and versioned JSON recordings. Reopen them offline for replay, waterfall, threshold events, occupancy, history and CSV exports.
- Preserved diagnostic warnings, missing bins, missing reports and shorter final analysis windows. The website demo remains synthetic.

## 0.1.0 preview 2

- Added occupancy by frequency, band occupancy, coverage and a linked time-frequency map with fixed-bin power history.
- Added window and threshold controls, peak navigation, keyboard inspection and CSV exports for frequencies and frame history.

## 0.1.0 preview 1

- Added a threshold-based event list, peak navigation, duration and power sorting, and synthetic event CSV export.

- Added deterministic two-minute synthetic spectrum replay with four simulated tracks and a missing interval.
- Added linked spectrum and waterfall views, track following, keyboard inspection, peak hold, zoom, playback speed, looping and frame CSV export.
- Added an offline single-file build, repeatability tests and desktop and mobile browser checks.
