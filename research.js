// SPDX-License-Identifier: Apache-2.0
"use strict";
(() => {
  const $ = id => document.getElementById(id);
  const { cases, start } = ResearchData;
  const title = ["Sudden burst", "Regular pulses", "Interrupted pattern", "Steady carrier"];
  const notes = [
    "After 37 quiet minutes, the signal rises for two minutes. Both peaks qualify. The second ranks first because it has a longer baseline.",
    "Six starts are spaced ten minutes apart. The detector counts five matching intervals. Timing alone cannot tell us what produced them.",
    "Four pulses look evenly spaced. The missing observation at 12:25 splits them into two pairs. Neither pair establishes a pattern.",
    "The loudest signal stays 21 dB above the band median. Once the baseline forms, the rise is zero. A strength threshold alone would flag it all hour."
  ];
  const freq = b => (98 + b.bin / 128).toFixed(4)+" MHz";
  const utc = j => new Date((start+j*60)*1000).toISOString();
  const field = (tag,text) => {
    const el = document.createElement(tag);
    el.textContent = text;
    return el;
  };
  let current = 0;
  const buttons = cases.map((b,i)=>{
    const btn = document.createElement("button");
    btn.append(field("strong",title[i]), field("span",freq(b)));
    const strip = field("span","");
    strip.className = "strip";
    strip.setAttribute("aria-hidden","true");
    for (const row of b.trace) {
      const cell = field("span","");
      cell.className = !row ? "lost" : row[0]>=6 ? "hit" : "";
      strip.append(cell);
    }
    btn.append(strip,field("b",b.rank ? "+"+b.best.rise+" dB" : "Steady"));
    btn.onclick = () => select(i);
    $("studies").append(btn);
    return btn;
  });
  function select(i) {
    current = i;
    const b = cases[i];
    buttons.forEach((button,j)=>button.setAttribute("aria-pressed",String(i===j)));
    $("caseRank").textContent = b.rank ? "Change rank · "+b.rank+" / 3" : "No ranked change";
    $("caseFreq").textContent = freq(b);
    $("caseTitle").textContent = title[i];
    $("caseNote").textContent = notes[i];
    $("facts").replaceChildren();
    for (const [k,v] of [
      ["Active min", b.active+" / "+b.observed],["Returns",b.returns],
      ["Interval",b.period ? b.period+" min" : "—"]
    ]) {
      const pair = field("div","");
      pair.append(field("dt",k),field("dd",v));
      $("facts").append(pair);
    }
    $("caseTime").value = b.observed<60 ? b.trace.indexOf(null) :
      b.best ? (b.best.stamp-start)/60 : 30;
    draw();
  }
  function draw() {
    if ($("research").hidden) return;
    const j = $("caseTime").valueAsNumber, b = cases[current], row = b.trace[j], event = row?.[2];
    $("caseReadout").textContent = utc(j).slice(11,16)+" UTC · "+(!row ?
      "Missing observation · No activity inferred" : row[0]+" dB above band median · "+
      (event ? event.kind+" · +"+event.rise+" dB vs "+event.baseline+" dB baseline ("+
        event.minutes+" prior min)" : "No ranked change"));
    const el = $("casePlot"), w = el.clientWidth, h = el.clientHeight;
    const ctx = el.getContext("2d");
    el.width = w*devicePixelRatio;
    el.height = h*devicePixelRatio;
    ctx.scale(devicePixelRatio,devicePixelRatio);
    const dx=w/60, bottom=h-24, y=n=>bottom-5-(bottom-13)*n/24;
    ctx.fillStyle="#090e16";
    ctx.fillRect(0,0,w,bottom);
    b.trace.forEach((r,i)=>{
      ctx.fillStyle = !r ? "#ffc46b" : r[0]>=6 ? "#69efd2" : "#506c91";
      const top = !r ? 2 : y(r[0]);
      ctx.fillRect(i*dx+dx*.11,top,dx*.78,bottom-top);
    });
    ctx.strokeStyle="#acbfd3";
    ctx.setLineDash([4,4]);
    ctx.beginPath(); ctx.moveTo(0,y(6)); ctx.lineTo(w,y(6)); ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle="white";
    ctx.strokeRect(j*dx+.5,1,dx-1,bottom-1);
    ctx.fillStyle="#b3c6db"; ctx.font="12px monospace";
    for (let i=0;i<=60;i+=w<470?15:5) {
      ctx.textAlign = i===0?"left":i===60?"right":"center";
      ctx.fillText(utc(i).slice(11,16),i*dx,h-4);
    }
  }
  $("casePlot").onclick = e => {
    $("caseTime").value = Math.floor(e.offsetX*60/e.currentTarget.clientWidth);
    draw();
  };
  $("caseTime").oninput = draw;
  $("caseNext").onclick = () => select((current+1)%cases.length);
  $("caseExport").onclick = () => {
    const b = cases[current];
    const lines = ["source,minute_utc,frequency_hz,relative_to_band_db,raw_db,active,kind,baseline_db,rise_db,prior_minutes"];
    b.trace.forEach((row,j)=>{
      const event = row?.[2];
      lines.push(["synthetic-research-v1",utc(j),98000000+b.bin*7812.5,row?.[0],row?.[1],
        row ? Number(row[0]>=6) : "",event?.kind,event?.baseline,event?.rise,event?.minutes].join(","));
    });
    const a = field("a","");
    a.href = URL.createObjectURL(new Blob([lines.join("\r\n")+"\r\n"],{type:"text/csv"}));
    a.download = "sentinel-synthetic-bin-"+b.bin+".csv";
    a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),1000);
  };
  function route(focus) {
    const study = location.hash==="#research" ||
      (document.body.hasAttribute("data-study") && location.hash!=="#replay");
    if (study && $("play").getAttribute("aria-label")==="Pause") $("play").click();
    $("viewer").hidden = study;
    $("research").hidden = !study;
    document.title = "SENTINEL · "+(study?"Signal research":"Spectrum replay");
    if (focus) {
      (study ? $("studyTitle") : $("toResearch")).focus({preventScroll:true});
      window.scrollTo(0,0);
    }
    draw();
  }
  document.addEventListener("click",e=>{
    if (e.target.closest("#toResearch")) location.hash="research";
    if (e.target.closest("#toReplay")) location.hash="replay";
  });
  window.addEventListener("hashchange",()=>route(true));
  window.addEventListener("resize",draw);
  select(0);
  route(false);
})();
