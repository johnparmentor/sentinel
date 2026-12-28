// SPDX-License-Identifier: Apache-2.0
"use strict";
// Build the portable copy from the same local assets as the browser entry point.
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const read = (name) => fs.readFileSync(path.join(__dirname, name), "utf8").replace(/\r\n/g, "\n");
const hash = (text) => "'sha256-" + createHash("sha256").update(text).digest("base64") + "'";
const css = read("style.css");
const js = ["recording.js", "replay.js", "events.js", "anomalies.js", "compare.js", "comparison.js", "occupancy.js", "history.js", "dashboard.js", "research-data.js", "research.js"]
  .map(read)
  .join("\n");
const logo = "data:image/svg+xml;base64," + Buffer.from(read("mark.svg")).toString("base64");
const license = read("LICENSE").replaceAll("&", "&amp;").replaceAll("<", "&lt;");
const html = read("index.html")
  .replace(
    "</body>",
    () => "<pre hidden>Copyright 2026 John Armentor\n" + license + "</pre></body>",
  )
  .replaceAll("mark.svg", logo)
  .replace("style-src 'self'", "style-src " + hash(css))
  .replace("script-src 'self'", "script-src " + hash(js))
  .replace('<link rel="stylesheet" href="style.css">', () => "<style>" + css + "</style>")
  .replace(
    /  <script defer src="(recording|replay|events|anomalies|compare|comparison|occupancy|history|dashboard|research-data|research)\.js"><\/script>\n/g,
    "",
  )
  .replace("</body>", () => "<script>" + js + "</script></body>");
const dir = path.join(__dirname, "dist");
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, "SENTINEL.html"), html);
