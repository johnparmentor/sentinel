# SENTINEL 1.0 acceptance plan

The first stable release answers a narrow question. **When did power rise in a frequency bin, how often, and how much of the interval did we actually observe?** A visitor can investigate that question with a known example. An operator can repeat the exercise with a private receiver.

| Milestone | Acceptance evidence |
| --- | --- |
| 0.1 preview 1 · Replay | Open a portable HTML file offline, play, pause, scrub, zoom and inspect peaks. Rewind discards future peaks. A missing frame stays visibly missing. |
| 0.1 preview 2 · Analysis | Compare occupancy, threshold events, time history and exports against known fixture values. At 905.125 MHz and −65 relative dB, 132 of 477 observed frames count. |
| 0.2 · Receiver | Collect one fixed 98–100 MHz broadcast band through an exclusive lease. See successive reports before exit. Verify timestamps, grid, gaps, duplicate tails, diagnostics, stale state, mobile layout and CSV round trip. Confirm a competing lease fails and the original services are unchanged afterward. |
| 0.3 · Public demonstration | Link the working replay from johnparmentor.com, explain the question, hardware path, calculation and limitations. Verify the public graphs and export on desktop and mobile over HTTPS. Restrict the deployment to reviewed static assets. No receiver connection, credentials or captures. |
| 0.4 · Private history | Save a versioned session with grid, report times, missing values, warnings and acquisition settings. Reopen offline under explicit size limits. Reject invalid input. Reproduce the original bin values and coverage. Use the same history, events and occupancy controls for measured and synthetic data with separate scales and no fixture labels on measurements. |
| 0.5 · Reliability | Exercise an unavailable device, busy lease, refused SSH, delayed reports, malformed output, disconnect and cancellation. Verify automatic timeout, release of the device and clean next run. Distinguish startup tuning warnings from running loss of lock. Check the frequency axis against a known reference before claiming tuning accuracy. |
| 0.6 · Compare | Order two private sessions by UTC, distinguish new candidates from stronger signals, require sustained rises, preserve gaps and warnings, and verify event navigation and CSV evidence independently. |
| 0.7 · Monitor | Run continuous receive-only collection with private bounded history. Check baseline warm-up, coverage gaps, sustained changes, archive rollover, service restart, export and offline replay. |
| 0.8 · Investigation | Verify ranked changes beyond the latest 100 events, recurring activity, breaks in coverage, timeline evidence and private exports. |
| 0.9 · Public research | Demonstrate burst ranking, regular pulses, interrupted coverage and a steady carrier. Verify the generated fixture, exports, replay navigation and résumé link over HTTPS without exposing the private receiver. |
| 1.0 release candidate | Repeat three full two-minute sessions on the target, including one after an interrupted run. Compare independent calculations with exported results. Document prerequisites, clean setup, troubleshooting, recovery and privacy. Run offline tests and hosted x64 and ARM64 checks from the release revision. |

## Research and receiver verification

The 0.5 preview adds ranked, within-session power rises and links each candidate to its underlying measurement. Check a steady carrier, a weaker burst, missing samples and a quiet recording independently. A candidate is a lead to investigate. The 0.6 preview compares two sessions. The 0.7 preview adds a rolling baseline. Verify a full week on hardware, including disk growth and gaps, before claiming sustained reliability.

The target refused a competing session, preserved partial readings after interruption and recovered after an enforced timeout. Missing hardware, refusal, delayed data and malformed reports also have isolated tests. Relative tuning tracked the expected offset. Keep the axis labeled unverified until an independent reference is available. Absolute calibration is outside the current release scope.

## Private history verification

The first end-to-end trial reopened a 35-report capture offline. Its 8,960 power values matched the receiver snapshot. The bin counts, occupancy, peak times and trace exports matched independent calculations across the full session, the first 30 seconds and the final five seconds. The capture carried a PLL warning. These checks establish replay fidelity only. See the [qualification procedure](docs/qualification.md) for the release trials and evidence requirements.

## When 1.0 is finished

All rows above must have recorded results. Publish a protected immutable release with source, portable demo and checksums. Verify a clean download, restore the source backup in isolation and recheck the résumé link and public explanation against the release. Record limitations and any failed checks in the release notes. A working web demo alone does not close 1.0.

The release covers receive-only power measurements, including rolling summaries and a bounded per-second archive. Continuous raw IQ recording, public live RF, audio or payload decoding, emitter identification, remote tuning, calibrated field strength and arbitrary hardware support are outside this scope. Keep the website, receiver and deployment tooling independently maintainable.
