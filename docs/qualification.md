# Release qualification

Use an isolated checkout of the candidate and a [provisioned host](receiver.md). Keep receiver identifiers, endpoints, recordings, diagnostic logs and raw exports private. Record the tested revision, exact installed hashes, counts and any failed checks. Never infer success from the viewer's exit status.

## RC 1 evidence

Three timed receiver runs each produced 120 consecutive one-second reports. During the first run a second availability check reported busy. Between the first and second runs a deliberate cancellation preserved five reports from a requested 20 seconds and marked the result incomplete. Idle was confirmed after each attempt. The timed receiver and viewer code matched the 0.9 preview.

The browser exported all four sessions as version 2 JSON and CSV. An independent calculation checked 93,440 power slots and all 1,024 per-bin occupancy and peak results after offline import, including the partial session. The selected bin histories also matched. A startup PLL diagnostic appeared on each run. No independent calibration reference was available.

The host timer resumed the monitor without changing its boot enablement. The planned monitoring gap is excluded from the new trial by starting the week after recovery. The legacy service stayed active. Synthetic archive rollover passed. A full hardware week is still pending. The results above cover service recovery, not a host reboot.

## Rebuild and reproduce

Use Python 3.10+ with SQLite, Git and a current Node.js release. The browser tests additionally need playwright-core and Edge or Chrome. Run from the repository root.

```sh
python3 -ESBs -m unittest discover
python3 -ESBs build_research.py
git diff --exit-code -- research-data.js
python3 -ISB build_monitor.py "$DEVICE"
node pack.cjs
node --test *.test.cjs
sha256sum dist/SENTINEL.html dist/monitor.pyz dist/investigate.pyz
```

DEVICE is the reviewed USB node described in [monitor provisioning](monitor.md). The rendered unit belongs on that host only. Match all three portable digests with the x64 and ARM64 builds of the same revision. The hosted browser smoke check covers startup. The full local browser tests also exercise export, comparison, private recording import, the missing minute and the return to replay.

## Receiver interruption and resumption

Use an attended maintenance window for the single receiver. Expect a gap in the monitoring archive. Confirm the legacy service is healthy, the spectrum worker and timed unit are inactive, the private monitor is advancing and its enabled state is known. Leave the boot policy unchanged.

1. Before pausing, arm a separate one-shot host timer to start only sentinel-monitor.service after the maintenance window. Verify it is active. For an 11-minute fallback on an already running monitor, an administrator can run the following once. Choose an unused timer name.

   ```sh
   sudo systemd-run --unit=sentinel-qual-resume --on-active=11m --timer-property=AccuracySec=1s /usr/bin/systemctl start sentinel-monitor.service
   systemctl is-active sentinel-qual-resume.timer
   ```

2. Stop only sentinel-monitor.service. Before **each** timed run, check remaining time against the full runtime and cleanup deadline. Require an explicit idle result from `python -ESBs listen.py user@host --check`. Stop testing if the state is busy or unknown. Never remove lock files.
3. Run three separate `--seconds 120` sessions. Confirm a competing check returns busy during acquisition. Between full sessions interrupt a separate short session after valid reports arrive. Check that the partial recording is marked incomplete, then wait for verified idle before continuing. Check for idle after each completed run too.
4. For each session compare JSON and CSV against the original snapshot. Check every timestamp, bin, value and gap. Reopen the JSON in a standalone offline copy. Recalculate per-bin coverage, threshold hits, occupancy ratios, peak levels and first peak times. Verify the selected trace against the original samples. Keep startup and runtime warnings distinct.
5. Resume the original monitor even if testing fails. Check for a new service invocation, fresh advancing samples, receiver lease ownership and newly committed data. Only cancel the fallback timer once the monitor has resumed. Verify unchanged boot settings and legacy service state. A normal reboot is outside this test.

## Sustained monitoring

Record a starting observation after recovery, then allow seven full days of collection on the same build. Use UTC. Run the following on the host with administrator access partway through a minute, after the previous minute has committed.

```sh
systemctl show sentinel-monitor -p ActiveState -p NRestarts -p InvocationID -p MemoryPeak
systemctl is-enabled sentinel-monitor
sudo -u sentinel-spectrum /usr/bin/python3 -ISB /usr/local/lib/sentinel-monitor/monitor.pyz audit
df -h /var/lib/sentinel-monitor
```

The top-level counts describe the retained span only. The week object covers the last 10,080 closed UTC minutes relative to the host clock. Verify clock synchronization independently. Expect 604,800 reports for complete coverage. Leading and trailing gaps are unknown for an empty window. Allow the database to advance and recheck if querying during a commit. Investigate any gap, incomplete minute, restart, stale timestamp, clock change, unexpected diagnostic or storage issue before qualifying. Record observed losses explicitly.

Check the oldest minute has advanced, 1,440 per-second replay minutes remain, replay_mismatches is zero and the SQLite file stays within the 160 MiB page limit with journal headroom. Presence does not establish replay integrity. Check SQLite integrity, export and decode retained minutes near both edges, and repeat the independent replay checks. Verify current live reports too. Synthetic rollover tests do not establish sustained receiver operation.

## Publication

Verify the protected revision, both CI architectures and release rules. Check the public résumé link, research CSV, replay navigation, headers and return link on desktop and mobile. Verify the signed release attestation and downloaded assets against the local build. Restore the source bundle separately and check the restored tag and contents. Keep the stable release pending until the evidence is complete. Absolute frequency accuracy remains unverified without a known reference.
