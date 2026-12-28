# SPDX-License-Identifier: Apache-2.0
"""Build the Pi zipapp and a unit bound to a reviewed USB node."""
import re
import sys
from pathlib import Path
from zipfile import ZipFile, ZipInfo


def entry(name):
    # No platform-specific attributes. Pin the ZIP host byte across OSes.
    info = ZipInfo(name)
    info.create_system = 0
    return info


def build(device):
    if not re.fullmatch(r"/dev/bus/usb/[0-9]{3}/[0-9]{3}", device):
        raise ValueError("expected a USB device node")
    out = Path("dist")
    out.mkdir(exist_ok=True)
    with ZipFile(out/"monitor.pyz", "w") as bundle:
        for name in ["health.py", "power.py", "monitor_analysis.py", "monitor_store.py", "monitor_pi.py"]:
            bundle.writestr(entry(name), Path(name).read_bytes().replace(b"\r\n", b"\n"))
        bundle.writestr(entry("__main__.py"), "from monitor_pi import main\nmain()\n")
    with ZipFile(out/"investigate.pyz", "w") as bundle:
        for name in ["recurrence.py", "investigate.py"]:
            bundle.writestr(entry(name), Path(name).read_bytes().replace(b"\r\n", b"\n"))
        bundle.writestr(entry("__main__.py"), "from investigate import main\nmain()\n")
    unit = Path("sentinel-monitor.service").read_text().replace("@DEVICE@", device)
    (out/"sentinel-monitor.service").write_bytes(unit.encode())


if __name__ == "__main__":
    build(sys.argv[1])
