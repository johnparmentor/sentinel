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
    await page.goto(pathToFileURL(path.join(__dirname, file)).href);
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
    await click("guide");
    assert.ok(await get("help").isVisible());
    await page.keyboard.press("Escape");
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
    assert.deepEqual(errors, []);
  });
}
