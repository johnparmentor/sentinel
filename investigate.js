// SPDX-License-Identifier: Apache-2.0
"use strict";
(() => {
  let report, detail, selected, query, busy = false;
  const when = t => isoMinute(t).replace("T"," ")+" UTC";
  const freq = i => hz(i)/1e6+" MHz";
  const db = n => n.toFixed(2)+" dB";
  const stamp = i => detail.start+i*60;
  const saveable = t => data.history?.end && t > data.history.end-86400;

  async function read(suffix) {
    const res = await fetch("investigate/"+query+"/"+suffix,{signal:AbortSignal.timeout(30000)});
    if (!res.ok) throw Error();
    return res.json();
  }

  function lock(value) {
    busy = value;
    for (const id of ["scan","inspect","window","filter"]) $(id).disabled = value;
    $("rankings").inert = value;
  }

  $("window").onchange = () => {
    $("findings").hidden = $("rankingCSV").disabled = true;
    $("scanStatus").textContent = "Analyze again to use the new window.";
  };

  async function scan() {
    if (busy) return;
    const end = data.history?.end;
    if (!end) {
      $("scanStatus").textContent = "Waiting for the first closed minute.";
      return;
    }
    lock(true);
    $("window").onchange();
    $("evidence").hidden = true;
    $("queryStatus").textContent = "";
    $("scanStatus").textContent = "Reading private summaries…";
    query = $("window").value+"/"+end;
    try {
      report = await read("all");
      if (report.busy) {
        $("scanStatus").textContent = "Another download is in progress. Retry after it finishes.";
        return;
      }
      if (report.end !== end || report.bins.length !== 256) throw Error();
      const count = key => report.bins.filter(b=>b[key]).length;
      $("scanStatus").textContent = "Snapshot "+when(report.start)+" – "+when(end)+" · "+
        report.slots+" of "+($("window").value*60)+" requested slots in span · "+
        count("active")+" active · "+count("rank")+" ranked · "+count("period")+" regular · "+count("returns")+" returning"+
        (report.phase==="startup"?" · Startup PLL warning":"")+" · Same diagnostic state only";
      $("filter").value = count("rank")?"rank":count("period")?"period":count("returns")?"returns":count("active")?"active":"all";
      $("findings").hidden = $("rankingCSV").disabled = false;
      list();
    } catch {
      $("scanStatus").textContent = "Analysis unavailable. Check the SSH connection and installed investigation reader.";
    } finally { lock(false); }
  }
  $("scan").onclick = scan;

  const guides = {
    rank:"Recorded group peaks only (up to 12 per minute). Each peak bin ranks by its largest rise above baseline. Ties favor more baseline minutes, then newer changes and lower bins.",
    period:"At least four equally spaced starts with no coverage gap. Ranked by consecutive matching intervals. A short pattern can occur by chance.",
    returns:"Returns after an observed quiet minute within continuous coverage. Ranked by return count.",
    active:"Bins reaching at least 6 dB above the band median, sorted by active minutes. Check usable coverage before comparing.",
    all:"All frequencies in order. Activity requires a sustained peak at least 6 dB above the band median."
  };

  function list() {
    const key = $("filter").value;
    const rows = report.bins.filter(b=>key==="all" || b[key]);
    if (key==="rank") rows.sort((a,b)=>a.rank-b.rank);
    if (key==="period") rows.sort((a,b)=>b.cycles-a.cycles);
    if (key==="active") rows.sort((a,b)=>b.active-a.active);
    if (key==="returns") rows.sort((a,b)=>b.returns-a.returns);
    $("guide").textContent = guides[key]+" Select a frequency for evidence.";
    const target = $("rankings");
    target.replaceChildren();
    target.scrollTop = 0;
    if (!rows.length) target.textContent = "No matches in this snapshot.";
    for (const b of rows) {
      const button = document.createElement("button");
      for (const label of [(key==="rank"?"#"+b.rank+" · ":"")+freq(b.bin),
        "Bin "+b.bin, b.active+"/"+b.observed+" usable min active", b.returns+" returns",
        b.period ? b.cycles+" × "+b.period+" min" : "",
        b.best ? "+"+db(b.best.rise)+" · "+b.best.kind : ""]) {
        if (!label) continue;
        const el = document.createElement(button.childElementCount?"span":"b");
        el.textContent = label;
        button.append(el);
      }
      button.onclick = () => inspect(b.bin);
      target.append(button);
    }
  }

  $("filter").onchange = list;
  $("rankingCSV").onclick = () => csv("rankings-"+report.end,
    "start_utc,end_utc,requested_slots,phase,bin,frequency_hz,usable,active,runs,returns,longest,period_min,cycles,pattern_start_utc,rank,hits,peak_utc,rise_db,baseline_db,prior_minutes",
    [...report.bins].sort((a,b)=>(a.rank??257)-(b.rank??257)).map(b=>[when(report.start),when(report.end),$("window").value*60,report.phase,b.bin,hz(b.bin),b.observed,
      b.active,b.runs,b.returns,b.longest,b.period,b.cycles,b.period?when(report.start+b.first*60):"",
      b.rank,b.hits,b.best?when(b.best.stamp):"",b.best?.rise,b.best?.baseline,b.best?.minutes]));

  $("inspect").onclick = () => {
    if ($("probe").reportValidity()) inspect($("probe").valueAsNumber);
  };

  async function inspect(i) {
    if (busy) return;
    lock(true);
    $("probe").value = i;
    $("evidence").hidden = true;
    $("queryStatus").textContent = "Loading timeline…";
    try {
      detail = await read(i);
      if (detail.busy) {
        $("queryStatus").textContent = "Another download is in progress. Retry after it finishes.";
        return;
      }
      if (detail.start !== report.start || detail.end !== report.end || detail.bin !== i ||
          detail.phase !== report.phase || detail.trace.length !== report.slots) throw Error();
      const b = report.bins[i], e = b.best;
      $("subject").textContent = freq(i)+" · Bin "+i;
      $("pattern").textContent = b.active+" active / "+b.observed+" usable / "+report.slots+" total minutes · "+
        b.runs+" runs · "+b.returns+" returns · Longest run "+b.longest+" min. "+
        (b.period ? "Starts every "+b.period+" min for "+b.cycles+" intervals from "+when(stamp(b.first))+
          ". Check for chance repetition." : "No regular interval established.");
      $("reason").textContent = e ? "Rank #"+b.rank+" · "+b.hits+" changes · Strongest "+e.kind+
        " peak at "+when(e.stamp)+" · +"+db(e.rise)+" vs "+db(e.baseline)+" baseline ("+
        e.minutes+" prior minutes)." : "No recorded change group peaked in this bin.";
      $("cursor").max = report.slots-1;
      $("evidence").hidden = false;
      $("queryStatus").textContent = "";
      select($("filter").value==="period" && b.period ? b.first :
        e ? (e.stamp-report.start)/60 : b.first ?? report.slots-1);
      $("evidence").scrollIntoView({block:"nearest"});
    } catch {
      $("queryStatus").textContent = "Snapshot unavailable or archive rolled forward. ";
      const refresh = document.createElement("button");
      refresh.textContent = "Refresh snapshot";
      refresh.onclick = scan;
      $("queryStatus").append(refresh);
    } finally { lock(false); }
  }

  function drawTrace() {
    if ($("evidence").hidden || $("findings").hidden) return;
    const canvas = $("trace"), w = canvas.clientWidth, h = canvas.clientHeight;
    canvas.width = w*devicePixelRatio;
    canvas.height = h*devicePixelRatio;
    const c = canvas.getContext("2d");
    c.scale(devicePixelRatio,devicePixelRatio);
    const levels = detail.trace.map(row=>row?.[0]??0);
    const low = Math.min(0,...levels)-1, high = Math.max(6,...levels)+1;
    const y = n => 5+(high-n)*(h-30)/(high-low);
    const dx = w/levels.length;
    c.fillStyle = "#122133";
    c.fillRect(0,0,w,h-22);
    const columns = Math.min(w,levels.length);
    for (let x=0; x<columns; x++) {
      const start = Math.floor(x*levels.length/columns);
      const stop = Math.floor((x+1)*levels.length/columns);
      let peak = -Infinity, gap = false;
      for (let j=start; j<stop; j++) {
        if (!detail.trace[j]) gap = true;
        else peak = Math.max(peak,levels[j]);
      }
      if (gap) {
        c.fillStyle="#ffc46b";
        c.fillRect(x*w/columns,0,w/columns,5);
      }
      if (Number.isFinite(peak)) {
        c.fillStyle = peak>=6 ? "#69efd2":"#5c91be";
        c.fillRect(x*w/columns,y(peak),w/columns,h-22-y(peak));
      }
    }
    c.fillStyle="white";
    c.fillRect(Math.min(w-1,(selected+.5)*dx),0,1.5,h-22);
    c.font="11px monospace";
    c.fillText(when(detail.start).slice(5),0,h-4);
    c.textAlign="right";
    c.fillText(when(detail.end).slice(5),w,h-4);
  }

  function seekHit(step) {
    let j = selected+step;
    while (j>=0 && j<detail.trace.length && !detail.trace[j]?.[2]) j+=step;
    return j>=0 && j<detail.trace.length ? j : null;
  }

  function select(j) {
    if (j==null) return;
    selected = j;
    $("cursor").value = j;
    const row = detail.trace[j], e = row?.[2];
    $("reading").textContent = when(stamp(j))+(row ?
      " · "+db(row[0])+ " relative to band median · Raw "+db(row[1])+
      (e?" · "+e.kind+" · Group "+e.low+"–"+e.high+" · +"+db(e.rise)+" vs "+db(e.baseline)+
        " over "+e.minutes+" prior min":"") : " · No usable summary for this diagnostic state");
    $("backHit").disabled = seekHit(-1)==null;
    $("nextHit").disabled = seekHit(1)==null;
    $("downloadHit").disabled = !row || !saveable(stamp(j));
    drawTrace();
  }
  $("cursor").oninput = () => select($("cursor").valueAsNumber);
  $("trace").onclick = e => select(Math.min(report.slots-1,Math.floor(e.offsetX*report.slots/$("trace").clientWidth)));
  $("backHit").onclick = () => select(seekHit(-1));
  $("nextHit").onclick = () => select(seekHit(1));
  $("downloadHit").onclick = async () => {
    const t = stamp(selected);
    await saveMinute(t);
    $("queryStatus").textContent = $("retrieval").textContent;
  };
  $("locate").onclick = () => { bin=detail.bin; render(); $("plot").focus(); };
  $("traceCSV").onclick = () => csv("bin-"+detail.bin+"-"+detail.end,
    "minute_utc,phase_filter,frequency_hz,normalized_db,raw_db,active,kind,rise_db,baseline_db,prior_minutes,low_bin,high_bin",
    detail.trace.map((row,j)=>{
      const e = row?.[2];
      return [when(stamp(j)),detail.phase,hz(detail.bin),row?.[0],row?.[1],row?Number(row[0]>=6):"",
        e?.kind,e?.rise,e?.baseline,e?.minutes,e?.low,e?.high];
    }));
  window.addEventListener("resize",drawTrace);
})();
