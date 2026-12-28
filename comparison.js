// SPDX-License-Identifier: Apache-2.0
"use strict";

globalThis.SentinelComparison = {
  attach({ input, measured, surface, text, line, hz, mhz, pause, download, inspect }) {
    if (measured && !input.baseline) return () => {};
    const $ = (id) => document.getElementById(id);
    const dialog = $("comparison"),
      plot = $("changePlot");
    // Demo windows share a replay, so later peaks need an offset for navigation.
    const offset = measured ? 0 : 120;
    const earlier = measured ? input.baseline : { ...input, frames: input.frames.slice(0, offset) };
    const later = measured
      ? input
      : {
          ...input,
          frames: input.frames.slice(offset),
          startMs: input.startMs + offset * input.stepMs,
        };
    const date = (r, index = 0) => new Date(r.startMs + index * r.stepMs).toISOString();
    const label = (r) =>
      date(r).replace("T", " ").replace(".000Z", " UTC") +
      " · " +
      r.frames.filter(Boolean).length +
      "/" +
      r.frames.length +
      " reports" +
      (measured ? " · " + r.seconds + " s requested" : "");
    const kindLabel = {
      new: "New candidate",
      stronger: "Stronger",
      quiet: "No persistent rise",
      insufficient: "Insufficient coverage",
    };
    const fmt = (n) => (n == null ? "—" : n.toFixed(2));
    const partial = measured && [earlier, later].some((r) => r.state !== "Capture ended");
    const quality = (r) => [r.state, ...SentinelRecording.describe(r)].join(" · ");
    $("earlier").textContent = label(earlier);
    $("later").textContent = label(later);
    $("compareQuality").textContent = measured
      ? (partial ? "Partial comparison · " : "") +
        "Earlier · " +
        quality(earlier) +
        " | Later · " +
        quality(later) +
        " | Relative levels only. Same receiver and antenna assumed. Keep timestamped exports private."
      : "Synthetic example · First 30 seconds compared with the remaining 90. The drifting tone reaches frequencies that were quieter earlier.";
    let report,
      selected = 0,
      visible = [];
    function draw() {
      if (!dialog.open || !report) return;
      const { c, w, h } = surface(plot);
      const bins = report.byBin,
        n = bins.length;
      const base = 32,
        right = w - 16,
        top = 10,
        bottom = h - 23;
      const min = Math.min(
        0,
        ...bins.map((s) => s.beforeMax ?? 0),
        ...bins.map((s) => s.afterMax ?? 0),
      );
      const max = Math.max(
        1,
        ...bins.map((s) => s.beforeMax ?? 0),
        ...bins.map((s) => s.afterMax ?? 0),
      );
      const lo = Math.floor(min),
        hi = Math.ceil(max);
      const x = (j) => base + ((right - base) * (j + 0.5)) / n;
      const y = (v) => bottom - ((v - lo) * (bottom - top)) / (hi - lo);
      c.fillStyle = "#090e16";
      c.fillRect(base, top, right - base, bottom - top);
      for (const tick of [lo, (lo + hi) / 2, hi]) {
        line(c, base, y(tick), right, y(tick), "#253141");
        text(c, String(tick), base - 5, y(tick), "right");
      }
      for (let k = 0; k <= 4; k++)
        text(
          c,
          String(hz((n * k) / 4) / 1e6) + (k === 4 ? " MHz" : ""),
          base + ((right - base) * k) / 4,
          h - 8,
          k === 0 ? "left" : k === 4 ? "right" : "center",
        );
      bins.forEach((s, j) => {
        if (s.kind === "insufficient") {
          c.fillStyle = "#c28c43";
          c.fillRect(
            x(j) - (right - base) / n / 2,
            top,
            Math.max(1, (right - base) / n),
            bottom - top,
          );
        } else if (s.hits) {
          c.fillStyle = "#69efd229";
          c.fillRect(
            x(j) - (right - base) / n / 2,
            top,
            Math.max(1, (right - base) / n),
            bottom - top,
          );
        }
      });
      for (const [field, color] of [
        ["beforeMax", "#99b5fc"],
        ["afterMax", "#69efd2"],
      ]) {
        c.fillStyle = color;
        bins.forEach((s, j) => {
          if (s[field] == null) return;
          c.fillRect(x(j) - 1, y(s[field]) - 1, 2, 2);
          if (j && bins[j - 1][field] != null)
            line(c, x(j - 1), y(bins[j - 1][field]), x(j), y(s[field]), color, 1.5);
        });
      }
      line(c, x(selected), top, x(selected), bottom, "white");
      const b = bins[selected];
      const description =
        mhz(selected) +
        " MHz · " +
        kindLabel[b.kind] +
        " · Earlier " +
        fmt(b.beforeMax) +
        " dB (" +
        b.beforeCount +
        ") · Later " +
        fmt(b.afterMax) +
        " dB (" +
        b.afterCount +
        ") · " +
        b.hits +
        " hits";
      $("changeDetail").textContent = description;
      plot.setAttribute("aria-valuenow", selected);
      plot.setAttribute("aria-valuemax", n - 1);
      plot.setAttribute("aria-valuetext", description);
    }
    function evidence(e) {
      const raw = later.frames[e.peakFrame][e.peakBin];
      return [
        raw - report.rawMax[e.peakBin],
        report.laterBandLevels[e.peakFrame] - report.earlierBandMedian,
      ];
    }
    function list() {
      const { events, byBin } = report;
      const kind = $("changeKind").value;
      visible = events.filter((e) => kind === "all" || e.kind === kind);
      const news = events.filter((e) => e.kind === "new").length;
      const usable = byBin.filter((b) => b.kind !== "insufficient").length;
      $("changeCount").textContent =
        news +
        " new events · " +
        (events.length - news) +
        " stronger · " +
        usable +
        " of " +
        byBin.length +
        " bins eligible" +
        (visible.length > 100 ? " · Showing top 100" : "");
      $("comparisonEvents").disabled = !visible.length;
      const el = $("changeList");
      el.replaceChildren();
      if (!visible.length)
        el.textContent = usable
          ? "No matching changes in the eligible bins."
          : "Not enough coverage. Each bin needs eight observations and 80% coverage in each session.";
      for (const e of visible.slice(0, 100)) {
        const row = document.createElement("button");
        const tag = document.createElement("b");
        tag.textContent = kindLabel[e.kind];
        tag.className = e.kind;
        const freq = document.createElement("strong");
        freq.textContent = mhz(e.peakBin) + " MHz";
        const rise = document.createElement("span");
        rise.textContent = "+" + fmt(e.riseDb) + " dB vs earlier median";
        const stamp = document.createElement("small");
        stamp.textContent =
          date(later, e.peakFrame).slice(11, 23) +
          " UTC · " +
          ((e.end - e.start) * later.stepMs) / 1000 +
          " s ↗";
        const deltas = document.createElement("small");
        const [raw, shift] = evidence(e);
        deltas.className = "deltas";
        deltas.textContent =
          "Raw peak sample vs earlier max +" +
          fmt(raw) +
          " dB · Band median shift " +
          fmt(shift) +
          " dB";
        row.append(tag, freq, rise, stamp, deltas);
        row.onfocus = row.onmouseenter = () => {
          selected = e.peakBin;
          draw();
        };
        row.onclick = () => {
          dialog.close();
          inspect(e.peakFrame + offset, e.peakBin);
        };
        el.append(row);
      }
      el.scrollTop = 0;
      selected = visible[0]?.peakBin ?? Math.floor(byBin.length / 2);
      draw();
    }
    function refresh() {
      report = SentinelCompare.analyze(earlier, later, Number($("changeFloor").value));
      list();
    }
    plot.onclick = (e) => {
      const n = report.byBin.length;
      selected = Math.max(
        0,
        Math.min(n - 1, Math.floor((n * (e.offsetX - 32)) / (plot.clientWidth - 48))),
      );
      draw();
    };
    plot.onkeydown = (e) => {
      const last = report.byBin.length - 1;
      const keys = { ArrowLeft: selected - 1, ArrowRight: selected + 1, Home: 0, End: last };
      if (Object.hasOwn(keys, e.key)) {
        e.preventDefault();
        selected = Math.max(0, Math.min(last, keys[e.key]));
        draw();
      }
    };
    const metadata = () => [
      measured ? "rtl_power" : "synthetic",
      ...[earlier, later].flatMap((r) => [
        date(r),
        date(r, r.frames.length),
        r.state ?? "synthetic",
        r.phase ?? (measured ? "unknown" : "n/a"),
        !!r.warnings?.length,
      ]),
      report.sharedBins,
      $("changeFloor").value,
    ];
    const header =
      "source,earlier_start_utc,earlier_end_exclusive_utc,earlier_state,earlier_pll,earlier_warning,later_start_utc,later_end_exclusive_utc,later_state,later_pll,later_warning,shared_bins,min_rise_db,";
    const context = [partial, earlier.seconds, later.seconds];
    const fields = ",partial,earlier_requested_seconds,later_requested_seconds";
    $("comparisonBins").onclick = () =>
      download(
        [
          header +
            "frequency_hz,status,earlier_count,later_count,earlier_relative_median_db,earlier_relative_max_db,later_relative_max_db,relative_threshold_db,persistent_hits" +
            fields,
          ...report.byBin.map((s, j) =>
            [
              ...metadata(),
              hz(j),
              s.kind,
              s.beforeCount,
              s.afterCount,
              s.beforeMedian,
              s.beforeMax,
              s.afterMax,
              s.threshold,
              s.hits,
              ...context,
            ].join(","),
          ),
        ],
        "sentinel-comparison-bins.csv",
      );
    $("comparisonEvents").onclick = () =>
      download(
        [
          header +
            "kind,start_utc,end_exclusive_utc,peak_utc,peak_hz,relative_rise_db,low_hz,high_hz,raw_delta_vs_earlier_max_db,band_median_shift_db" +
            fields,
          ...visible.map((e) =>
            [
              ...metadata(),
              e.kind,
              date(later, e.start),
              date(later, e.end),
              date(later, e.peakFrame),
              hz(e.peakBin),
              e.riseDb,
              hz(e.lowBin),
              hz(e.highBin),
              ...evidence(e),
              ...context,
            ].join(","),
          ),
        ],
        "sentinel-changes.csv",
      );
    $("compare").onclick = () => {
      pause();
      dialog.showModal();
      dialog.scrollTop = 0;
      refresh();
    };
    $("changeFloor").onchange = refresh;
    $("changeKind").onchange = list;
    $("closeCompare").onclick = () => dialog.close();
    const observer = new ResizeObserver(draw);
    observer.observe(plot);
    if (measured) $("compare").click();
    return () => observer.disconnect();
  },
};
