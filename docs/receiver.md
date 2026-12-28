# Private receiver

From a trusted checkout run `python -ESBs listen.py user@host --seconds 60` using Python 3.10+ and OpenSSH. Replace user@host with your trusted SSH destination. The browser opens a unique loopback address. Use --no-browser to open the printed URL manually. Keep that URL private.

This adapter targets an already provisioned Linux receiver. It requires a verified host key, an authenticated SSH agent, an existing trusted operator with noninteractive systemd-run access, systemd with --expand-environment support, usbutils, util-linux and rtl_power 2.0.2. Do not grant general sudo rights to make this example work. The command in listen.py is the full host contract. Review it before use.

The host must have one matching RTL2838, a dedicated sentinel-spectrum user, a udev rule binding the selected serial and USB topology to the sentinel-spectrum group and systemd receiver alias, the two precreated lock files and an idle spectrum worker. The transient service runs with a closed device policy, private network and read-only system files. It never starts the legacy worker or writes to its catalog.

## Reading a session

* Each run requests 10–120 seconds. The single tuning covers 98–100 MHz. Bin k uses 98000000 + k × 7812.5 Hz, from k = 0 through 255. Timestamps are receiver UTC report times with one-second resolution. The extra repeated value has no coordinate.
* Click a bar or a waterfall cell. Arrow keys select the bin and time. Follow latest resumes tracking. Change the threshold to count observations at or above it. The initial 6 dB is an example. Automatic gain, antenna, surroundings and receiver artifacts affect power. Treat any PLL warning as an unresolved accuracy limitation.
* Occupancy uses only observed values for the chosen bin. Coverage includes missing seconds between the first and last reports. It cannot infer missing leading or trailing reports. A stale indicator appears after three seconds without a fresh row or a clock discrepancy over five seconds. A failed run can still contain partial results.
* Export downloads the current session as CSV. Blank powers indicate missing observations. A warning flag marks receiver diagnostics. Exports can disclose local activity. Keep them private. The browser retains the last view after the server closes. Close the tab to discard it.

## Stop and recovery

The browser has no receiver control endpoint. Closing a tab, Ctrl+C or losing SSH may leave the remote job running until its 130-second runtime limit plus shutdown grace. The local viewer closes 15 minutes after acquisition or on Ctrl+C. Before another attempt, check `systemctl is-active sentinel-listen sentinel-spectrum` and `lslocks` on the host. Wait for both units to be inactive and the receiver lease to be free. Never delete a lock, force a reset or stop another owner. Check the host identity, user, device rule and SSH agent if capture fails. No automatic retries.

## Recording format

**Save recording** takes the latest displayed snapshot. The version 1 JSON records the rtl_power source, fixed tuning and gain settings, requested seconds, first UTC report time in Unix seconds, snapshot age, reported capture state, diagnostic warnings and time-ordered rows. A row contains 256 relative power values. A null row means a missing second. A null value means one missing bin. The duplicate tail from the receiver is discarded before export.

The offline importer accepts ASCII JSON up to 1 MiB, 1–125 slots, UTC years 2000–2099, finite levels from −300 to 300 and the exact settings in recording.js. It rejects unsupported fields, repeated keys, impossible dimensions, missing boundary rows and completed sessions with absent reports or fewer slots than requested. A failed import leaves the current replay intact.

Time occupancy divides threshold hits by observed samples at the selected bin. Band occupancy divides occupied samples by all observed samples in the selected time range. Coverage is per bin. The timeline ends one interval after the last report, even if the session stopped early. No extrapolation is made to the requested duration. Every analysis export is private and can disclose local activity.
