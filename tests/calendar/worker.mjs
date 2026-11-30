// Cadenza calendar service — Cloudflare Pages advanced mode (also Worker compatible).
// Deployment-specific constants: never infer the database from a request.
const PROJECT = 'quatuorsync';
const DB = 'https://quatuorsync-default-rtdb.firebaseio.com';
const PUBLIC_URL = 'https://cadenza-calendar-dev.pages.dev';
const ORIGINS = new Set(["https://dev.cadenzaapp.ch"]);
const ID = /^[A-Za-z0-9_-]{1,100}$/;
const TOKEN = /^[a-f0-9]{64}$/;
const encoder = new TextEncoder();
const hex = bytes => Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
const hash = async token => hex(await crypto.subtle.digest('SHA-256', encoder.encode(token)));
const labels = {
  fr: { rehearsal:'Répétition', cours:'Cours', concert:'Concert', program:'Programme', sound:'Raccord', dress:'Tenue', notes:'Notes' },
  de: { rehearsal:'Probe', cours:'Unterricht', concert:'Konzert', program:'Programm', sound:'Anspielprobe', dress:'Kleidung', notes:'Notizen' },
  en: { rehearsal:'Rehearsal', cours:'Lesson', concert:'Concert', program:'Programme', sound:'Soundcheck', dress:'Dress code', notes:'Notes' }
};
const headers = {'Cache-Control':'private, no-store, max-age=0','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow','Referrer-Policy':'no-referrer'};
function response(body, status=200, extra={}) { return new Response(body, {status, headers:{...headers,...extra}}); }
function json(body, status=200, origin) { return response(JSON.stringify(body),status,{'Content-Type':'application/json; charset=utf-8',...(origin ? {'Access-Control-Allow-Origin':origin,'Vary':'Origin'} : {})}); }
// Service account credentials remain in Cloudflare secrets, never in the browser.
let cachedAccess, pendingAccess;
const b64url = input => {
  const bytes = typeof input === 'string' ? encoder.encode(input) : new Uint8Array(input);
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
};
async function accessToken(env) {
  const email=env.FIREBASE_CLIENT_EMAIL, privateKey=env.FIREBASE_PRIVATE_KEY;
  if(typeof email!=='string'||!email.endsWith(`@${PROJECT}.iam.gserviceaccount.com`)||typeof privateKey!=='string')throw new Error('invalid_service_config');
  if(cachedAccess?.email===email&&cachedAccess.until>Date.now())return cachedAccess.token;
  if(pendingAccess?.email===email)return pendingAccess.promise;
  const promise=(async()=>{
    const now=Math.floor(Date.now()/1000);
    const jwt=b64url(JSON.stringify({alg:'RS256',typ:'JWT'}))+'.'+b64url(JSON.stringify({iss:email,scope:'https://www.googleapis.com/auth/firebase.database https://www.googleapis.com/auth/userinfo.email',aud:'https://oauth2.googleapis.com/token',iat:now,exp:now+3600}));
    const pem=privateKey.replace(/\\n/g,'\n').replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s+/g,'');
    const key=await crypto.subtle.importKey('pkcs8',Uint8Array.from(atob(pem),c=>c.charCodeAt(0)),{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['sign']);
    const signature=await crypto.subtle.sign('RSASSA-PKCS1-v1_5',key,encoder.encode(jwt));
    const res=await fetch('https://oauth2.googleapis.com/token',{method:'POST',body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion:jwt+'.'+b64url(signature)}),signal:AbortSignal.timeout(10000)});
    if(!res.ok)throw new Error('oauth_unavailable');
    const data=await res.json();if(typeof data.access_token!=='string'||!Number.isFinite(Number(data.expires_in)))throw new Error('oauth_invalid');
    cachedAccess={email,token:data.access_token,until:Date.now()+Math.max(0,Math.min(Number(data.expires_in),3600)-120)*1000};
    return data.access_token;
  })();
  pendingAccess={email,promise};try{return await promise;}finally{if(pendingAccess?.promise===promise)pendingAccess=null;}
}
async function dbRead(env,path) {
  const token=await accessToken(env);
  const res=await fetch(`${DB}/${path}.json`, {headers:{Accept:'application/json',Authorization:`Bearer ${token}`},signal:AbortSignal.timeout(10000)});
  if (!res.ok) throw new Error('firebase_unavailable');
  return res.json();
}
const memberExists = async (env,ensembleId,memberId) => (await dbRead(env,`ensembles/${ensembleId}/members/${memberId}/id`)) === memberId;
// Google verifies the ID token using the project's Firebase Auth API; decoded claims
// are checked for project isolation only, and never trusted before verification.
async function authenticatedUid(request,env) {
  const token=request.headers.get('Authorization')?.match(/^Bearer ([A-Za-z0-9_.-]{1,8192})$/)?.[1];
  if(!token)return null;
  let claims;try{const parts=token.split('.');if(parts.length!==3)return null;claims=JSON.parse(atob(parts[1].replace(/-/g,'+').replace(/_/g,'/')));}catch{return null;}
  if(claims.aud!==PROJECT||claims.iss!==`https://securetoken.google.com/${PROJECT}`||!ID.test(claims.sub||'')||!Number.isFinite(claims.exp)||claims.exp<=Date.now()/1000)return null;
  if(!env.FIREBASE_WEB_API_KEY)throw new Error('auth_config_missing');
  const res=await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(env.FIREBASE_WEB_API_KEY)}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({idToken:token}),signal:AbortSignal.timeout(10000)});
  if(res.status===400||res.status===401||res.status===403)return null;
  if(!res.ok)throw new Error('auth_unavailable');
  const user=(await res.json()).users?.[0];
  return user?.localId===claims.sub&&user.emailVerified===true&&user.disabled!==true?user.localId:null;
}
async function ownsMember(env,uid,ens,mid) {
  const [owner,membership,exists]=await Promise.all([dbRead(env,`profileOwners/${ens}/${mid}`),dbRead(env,`accounts/${uid}/memberships/${ens}`),memberExists(env,ens,mid)]);
  return owner===uid&&membership===mid&&exists;
}
const escapeICS = v => String(v ?? '').replace(/\r\n|\r|\n/g,'\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g,'').replace(/\\/g,'\\\\').replace(/\n/g,'\\n').replace(/;/g,'\\;').replace(/,/g,'\\,');
function fold(line) {
  let out='', length=0;
  for (const c of line) { const n=encoder.encode(c).length; if (length+n>75) {out+='\r\n ';length=1;} out+=c;length+=n; }
  return out;
}
const utcStamp = value => new Date(value).toISOString().replace(/[-:]/g,'').replace(/\.\d{3}Z$/,'Z');
const zurich = new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Zurich',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
function localParts(ms) { const p=Object.fromEntries(zurich.formatToParts(ms).map(x=>[x.type,x.value])); return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`; }
// Convert Zurich local times to UTC, including DST. At the repeated autumn hour,
// prefer the first occurrence. A nonexistent spring time is rejected.
function toUTC(date,time) {
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date||'') || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time||'')) return null;
  const target=`${date}T${time}`, naive=Date.parse(`${target}:00Z`);
  if(!Number.isFinite(naive)||new Date(naive).toISOString().slice(0,16)!==target||Number(date.slice(0,4))<1900||Number(date.slice(0,4))>2100) return null;
  for(const offset of [2,1]) {const ms=naive-offset*3600000;if(localParts(ms)===target)return ms;}
  return null;
}
function eventStamp(event) { const n=Number(event.updatedAt || event.createdAt || 0); return Number.isFinite(n)&&n>=0&&n<=4102444800000 ? n : 0; }
export function buildCalendar(ensembleId,name,events,lang='fr') {
  const l=labels[lang]||labels.fr;
  const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Cadenza//Agenda abonnement//EN','CALSCALE:GREGORIAN','METHOD:PUBLISH',`X-WR-CALNAME:${escapeICS(name || 'Cadenza')}`,'X-WR-TIMEZONE:Europe/Zurich','REFRESH-INTERVAL;VALUE=DURATION:PT1H','X-PUBLISHED-TTL:PT1H'];
  for(const [key,e] of Object.entries(events||{}).sort(([a],[b])=>a.localeCompare(b))) {
    if(!ID.test(key)||!e||typeof e!=='object')continue;
    const start=toUTC(e.date,e.startTime),end=toUTC(e.date,e.endTime);
    if(start===null||end===null||end<=start)continue;
    const stamp=eventStamp(e),desc=[[l.sound,e.soundcheckTime],[l.dress,e.dressCode],[l.program,e.program],[l.notes,e.notes]].filter(([,v])=>typeof v==='string'&&v.trim()).map(([k,v])=>`${k}: ${v}`).join('\n');
    const eventLabel=Object.hasOwn(l,e.eventType)&&['rehearsal','cours','concert'].includes(e.eventType)?l[e.eventType]:l.rehearsal;
    lines.push('BEGIN:VEVENT',`UID:${ensembleId}-${key}@cal.cadenzaapp.ch`,`DTSTAMP:${utcStamp(stamp)}`,`LAST-MODIFIED:${utcStamp(stamp)}`,`SEQUENCE:${Math.max(0,Math.floor((stamp-1577836800000)/1000))}`,`DTSTART:${utcStamp(start)}`,`DTEND:${utcStamp(end)}`,`SUMMARY:${escapeICS(`${eventLabel} — ${name || 'Cadenza'}`)}`,`LOCATION:${escapeICS(e.location)}`,`DESCRIPTION:${escapeICS(desc)}`,'STATUS:CONFIRMED','END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n')+'\r\n';
}
export function buildGlobalCalendar(groups,lang='fr') {
  const name={fr:'Cadenza — Mon agenda',en:'Cadenza — My calendar',de:'Cadenza — Mein Kalender'}[lang]||'Cadenza';
  const base=buildCalendar('',name,{},lang);
  const events=groups.map(g=>{const ics=buildCalendar(g.ens,g.name,g.events,lang);const i=ics.indexOf('BEGIN:VEVENT\r\n');return i<0?'':ics.slice(i,ics.lastIndexOf('END:VCALENDAR'));}).join('');
  return base.replace('END:VCALENDAR\r\n',()=>events+'END:VCALENDAR\r\n');
}
// Owner index for recoverable links; raw bearer tokens stay in the private KV,
// never in Firebase or logs. Older hashed-only records can be adopted with their link.
async function canManage(env,uid,record){if(!record)return false;if(record.kind==='global')return record.uid===uid&&!!await dbRead(env,`accounts/${uid}`);return ID.test(record.ensembleId||'')&&ID.test(record.memberId||'')&&(!record.uid||record.uid===uid)&&await ownsMember(env,uid,record.ensembleId,record.memberId);}
async function indexLink(env,uid,token){await env.CALENDAR_TOKENS.put(`owner:${uid}:${await hash(token)}`,token);}
async function listLinks(env,uid){const kv=env.CALENDAR_TOKENS;const prefix=`owner:${uid}:`;let cursor,links=[],pages=0;do{const page=await kv.list({prefix,limit:100,...(cursor?{cursor}:{})});for(let i=0;i<page.keys.length;i+=8){const batch=await Promise.all(page.keys.slice(i,i+8).map(async({name})=>{const token=await kv.get(name);if(!TOKEN.test(token||''))return null;const record=await kv.get(`token:${await hash(token)}`,'json');if(!await canManage(env,uid,record))return null;return {token,kind:record.kind==='global'?'global':'individual',...(record.kind==='global'?{}:{ensembleId:record.ensembleId,memberId:record.memberId})};}));links.push(...batch.filter(Boolean));}cursor=page.list_complete?null:page.cursor;if(++pages>=5&&cursor)throw Error('too_many_links');}while(cursor);return links;}
export default {
 async fetch(request,env) {
  const url=new URL(request.url),origin=request.headers.get('Origin'),method=request.method;
  const api=['/api/subscribe','/api/revoke','/api/subscribe-global','/api/list','/api/adopt'].includes(url.pathname);
  try {
    if(url.pathname==='/'||url.pathname==='/health') return response('Cadenza Calendar — OK\n',200,{'Content-Type':'text/plain; charset=utf-8'});
    if(api) {
      // CORS plus verified Firebase identity and profile ownership.
      if(!ORIGINS.has(origin))return json({error:'origin_denied'},403);
      if(method==='OPTIONS')return response(null,204,{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'Content-Type, Authorization','Vary':'Origin'});
      if(method!=='POST')return json({error:'method'},405,origin);
      if(!env.CALENDAR_TOKENS)return json({error:'not_configured'},503,origin);
      if(!request.headers.get('Content-Type')?.startsWith('application/json'))return json({error:'invalid'},415,origin);
      // Read at most 2 KiB, even if Content-Length is absent.
      const reader=request.body?.getReader();if(!reader)return json({error:'invalid'},400,origin);
      let bytes=0,parts=[];while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>2048){await reader.cancel();return json({error:'invalid'},413,origin);}parts.push(value);}
      let data;try{data=JSON.parse(await new Blob(parts).text());}catch{return json({error:'invalid'},400,origin);}
      if(!data||typeof data!=='object')return json({error:'invalid'},400,origin);
      const uid=await authenticatedUid(request,env);if(!uid)return json({error:'auth_required'},401,origin);
      if(url.pathname==='/api/list')return json({links:await listLinks(env,uid)},200,origin);
      if(url.pathname==='/api/adopt'){if(typeof data.token!=='string'||!TOKEN.test(data.token))return json({error:'invalid'},400,origin);const rec=await env.CALENDAR_TOKENS.get(`token:${await hash(data.token)}`,'json');if(!await canManage(env,uid,rec))return json({ok:false},200,origin);const index=`owner:${uid}:${await hash(data.token)}`;if(await env.CALENDAR_TOKENS.get(index)!==data.token)await indexLink(env,uid,data.token);return json({ok:true,link:{token:data.token,kind:rec.kind==='global'?'global':'individual',...(rec.kind==='global'?{}:{ensembleId:rec.ensembleId,memberId:rec.memberId})}},200,origin);}
      if(url.pathname==='/api/revoke') {
        if(typeof data.token!=='string'||!TOKEN.test(data.token))return json({error:'invalid'},400,origin);
        const key=`token:${await hash(data.token)}`;
        const record=await env.CALENDAR_TOKENS.get(key,'json');
        if(!record)return json({ok:true},200,origin);
        if(record.kind==='global'){if(record.uid!==uid)return json({error:'forbidden'},403,origin);await env.CALENDAR_TOKENS.delete(key);await env.CALENDAR_TOKENS.delete(`owner:${uid}:${await hash(data.token)}`);return json({ok:true},200,origin);}
        if(!ID.test(record.ensembleId||'')||!ID.test(record.memberId||'')||(record.uid&&record.uid!==uid))return json({error:'forbidden'},403,origin);
        if(!await ownsMember(env,uid,record.ensembleId,record.memberId))return json({error:'forbidden'},403,origin);
        await env.CALENDAR_TOKENS.delete(key);await env.CALENDAR_TOKENS.delete(`owner:${uid}:${await hash(data.token)}`);
        return json({ok:true},200,origin);
      }
      if(url.pathname==='/api/subscribe-global'){
        if(!await dbRead(env,`accounts/${uid}`))return json({error:'account_missing'},409,origin);
        const token=hex(crypto.getRandomValues(new Uint8Array(32))),lang=Object.hasOwn(labels,data.language)?data.language:'fr';
        if(env.CREATE_LIMITER && !(await env.CREATE_LIMITER.limit({key:request.headers.get('CF-Connecting-IP')||'unknown'})).success)return json({error:'rate_limited'},429,origin);
        await env.CALENDAR_TOKENS.put(`token:${await hash(token)}`,JSON.stringify({kind:'global',uid,lang}),{metadata:{kind:'global',createdAt:Date.now()}});
        await indexLink(env,uid,token);
      return json({token,url:`${PUBLIC_URL}/${token}.ics`},201,origin);
      }
      const {ensembleId,memberId}=data;
      if(typeof ensembleId!=='string'||typeof memberId!=='string'||!ID.test(ensembleId)||!ID.test(memberId))return json({error:'invalid'},400,origin);
      // Verify both sides of the account-to-profile link.
      if(!await ownsMember(env,uid,ensembleId,memberId))return json({error:'member_missing'},403,origin);
      // Optional Cloudflare rate-limit binding if supported by the chosen deployment.
      if(env.CREATE_LIMITER && !(await env.CREATE_LIMITER.limit({key:request.headers.get('CF-Connecting-IP')||'unknown'})).success)return json({error:'rate_limited'},429,origin);
      const token=hex(crypto.getRandomValues(new Uint8Array(32)));
      const lang=Object.hasOwn(labels,data.language)?data.language:'fr';
      await env.CALENDAR_TOKENS.put(`token:${await hash(token)}`,JSON.stringify({ensembleId,memberId,lang,uid}),{metadata:{ensembleId,memberId,createdAt:Date.now()}});
      await indexLink(env,uid,token);
      return json({token,url:`${PUBLIC_URL}/${token}.ics`},201,origin);
    }
    const m=url.pathname.match(/^\/([a-f0-9]{64})\.ics$/);
    if(!m||!['GET','HEAD'].includes(method))return response('Not found',404);
    if(!env.CALENDAR_TOKENS)return response('Calendar unavailable',503);
    const record=await env.CALENDAR_TOKENS.get(`token:${await hash(m[1])}`,'json');
    if(record?.kind==='global'){
      if(!ID.test(record.uid||''))return response('Not found',404);
      const account=await dbRead(env,`accounts/${record.uid}`);
      if(!account)return response('Not found',404);
      const memberships=Object.entries(account.memberships||{}).filter(([ens,mid])=>ID.test(ens)&&typeof mid==='string'&&ID.test(mid));
      // Bounded concurrency; do not silently drop events after a transient Firebase error.
      const groups=[];for(let i=0;i<memberships.length;i+=8){const batch=await Promise.all(memberships.slice(i,i+8).map(async ([ens,mid])=>{
        const [owner,group]=await Promise.all([dbRead(env,`profileOwners/${ens}/${mid}`),dbRead(env,`ensembles/${ens}`)]);
        return owner===record.uid&&group?.members?.[mid]?.id===mid&&typeof group.name==='string'?{ens,name:group.name,events:group.rehearsals}:null;
      }));groups.push(...batch.filter(Boolean));}
      const ics=buildGlobalCalendar(groups,record.lang);
      return response(method==='HEAD'?null:ics,200,{'Content-Type':'text/calendar; charset=utf-8','Content-Disposition':'inline; filename="cadenza-global.ics"'});
    }
    if(!record||!ID.test(record.ensembleId||'')||!ID.test(record.memberId||''))return response('Not found',404);
    const owner=record.uid||await dbRead(env,`profileOwners/${record.ensembleId}/${record.memberId}`);
    if(owner ? owner==='__deleted__'||!ID.test(owner)||!await ownsMember(env,owner,record.ensembleId,record.memberId) : !await memberExists(env,record.ensembleId,record.memberId))return response('Not found',404);
    const base=`ensembles/${record.ensembleId}`;
    const [name,events]=await Promise.all([dbRead(env,`${base}/name`),dbRead(env,`${base}/rehearsals`)]);
    if(typeof name!=='string')return response('Not found',404);
    const ics=buildCalendar(record.ensembleId,name,events,record.lang);
    return response(method==='HEAD'?null:ics,200,{'Content-Type':'text/calendar; charset=utf-8','Content-Disposition':'inline; filename="cadenza.ics"'});
  } catch (_) {
    // Never log subscription URLs, tokens, Firebase records or exception details.
    return api ? json({error:'service_unavailable'},503,ORIGINS.has(origin)?origin:undefined) : response('Calendar temporarily unavailable',503);
  }
 }
};
