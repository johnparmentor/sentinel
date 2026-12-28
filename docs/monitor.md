# Monitoring a private receiver

Run `python -ESBs listen.py user@host --monitor` from a trusted checkout after provisioning. The browser shows the last 120 seconds plus the archive through the last closed minute. Ctrl+C stops the local viewer. Closing the tab alone leaves the SSH reader running. The Pi collects independently. No browser or external notification service is required for detection.

## Review a change

1. Check the status and UTC timestamp. Stale readings can remain visible during a reconnect. Hour bars show report counts, including partial hours. Empty periods give no evidence of silence.
2. Look for a new or stronger candidate. **Inspect bin** selects the frequency in the current live view. **Save minute** downloads the historical evidence when still available. Open the JSON with the offline dashboard and compare with a prior minute if desired. The live occupancy threshold does not tune the automatic detector.
3. Export hourly totals or the latest 100 candidate groups. A bin is 7812.5 Hz wide starting at 98 MHz. A group can recur each minute. The public example uses synthetic data and a separate comparison tool.

To rank older changes and look for repeating activity install the [read-only investigation tool](investigation.md).

## How a minute is scored

The first report of the next minute closes the preceding observed UTC minute. A slot needs at least 128 of 256 bins. Subtract the observed band median for that second. Each bin needs 48 usable seconds and at least one consecutive pair. Take the strongest pair by its lower normalized level and keep the lower raw level of the same pair. A tie favors higher raw support. Missing observations break pairs. A burst straddling a minute boundary can be missed.

For each eligible bin, use at least five previous usable minutes within 24 hours, matching startup diagnostic status. A bin must reach 6 dB above the band median, exceed its historical normalized median by at least 6 dB and six scaled median absolute deviations (scale 1.4826), and rise at least 1 dB above its historical raw median. Group neighboring hits and keep the 12 largest rises per minute. **New** means no eligible prior minute reached the 6 dB level. Otherwise the group is **stronger**. Classification follows the peak bin.

These are leads. A brief baseline is provisional. Automatic gain, interference, movement and changing noise can all affect results. Persistent signals can become part of the baseline. A startup PLL warning remains visible and only compares with other startup-warning minutes. The [relative tuning check](receiver.md) cannot establish absolute accuracy. A running unlock aborts acquisition.

## Provisioning on a compatible Linux host

Review the [receiver prerequisites](receiver.md) and service template. This assumes a dedicated receiver, trusted local administrator, synchronized UTC, Python 3.10+ with SQLite, systemd and the existing guard and exclusive lock. Verify the old spectrum worker is inactive, the receiver is idle, and both lock files already exist with suitable permissions. Confirm exactly one matching device using `lsusb -d 0bda:2838`. Check its actual /dev/bus/usb/BBB/DDD character node and serial-bound udev alias with `udevadm info -q property -n "$DEVICE"`. Set DEVICE to the approved node. Do not publish device identifiers.

Build from reviewed source. For a first install only, verify the destinations are unused and the administrator controls the parent directories. Compare the application digest with the release and inspect the rendered unit before installing.

```sh
python3 -ISB build_monitor.py "$DEVICE"
sha256sum dist/monitor.pyz
cat dist/sentinel-monitor.service
sudo install -d -m 0755 /usr/local/lib/sentinel-monitor
sudo install -m 0644 dist/monitor.pyz /usr/local/lib/sentinel-monitor/monitor.pyz
sudo install -m 0644 dist/sentinel-monitor.service /etc/systemd/system/sentinel-monitor.service
sudo systemd-analyze verify /etc/systemd/system/sentinel-monitor.service
sudo systemctl daemon-reload
sudo systemctl start sentinel-monitor
sudo systemctl status sentinel-monitor
```

The trusted operator needs noninteractive access as sentinel-spectrum to the installed reader's feed and minute commands only. Never give the viewer general sudo or arbitrary Python privileges. Keep the private loopback URL and measured exports local. Confirm the feed advances and a closed minute replays before using `sudo systemctl enable sentinel-monitor` to start on boot. No public port is needed.

For a temporary handoff to timed sessions, follow [receiver interruption and resumption](qualification.md). Use the read-only audit there to check coverage against UTC, including time outside the retained span.

## Failure and retention

The service uses the fixed rtl_power 2.0.2 grid and hundredth-dB readings. An unexpected precision fails the archive write. Faults retry after 60 seconds. Inspect `sudo journalctl -u sentinel-monitor -n 20` privately. A busy receiver, changed USB node, identity mismatch or reversed clock requires investigation. Recheck the device and regenerate the reviewed unit if the USB node changes. Keep the device restrictions intact. A crash can lose the open minute. Previously committed minutes and findings survive together.

The SQLite file in /var/lib/sentinel-monitor has a 160 MiB page limit. Allow additional space for SQLite journaling and the live cache in /run/sentinel-monitor. Keep 24 hours of per-second powers and seven days of summaries relative to the latest successful commit. Expiry pauses during downtime. Deleted pages can remain on disk. No raw IQ or audio is recorded. To return to timed capture use `sudo systemctl disable --now sentinel-monitor`, check it stopped and verify the lease with `python -ESBs listen.py user@host --check`. This retains the private database.
