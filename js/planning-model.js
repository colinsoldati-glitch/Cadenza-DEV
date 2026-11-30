// Pure planning helpers. Confirmed events and proposals are deliberately distinct.
export const isoLocal=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
export function addDays(iso,n){const d=new Date(iso+'T12:00:00');d.setDate(d.getDate()+n);return isoLocal(d);}
export function weekStart(iso){const d=new Date(iso+'T12:00:00');return addDays(iso,-((d.getDay()+6)%7));}
const minutes=t=>/^([01]\d|2[0-3]):[0-5]\d$/.test(t||'')?Number(t.slice(0,2))*60+Number(t.slice(3)):null;
export function interval(e){const a=minutes(e.startTime),b=minutes(e.endTime);if(a!==null&&b!==null&&b>a)return [a,b];if(e.timeMode==='day')return [0,1440];return null;}
export function overlaps(a,b){if(a.date!==b.date)return false;const x=interval(a),y=interval(b);return !!(x&&y&&x[0]<y[1]&&y[0]<x[1]);}
export function conflictKeys(events){const keys=new Set();const byDay=new Map();for(const e of events){const day=byDay.get(e.date)||[];for(const other of day)if(overlaps(e,other)){keys.add(`${e.ens}/${e.id}`);keys.add(`${other.ens}/${other.id}`);}day.push(e);byDay.set(e.date,day);}return keys;}
export function voteAdvice(p,events,absences){const absent=Object.values(absences||{}).some(a=>a.startDate<=p.date&&a.endDate>=p.date);const clashes=events.filter(e=>overlaps(p,e));const uncertain=!interval(p)&&events.some(e=>e.date===p.date);return {absent,clashes,uncertain};}
export function groupOrder(data,prefs={}){return [...data].sort((a,b)=>Number(!!prefs[b.id]?.favorite)-Number(!!prefs[a.id]?.favorite)||String(a.d.name).localeCompare(String(b.d.name)));}
export function offlineProjection(events,now=Date.now()){return {savedAt:now,events:events.slice(0,250).map(({date,startTime,endTime,ensemble,eventType,location})=>({date,startTime,endTime,ensemble,eventType,location}))};}
