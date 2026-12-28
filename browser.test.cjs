// SPDX-License-Identifier: Apache-2.0
"use strict";
// Optional developer test. The application itself has no browser automation dependency.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { chromium } = require("playwright-core");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { frames } = require("./replay.js").generate();

for (const [file, width, height] of [
  ["index.html", 1280, 720],
  ["dist/SENTINEL.html", 390, 844],
]) {
  test("Offline replay controls and export " + file, async (t) => {
    const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || "msedge" });
    t.after(() => browser.close());
    const page = await browser.newPage({ viewport: { width, height }, offline: true });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text());
    });
    page.on("request", (req) => {
      if (/^https?:/.test(req.url())) errors.push(req.url());
    });
    let entry = path.join(__dirname, file);
    if (file.startsWith("dist/")) {
      const dir = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "sentinel-check-"));
      t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
      const copy = path.join(dir, "SENTINEL.html");
      fs.copyFileSync(entry, copy);
      entry = copy;
    }
    await page.goto(pathToFileURL(entry).href);
    const get = (id) => page.locator("#" + id);
    const click = (id) => get(id).click({ timeout: 3000 });
    const read = (id) => get(id).textContent();
    const seek = (n) =>
      get("seek").evaluate((el, i) => {
        el.value = i;
        el.dispatchEvent(new Event("input"));
      }, n);
    assert.equal(await read("frequency"), "905.1250");
    assert.equal(await read("power"), frames[326][250].toFixed(1) + " dB");
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      true,
    );
    await click("occupancy");
    assert.equal(await read("hitCount"), "132 / 477 frames");
    assert.equal(await read("coverage"), "99.4%");
    assert.equal(await read("duty"), "27.7%");
    assert.equal(await read("cellRate"), "5.5%");
    assert.equal(await read("binFrequency"), "905.1250 MHz");
    assert.ok(await get("analysis").evaluate((el) => el.scrollWidth <= el.clientWidth));
    const mapSize = await get("map").boundingBox();
    // Click near the middle of the known gap at 37.375 seconds.
    await get("map").click({ position: { x: 43 + ((mapSize.width - 53) * 37.375) / 120, y: 30 } });
    assert.equal(await read("sampleSummary"), "Missing frame");
    await page.keyboard.press("Escape");
    assert.equal(await page.evaluate(() => document.activeElement.id), "occupancy");
    await click("occupancy");
    await click("peak");
    assert.equal(await read("atTime"), "12:00:04.000 UTC");
    await get("distribution").press("ArrowRight");
    assert.equal(await read("binFrequency"), "905.1375 MHz");
    await get("distribution").press("ArrowLeft");
    await get("interval").selectOption("120");
    assert.equal(await read("coverage"), "97.5%");
    assert.equal(await read("hitCount"), "22 / 117 frames");
    const csvRows = async (id) => {
      const pending = page.waitForEvent("download", { timeout: 5000 });
      await click(id);
      return fs
        .readFileSync(await (await pending).path(), "utf8")
        .trim()
        .split(/\r?\n/)
        .slice(1)
        .map((line) => line.split(","));
    };
    const bins = await csvRows("saveBins");
    assert.equal(bins.length, 640);
    const window = frames.slice(120, 240);
    for (const [j, fields] of bins.entries()) {
      const values = window.filter(Boolean).map((row) => row[j]);
      const hits = values.filter((v) => v >= -65).length;
      const peak = Math.max(...values);
      const index = window.findIndex((row) => row?.[j] === peak);
      assert.deepEqual(fields, [
        "synthetic-v1",
        "2026-01-01T12:00:30.000Z",
        "2026-01-01T12:01:00.000Z",
        "-65",
        String(902000000 + 12500 * j),
        "117",
        "3",
        String(hits),
        String(hits / 117),
        String(peak),
        new Date(Date.UTC(2026, 0, 1, 12) + 250 * (120 + index)).toISOString(),
      ]);
    }
    const samples = await csvRows("saveTrace");
    assert.equal(samples.length, 120);
    for (const [i, fields] of samples.entries()) {
      const row = window[i];
      assert.deepEqual(fields, [
        "synthetic-v1",
        String(120 + i),
        new Date(Date.UTC(2026, 0, 1, 12) + 250 * (120 + i)).toISOString(),
        "-65",
        "905125000",
        row ? String(row[250]) : "",
        !row ? "missing" : row[250] >= -65 ? "occupied" : "quiet",
        row ? String(row.filter((v) => v >= -65).length) : "",
      ]);
    }
    await get("cutoff").selectOption("-30");
    assert.equal(await read("duty"), "0.0%");
    assert.equal(await read("cellRate"), "0.0%");
    assert.equal(await read("total"), "0 ≥ -30 dB");
    await get("cutoff").selectOption("-65");
    await get("trace").press("Home");
    for (const key of ["PageUp", "PageUp", "PageUp"]) await get("trace").press(key);
    assert.equal(await read("sampleSummary"), "Missing frame");
    await click("inspect");
    assert.equal(await read("stamp"), "12:00:37.500 UTC");
    assert.ok(await get("export").isDisabled());
    await seek(326);
    await click("guide");
    assert.ok(await get("help").isVisible());
    await page.keyboard.press("Escape");
    await click("events");
    const rows = page.locator(".eventRow");
    assert.equal(await rows.count(), 15);
    assert.ok(await get("catalog").evaluate((el) => el.scrollWidth <= el.clientWidth));
    await get("threshold").selectOption("-30");
    assert.equal(await rows.count(), 0);
    assert.ok(await get("eventExport").isDisabled());
    await page.keyboard.press("Escape");
    assert.equal(await page.evaluate(() => document.activeElement.id), "events");
    assert.match(await read("events"), /0 ≥ -30 dB/);
    await click("events");
    await get("threshold").selectOption("-35");
    assert.equal(await rows.count(), 6);
    await get("threshold").selectOption("-65");
    await get("order").selectOption("duration");
    assert.match(await rows.first().textContent(), /82\.25 s/);
    await get("order").selectOption("power");
    assert.equal(await rows.first().locator("span").nth(3).textContent(), "-31.0");
    const eventDownload = page.waitForEvent("download", { timeout: 5000 });
    await click("eventExport");
    const entries = fs
      .readFileSync(await (await eventDownload).path(), "utf8")
      .trim()
      .split(/\r?\n/);
    assert.equal(entries.length, 16);
    for (const line of entries.slice(1)) {
      const [source, threshold, start, end, seconds, peak, hz, db, low, high] = line.split(",");
      assert.equal(source, "synthetic-v1");
      assert.equal(threshold, "-65");
      const slot = (iso) => (Date.parse(iso) - Date.UTC(2026, 0, 1, 12)) / 250;
      assert.ok(slot(end) <= 148 || slot(start) >= 151);
      assert.ok(slot(start) <= slot(peak) && slot(peak) < slot(end));
      assert.equal(Number(seconds), (slot(end) - slot(start)) / 4);
      assert.ok(Number(low) <= Number(hz) && Number(hz) <= Number(high));
      assert.equal(frames[slot(peak)][(Number(hz) - 902000000) / 12500].toFixed(4), db);
    }
    await rows.filter({ hasText: "12:01:20.000" }).first().press("Enter");
    assert.equal(await page.evaluate(() => document.activeElement.id), "spectrum");
    assert.equal(await read("stamp"), "12:01:20.000 UTC");
    assert.equal(await read("frequency"), "905.1250");
    assert.equal(await read("power"), "-31.0 dB");
    await click("gap");
    assert.equal(await read("stamp"), "12:00:37.000 UTC");
    for (let i = 0; i < 3; i++) {
      assert.equal(await read("power"), "No data");
      assert.ok(await get("export").isDisabled());
      await click("next");
    }
    assert.equal(await read("stamp"), "12:00:37.750 UTC");
    assert.ok(await get("export").isEnabled());
    await seek(326);
    await click("hold");
    assert.equal(await get("hold").getAttribute("aria-pressed"), "true");
    await click("in");
    await click("in");
    await click("in");
    assert.equal(await read("reset"), "8×");
    await click("reset");
    await get("spectrum").focus();
    await page.keyboard.press("ArrowRight");
    assert.equal(await read("bin"), "251");
    assert.ok((await read("spoken")).includes("905.1375"));
    await get("waterfall").click({ position: { x: 96, y: 50 } });
    assert.ok(Number(await get("seek").inputValue()) < 326);
    await page.locator(".track").nth(2).click();
    await seek(320);
    assert.equal(await read("bin"), "401");
    await seek(380);
    assert.equal(await read("bin"), "436");
    const pending = page.waitForEvent("download", { timeout: 5000 });
    await click("export");
    const csv = fs
      .readFileSync(await (await pending).path(), "utf8")
      .trim()
      .split(/\r?\n/);
    assert.equal(csv.length, 641);
    for (let i = 0; i < 640; i++) {
      assert.equal(
        csv[i + 1],
        [
          "synthetic-v1",
          380,
          "2026-01-01T12:01:35.000Z",
          902000000 + 12500 * i,
          frames[380][i].toFixed(4),
        ].join(","),
      );
    }
    await seek(477);
    await get("rate").selectOption("4");
    await click("play");
    await page.waitForFunction(() => document.querySelector("#play").title === "Play", null, {
      timeout: 3000,
    });
    assert.equal(await get("seek").inputValue(), "479");
    await click("loop");
    await seek(478);
    await click("play");
    await page.waitForFunction(() => Number(document.querySelector("#seek").value) < 100, null, {
      timeout: 3000,
    });
    await click("play");
    assert.equal(await get("play").getAttribute("aria-label"), "Play");
    {
      // A generated receiver-shaped capture crosses midnight and ends in a short window.
      const rows = Array.from({ length: 32 }, () => Array(256).fill(2));
      rows[0][128] = 6;
      rows[1][128] = null;
      rows[2] = null;
      rows[30][128] = 9;
      rows[31][128] = 9;
      rows[30][129] = rows[31][129] = null;
      const wire = require("./recording.js").encode(
        {
          state: "Capture failed or incomplete",
          start: Date.UTC(2026, 0, 1, 23, 59, 30) / 1000,
          warnings: ["Tuner reported PLL unlock. Frequency accuracy unverified."],
          rows,
          age: 0.5,
        },
        32,
      );
      const importText = (text) =>
        get("file").setInputFiles({
          name: "session.json",
          mimeType: "application/json",
          buffer: Buffer.from(text),
        });
      await importText(wire);
      await page.waitForSelector(".measured", { timeout: 4000 });
      assert.match(await read("origin"), /Partial.*PLL/);
      assert.equal(await read("duration"), "00:32");
      assert.equal(await get("seek").getAttribute("max"), "31");
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await get("spectrum").evaluate((el) => {
        const left = el.clientWidth < 500 ? 36 : 46;
        const x = left + ((el.clientWidth - left - 12) * 128.75) / 256;
        el.onclick({ offsetX: x, offsetY: 45 });
      });
      assert.equal(await read("bin"), "128");
      await click("find");
      assert.equal(await get("rise").inputValue(), "6");
      const findings = await csvRows("exportFind");
      assert.equal(findings.length, 1);
      assert.deepEqual(findings[0].slice(4, 11), ["99000000", "9", "2", "7", "6", "6", "30"]);
      assert(await get("findings").evaluate((el) => el.scrollWidth <= el.clientWidth));
      await page.locator("#findList button").first().click();
      assert.equal(await get("seek").inputValue(), "30");
      await seek(1);
      assert.equal(await read("power"), "No data");
      const sample = await csvRows("export");
      assert.equal(sample.length, 256);
      assert.equal(sample[128][0], "rtl_power-v1");
      assert.equal(sample[128][4], "");
      await click("gap");
      assert.equal(await get("seek").inputValue(), "2");
      await click("occupancy");
      assert.equal(await read("hitCount"), "3 / 30 frames");
      assert.equal(await read("coverage"), "93.8%");
      const trace = await csvRows("saveTrace");
      assert.equal(trace[1][6], "missing");
      assert.equal(trace[2][7], "");
      assert.equal(trace[30][2], "2026-01-02T00:00:00.000Z");
      await get("interval").selectOption("30");
      assert.equal(await read("hitCount"), "2 / 2 frames");
      await get("distribution").press("ArrowRight");
      assert(await get("peak").isDisabled());
      assert.equal(await read("duty"), "No data");
      await get("distribution").press("ArrowLeft");
      await click("peak");
      await click("inspect");
      assert.equal(await get("seek").inputValue(), "30");
      await click("events");
      assert.equal((await csvRows("eventExport")).length, 2);
      await click("dismiss");
      for (const bad of ["{}", "x".repeat(1048577)]) {
        await importText(bad);
        await page.waitForFunction(
          () => document.getElementById("fileError").textContent.length > 0,
        );
        assert.equal(await read("power"), "9.00 dB");
      }
      const makeRecording = (start, second) => {
        const rows = Array.from({ length: second ? 15 : 12 }, (_, i) => {
          const row = Array(256).fill(second ? 17 : 2);
          // The later receiver has a uniform +15 dB gain shift.
          row[12] += 10;
          if (second) {
            if (i === 1 || i === 2) row[12] += 12;
            if (i === 4 || i === 5) row[21] += 18;
            if (i === 6) row[32] += 80;
            row[51] += 42;
          } else if (i < 4) row[51] = null;
          return row;
        });
        const body = require("./recording.js").encode(
          {
            rows,
            start,
            warnings: second ? [] : ["Tuner reported PLL unlock. Frequency accuracy unverified."],
            phase: second ? "none" : "startup",
            state: "Capture ended",
            age: 0.1,
          },
          rows.length,
        );
        return { name: start + ".json", mimeType: "application/json", buffer: Buffer.from(body) };
      };
      const earlier = makeRecording(1800000000, false);
      const later = makeRecording(1800000012, true);
      const selectFiles = (files) => get("file").setInputFiles(files);
      await selectFiles([later, earlier]);
      await get("comparison").waitFor({ state: "visible", timeout: 4000 });
      assert.match(await read("compareQuality"), /before first report/);
      assert.equal(await page.locator("#changeList button").count(), 2);
      assert(await get("comparison").evaluate((el) => el.scrollWidth <= el.clientWidth));
      const binsCSV = await csvRows("comparisonBins");
      assert.equal(binsCSV.length, 256);
      assert.equal(binsCSV[51][14], "insufficient");
      assert.equal(binsCSV[32][14], "quiet");
      assert.equal(binsCSV[12][14], "stronger");
      assert.equal(binsCSV[21][14], "new");
      assert.deepEqual(binsCSV[21].slice(15, 22), ["12", "15", "0", "0", "18", "6", "2"]);
      await get("changeKind").selectOption("new");
      const changes = await csvRows("comparisonEvents");
      assert.equal(changes.length, 1);
      assert.equal(+changes[0][17], 98000000 + 21 * 7812.5);
      assert.equal(Date.parse(changes[0][16]), 1800000016000);
      await get("changePlot").press("Home");
      assert.equal(await get("changePlot").getAttribute("aria-valuenow"), "0");
      await page.locator("#changeList button").first().click();
      assert.equal(await read("bin"), "21");
      assert.equal(await get("seek").inputValue(), "4");
      assert.equal(await read("power"), "35.00 dB");
      await click("compare");
      await get("changeFloor").selectOption("20");
      assert(await get("comparisonEvents").isDisabled());
      await click("closeCompare");
      await selectFiles([earlier, makeRecording(1800000005, true)]);
      await get("fileError").waitFor({ state: "visible", timeout: 4000 });
      assert.equal(await read("power"), "35.00 dB");
      await selectFiles(earlier);
      await page.waitForFunction(() =>
        document.getElementById("compare").textContent.includes("with"),
      );
      const choose = page.waitForEvent("filechooser");
      await click("compare");
      await (await choose).setFiles(later);
      await get("comparison").waitFor({ state: "visible", timeout: 4000 });
      await click("closeCompare");
      await click("demo");
      assert.equal(await read("frequency"), "905.1250");
      await get("spectrum").press("ArrowRight");
      assert.equal(await read("bin"), "251");
      await click("compare");
      await get("changeKind").selectOption("new");
      await page.locator("#changeList button").first().click();
      assert.equal(await get("seek").inputValue(), "384");
      assert.equal(await read("frequency"), "907.4750");
    }
    await click("toResearch");
    await get("casePlot").waitFor({ state: "visible" });
    for (const [i, active, missing] of [[0, 2, 0], [1, 6, 0], [2, 4, 1], [3, 60, 0]]) {
      await page.locator("#studies button").nth(i).click();
      const minutes = await csvRows("caseExport");
      assert.equal(minutes.length, 60);
      assert.equal(minutes.filter((r) => r[5] === "1").length, active);
      assert.equal(minutes.filter((r) => r[5] === "").length, missing);
      assert(minutes.every((r) => r[0] === "synthetic-research-v1"));
      if (i === 0) {
        assert.equal(minutes[37][6], "new");
        assert.equal(minutes[38][6], "stronger");
      }
      if (i === 1) assert.match(await read("facts"), /10 min/);
      if (i === 2) assert.match(await read("caseReadout"), /Missing observation/);
      if (i === 3) assert.equal(await read("caseRank"), "No ranked change");
    }
    await click("toReplay");
    await get("spectrum").waitFor({ state: "visible" });
    assert.deepEqual(errors, []);
  });
}
