import { estimate, thresholdIntensity, LIMITS } from './model.js';

// Frayn (1983), nonprotein equations; grams of glucose-equivalent CHO and fat.
// Approximate combustion equivalents, NOT dietary-label kcal/g.
export const FUEL_ENERGY = Object.freeze({ carb: 3.74, fat: 9.46 });
export const EXAMPLE_CURVE = Object.freeze([
  [20, .76], [35, .78], [50, .81], [65, .87], [75, .92], [85, .97], [95, 1]
].map(([x, rer]) => Object.freeze({ x, rer })));
export const RER_RANGE = Object.freeze([.70, 1]);
const EPS = 1e-8;
const inRange = (v, min, max) => Number.isFinite(v) && v >= min && v <= max;
const unavailable = reason => ({ available: false, reason });

export function oxidation(vo2, rer, minutes) {
  if (!Number.isFinite(vo2) || vo2 <= 0 || !Number.isFinite(minutes) || minutes <= 0)
    return unavailable('Positive oxygen consumption and duration are required.');
  if (!inRange(rer, ...RER_RANGE)) return unavailable('RER outside 0.70–1.00: two-fuel calculation is not valid.');
  const vco2 = vo2 * rer;
  const rawCarb = 4.55 * vco2 - 3.21 * vo2;
  const carbPerMin = Math.max(0, rawCarb); // near 0.70, rounded coefficients can give a small negative
  const fatPerMin = Math.max(0, 1.67 * (vo2 - vco2));
  const carbEnergy = carbPerMin * FUEL_ENERGY.carb;
  const fatEnergy = fatPerMin * FUEL_ENERGY.fat;
  const carbPercent = 100 * carbEnergy / (carbEnergy + fatEnergy);
  return { available: true, rer, vo2, vco2, carbHour: carbPerMin * 60, fatHour: fatPerMin * 60,
    carbTotal: carbPerMin * minutes, fatTotal: fatPerMin * minutes,
    carbPercent, fatPercent: 100 - carbPercent,
    fuelKcalHour: (carbEnergy + fatEnergy) * 60,
    fuelKcalTotal: (carbEnergy + fatEnergy) * minutes,
    roundedEndpoint: rawCarb < -EPS };
}

// Rows: workload (km/h or W), RER, optional measured VO2 L/min.
// All rows must use the same VO2 convention; arbitrary stage order is accepted.
export function parseCalibration(text, sport) {
  if (!LIMITS[sport]) return { error: 'Invalid sport.' };
  const rows = String(text).split(/\r?\n/).map(x => x.trim()).filter(Boolean);
  if (!rows.length) return { error: 'Enter at least one valid steady-state stage.' };
  if (rows.length > 30) return { error: 'Use at most 30 stages.' };
  const points = [];
  for (let i=0; i<rows.length; i++) {
    const fields = rows[i].split(',').map(s=>s.trim());
    if (![2,3].includes(fields.length) || fields.some(s=>!/^\d+(?:\.\d+)?$|^\.\d+$/.test(s)))
      return { error: `Row ${i+1}: enter workload, RER, optionally VO₂ (decimal points).` };
    const [x,rer,vo2] = fields.map(Number);
    if (!inRange(x,...LIMITS[sport])) return { error: `Row ${i+1}: workload must be within ${LIMITS[sport].join('–')} ${sport==='run'?'km/h':'W'}.` };
    if (!inRange(rer,...RER_RANGE)) return { error: `Row ${i+1}: RER must be 0.70–1.00; omit non-steady or invalid stages.` };
    if (vo2 !== undefined && (!Number.isFinite(vo2) || vo2<=0 || vo2>15)) return { error: `Row ${i+1}: VO₂ must be >0 and ≤15 L/min.` };
    points.push({x,rer,...(vo2!==undefined?{vo2}:{})});
  }
  if (points.some(p=>p.vo2!==undefined) && points.some(p=>p.vo2===undefined)) return { error: 'Supply measured VO₂ for every stage, or omit it from every stage.' };
  points.sort((a,b)=>a.x-b.x);
  if (points.some((p,i)=>i && p.x-points[i-1].x<EPS)) return { error: 'Each workload must be unique.' };
  return { points };
}

export function interpolate(points, x) {
  if (!points?.length || !Number.isFinite(x)) return null;
  const exact = points.find(p=>Math.abs(p.x-x)<EPS);
  if (exact) return {...exact, exact:true};
  const i = points.findIndex(p=>p.x>x);
  if (i<=0) return null;
  const a=points[i-1], b=points[i], t=(x-a.x)/(b.x-a.x);
  return {x,rer:a.rer+t*(b.rer-a.rer),...(a.vo2!==undefined&&b.vo2!==undefined?{vo2:a.vo2+t*(b.vo2-a.vo2)}:{}),exact:false};
}

export function estimateFuel(sport, profile, weight, config, intensity=profile.intensity) {
  if (!LIMITS[sport] || !inRange(intensity,...LIMITS[sport]) || !Number.isFinite(weight) || weight<=0)
    return unavailable('Invalid athlete or intensity.');
  const legacy=estimate(sport,profile,weight,intensity);
  const lt2=thresholdIntensity(sport,profile,weight,profile.lt2);
  const lt1=thresholdIntensity(sport,profile,weight,profile.lt1);
  if (![lt1,lt2].every(Number.isFinite) || !(lt1>0 && lt1<lt2)) return unavailable('Correct LT1/LT2 before estimating fuel use.');
  if (!Number.isFinite(legacy.percent) || legacy.percent>=100-EPS)
    return unavailable('At or above modeled VO₂max: oxygen-equivalent demand is not actual uptake.');
  if (intensity>=lt2-EPS) return unavailable('At or above configured LT2: steady-state gas exchange is too uncertain for this prototype.');
  let stage, source;
  if(config.mode==='example') {
    stage=interpolate(EXAMPLE_CURVE,legacy.percent);
    source='Illustrative RER curve';
    if (!stage) return unavailable('Outside illustrative RER range (20–95% VO₂max).');
  } else if(config.mode==='manual') {
    stage={rer:config.rer}; source='Assumed RER at selected effort';
  } else if(config.mode==='lab') {
    if(config.error) return unavailable(config.error);
    stage=interpolate(config.points,intensity);
    if(!stage) return unavailable('Outside measured workload range. Add steady-state stages; no extrapolation.');
    source=stage.exact?'Measured stage RER':'Interpolated stage RER';
  } else return unavailable('Choose an RER source.');
  const vo2=stage.vo2??legacy.absolute;
  if (!Number.isFinite(vo2) || vo2*1000/weight>=profile.max-EPS) return unavailable('Fuel-layer VO₂ reaches configured VO₂max; check lab and athlete settings.');
  const result=oxidation(vo2,stage.rer,legacy.minutes);
  if(!result.available) return result;
  return {...result,source,vo2Source:stage.vo2===undefined?'Modeled oxygen demand':stage.exact?'Measured stage VO₂':'Interpolated stage VO₂',minutes:legacy.minutes,legacyKcalHour:legacy.kcalHour,legacyTotal:legacy.total};
}
