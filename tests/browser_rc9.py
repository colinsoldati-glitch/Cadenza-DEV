from playwright.sync_api import sync_playwright
from pathlib import Path
from datetime import date,timedelta
import json, tempfile
root=Path(__file__).resolve().parent.parent
output=Path(tempfile.mkdtemp(prefix='cadenza-rc8-ui-'))
# Entirely in-memory simulation: no production or external requests. The localhost guard is unit-tested separately.
today=date.today();ds=lambda n:str(today+timedelta(days=n)); fixture={'accounts':{'u':{'memberships':{'g1':'a','g2':'b'},'absences':{'a1':{'id':'a1','startDate':ds(2),'endDate':ds(3),'reason':'Test'}},'colors':{'g1':'#527eaf'}}},'profileOwners':{'g1':{'a':'u'},'g2':{'b':'u'}},'ensembles':{}}
for i,mid in [(1,'a'),(2,'b')]:
 fixture['ensembles'][f'g{i}']={'id':f'g{i}','name':['Quatuor Lumière','Duo Harmonie'][i-1],'formation':'Quatuor','members':{mid:{'id':mid,'name':'Camille','instrument':'Violon','pushEnabled':False},'other':{'id':'other','name':'Autre','instrument':'Violon'}},'rehearsals':{f'e{i}':{'id':f'e{i}','date':ds(2),'startTime':'14:00','endTime':'17:00','location':'Sion','eventType':'rehearsal','program':'Haydn','createdAt':1}},'polls':{f'p{i}{n}':{'id':f'p{i}{n}','date':ds(2+n),'timeMode':'exact','startTime':'14:00','endTime':'17:00','location':'Sion','votes':{},'eventType':'rehearsal','createdBy':'Camille'} for n in range(3)}}
mods={
'firebase-app.js': 'export const initializeApp=c=>c;',
'firebase-auth.js': '''const u={uid:'u',email:'camille@example.test',emailVerified:true,displayName:'Camille',getIdToken:async()=> 'mock',reload:async()=>{}};const auth={currentUser:u};export const getAuth=()=>auth;export const onAuthStateChanged=(a,cb)=>{setTimeout(()=>cb(a.currentUser),50);return ()=>{};};export const updateProfile=async(u,d)=>Object.assign(u,d);export const signOut=async a=>{a.currentUser=null};export const createUserWithEmailAndPassword=async()=>({user:u}),signInWithEmailAndPassword=async()=>({user:u}),sendEmailVerification=async()=>{},sendPasswordResetEmail=async()=>{},updatePassword=async()=>{},verifyBeforeUpdateEmail=async()=>{},reauthenticateWithCredential=async()=>{},EmailAuthProvider={credential:()=>({})},deleteUser=async()=>{};''',
'firebase-database.js': 'const data='+json.dumps(fixture)+''';const subs=[];function val(p){if(p==='.info/connected')return true;return p.split('/').filter(Boolean).reduce((o,k)=>o?.[k],data)??null;}const snap=p=>({val:()=>structuredClone(val(p)),exists:()=>val(p)!==null,key:p.split('/').pop()});export const getDatabase=()=>data,ref=(db,p='')=>p,get=async p=>snap(p);export function onValue(p,cb){const sub={p,cb};subs.push(sub);queueMicrotask(()=>cb(snap(p)));return ()=>{let i=subs.indexOf(sub);if(i>=0)subs.splice(i,1);};}function write(p,v){let keys=p.split('/').filter(Boolean),last=keys.pop(),o=data;for(const k of keys)o=o[k]??={};if(v===null)delete o[last];else o[last]=v;}function notify(){for(const {p,cb} of [...subs])queueMicrotask(()=>cb(snap(p)));}export const set=async(p,v)=>{write(p,v);notify();},remove=async p=>set(p,null),update=async(p,v)=>{for(const [k,x] of Object.entries(v))write([p,k].filter(Boolean).join('/'),x);notify();},runTransaction=async(p,f)=>{const x=f(structuredClone(val(p)));if(x===undefined)return {committed:false};await set(p,x);return {committed:true,snapshot:snap(p)};};''',
'firebase-messaging.js':'export const isSupported=async()=>false,getMessaging=()=>null,getToken=async()=>null,onMessage=()=>{},deleteToken=async()=>true;'
}
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox','--disable-dev-shm-usage'],timeout=10000)
 ctx=b.new_context(viewport={'width':390,'height':844},service_workers='block');page=ctx.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.on('console',lambda m:print('CONSOLE',m.text) if m.type=='error' else None)
 import re,base64
 sources={f.name:f.read_text() for f in (root/'js').glob('*.js') if f.name not in ['offline-entry.js','offline-page.js']};sources.update(mods);sources['config.js']=sources['config.js'].replace('!allowedDevHosts.has(location.hostname) || window.CADENZA_DEV !== true ||','window.CADENZA_DEV !== true ||')
 sources["config.js"]=sources["config.js"].replace("import.meta.url", "'https://dev.cadenzaapp.ch/js/config.js'")
 html=(root/'app/index.html').read_text();html=re.sub(r'<script\b[^>]*>.*?</script>','',html,flags=re.S);html=html.replace('<link rel="stylesheet" href="./styles.css" />','<style>'+(root/'styles.css').read_text()+'</style>');page.set_content(html)
 page.evaluate("""()=>{window.CADENZA_DEV=true;document.documentElement.dataset.environment='dev';let items={cadenza_language_v1:"fr"};Object.defineProperty(window,'localStorage',{value:{getItem:k=>items[k]??null,setItem:(k,v)=>items[k]=String(v),removeItem:k=>delete items[k]}});window.fetch=async()=>new Response(JSON.stringify({links:[]}));window.confirm=()=>true;}""")
 page.evaluate(r"""async sources=>{const urls={};function url(name){if(urls[name])return urls[name];let text=sources[name].replace(/(from\s+)["']([^"']+)["']/g,(_,prefix,dep)=>prefix+'"'+url(dep.split('/').pop())+'"');return urls[name]=URL.createObjectURL(new Blob([text],{type:'text/javascript'}));}await import(url('app.js'));}""",sources)
 page.wait_for_selector('#view-home:not(.hidden)',timeout=10000);page.wait_for_timeout(300)
 page.locator('#nav-groups').click();page.locator('#groups-list .hub-group').first.click();page.wait_for_selector('#view-agenda:not(.hidden)');page.wait_for_timeout(200)
 assert page.locator('.agenda-summary').count()==0
 assert page.locator('#view-agenda .agenda-next .rc9-event-expanded').is_hidden()
 page.screenshot(path=str(output/'rc9-agenda.png'))
 page.locator('#view-agenda .agenda-next [data-expand-reh]').click();assert page.locator('#view-agenda .agenda-next .agenda-actions').is_visible();assert 'Haydn' in page.locator('#view-agenda .agenda-next').inner_text()
 page.locator('.rc9-route summary').click();assert page.locator('.rc9-route a').count()==2;assert page.locator('.rc9-route a').first.is_visible();page.screenshot(path=str(output/'rc9-details.png'))
 page.locator('#view-agenda .agenda-next [data-expand-reh]').click();assert page.locator('#view-agenda .agenda-next .rc9-event-expanded').is_hidden()
 page.locator('#rc9-agenda-filter').select_option('concert');assert page.locator('#agenda-list .agenda-event').count()==0;page.locator('#rc9-agenda-filter').select_option('all');assert page.locator('#agenda-list .agenda-event').count()==1
 page.locator('#btn-invite-top').click();assert page.locator('#rc9-ensemble-calendar').is_visible();page.locator('#rc9-ensemble-calendar').click();assert page.locator('#modal-calendar-sync').is_visible();page.evaluate("document.querySelector('#modal-calendar-sync').classList.remove('open')")
 page.locator('[data-tab=avail]').click();assert page.locator('.rc9-poll-overview [data-start-quick]').is_visible();assert page.locator('[data-avail-view=table]').is_visible();assert page.locator('#btn-avail-archives').is_visible();page.screenshot(path=str(output/'rc9-polls.png'))
 page.locator('[data-tab=ensemble]').click();assert page.locator('#rc9-invite').is_visible();page.locator('.rc9-disclosure summary').click();assert page.locator('#ensemble-manager-panel').is_visible();page.locator('.rc9-disclosure summary').click();page.screenshot(path=str(output/'rc9-members.png'))
 for width in [320,390,768,1440]:
  page.set_viewport_size({'width':width,'height':844})
  for tab in ['agenda','avail','ensemble']:
   page.locator(f'[data-tab={tab}]').click();page.wait_for_timeout(80)
   assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1'),(width,tab)
 assert not errors,errors
 print('RC9 internal routes passed; browser errors:',errors)
 b.close()
print('Screenshots:',output)
