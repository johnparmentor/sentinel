# SPDX-License-Identifier: Apache-2.0
"""Describe activity and exact recurrence in contiguous UTC minute slots."""

MAX_SLOTS = 10080


def describe(states: str) -> dict[str, int | None]:
    """Count activity, returns after observed quiet, and exact onset intervals.

    Unknown slots reset coverage. Periods need at least four consecutive
    observed quiet-to-active onsets; ties favor the sequence ending latest.
    """
    if not isinstance(states, str):
        raise TypeError("states must be a string")
    if len(states) > MAX_SLOTS:
        raise ValueError("states must contain at most 10080 minute slots")

    active = observed = runs = returns = longest = 0
    period = first = None
    cycles = 0
    run = 0
    previous = "?"
    seen_activity = False
    last_onset = spacing = None
    streak = 0

    for minute, state in enumerate(states):
        if state == "?":
            run = streak = 0
            seen_activity = False
            last_onset = spacing = None
        elif state == "0":
            observed += 1
            run = 0
        elif state == "1":
            observed += 1
            active += 1
            run += 1
            longest = max(longest, run)
            if previous != "1":
                runs += 1
                if previous == "0":
                    returns += int(seen_activity)
                    if last_onset is not None:
                        interval = minute - last_onset
                        streak = streak + 1 if spacing == interval else 1
                        spacing = interval
                        if streak >= 3 and streak >= cycles:
                            period, cycles = interval, streak
                            first = minute - interval * streak
                    last_onset = minute
                seen_activity = True
        else:
            raise ValueError("states may contain only '1', '0', and '?'")
        previous = state

    return dict(active=active, observed=observed, runs=runs, returns=returns,
                longest=longest, period=period, cycles=cycles, first=first)
