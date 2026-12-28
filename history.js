// SPDX-License-Identifier: Apache-2.0
"use strict";
globalThis.SentinelHistory = {
  attach({
    source,
    prefix,
    floor,
    ceiling,
    frames,
    bins,
    stepMs,
    utc,
    hz,
    mhz,
    clamp,
    surface,
    line,
    text,
    download,
    open,
    inspect,
  }) {
    const $ = (id) => document.getElementById(id);
    const dialog = $("analysis"),
      distribution = $("distribution"),
      map = $("map"),
      trace = $("trace");
    const mint = "#69efd2",
      amber = "#ffc46b",
      grid = "#27394e",
      purple = "#ab9aff";
    const pct = (r) => (r === null ? "No data" : (r * 100).toFixed(1) + "%");
    const seconds = (i) => (i * stepMs) / 1000;
    let frame, bin, data, spans;

    // Keep contiguous occupied spans, so even a narrow tone survives vertical downsampling.
    function refresh() {
      const interval = $("interval").value;
      const start = Number(interval) || 0,
        end = interval === "all" ? frames.length : Math.min(frames.length, start + 30000 / stepMs);
      data = SentinelOccupancy.analyze(frames, Number($("cutoff").value), start, end);
      frame = clamp(frame, start, end - 1);
      spans = [];
      for (let i = start; i < end; i++) {
        const row = frames[i];
        if (!row) continue;
        let j = 0;
        while (j < bins) {
          if (row[j] === null || row[j] < data.threshold) {
            j++;
            continue;
          }
          const low = j++;
          while (j < bins && row[j] !== null && row[j] >= data.threshold) j++;
          spans.push([i, low, j]);
        }
      }
      draw();
    }
    function geometry(el) {
      const left = 43,
        top = 9,
        width = el.clientWidth - left - 10,
        height = el.clientHeight - top - 24;
      return { left, top, width, height, bottom: top + height, right: left + width };
    }
    function drawPlot(el) {
      const { c } = surface(el);
      const { left, top, width, height, bottom, right } = geometry(el);
      const { start, end, byBin, threshold } = data,
        n = end - start;
      const t = (i) => left + ((i - start) * width) / n;
      const x = (b) => left + (b * width) / bins;
      const y = (b) => bottom - (b * height) / bins;
      const db = (v) => top + ((ceiling - v) * height) / (ceiling - floor);
      const frequency = el === distribution;
      const ticks = width < 520 ? 4 : 8;
      c.fillStyle = el === map ? "#182844" : "#0b121e";
      c.fillRect(left, top, width, height);
      const low = hz(0) / 1e6,
        span = (hz(bins) - hz(0)) / 1e6;
      const marks = frequency
        ? [0, 50, 100]
        : el === map
          ? [0, 1, 2, 3, 4].map((j) => low + (j * span) / 4)
          : [floor, (floor + ceiling) / 2, ceiling];
      for (const value of marks) {
        const yy = frequency
          ? bottom - (height * value) / 100
          : el === map
            ? bottom - (height * (value - low)) / span
            : db(value);
        text(c, value + (frequency ? "%" : ""), left - 6, yy, "right");
        line(c, left, yy, right, yy, grid);
      }
      for (let j = 0; j <= ticks; j++) {
        const xx = left + (width * j) / ticks;
        line(c, xx, top, xx, bottom, grid);
        {
          const val = frequency ? low + (span * j) / ticks : seconds(start + (n * j) / ticks);
          text(
            c,
            val + (j === ticks ? (frequency ? " MHz" : " s") : ""),
            xx,
            bottom + 13,
            j === 0 ? "left" : j === ticks ? "right" : "center",
          );
        }
      }
      c.save();
      c.beginPath();
      c.rect(left, top, width, height);
      c.clip();
      if (frequency) {
        byBin.forEach(({ ratio }, j) => {
          if (!ratio) return;
          c.fillStyle = mint;
          c.fillRect(x(j), bottom - height * ratio, Math.max(1, width / bins), height * ratio);
        });
        if (byBin[bin].ratio === null) {
          text(c, "No samples here", left + width / 2, top + height / 2);
          c.restore();
          return;
        }
        const yy = bottom - byBin[bin].ratio * height;
        line(c, x(bin + 0.5), top, x(bin + 0.5), bottom, amber);
        c.fillStyle = amber;
        c.beginPath();
        c.arc(x(bin + 0.5), yy, 4, 0, 2 * Math.PI);
        c.fill();
      } else {
        if (el === map) {
          c.fillStyle = mint;
          for (const [i, lo, hi] of spans) {
            // Occupied cells can share a pixel, but never extend them into the next time slot.
            c.fillRect(t(i), y(hi), t(i + 1) - t(i), Math.max(1, ((hi - lo) * height) / bins));
          }
          c.fillStyle = amber;
          for (let i = start; i < end; i++)
            frames[i]?.forEach((v, j) => {
              if (v === null)
                c.fillRect(t(i), y(j + 1), t(i + 1) - t(i), Math.max(1, height / bins));
            });
          c.setLineDash([4, 4]);
          line(c, left, y(bin + 0.5), right, y(bin + 0.5), "#fff");
          c.setLineDash([]);
        } else {
          c.setLineDash([5, 4]);
          line(c, left, db(threshold), right, db(threshold), amber);
          c.setLineDash([]);
          for (let i = start; i < end; i++) {
            if (frames[i]?.[bin] == null) continue;
            const value = frames[i][bin],
              yy = db(value);
            if (i > start && frames[i - 1]?.[bin] != null)
              line(c, t(i), db(frames[i - 1][bin]), t(i), yy, purple);
            line(c, t(i), yy, t(i + 1), yy, value >= threshold ? mint : purple, 2);
          }
        }
        // Paint each uninterrupted gap as one strip, after drawing the data.
        for (let i = start; i < end;) {
          if (frames[i] && (el === map || frames[i][bin] != null)) {
            i++;
            continue;
          }
          const begin = i;
          while (i < end && (!frames[i] || (el === trace && frames[i][bin] === null))) i++;
          c.fillStyle = el === map ? "#cb8846" : "#744828";
          c.fillRect(t(begin), top, t(i) - t(begin), height);
        }
        const cursor = t(frame + 0.5);
        line(c, cursor, top, cursor, bottom, "#ecf7ff");
        if (frames[frame]?.[bin] != null) {
          const yy = el === map ? y(bin + 0.5) : db(frames[frame][bin]);
          c.beginPath();
          c.arc(cursor, yy, 4, 0, Math.PI * 2);
          c.fillStyle = "#101824";
          c.fill();
          c.lineWidth = 2;
          c.strokeStyle = "white";
          c.stroke();
        }
      }
      c.restore();
    }
    function draw() {
      if (!dialog.open || !data) return;
      const { byBin, start, end, occupiedCells, totalCells } = data;
      const selected = byBin[bin],
        observed = data.observed - (selected.missing || 0),
        missing = end - start - observed,
        value = frames[frame]?.[bin];
      const reading =
        value == null
          ? value === null
            ? "Missing bin"
            : "Missing frame"
          : value.toFixed(source === "rtl_power-v1" ? 2 : 1) + " dB";
      $("binFrequency").textContent = mhz(bin) + " MHz";
      $("binIndex").textContent = "Bin " + bin;
      $("duty").textContent = pct(selected.ratio);
      $("hitCount").textContent = selected.hits + " / " + observed + " frames";
      $("cellRate").textContent = pct(totalCells ? occupiedCells / totalCells : null);
      $("cellCount").textContent =
        occupiedCells.toLocaleString("en-US") +
        " / " +
        totalCells.toLocaleString("en-US") +
        " samples";
      $("coverage").textContent = pct(observed / (end - start));
      $("lost").textContent = missing + " missing · " + seconds(missing).toFixed(2) + " s";
      $("atTime").textContent = utc(frame).slice(11, 23) + " UTC";
      $("sampleSummary").textContent =
        reading + (value == null ? "" : value >= data.threshold ? " · Occupied" : " · Quiet");
      $("peak").disabled = selected.peakFrame === null;
      distribution.setAttribute("aria-valuenow", bin);
      distribution.setAttribute(
        "aria-valuetext",
        mhz(bin) + " MHz, " + pct(selected.ratio) + " occupancy",
      );
      trace.setAttribute("aria-valuemin", start);
      trace.setAttribute("aria-valuemax", end - 1);
      trace.setAttribute("aria-valuenow", frame);
      trace.setAttribute("aria-valuetext", $("atTime").textContent + ", " + reading);
      for (const el of [distribution, map, trace]) drawPlot(el);
    }

    for (const el of [distribution, map, trace]) {
      el.onclick = (e) => {
        const { left, top, width, height } = geometry(el);
        const dx = (e.offsetX - left) / width,
          dy = (e.offsetY - top) / height;
        if (dx < 0 || dx >= 1 || dy < 0 || dy >= 1) return;
        if (el !== distribution) frame = data.start + Math.floor(dx * (data.end - data.start));
        if (el === distribution) bin = Math.floor(dx * bins);
        if (el === map) bin = bins - 1 - Math.floor(dy * bins);
        draw();
      };
      if (el === map) continue;
      el.onkeydown = (e) => {
        const freq = el === distribution,
          v = freq ? bin : frame;
        const min = freq ? 0 : data.start,
          max = freq ? bins - 1 : data.end - 1;
        const key = {
          Home: min,
          End: max,
          ArrowLeft: v - 1,
          ArrowDown: v - 1,
          ArrowRight: v + 1,
          ArrowUp: v + 1,
          PageUp: v + 10,
          PageDown: v - 10,
        };
        if (!Object.hasOwn(key, e.key)) return;
        e.preventDefault();
        if (freq) bin = clamp(key[e.key], min, max);
        else frame = clamp(key[e.key], min, max);
        draw();
      };
    }
    $("cutoff").replaceChildren(...Array.from($("threshold").options, (o) => o.cloneNode(true)));
    $("occupancy").onclick = () => {
      ({ frame, bin } = open());
      $("interval").value = "all";
      $("cutoff").value = $("threshold").value;
      dialog.showModal();
      dialog.scrollTop = 0;
      refresh();
    };
    $("cutoff").onchange = () => {
      $("threshold").value = $("cutoff").value;
      $("threshold").dispatchEvent(new Event("change"));
      refresh();
    };
    $("interval").onchange = refresh;
    $("peak").onclick = () => {
      frame = data.byBin[bin].peakFrame;
      draw();
      trace.focus();
    };
    $("closeAnalysis").onclick = () => dialog.close();
    $("inspect").onclick = () => {
      dialog.close();
      inspect(frame, bin);
    };
    $("saveBins").onclick = () => {
      const lines = [
        "source,start_utc,end_exclusive_utc,threshold_relative_db,frequency_hz,observed_frames,missing_frames,occupied_frames,occupancy_ratio,peak_relative_db,peak_utc",
      ];
      data.byBin.forEach((b, j) =>
        lines.push(
          [
            source,
            utc(data.start),
            utc(data.end),
            data.threshold,
            hz(j),
            data.observed - (b.missing || 0),
            data.missing + (b.missing || 0),
            b.hits,
            b.ratio,
            b.peakDb,
            b.peakFrame === null ? "" : utc(b.peakFrame),
          ].join(","),
        ),
      );
      download(lines, prefix + "bins.csv");
    };
    $("saveTrace").onclick = () => {
      const lines = [
        "source,frame_index,utc,threshold_relative_db,frequency_hz,relative_db,status,occupied_bins",
      ];
      data.byFrame.forEach((hits, j) => {
        const i = j + data.start,
          v = frames[i]?.[bin];
        lines.push(
          [
            source,
            i,
            utc(i),
            data.threshold,
            hz(bin),
            v,
            v == null ? "missing" : v >= data.threshold ? "occupied" : "quiet",
            hits,
          ].join(","),
        );
      });
      download(lines, prefix + "history.csv");
    };
    const observer = new ResizeObserver(draw);
    for (const el of [distribution, map, trace]) observer.observe(el);
    return () => observer.disconnect();
  },
};
