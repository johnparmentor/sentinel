// SPDX-License-Identifier: Apache-2.0
"use strict";
const $ = id => document.getElementById(id);
const hz = b => 98000000 + b * 7812.5;
const utc = i => new Date((data.start + i) * 1000).toISOString();
let data = {rows: [], warnings: []}, bin = 128, frame = 0, follow = true;
const left = 42;
function draw(el, history, low, high, level) {
  const w = el.clientWidth, h = el.clientHeight, scale = devicePixelRatio;
  el.width = w * scale;
  el.height = h * scale;
  const c = el.getContext("2d");
  c.scale(scale, scale);
  const width = w - left - 20, height = h - 24;
  const dx = width / 256, x = b => left + b * dx;
  const y = v => (high - v) * height / (high - low);
  c.fillStyle = "#090e16";
  c.fillRect(left, 0, width, height);
  c.font = "12px Consolas, monospace";
  c.textAlign = "center";
  const n = data.rows.length, dy = height / Math.max(10, n);
  function line(a,b,d,e,color) {
    c.strokeStyle = color;
    c.beginPath(); c.moveTo(a,b); c.lineTo(d,e); c.stroke();
  }
  for (let j=0; j<=4; j++) {
    const yy = height*j/4;
    c.fillStyle = "#afc3db";
    c.fillText(history ? "-" + Math.round(yy/dy) + "s" :
      (high - j*(high-low)/4).toFixed(1), 18, Math.min(height, yy+10));
    line(left, yy, x(256), yy, "#253141");
    if (w > 440 || j%2 === 0) c.fillText(hz(j*64)/1e6, x(j*64), h-5);
  }
  if (history) {
    data.rows.forEach((row,i) => {
      const yy = (n-1-i)*dy;
      for (let b=0;b<256;b++) {
        const v = row?.[b];
        const t = (v-low)/(high-low);
        c.fillStyle = v == null ? "#ffc46b" : "hsl("+(230-80*t)+" 80% "+(10+63*t)+"%)";
        c.fillRect(x(b),yy,dx+0.5,dy+0.5);
      }
    });
    const yy = (n-1-frame+0.5)*dy;
    line(left,yy,x(256),yy,"#ffffff99");
  } else {
    const row = data.rows[frame];
    if (!row) {
      c.fillStyle = "#ffc46b"; c.fillText("Missing observation", x(128), height/2);
    } else {
      row.forEach((v,b) => {
        if (v == null) {
          c.fillStyle = "#ffc46b"; c.fillRect(x(b),0,dx,height);
        } else {
          c.fillStyle = "#69efd244"; c.fillRect(x(b),y(v),dx,height-y(v));
          c.fillStyle = "#69efd2"; c.fillRect(x(b),y(v),dx,2);
        }
      });
    }
    if (level >= low && level <= high) line(left,y(level),x(256),y(level),"#ffc46b");
  }
  line(x(bin+0.5),0,x(bin+0.5),height,"white");
}

function render() {
  const rows = data.rows, n = rows.length;
  $("warning").textContent = [data.detail, data.recovery, ...SentinelRecording.describe(data)].filter(Boolean).join(" ");
  if (!n) return;
  if (follow) frame = n-1;
  $("time").max = n-1;
  $("time").value = frame;
  $("follow").setAttribute("aria-pressed", follow);
  $("count").textContent = (frame+1)+" / "+n;
  $("export").disabled = false;
  $("save").disabled = false;
  const level = $("threshold").valueAsNumber;
  const series = rows.map(r=>r?.[bin]).filter(Number.isFinite);
  const value = rows[frame]?.[bin];
  $("stamp").textContent = utc(frame).replace("T"," ").replace(".000Z"," UTC");
  $("freq").textContent = hz(bin)/1e6 + " MHz";
  $("power").textContent = value == null ? "Missing" : value.toFixed(2)+" dB";
  $("coverage").textContent = series.length+" / "+n;
  $("occ").textContent = series.length && $("threshold").validity.valid && Number.isFinite(level) ?
    (100*series.filter(x=>x>=level).length/series.length).toFixed(1)+"%" : "—";
  let low = Infinity, high = -Infinity;
  for (const row of rows) if (row) for (const v of row) if (v != null) {
    low = Math.min(low, Math.floor(v)-1); high = Math.max(high, Math.ceil(v)+1);
  }
  $("legend").textContent = "Dark "+low+" → bright "+high+" dB";
  draw($("plot"),false,low,high,level);
  draw($("map"),true,low,high,level);
}
function seek(i) {
  follow = false;
  frame = Math.max(0,Math.min(data.rows.length-1,i));
}
for (const el of [$("plot"),$("map")]) {
  el.onclick = e => {
    if (!data.rows.length) return;
    bin = Math.max(0,Math.min(255,Math.floor((e.offsetX-left)*256/(el.clientWidth-left-20))));
    if (el === $("map")) seek(data.rows.length-1-Math.floor(e.offsetY*Math.max(10,data.rows.length)/(el.clientHeight-24)));
    render();
  };
  el.onkeydown = e => {
    if (!data.rows.length || !["ArrowLeft","ArrowRight","ArrowUp","ArrowDown"].includes(e.key)) return;
    e.preventDefault();
    if (e.key==="ArrowLeft" || e.key==="ArrowRight") bin = Math.max(0,Math.min(255,bin+(e.key==="ArrowLeft"?-1:1)));
    else seek(frame+(e.key==="ArrowUp"?1:-1));
    render();
  };
}
$("follow").onclick = () => {follow = !follow; render();};
$("time").oninput = e => {seek(+e.target.value); render();};
$("threshold").oninput = render;
window.onresize = () => { render(); if(data.history?.hours) drawHours(data.history.hours); };
$("export").onclick = () => {
  const lines = ["source,utc,frequency_hz,relative_db,diagnostic_warning"];
  data.rows.forEach((row,i) => {
    for (let b=0;b<256;b++) lines.push(["rtl_power",utc(i),hz(b),row?.[b]??"",data.warnings.length>0].join(","));
  });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([lines.join("\r\n")+"\r\n"],{type:"text/csv"}));
  a.download = "sentinel-radio-"+data.start+".csv";
  a.click(); setTimeout(()=>URL.revokeObjectURL(a.href),1000);
};
$("save").onclick = () => {
  try {
    const { seconds, detail, recovery, history, ...snapshot } = data;
    const json = SentinelRecording.encode(snapshot, seconds);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([json], {type:"application/json"}));
    a.download = "sentinel-" + data.start + ".json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    $("saveStatus").textContent = "Recording exported · " + data.rows.length + " slots · " + data.state;
  } catch {
    $("saveStatus").textContent = "Cannot save this recording. Check the receiver status.";
  }
};
async function poll() {
  try {
    const res = await fetch("frames",{signal:AbortSignal.timeout(3000)});
    if (!res.ok) throw Error();
    const latest = await res.json();
    if (latest.history) {
      if (!follow && data.start && latest.start) frame = Math.min(latest.rows.length-1,Math.max(0,frame + data.start - latest.start));
      showHistory(latest.history);
    }
    data = latest;
    $("status").textContent = data.state;
    render();
    if (data.state.startsWith("Capture") && !data.recovery.endsWith("…")) return;
  } catch {
    $("status").textContent = "Disconnected";
  }
  setTimeout(poll,1000);
}
let lastEnd;
const isoMinute = t => new Date(t * 1000).toISOString().slice(0,16);

function drawHours(hours) {
  const el = $("hours"), w = el.clientWidth, h = el.clientHeight;
  el.width = w * devicePixelRatio;
  el.height = h * devicePixelRatio;
  const c = el.getContext("2d");
  c.scale(devicePixelRatio, devicePixelRatio);
  if (!hours.length) return;
  const end = hours.at(-1)[0];
  const slots = Math.max(6, 1 + (end - hours[0][0])/3600);
  const dx = w/slots;
  const peak = Math.max(1, ...hours.map(row => row[3]));
  c.fillStyle = "#090e16";
  c.fillRect(0,0,w,h-22);
  for (const [stamp,reports,,hits] of hours) {
    const x = (slots-1-(end-stamp)/3600)*dx;
    c.fillStyle = "#69efd2";
    c.fillRect(x,h-22,dx*.86,-Math.max(1,reports/3600*62));
    c.fillStyle = "#ffc46b";
    if (hits) c.fillRect(x,36,dx*.86,-Math.max(2,32*hits/peak));
  }
  c.fillStyle = "#afc3db";
  c.font = "12px monospace";
  for (const i of [0,1]) {
    c.textAlign = i ? "right" : "left";
    c.fillText(isoMinute(end-(1-i)*(slots-1)*3600).slice(5).replace("T"," ")+" UTC",i*w,h-4);
  }
}

function csv(name,header,rows) {
  const a = document.createElement("a");
  const text = [header,...rows.map(row => row.join(","))].join("\r\n")+"\r\n";
  a.href = URL.createObjectURL(new Blob([text],{type:"text/csv"}));
  a.download = "sentinel-"+name+".csv";
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}

async function saveMinute(stamp) {
  $("retrieval").textContent = "Fetching minute…";
  $("getMinute").disabled = true;
  try {
    const res = await fetch("minute/"+stamp,{signal:AbortSignal.timeout(15000)});
    if (!res.ok) throw Error();
    const json = SentinelRecording.encode(await res.json(),60);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([json],{type:"application/json"}));
    a.download = "sentinel-minute-"+stamp+".json";
    a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),1000);
    $("retrieval").textContent = "Saved "+isoMinute(stamp)+" UTC";
  } catch {
    $("retrieval").textContent = "Minute unavailable. Check coverage and connection.";
  } finally {
    $("getMinute").disabled = false;
  }
}

$("getMinute").onclick = () => {
  if ($("minute").reportValidity()) saveMinute($("minute").valueAsNumber/1000);
};

function showHistory({end,hours,changes,ready,minutes}) {
  $("modeInfo").textContent = "Receive only · Automatic gain · Uncalibrated relative dB · Closing the viewer leaves the Pi collecting.";
  if (end === undefined || end === lastEnd) return;
  lastEnd = end;
  $("archive").hidden = false;
  $("readiness").textContent = ready+" / 256 bins compared · 5 prior usable minutes required · 24 h baseline";
  $("historySummary").textContent = end ?
    minutes+" minutes through "+isoMinute(end).replace("T"," ")+" UTC · Mint bars show reports per hour (up to 3,600). Amber shows candidate groups (peak "+
    Math.max(...hours.map(row=>row[3]))+"/h). Blank hours have no reports." : "Waiting for the first minute to close.";
  drawHours(hours);
  $("hourly").onclick = () => csv("hours","hour_utc,reports,minutes,candidates",
    hours.map(([stamp,...rest])=>[isoMinute(stamp)+"Z",...rest]));
  $("changeCSV").onclick = () => csv("changes","minute_utc,kind,low_bin,high_bin,peak_hz,level_db,baseline_db,rise_db,prior_minutes,pll_phase",
    changes.map(e=>[isoMinute(e.stamp)+"Z",e.kind,e.low,e.high,hz(e.bin),e.level,e.baseline,e.rise,e.minutes,e.phase]));
  $("changes").replaceChildren();
  if (!changes.length) $("changes").textContent = "No change candidates recorded.";
  for (const e of changes) {
    const row = document.createElement("div");
    row.textContent = isoMinute(e.stamp).replace("T"," ")+" UTC · "+e.kind+" · "+hz(e.bin)/1e6+
      " MHz · +"+e.rise.toFixed(1)+" dB vs "+e.minutes+" min"+(e.phase==="startup"?" · PLL warning":"");
    const button = document.createElement("button");
    button.textContent = "Inspect bin "+e.bin;
    button.onclick = () => { bin=e.bin; render(); $("plot").focus(); };
    row.append(button);
    if (e.replay) {
      const save = document.createElement("button");
      save.textContent = "Save minute";
      save.onclick = () => saveMinute(e.stamp);
      row.append(save);
    }
    $("changes").append(row);
  }
  $("getMinute").disabled = !end;
  if (end) {
    $("minute").min = isoMinute(end-86400+60);
    $("minute").max = isoMinute(end);
    if (!$("minute").value) $("minute").value = isoMinute(end);
  }
}
poll();
