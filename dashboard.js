// SPDX-License-Identifier: Apache-2.0
"use strict";
(() => {
  const template = document.getElementById("viewer").cloneNode(true);
  let dispose;
  function switchTo(input) {
    if (dispose) {
      dispose();
      document.getElementById("viewer").replaceWith(template.cloneNode(true));
    }
    dispose = mount(input, switchTo);
  }
  switchTo(Replay.generate());
})();

function mount(input, switchTo) {
  const $ = (id) => document.getElementById(id);
  const { frames, signals, startMs, stepMs, lowHz, binHz } = input;
  const measured = Object.hasOwn(input, "warnings");
  const source = measured ? (input.phase ? "rtl_power-v2" : "rtl_power-v1") : "synthetic-v1";
  const prefix = measured ? "sentinel-radio-" : "sentinel-synthetic-";
  const count = frames.length,
    bins = frames[0].length,
    history = 30000 / stepMs;
  let floor = -110,
    ceiling = -20;
  if (measured) {
    const values = frames.flat().filter(Number.isFinite);
    floor = Math.floor(Math.min(...values)) - 1;
    ceiling = Math.ceil(Math.max(...values)) + 1;
    const query = (sel) => document.querySelector(sel);
    $("viewer").classList.add("measured");
    $("demo").hidden = false;
    $("demo").onclick = () => switchTo(Replay.generate());
    const partial = input.state === "Capture ended" ? "Recorded session" : "Partial recording";
    $("origin").textContent = [
      partial + " · " + input.state,
      ...SentinelRecording.describe(input),
    ].join(" · ");
    query(".mode").textContent = "Radio replay";
    query("h1").textContent = "Radio replay";
    query("#analysis .unit").textContent = "Recorded";
    query(".meta").textContent = "98–100 MHz · 7.8125 kHz bins · 1 s / frame";
    query("footer span:last-child").textContent = "Recorded power · Uncalibrated";
    query(".eventHeader span:last-child").textContent = "Position / session";
    query(".scale").replaceChildren(floor + "", document.createElement("span"), ceiling + " dB");
    $("seek").max = count - 1;
    $("duration").textContent = new Date(count * stepMs).toISOString().slice(14, 19);
    $("distribution").setAttribute("aria-valuemax", bins - 1);
    const gaps = frames.filter((r, i) => !r && frames[i - 1]).length;
    $("gap").disabled = !gaps;
    $("gap").textContent = gaps + (gaps === 1 ? " gap" : " gaps");
    $("interval").replaceChildren(new Option("Full replay", "all"));
    if (count > 30)
      for (let i = 0; i < count; i += 30)
        $("interval").add(new Option(i + "–" + Math.min(count, i + 30) + " s", i));
    const levels = new Set([6, floor, ceiling]);
    for (let n = floor; n <= ceiling; n += Math.max(1, Math.ceil((ceiling - floor) / 50)))
      levels.add(n);
    $("threshold").replaceChildren(
      ...Array.from(levels)
        .sort((a, b) => a - b)
        .map((n) => new Option(n + " dB", n, n === 6, n === 6)),
    );
    const panel = query(".signals");
    panel.className = "panel session";
    const title = document.createElement("h2");
    title.textContent = "Recording details";
    panel.replaceChildren(title);
    for (const info of [
      new Date(startMs).toISOString().replace("T", " ").replace(".000Z", " UTC"),
      frames.filter(Boolean).length +
        " reports · " +
        count +
        " slots · " +
        input.seconds +
        " s requested",
      "RTL-SDR · Automatic gain · Relative dB",
      "Select a frequency, then open Occupancy to see its history. Amber marks missing samples.",
      ...SentinelRecording.describe(input),
    ]) {
      const p = document.createElement("p");
      p.textContent = info;
      panel.append(p);
    }
    const help = $("help");
    for (const el of help.querySelectorAll("p,h3")) el.remove();
    const note = document.createElement("p");
    note.textContent =
      "This file is a local replay. Use Space to play, click the waterfall to seek, or use arrow keys on a plot. Peak hold follows the playback position. Occupancy and Events share a threshold. Coverage counts valid samples of the selected frequency between the first and last reports. Missing samples are excluded. No receiver is connected.";
    help.append(note);
  }
  let selectPair = false;
  if ($("load")) {
    if (measured && !input.baseline) {
      $("compare").textContent = "Compare with…";
      $("compare").onclick = () => {
        pause();
        selectPair = true;
        $("file").click();
      };
    }
    $("load").onclick = () => {
      pause();
      selectPair = false;
      $("file").click();
    };
    $("file").onchange = async () => {
      const files = Array.from($("file").files);
      if (!files.length) return;
      $("file").value = "";
      $("fileError").textContent = "";
      $("compare").disabled = true;
      $("load").disabled = true;
      $("demo").disabled = true;
      let decoded;
      try {
        if (files.length > 2 || files.some((f) => f.size > 1048576)) throw Error();
        const sessions = await Promise.all(
          files.map(async (f) => SentinelRecording.decode(await f.text())),
        );
        if (selectPair && sessions.length === 1) sessions.push(input);
        sessions.sort((a, b) => a.startMs - b.startMs);
        decoded = sessions.at(-1);
        if (sessions.length === 2) {
          SentinelCompare.analyze(sessions[0], decoded);
          decoded.baseline = sessions[0];
        }
      } catch {
        $("fileError").textContent =
          "Check the files. Use one or two SENTINEL recordings up to 1 MiB each. Pairs need separate times and shared bins.";
        $("compare").disabled = false;
        $("load").disabled = false;
        $("demo").disabled = false;
        return;
      }
      switchTo(decoded);
    };
  }
  const colors = ["#74ebd5", "#ffbe72", "#b69aff", "#78bcff"];
  const labels = ["Steady carrier", "Wide burst", "Drifting tone", "Periodic beacon"];
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(v, hi));
  const hz = (bin) => lowHz + bin * binHz;
  const mhz = (bin) => (hz(bin) / 1e6).toFixed(measured ? 7 : 4);
  const utc = (i) => new Date(startMs + i * stepMs).toISOString();
  const icons = {
    bars: "M3 19V13M8 19V5M13 19V10M18 19V3M23 19V14",
    list: "M3 5H5M3 12H5M3 19H5M9 5H21M9 12H21M9 19H21",
    play: "M6 4L19 12L6 20Z",
    pause: "M6 5H9V19H6ZM15 5H18V19H15Z",
    back: "M5 5V19M19 5L8 12L19 19Z",
    next: "M19 5V19M5 5L16 12L5 19Z",
    loop: "M4 11V8Q4 5 7 5H20L16 1M20 13V16Q20 19 17 19H4L8 23M20 5L16 9M4 19L8 15",
    help: "M22 12A10 10 0 1 1 2 12A10 10 0 0 1 22 12M9 9A3 3 0 1 1 13 12Q12 12.5 12 14M12 17V17.2",
    close: "M6 6L18 18M18 6L6 18",
    download: "M12 3V15M7 10L12 15L17 10M4 15V20H20V15",
    pointer: "M4 3L10 20L13 13L20 10Z",
    plus: "M5 12H19M12 5V19",
    minus: "M5 12H19",
  };
  function icon(el, key) {
    el.innerHTML =
      '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="' +
      icons[key] +
      '"/></svg>';
  }
  document.querySelectorAll("[data-icon]").forEach((el) => icon(el, el.dataset.icon));
  const state = {
    frame: measured ? 0 : 326,
    track: measured ? -1 : 1,
    bin: measured ? 128 : 250,
    zoom: 1,
    hold: false,
    loop: false,
    playing: false,
  };
  const tracks = signals.map((s, i) => {
    const el = document.createElement("button");
    el.className = "track";
    el.title = i === 2 ? "Recent center frequency" : "Recent relative power at center";
    el.style.setProperty("--accent", colors[i]);
    el.innerHTML =
      "<i></i><div><b>" +
      labels[i] +
      "</b><small></small></div><canvas aria-hidden='true'></canvas>";
    el.onclick = () => {
      state.track = i;
      render();
      announce();
    };
    $("tracks").append(el);
    return el;
  });

  // Cache cumulative maxima so reverse seeks cannot preserve future measurements.
  const maxima = [];
  let maxRow = new Float64Array(bins).fill(-Infinity);
  const samples = document.createElement("canvas");
  samples.width = bins;
  samples.height = count;
  const pixels = samples.getContext("2d");
  const bitmap = pixels.createImageData(bins, count);
  const palette = [
    [16, 21, 48],
    [37, 54, 133],
    [80, 99, 210],
    [35, 157, 226],
    [57, 237, 207],
    [255, 234, 133],
    [255, 244, 203],
  ];
  frames.forEach((row, i) => {
    if (row) {
      maxRow = maxRow.map((v, j) => (row[j] === null ? v : Math.max(v, row[j])));
      row.forEach((value, j) => {
        if (value === null) {
          bitmap.data.set([255, 196, 107, 255], ((count - 1 - i) * bins + j) * 4);
          return;
        }
        const stop =
          clamp(measured ? (value - floor) / (ceiling - floor) : (value + 105) / 80, 0, 1) * 6;
        const a = Math.min(5, Math.floor(stop));
        const offset = ((count - 1 - i) * bins + j) * 4;
        for (let k = 0; k < 3; k++)
          bitmap.data[offset + k] =
            palette[a][k] + (palette[a + 1][k] - palette[a][k]) * (stop - a);
        bitmap.data[offset + 3] = 255;
      });
    }
    maxima.push(maxRow);
  });
  pixels.putImageData(bitmap, 0, 0);

  function surface(el) {
    const w = el.clientWidth,
      h = el.clientHeight,
      scale = Math.min(devicePixelRatio, 2);
    if (el.width !== Math.round(w * scale) || el.height !== Math.round(h * scale)) {
      el.width = Math.round(w * scale);
      el.height = Math.round(h * scale);
    }
    const c = el.getContext("2d");
    c.setTransform(scale, 0, 0, scale, 0, 0);
    c.clearRect(0, 0, w, h);
    c.font = "12px Consolas,monospace";
    c.textBaseline = "middle";
    return { c, w, h };
  }
  function line(c, x, y, x2, y2, color, width = 1) {
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x2, y2);
    c.strokeStyle = color;
    c.lineWidth = width;
    c.stroke();
  }
  function text(c, value, x, y, align = "center", color = "#9baec4") {
    c.fillStyle = color;
    c.textAlign = align;
    c.fillText(value, x, y);
  }
  function windowFor(el) {
    const left = el.clientWidth < 500 ? 36 : 46,
      top = 10;
    const width = el.clientWidth - left - 12,
      height = el.clientHeight - top - 33;
    const span = bins / state.zoom;
    const start = clamp(Math.round(state.bin - span / 2), 0, bins - span);
    const x = (b) => left + (width * (b - start)) / span;
    return { left, top, width, height, span, start, x };
  }
  function plot(el, water) {
    const { c, w, h } = surface(el);
    const { left, top, width, height, span, start, x } = windowFor(el);
    const row = frames[state.frame],
      right = left + width,
      bottom = top + height;
    const y = (value) => top + (height * (ceiling - value)) / (ceiling - floor);
    const tickCount = w < 310 && state.zoom > 1 ? 1 : w < 500 ? 2 : w < 900 ? 4 : 8;
    c.fillStyle = "#0b121e";
    c.fillRect(left, top, width, height);
    if (water) {
      const rows = Math.min(state.frame + 1, history);
      c.imageSmoothingEnabled = false;
      c.drawImage(
        samples,
        start,
        count - 1 - state.frame,
        span,
        rows,
        left,
        top,
        width,
        (height * rows) / history,
      );
      for (let r = 0; r < rows; r++) {
        if (frames[state.frame - r]) continue;
        const yy = top + (r * height) / history;
        c.fillStyle = "#473429";
        c.fillRect(left, yy, width, height / history);
        c.save();
        c.beginPath();
        c.rect(left, yy, width, height / history);
        c.clip();
        for (let j = left; j < right - 4; j += 8)
          line(c, j, yy + height / history, j + 4, yy, "#ffbd6a");
        c.restore();
      }
      for (let t = 0; t <= 30; t += 10) {
        const yy = top + (t * height) / 30;
        text(c, t ? "−" + t + "s" : "0s", left - 7, yy, "right");
        line(c, left, yy, right, yy, "#ffffff23");
      }
    } else {
      for (let k = 0; k <= 6; k++) {
        const db = Math.round((ceiling - (k * (ceiling - floor)) / 6) * 10) / 10;
        text(c, String(db), left - 7, y(db), "right");
        line(c, left, y(db), right, y(db), "#233045");
      }
    }
    for (let j = 0; j <= tickCount; j++) {
      const b = start + (j * span) / tickCount,
        xx = x(b);
      line(c, xx, top, xx, bottom, water ? "#ffffff28" : "#233045");
      const val = (hz(b) / 1e6).toFixed(
        measured ? (state.zoom === 1 ? 2 : 4) : state.zoom === 1 ? 0 : 4,
      );
      text(
        c,
        val + (j === tickCount ? " MHz" : ""),
        xx,
        bottom + 17,
        j === 0 ? "left" : j === tickCount ? "right" : "center",
      );
    }
    c.save();
    c.beginPath();
    c.rect(left, top, width, height);
    c.clip();
    const cursor = x(state.bin + (measured ? 0.5 : 0));
    if (!water) {
      function trace(data, stroke, fill) {
        if (measured) {
          c.fillStyle = stroke;
          for (let j = start; j < start + span; j++) {
            if (!Number.isFinite(data[j])) continue;
            const yy = y(data[j]);
            if (fill) {
              c.fillStyle = "#61eed233";
              c.fillRect(x(j), yy, width / span, bottom - yy);
              c.fillStyle = stroke;
            }
            c.fillRect(x(j), yy, width / span, 2);
            if (j > start && Number.isFinite(data[j - 1]))
              line(c, x(j), y(data[j - 1]), x(j), yy, stroke);
          }
          return;
        }
        c.beginPath();
        for (let j = start; j < start + span; j++) c.lineTo(x(j), y(data[j]));
        c.lineTo(right, y(data[start + span - 1]));
        c.strokeStyle = stroke;
        c.lineWidth = 1.45;
        c.stroke();
        if (fill) {
          const fade = c.createLinearGradient(0, top, 0, bottom);
          fade.addColorStop(0, "#5bffda72");
          fade.addColorStop(1, "#48e5c608");
          c.lineTo(right, bottom);
          c.lineTo(left, bottom);
          c.fillStyle = fade;
          c.fill();
        }
      }
      if (state.hold) trace(maxima[state.frame], "#ffc46b", false);
      if (row) trace(row, "#61eed2", true);
      signals.forEach((s, i) => {
        const b = s.binAt(state.frame),
          xx = x(b);
        if (!row || !s.activeAt(state.frame) || b < start || b >= start + span) return;
        c.fillStyle = colors[i];
        c.beginPath();
        c.arc(xx, y(row[b]), 3.4, 0, Math.PI * 2);
        c.fill();
      });
    }
    if (!water && !row)
      text(
        c,
        "Missing frame · No samples",
        left + width / 2,
        top + height / 2,
        "center",
        "#ffc46b",
      );
    if (row || water) {
      c.setLineDash([4, 4]);
      line(c, cursor, top, cursor, bottom, "#efffffcd");
      if (!water && row[state.bin] !== null) {
        c.setLineDash([]);
        c.beginPath();
        c.arc(cursor, y(row[state.bin]), 5, 0, 2 * Math.PI);
        c.strokeStyle = "white";
        c.lineWidth = 1.7;
        c.stroke();
        const label = mhz(state.bin) + " MHz",
          box = c.measureText(label).width + 18;
        const xx = cursor + box + 10 > right ? cursor - box - 9 : cursor + 9;
        c.fillStyle = "#203e47";
        c.fillRect(xx, top + 4, box, 22);
        text(c, label, xx + box / 2, top + 15, "center", "#9cfce9");
      }
    }
    c.restore();
  }
  function spark(el, s, i) {
    const { c, w, h } = surface(el);
    const lineColor = colors[i];
    c.beginPath();
    let last = false;
    for (let j = 0; j < 100; j++) {
      const f = state.frame - 99 + j,
        row = frames[f];
      if (!row) {
        last = false;
        continue;
      }
      const v = row[s.binAt(f)];
      const ratio = i === 2 ? (s.binAt(f) - 360) / 80 : i === 0 ? (v + 42) / 2.7 : (v + 105) / 85;
      const xx = (j * w) / 100,
        yy = h - 3 - ratio * (h - 5);
      if (last) c.lineTo(xx, yy);
      else c.moveTo(xx, yy);
      last = true;
    }
    c.strokeStyle = lineColor;
    c.lineWidth = 1.5;
    c.stroke();
  }
  function overview() {
    const { c, w, h } = surface($("overview"));
    const size = w / count;
    frames.forEach((row, i) => {
      const v =
        measured && row
          ? (Math.max(...row.filter(Number.isFinite)) - floor) / (ceiling - floor)
          : row
            ? signals.reduce((total, s) => total + (row[s.binAt(i)] + 105) / 320, 0)
            : 1;
      const height = clamp(v * h, 2, h);
      c.fillStyle = !row ? "#ffc46b" : i <= state.frame ? "#54c9b7" : "#40536b";
      c.fillRect(i * size, (h - height) / 2, Math.max(1, size * 0.72), height);
    });
  }

  function render() {
    if ($("viewer").hidden) return;
    const i = state.frame,
      row = frames[i],
      s = signals[state.track];
    if (s) state.bin = s.binAt(i);
    $("tracking").textContent = s ? "Following " + s.name.toLowerCase() : "Pinned bin";
    $("frequency").textContent = mhz(state.bin);
    $("power").textContent =
      row?.[state.bin] != null ? row[state.bin].toFixed(measured ? 2 : 1) + " dB" : "No data";
    $("notice").textContent = !row
      ? "Missing frame · Power unavailable"
      : row[state.bin] === null
        ? "Missing bin · Power unavailable"
        : s && !s.activeAt(i)
          ? "Quiet interval · Showing noise floor"
          : "";
    $("bin").textContent = state.bin;
    $("seek").value = i;
    $("stamp").textContent = utc(i).slice(11, 23) + " UTC";
    $("elapsed").textContent = new Date(i * stepMs).toISOString().slice(14, 19);
    $("seek").setAttribute("aria-valuetext", $("stamp").textContent);
    $("frame").textContent =
      "Frame " + (i + 1) + " / " + count + "   ·   " + utc(i).slice(0, 10) + " UTC";
    $("export").disabled = !row;
    $("reset").textContent = state.zoom + "×";
    $("out").disabled = state.zoom === 1;
    $("in").disabled = state.zoom === 8;
    tracks.forEach((el, j) => {
      el.setAttribute("aria-pressed", j === state.track);
      el.querySelector("small").textContent = mhz(signals[j].binAt(i)) + " MHz";
      spark(el.querySelector("canvas"), signals[j], j);
    });
    plot($("spectrum"), false);
    plot($("waterfall"), true);
    overview();
  }
  let timer;
  function pause() {
    clearInterval(timer);
    state.playing = false;
    icon($("play"), "play");
    $("play").title = "Play";
    $("play").setAttribute("aria-label", "Play");
  }
  function play() {
    if (state.playing) {
      pause();
      return;
    }
    if (state.frame === count - 1) state.frame = 0;
    state.playing = true;
    icon($("play"), "pause");
    $("play").title = "Pause";
    $("play").setAttribute("aria-label", "Pause");
    render();
    schedule();
  }
  function schedule() {
    clearInterval(timer);
    timer = setInterval(
      () => {
        if (state.frame === count - 1) {
          if (!state.loop) {
            pause();
            return;
          }
          state.frame = 0;
        } else state.frame++;
        render();
      },
      stepMs / Number($("rate").value),
    );
  }
  function announce() {
    $("spoken").textContent =
      mhz(state.bin) + " MHz, " + $("power").textContent + ", " + $("stamp").textContent;
  }
  function seek(i) {
    pause();
    state.frame = clamp(i, 0, count - 1);
    render();
    announce();
  }
  $("play").onclick = play;
  $("back").onclick = () => seek(state.frame - 1);
  $("next").onclick = () => seek(state.frame + 1);
  $("gap").onclick = () => {
    const next = frames.findIndex((row, i) => i > state.frame && !row && frames[i - 1]);
    seek(next < 0 ? frames.indexOf(null) : next);
  };
  $("seek").oninput = (e) => seek(Number(e.target.value));
  $("rate").onchange = () => {
    if (state.playing) schedule();
  };
  for (const key of ["hold", "loop"])
    $(key).onclick = () => {
      state[key] = !state[key];
      $(key).setAttribute("aria-pressed", state[key]);
      render();
    };
  $("in").onclick = () => {
    state.zoom *= 2;
    render();
  };
  $("out").onclick = () => {
    state.zoom /= 2;
    render();
  };
  $("reset").onclick = () => {
    state.zoom = 1;
    render();
  };
  $("guide").onclick = () => {
    pause();
    $("help").showModal();
  };
  $("close").onclick = () => $("help").close();
  document.onvisibilitychange = () => {
    if (document.hidden) pause();
  };
  for (const el of [$("spectrum"), $("waterfall")]) {
    el.onclick = (e) => {
      const { left, top, width, height, start, span } = windowFor(el);
      const dx = e.offsetX - left,
        dy = e.offsetY - top;
      if (dx < 0 || dx >= width || dy < 0 || dy >= height) return;
      const time =
        el.id === "waterfall" ? state.frame - Math.floor((dy / height) * history) : state.frame;
      if (time < 0) return;
      state.track = -1;
      state.bin =
        start +
        Math.min(
          span - 1,
          Math.floor((dx / width) * span + (!measured && el.id === "spectrum" ? 0.5 : 0)),
        );
      seek(time);
    };
  }
  document.onkeydown = (e) => {
    if (
      $("viewer").hidden ||
      e.altKey ||
      e.ctrlKey ||
      e.metaKey ||
      $("help").open ||
      $("catalog").open ||
      $("analysis").open ||
      $("findings").open ||
      $("comparison").open ||
      e.target.matches("input,select")
    )
      return;
    if (e.target.matches("button") && e.code === "Space") return;
    if (e.code === "Space") {
      e.preventDefault();
      if (!e.repeat) play();
      return;
    }
    if (!e.key.startsWith("Arrow")) return;
    const horizontal = ["ArrowLeft", "ArrowRight"].includes(e.key);
    const chart = e.target.matches("canvas");
    if (!chart && !horizontal) return;
    e.preventDefault();
    const step = ["ArrowLeft", "ArrowDown"].includes(e.key) ? -1 : 1;
    if (chart && horizontal) {
      state.track = -1;
      pause();
      state.bin = clamp(state.bin + step, 0, bins - 1);
      render();
      announce();
    } else seek(state.frame + step);
  };
  $("export").onclick = () => {
    const i = state.frame,
      row = frames[i];
    if (!row) return;
    const lines = ["source,frame_index,utc,frequency_hz,relative_db"];
    row.forEach((v, j) =>
      lines.push([source, i, utc(i), hz(j), measured ? v : v.toFixed(4)].join(",")),
    );
    download(lines, prefix + i + ".csv");
  };
  function download(lines, name) {
    const url = URL.createObjectURL(new Blob([lines.join("\r\n") + "\r\n"], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
  let candidates = [];
  function showCandidates() {
    $("findQuality").textContent = measured
      ? [input.state, "Absolute frequency unverified", ...SentinelRecording.describe(input)].join(
          " · ",
        )
      : "Synthetic replay · Simulated signals";
    const report = SentinelAnomalies.analyze(frames, Number($("rise").value));
    candidates = report.events;
    $("exportFind").disabled = !candidates.length;
    $("findSummary").textContent = !report.eligibleBins
      ? "Need at least eight observed samples in a frequency bin."
      : candidates.length +
        " candidates · " +
        report.eligibleBins +
        " eligible bins · " +
        (candidates.length > 100
          ? "Top 100 shown. CSV includes all."
          : "Ranked by rise over median.");
    const list = $("findList");
    list.replaceChildren();
    for (const item of candidates.slice(0, 100)) {
      const button = document.createElement("button");
      const reading = document.createElement("strong");
      reading.textContent = "+" + item.riseDb.toFixed(2) + " dB";
      const summary = document.createElement("span");
      summary.textContent =
        mhz(item.peakBin) +
        " MHz · " +
        utc(item.peakFrame).slice(11, 23) +
        " UTC · " +
        seconds(item) +
        " s";
      const details = document.createElement("small");
      details.textContent =
        "Median " +
        item.baselineDb.toFixed(2) +
        " → peak " +
        item.peakDb.toFixed(2) +
        " dB · Required rise " +
        item.requiredDb.toFixed(2) +
        " dB · " +
        item.observations +
        " samples";
      const plot = document.createElement("canvas");
      plot.width = count;
      plot.height = 42;
      plot.setAttribute("aria-hidden", "true");
      const c = plot.getContext("2d");
      const values = frames.map((row) => row?.[item.peakBin]);
      const high = Math.max(...values.filter(Number.isFinite));
      values.forEach((value, i) => {
        if (value == null) {
          c.fillStyle = "#ffc46b";
          c.fillRect(i, 0, 1, 42);
          return;
        }
        const h = Math.max(2, (40 * (value - item.baselineDb)) / (high - item.baselineDb));
        c.fillStyle =
          i === item.peakFrame ? "#fff" : i >= item.start && i < item.end ? "#69efd2" : "#496985";
        c.fillRect(i, 42 - h, 1, h);
      });
      button.append(reading, summary, details, plot);
      button.onclick = () => {
        $("findings").close();
        state.track = -1;
        state.bin = item.peakBin;
        seek(item.peakFrame);
        $("spectrum").focus();
      };
      list.append(button);
    }
    list.scrollTop = 0;
  }
  $("find").onclick = () => {
    pause();
    showCandidates();
    $("findings").showModal();
  };
  $("rise").onchange = showCandidates;
  $("dismissFind").onclick = () => $("findings").close();
  $("exportFind").onclick = () => {
    const lines = [
      "source,start_utc,end_exclusive_utc,peak_utc,peak_hz,peak_relative_db,median_relative_db,rise_db,required_db,minimum_db,observations,low_hz,high_hz,capture_state,pll_phase,diagnostic_warning",
    ];
    for (const e of candidates)
      lines.push(
        [
          source,
          utc(e.start),
          utc(e.end),
          utc(e.peakFrame),
          hz(e.peakBin),
          e.peakDb,
          e.baselineDb,
          e.riseDb,
          e.requiredDb,
          $("rise").value,
          e.observations,
          hz(e.lowBin),
          hz(e.highBin),
          input.state ?? "synthetic",
          input.phase ?? (measured ? "unknown" : "n/a"),
          !!input.warnings?.length,
        ].join(","),
      );
    download(lines, prefix + "anomalies.csv");
  };
  let events = [];
  const seconds = (e) => (((e.end - e.start) * stepMs) / 1000).toFixed(2);
  function refreshEvents() {
    const threshold = Number($("threshold").value);
    events = SentinelEvents.detect(frames, threshold);
    if ($("order").value === "power") events.sort((a, b) => b.peakDb - a.peakDb);
    if ($("order").value === "duration") events.sort((a, b) => b.end - b.start - (a.end - a.start));
    $("total").textContent =
      measured || threshold === -65 ? events.length : events.length + " ≥ " + threshold + " dB";
    $("resultCount").textContent = events.length
      ? events.length +
        " events at or above " +
        threshold +
        " relative dB · " +
        (measured ? "Recording" : "Synthetic data")
      : "No events at this threshold. Try a lower value.";
    $("eventExport").disabled = !events.length;
    const results = $("results");
    results.replaceChildren();
    for (const event of events) {
      const row = document.createElement("button");
      row.className = "eventGrid eventRow";
      const start = utc(event.start).slice(11, 23);
      const frequency = mhz(event.peakBin);
      const level = event.peakDb.toFixed(measured ? 2 : 1);
      row.setAttribute(
        "aria-label",
        "Start " +
          start +
          " UTC, duration " +
          seconds(event) +
          " seconds. Jump to peak " +
          frequency +
          " MHz, " +
          level +
          " relative dB at " +
          utc(event.peakFrame).slice(11, 23) +
          " UTC",
      );
      for (const field of [start, seconds(event) + " s", frequency, level]) {
        const cell = document.createElement("span");
        cell.textContent = field;
        row.append(cell);
      }
      const strip = document.createElement("span");
      const bar = document.createElement("i");
      bar.style.left = (100 * event.start) / count + "%";
      bar.style.width = (100 * (event.end - event.start)) / count + "%";
      strip.append(bar);
      row.append(strip);
      row.onclick = () => {
        $("catalog").close();
        state.track = -1;
        state.bin = event.peakBin;
        seek(event.peakFrame);
        $("spectrum").focus();
      };
      results.append(row);
    }
    results.scrollTop = 0;
  }
  $("events").onclick = () => {
    pause();
    $("catalog").showModal();
  };
  $("dismiss").onclick = () => $("catalog").close();
  $("threshold").onchange = $("order").onchange = refreshEvents;
  $("eventExport").onclick = () => {
    const lines = [
      "source,threshold_relative_db,start_utc,end_exclusive_utc,duration_s,peak_utc,peak_hz,peak_relative_db,lowest_bin_hz,highest_bin_hz",
    ];
    for (const e of events)
      lines.push(
        [
          source,
          $("threshold").value,
          utc(e.start),
          utc(e.end),
          seconds(e),
          utc(e.peakFrame),
          hz(e.peakBin),
          measured ? e.peakDb : e.peakDb.toFixed(4),
          hz(e.lowBin),
          hz(e.highBin),
        ].join(","),
      );
    download(lines, prefix + "events.csv");
  };
  refreshEvents();
  const detach = SentinelHistory.attach({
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
    open() {
      pause();
      return { frame: state.frame, bin: state.bin };
    },
    inspect(frame, bin) {
      state.track = -1;
      state.bin = bin;
      seek(frame);
      $("spectrum").focus();
    },
  });
  const detachCompare = SentinelComparison.attach({
    input,
    measured,
    surface,
    text,
    line,
    hz,
    mhz,
    pause,
    download,
    inspect(frame, bin) {
      state.track = -1;
      state.bin = bin;
      seek(frame);
      $("spectrum").focus();
    },
  });
  const observer = new ResizeObserver(render);
  for (const el of [$("spectrum"), $("waterfall"), $("overview")]) observer.observe(el);
  render();
  return () => {
    pause();
    detach();
    detachCompare();
    observer.disconnect();
  };
}
