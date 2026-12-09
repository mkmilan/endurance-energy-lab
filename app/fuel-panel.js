import { estimateFuel, parseCalibration, EXAMPLE_CURVE } from '../lib/fuel.js';
import { LIMITS, formatIntensity, thresholdIntensity, RUN_UNITS, BIKE_UNITS, clamp } from '../lib/model.js';

// A self-contained DOM island shared by the review HTML and the React wrapper.
// Does not write to the existing athlete state, storage or repository.
function mountActiveFuelPanel(root, initial) {
  let props=initial, chartUnit='rate', sport=null;
  const configs={run:{mode:'example',rer:.85,text:''},bike:{mode:'example',rer:.85,text:''}};
  root.innerHTML=`<section class="panel fuel-panel" aria-label="Fuel utilization">
    <div class="fuel-heading"><div><div class="eyelabel"><i></i>Experimental model</div><h2>Fuel utilization</h2></div><select aria-label="RER source" data-f="mode"><option value="example">Illustrative curve</option><option value="manual">Single RER scenario</option><option value="lab">Lab calibration</option></select></div>
    <p class="fuel-intro" data-f="description"></p>
    <div data-f="manual" hidden class="fuel-input"><label>Assumed RER <input data-f="rer" type="number" min="0.70" max="1.00" step="0.01" value="0.85"></label><small>Applies to selected effort only; not a measured profile.</small></div>
    <div data-f="lab" hidden class="fuel-input"><label for="fuel-stage-input">Steady-state laboratory stages</label><small data-f="labhelp"></small><textarea id="fuel-stage-input" data-f="stages" rows="4" spellcheck="false" placeholder=""></textarea><small>One row per stage; decimal point, comma-separated. Optional measured VO₂ (L/min) on all rows, or none. Changes apply immediately. Do not enter ramp/unstable stages.</small><p data-f="error" role="status" class="fuel-warning" hidden></p></div>
    <div class="fuel-meta"><span data-f="source"></span><span data-f="gas"></span></div>
    <p data-f="warning" class="fuel-warning" role="status" hidden></p>
    <div data-f="values">
      <div class="fuel-metrics"><div class="fuel-metric"><div class="fuel-key"><i class="fuel-carb"></i>Carbohydrate</div><div class="fuel-big"><strong data-f="carbPct">—</strong><span>energy %</span></div><div class="fuel-read"><b data-f="carbRate">—</b> g/h <span>·</span> <b data-f="carbTotal">—</b> g/session</div></div><div class="fuel-metric"><div class="fuel-key"><i class="fuel-fat"></i>Fat</div><div class="fuel-big"><strong data-f="fatPct">—</strong><span>energy %</span></div><div class="fuel-read"><b data-f="fatRate">—</b> g/h <span>·</span> <b data-f="fatTotal">—</b> g/session</div></div></div>
      <div class="fuel-split" role="img" data-f="split" aria-label="Fuel energy proportions"><div data-f="splitcarb" class="fuel-carb"></div><div data-f="splitfat" class="fuel-fat"></div></div>
      <p class="fuel-detail" data-f="detail"></p>
    </div>
    <div class="fuel-chart-head"><div><h3>Fuel by intensity</h3><span class="fuel-detail">Select a workload on the chart.</span></div><div class="mini-switch" aria-label="Fuel chart units"><button type="button" data-f="rate" aria-pressed="true">g/h</button><button type="button" data-f="percent" aria-pressed="false">Energy %</button></div></div>
    <div data-f="chart" class="fuel-chart plot"></div>
    <div class="fuel-legend"><span><i class="fuel-carb"></i>Carbs</span><span><i class="fuel-fat"></i>Fat</span><span>Dashed: LT1 / LT2</span><span>Blank: unavailable</span></div>
    <details class="fuel-notes"><summary>Physiological limits &amp; method <span>⌄</span></summary><p>Frayn (1983), assuming negligible protein oxidation: CHO = 4.55 × VCO₂ − 3.21 × VO₂; fat = 1.67 × (VO₂ − VCO₂), in g/min; VCO₂ = RER × VO₂ (L/min). Energy shares use 3.74 kcal/g glucose-equivalent CHO and 9.46 kcal/g fat; rounded RER near 0.70 may produce a small negative CHO estimate, floored at zero only at this endpoint. RER outside 0.70–1.00 is not interpreted.</p><p>Example anchors are invented scenarios, not a population prediction or an athlete measurement. Lab mode interpolates only within your entered workloads. If VO₂ is omitted, the original model supplies oxygen demand. If supplied, lab VO₂ is used only for the fuel layer; the original oxygen and energy charts remain unchanged. Recalibrate when athlete weight, fitness, sport, diet or conditions change.</p><p>Gas exchange must be stable; CO₂ from bicarbonate buffering and hyperventilation can invalidate the estimate even below LT2. As a conservative UI policy, the model withholds values at/above configured LT2 or VO₂max (not a universal physiological cutoff). Duration totals assume constant workload and fuel mix. Protein, anaerobic energy, glycogen depletion, carbohydrate ingestion/absorption and substrate shifts over time are not modeled. Oxidation is not an intake target.</p><p>Fuel-layer kcal may differ from original kcal (fixed 5 kcal/L); no normalization or changes to the original model.</p><p class="sources"><a href="https://pubmed.ncbi.nlm.nih.gov/6618956/" target="_blank" rel="noreferrer">Frayn (1983) ↗</a><a href="https://pubmed.ncbi.nlm.nih.gov/15702454/" target="_blank" rel="noreferrer">Jeukendrup &amp; Wallis (2005) ↗</a><a href="https://pubmed.ncbi.nlm.nih.gov/15333616/" target="_blank" rel="noreferrer">Venables et al. (2005) ↗</a><a href="https://pubmed.ncbi.nlm.nih.gov/11782653/" target="_blank" rel="noreferrer">Achten et al. (2002) ↗</a></p></details>
  </section>`;
  const el=k=>root.querySelector(`[data-f="${k}"]`);
  const out=(k,t)=>el(k).textContent=t;
  const show=(k,v)=>el(k).hidden=!v;
  const fmt=(n,d=0)=>n.toLocaleString('en',{maximumFractionDigits:d,minimumFractionDigits:d});
  const config=()=>{
    const c=configs[props.sport];
    return c.mode==='lab'?{...c,...parseCalibration(c.text,props.sport)}:c;
  };
  function syncSport(){
    if(sport===props.sport)return;
    sport=props.sport;
    const c=configs[sport];
    el('mode').value=c.mode;el('rer').value=c.rer;el('stages').value=c.text;
    el('stages').placeholder=sport==='run'?'8, 0.80, 2.0\n10, 0.84, 2.5\n12, 0.90, 3.0':'100, 0.80, 1.5\n150, 0.85, 2.0\n200, 0.92, 2.6';
    out('labhelp',`Enter ${sport==='run'?'speed (km/h)':'power (watts)'}, RER[, VO₂]. Example placeholder is not your data.`);
  }
  function renderChart(c){
    const {sport,profile:p,weight}=props,[lo,hi]=LIMITS[sport];
    const W=Math.max(270,Math.round(el('chart').clientWidth||660)),H=190,L=43,R=W-12,T=23,B=152;
    const x=v=>L+(v-lo)/(hi-lo)*(R-L);
    const f=v=>estimateFuel(sport,p,weight,c,v);
    const selected=f(p.intensity);
    const lt2=thresholdIntensity(sport,p,weight,p.lt2);
    const values=chartUnit==='rate'?['carbHour','fatHour']:['carbPercent','fatPercent'];
    let xs=Array.from({length:161},(_,i)=>lo+i*(hi-lo)/160);
    if(c.mode==='lab')xs.push(...(c.points||[]).map(a=>a.x));
    // Include current workload; include threshold edge without drawing over it.
    xs.push(p.intensity,lt2-1e-5);
    xs=[...new Set(xs.filter(v=>v>=lo&&v<=hi))].sort((a,b)=>a-b);
    const samples=c.mode==='manual'?[]:xs.map(v=>[v,f(v)]);
    const peak=Math.max(1,...samples.flatMap(([,a])=>a.available?values.map(k=>a[k]):[]),...(selected.available?values.map(k=>selected[k]):[]));
    const step=chartUnit==='percent'?25:peak<=50?10:peak<=200?50:Math.ceil(peak/400)*100;
    const max=chartUnit==='percent'?100:Math.max(step,Math.ceil(peak/step)*step);
    const y=v=>B-v/max*(B-T);
    let s=`<svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" role="img" aria-label="Estimated carbohydrate and fat by intensity, ${chartUnit==='rate'?'grams per hour':'energy percentage'}. Blank means unavailable.">`;
    for(let v=0;v<=max;v+=step)s+=`<line class="grid" x1="${L}" x2="${R}" y1="${y(v)}" y2="${y(v)}"/><text x="${L-7}" y="${y(v)+3}" text-anchor="end">${v}</text>`;
    for(const [i,key] of ['lt1','lt2'].entries()){
      const v=thresholdIntensity(sport,p,weight,p[key]);
      if(v>=lo&&v<=hi)s+=`<line class="marker-line" x1="${x(v)}" x2="${x(v)}" y1="${T}" y2="${B}"/><text x="${x(v)}" y="${i?17:10}" text-anchor="middle">${key.toUpperCase()}</text>`;
    }
    const colors=['#d93718','#457872'];
    values.forEach((key,i)=>{
      let d='',prev=false;
      for(const [v,a] of samples){if(a.available){d+=(prev?'L':'M')+x(v).toFixed(2)+' '+y(a[key]).toFixed(2)+' ';prev=true;}else prev=false;}
      if(d)s+=`<path d="${d}" stroke="${colors[i]}" stroke-width="2.6" fill="none" stroke-linejoin="round"/>`;
      if(c.mode==='lab')for(const pt of c.points||[]){const a=f(pt.x);if(a.available)s+=`<circle cx="${x(pt.x)}" cy="${y(a[key])}" r="3" stroke="${colors[i]}" stroke-width="1.4" fill="white"/>`;}
      if(selected.available)s+=`<circle cx="${x(p.intensity)}" cy="${y(selected[key])}" r="4" stroke="white" stroke-width="1.4" fill="${colors[i]}"/>`;
    });
    s+=`<line x1="${x(p.intensity)}" x2="${x(p.intensity)}" y1="${T}" y2="${B}" stroke="#44403d" stroke-width="1" stroke-dasharray="2 3"/>`;
    const n=W<410?3:5;
    for(let i=0;i<n;i++){const v=lo+i*(hi-lo)/(n-1);s+=`<text x="${x(v)}" y="${B+20}" text-anchor="${i===0?'start':i===n-1?'end':'middle'}">${formatIntensity(v,p.unit,weight)}</text>`;}
    s+=`<text x="${R}" y="${H-3}" text-anchor="end">${(sport==='run'?RUN_UNITS:BIKE_UNITS)[p.unit]}</text></svg>`;
    el('chart').innerHTML=s;
    el('chart').firstElementChild.addEventListener('pointerdown',e=>{
      const box=e.currentTarget.getBoundingClientRect();const v=lo+((e.clientX-box.left)*W/box.width-L)/(R-L)*(hi-lo);
      props.onSelect?.(clamp(sport==='bike'?Math.round(v):Math.round(v*100)/100,lo,hi));
    });
  }
  function render(){
    syncSport();const c=config();const r=estimateFuel(props.sport,props.profile,props.weight,c);
    show('manual',c.mode==='manual');show('lab',c.mode==='lab');
    out('description',c.mode==='example'?'Illustrative scenario, not an individualized estimate. Choose lab calibration to use actual measured stages.':c.mode==='manual'?'Explore how changing RER affects the selected workload. No intensity curve is inferred.':'Personalize using steady-state RER by speed or watts. Interpolation only; no prediction beyond the entered stages.');
    show('error',!!c.error);out('error',c.error||'');
    out('source',r.available?r.source:c.mode==='example'?'Illustrative RER curve':c.mode==='lab'?'Lab calibration':'Assumed RER');
    out('gas',r.available?`RER ${fmt(r.rer,2)} · VO₂ ${fmt(r.vo2,2)} L/min`:'');
    show('warning',!r.available||r.roundedEndpoint);out('warning',r.available?'Near pure-fat endpoint: tiny negative carbohydrate result floored to zero.':r.reason);
    for(const [key,value] of [['carbPct',r.carbPercent],['fatPct',r.fatPercent],['carbRate',r.carbHour],['fatRate',r.fatHour],['carbTotal',r.carbTotal],['fatTotal',r.fatTotal]])out(key,r.available?fmt(value,key.endsWith('Pct')?1:0):'—');
    el('splitcarb').style.width=r.available?r.carbPercent+'%':'0%';el('splitfat').style.width=r.available?r.fatPercent+'%':'0%';
    el('split').setAttribute('aria-label',r.available?`${fmt(r.carbPercent,1)}% carbohydrate, ${fmt(r.fatPercent,1)}% fat energy`:'Fuel split unavailable');
    out('detail',r.available?`${r.vo2Source} · ${fmt(r.minutes,1)} min steady effort · Fuel-layer ${fmt(r.fuelKcalHour)} kcal/h (${fmt(r.fuelKcalTotal)} kcal/session); original ${fmt(r.legacyKcalHour)} kcal/h unchanged.`:'No fuel rates or totals shown when the method is outside its supported domain.');
    renderChart(c);
  }
  const listen=(k,event,fn)=>el(k).addEventListener(event,fn);
  listen('mode','change',e=>{configs[sport].mode=e.target.value;render();});
  listen('rer','input',e=>{configs[sport].rer=e.target.value===''?NaN:Number(e.target.value);render();});
  listen('stages','input',e=>{configs[sport].text=e.target.value;render();});
  for(const key of ['rate','percent'])listen(key,'click',()=>{chartUnit=key;for(const k of ['rate','percent'])el(k).setAttribute('aria-pressed',String(k===key));render();});
  let lastWidth=0;
  const ro=new ResizeObserver(()=>{const w=el('chart').clientWidth;if(w!==lastWidth){lastWidth=w;renderChart(config());}});ro.observe(el('chart'));
  render();
  return {update(next){props=next;render();},destroy(){ro.disconnect();root.replaceChildren();}};
}

// Opt-in: no RER estimate, chart, or calibration is created until enabled.
export function mountFuelPanel(root, initial) {
  let props=initial, active=null;
  root.innerHTML='<section class="panel fuel-option"><div><h2>Fuel utilization <small>Optional</small></h2><p>Explore carbohydrate and fat oxidation. Not needed for oxygen demand, thresholds or energy expenditure.</p></div><button type="button" aria-expanded="false" aria-controls="fuel-option-body" data-f="toggle">Enable fuel estimates</button></section><div id="fuel-option-body" hidden></div>';
  const button=root.querySelector('[data-f="toggle"]'), body=root.querySelector('#fuel-option-body');
  function toggle() {
    if (active) {
      active.destroy(); active=null; body.hidden=true;
    } else {
      body.hidden=false; active=mountActiveFuelPanel(body,props);
    }
    button.setAttribute('aria-expanded',String(!!active));
    button.textContent=active?'Disable fuel estimates':'Enable fuel estimates';
  }
  button.addEventListener('click',toggle);
  return {update(next){props=next;active?.update(next);},destroy(){active?.destroy();button.removeEventListener('click',toggle);root.replaceChildren();}};
}
