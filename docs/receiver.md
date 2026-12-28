# Private receiver

From a trusted checkout run `python -ESBs listen.py user@host --seconds 60` using Python 3.10+ and OpenSSH. Replace user@host with your trusted SSH destination. The browser opens a unique loopback address. Use --no-browser to open the printed URL manually. Keep that URL private.

This adapter targets an already provisioned Linux receiver. It requires a verified host key, an authenticated SSH agent, an existing trusted operator with noninteractive systemd-run access, systemd with --expand-environment support, usbutils, util-linux and rtl_power 2.0.2. Do not grant general sudo rights to make this example work. The command in listen.py is the full host contract. Review it before use.

The host must have one matching RTL2838, a dedicated sentinel-spectrum user, a udev rule binding the selected serial and USB topology to the sentinel-spectrum group and systemd receiver alias, the two precreated lock files and an idle spectrum worker. The transient service runs with a closed device policy, private network and read-only system files. Keep other receiver workers idle and their data stores isolated during capture.

The [continuous monitor](monitor.md) holds the receiver lease. Use --monitor while it is running. A timed capture needs that lease to be free.

## Reading a session

* Each run requests 10–120 seconds. The single tuning covers 98–100 MHz. Bin k uses 98000000 + k × 7812.5 Hz, from k = 0 through 255. Timestamps are receiver UTC report times with one-second resolution. The extra repeated value has no coordinate.
* Click a bar or a waterfall cell. Arrow keys select the bin and time. Follow latest resumes tracking. Change the threshold to count observations at or above it. The initial 6 dB is an example. Automatic gain, antenna, surroundings and receiver artifacts affect power. Treat any PLL warning as an unresolved accuracy limitation.
* Occupancy uses only observed values for the chosen bin. Coverage includes missing seconds between the first and last reports. It cannot infer missing leading or trailing reports. A stale indicator appears after three seconds without a fresh row or a clock discrepancy over five seconds. A failed run can still contain partial results.
* Export downloads the current session as CSV. Blank powers indicate missing observations. A warning flag marks receiver diagnostics. Exports can disclose local activity. Keep them private. The browser retains the last view after the server closes. Close the tab to discard it.

## Stop and recovery

Run `python -ESBs listen.py user@host --check` to test availability without tuning. Idle means the receiver matched the device rule, the units were inactive and both locks were available at that moment. Starting a session checks again and acquires the real locks.

Press Ctrl+C in the terminal during acquisition to interrupt local collection. Keep the window open to save any valid partial results. The viewer stays available for 15 minutes after recovery. A second interrupt closes it. Closing the browser alone does not stop acquisition.

The Pi enforces the requested seconds plus eight seconds of runtime and four seconds of shutdown grace. Interrupting SSH does not prove the remote process stopped. After an interruption the client checks for release every three seconds while busy, for up to the requested duration plus 15 seconds and a final SSH timeout. A connection failure leaves state unknown. Restore access and use --check before starting another capture. The client never deletes locks, stops another owner or automatically restarts acquisition.

## What the PLL warning means

The stream carries diagnostics in order with line-buffered reports. A PLL warning before the first valid report stays visible as a startup warning. A later PLL warning or detected sample loss stops acceptance of further reports and marks the capture incomplete. A startup warning alone does not establish frequency error or successful lock.

On the tested receiver, setting a 2 MHz sample rate before selecting the 99 MHz center produced a PLL diagnostic. A controlled test that selected the center first avoided it. The application keeps the packaged rtl_power utility unchanged. Two comparisons with a 250 kHz tuning offset found the expected 32-bin shift and a return to zero offset. This checks relative response. Absolute accuracy remains unverified without an independent reference. No correction was applied.

## Recording format

**Save recording** takes the latest displayed snapshot. The version 2 JSON also stores PLL timing (none, startup or running). Older version 1 files still open with unknown timing. The JSON records the rtl_power source, fixed tuning and gain settings, requested seconds, first UTC report time in Unix seconds, snapshot age, reported capture state, diagnostic warnings and time-ordered rows. A row contains 256 relative power values. A null row means a missing second. A null value means one missing bin. The duplicate tail from the receiver is discarded before export.

The offline importer accepts ASCII JSON up to 1 MiB, 1–125 slots, UTC years 2000–2099, finite levels from −300 to 300 and the exact settings in recording.js. It rejects unsupported fields, repeated keys, impossible dimensions, missing boundary rows and completed sessions with absent reports or fewer slots than requested. A failed import leaves the current replay intact.

Time occupancy divides threshold hits by observed samples at the selected bin. Band occupancy divides occupied samples by all observed samples in the selected time range. Coverage is per bin. The timeline ends one interval after the last report, even if the session stopped early. No extrapolation is made to the requested duration. Every analysis export is private and can disclose local activity.
