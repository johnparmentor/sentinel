# SPDX-License-Identifier: Apache-2.0
"""Classify ordered rtl_power diagnostics without retaining their text."""

import re

MAX_LINE = 4096
PLL_WARNING = "Tuner reported PLL unlock. Frequency accuracy unverified."
RECEIVER_WARNING = "Receiver diagnostic. Treat this capture as suspect."

_PLL = re.compile(r"\bpll[ \t]+(?:is[ \t]+)?not[ \t]+locked\b", re.ASCII)
_ZERO_LOSS = re.compile(
    r"(?:samples per million lost(?: \(minimum\))?:\s*0+(?:\.0+)?"
    r"|(?:0+|no) samples lost|lost 0+ (?:samples|bytes))[.!]?", re.ASCII
)
_FAULT = re.compile(
    r"\b(?:errors?|fail(?:s|ed|ure|ures)?|lost|loss|overruns?|underruns?|"
    r"short[ -]+reads?|overflow(?:s|ed)?|timed out|timeouts?|"
    r"no supported devices found|no rtl-sdr devices found|"
    r"cannot open|could not open|permission denied|disconnected|"
    r"transfer status\s*:\s*[1-9][0-9]*)\b", re.ASCII
)


class Health:
    """Track one capture. Feed reports and diagnostics in producer order."""

    def __init__(self):
        self.warnings = set()
        self.phase = "none"
        self.fault = False
        self._reported = False

    def report(self):
        """Mark an observed, valid row (not an inferred missing slot)."""
        self._reported = True

    def _receiver_fault(self):
        self.warnings.add(RECEIVER_WARNING)
        self.fault = True

    def diagnostic(self, text):
        """Classify one stderr line; an oversized or malformed line is suspect."""
        if not isinstance(text, str) or len(text) > MAX_LINE:
            self._receiver_fault()
            return
        if text.endswith("\r\n"):
            text = text[:-2]
        elif text.endswith("\n"):
            text = text[:-1]
        if "\r" in text or "\n" in text or "\0" in text:
            self._receiver_fault()
            return
        text = text.strip().lower()
        if _PLL.search(text):
            self.warnings.add(PLL_WARNING)
            self.phase = "running" if self._reported else "startup"
            if self._reported:
                self.fault = True
        if _FAULT.search(text) and not _ZERO_LOSS.fullmatch(text):
            self._receiver_fault()
