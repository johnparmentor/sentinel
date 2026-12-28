# Investigating activity

The private monitor can answer two different questions. **What changed the most?** uses recorded change groups. **What keeps coming back?** also considers activity too familiar to trigger a new alert.

## Try it

1. Open the [monitor](monitor.md) with `python -ESBs listen.py user@host --monitor`. Choose a lookback interval and **Analyze archive**. The live feed continues. Results stay fixed until you run another scan.
2. Select a category or enter a bin from 0 to 255. Inspect the white cursor with the slider or arrow keys. **Previous change** and **Next change** step between group peaks for that bin. **Show live bin** moves to the current signal at the same nominal frequency.
3. Compare the rise, baseline, prior sample count and surrounding quiet minutes. Check the tuning warning before drawing conclusions. Use **Save selected minute** to open recent evidence in the offline dashboard. Replay availability moves with the 24-hour archive. Missing or excluded summaries cannot be selected for replay here.
4. **Rankings CSV** includes all 256 bins with ranked results first. **Timeline CSV** includes the underlying minute peaks, group bounds, baseline and rise when available. Blank entries indicate missing evidence. Keep downloads private.

## Reading the result

The snapshot ends at the latest closed minute seen by the viewer. A lookback includes up to 60, 1,440 or 10,080 minute slots. The display starts at the first retained record in that window. Check the displayed span against the requested slot count. Time before the first record is unknown. Missing minutes, bins without usable summaries and other startup diagnostic states break sequences. The snapshot uses the final minute's diagnostic state. Roll-off can expire a snapshot between scan and selection. Refresh to include the newest observations.

- **Active** means the bin's strongest consecutive pair reached at least 6 dB above the band median in that minute. This is a minute-level indicator. A one-minute hit does not establish a full minute of transmission. A run consists of adjacent active minutes. A return requires prior activity and an observed below-threshold minute without a gap.
- **Regular intervals** require at least four consecutive observed quiet-to-active starts equally spaced to the minute. The longest matching sequence wins, then the most recent. For example, quiet and active minutes alternating four times yield three two-minute intervals. A missing minute breaks that inference. Timing jitter, minute boundaries and chance repetition affect this test.
- **Ranked changes** use every retained [change group](monitor.md) in the selected window and diagnostic state, including those outside the latest 100. Only a group's peak bin receives credit. Up to 12 groups per minute are stored. The largest normalized rise over the historical median wins for each bin. Ties favor more baseline minutes, then newer observations, then lower bin numbers. The baseline was computed at capture time and can extend before the selected window. Rank measures magnitude, not statistical confidence.
- **Timeline** plots the maximum normalized level per display column, with amber marks for missing coverage. The cursor and CSV resolve individual UTC minutes. Nearby bins may reflect the same source. Uncalibrated power and frequency cannot identify a transmitter.

## Add the reader to a 0.7 monitor

Use a reviewed checkout on the existing trusted host. Build with the approved device path as described in [monitor provisioning](monitor.md), or use the verified release asset. The reader itself has no USB dependency. Compare the SHA-256 digest before installing into the existing administrator-owned directory.

```sh
sha256sum dist/investigate.pyz
sudo install -o root -g root -m 0644 dist/investigate.pyz /usr/local/lib/sentinel-monitor/investigate.pyz
```

Update the workstation checkout too. No monitor restart or database migration is required. The SSH operator must already be able to invoke the fixed reader as sentinel-spectrum via noninteractive sudo. Review the exact command in monitor_client.py. Restrict access to the installed reader and its validated interval/UTC/bin argument. Do not grant general interpreter or shell privileges. The reader opens SQLite in read-only mode, returns numerical summaries and exits. It cannot tune the receiver. The 0.7 live view and collection still work independently of this optional tool.
