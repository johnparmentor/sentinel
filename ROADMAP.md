# SENTINEL roadmap

## 1.0 release status

[v1.0.0-rc.1 is published](https://github.com/johnparmentor/sentinel/releases/tag/v1.0.0-rc.1). The seven-day hardware trial is active. Stable 1.0 remains pending until the [qualification evidence](docs/qualification.md) is complete.

## Complete the hardware trial

- Measure seven full days on the same monitor build against fixed UTC bounds. Record report coverage, leading and trailing gaps, partial minutes, restarts, clock changes, diagnostics and storage headroom. Investigate and document each gap.
- Verify retention rollover for seven days of summaries and 24 hours of per-second replay. Check the SQLite file against the 160 MiB page limit and allow space for the journal. Verify database integrity and independently decode and reopen recordings near both retention edges. Archive row counts alone do not prove replay integrity.
- Retain the timed-session evidence for three full 120-second captures and one interrupted short capture. The [qualification procedure](docs/qualification.md#receiver-interruption-and-resumption) defines lease refusal, confirmed idle, partial export and monitor restoration checks. Keep measured evidence private. Absolute frequency accuracy remains unverified without an independent reference.

## Verify the release revision

- Run offline tests and verify hosted x64 and ARM64 checks on the exact release revision. Match the portable dashboard and monitor tool digests. Verify clean setup, fault recovery and offline replay with the [qualification procedure](docs/qualification.md).
- Check replay, coverage, comparison, ranked changes and recurrence against known fixtures. Verify peak navigation and CSV exports independently. Confirm missing values stay missing through import and analysis.
- Check the public research page, résumé link, return link, navigation, exports and security headers over HTTPS on desktop and mobile. Publish only reviewed static assets. The public site does not connect to the private receiver.

## Publish stable 1.0

Use the protected release process to publish immutable source, the portable dashboard and checksums. Verify the signed attestation and clean downloads against the release build. Restore the source backup in isolation and verify the restored tag and contents. Record limitations and failed checks in the release notes. Keep stable 1.0 pending while required evidence is missing.

The release covers bounded receive-only power measurements, rolling summaries and a bounded per-second archive. Raw IQ recording, public live RF, audio or payload decoding, emitter identification, remote tuning, calibrated field strength and arbitrary hardware support are outside scope. The website, receiver and deployment tooling remain independently maintainable.

## After 1.0 · Automated receiver updates

Automate deployment of approved, verified releases to the Raspberry Pi. Stage the candidate alongside the last working build. Defer activation while a timed capture or qualification run holds the receiver. Check archive compatibility before switching.

Require fresh samples and a newly committed minute from the expected device before accepting an update. If either check fails, restore the working build and verify collection resumes. Record downtime as a coverage gap.

**Completion test.** Rehearse a successful update, a busy receiver and a failed startup. Verify exclusive receiver access, readable history, automatic rollback and resumed collection on hardware.
