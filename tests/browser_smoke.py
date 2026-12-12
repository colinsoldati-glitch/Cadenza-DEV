from playwright.sync_api import sync_playwright
from browser_support import launch_chromium, fixture_html
from pathlib import Path
from datetime import date,timedelta
import json, tempfile
root=Path(__file__).resolve().parent.parent
output=Path(tempfile.mkdtemp(prefix='cadenza-rc10-ui-'))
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
 b=launch_chromium(p)
 ctx=b.new_context(viewport={'width':390,'height':844},service_workers='block');page=ctx.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.on('console',lambda m:print('CONSOLE',m.text) if m.type=='error' else None)
 import re,base64
 sources={f.name:f.read_text() for f in (root/'js').glob('*.js') if f.name not in ['offline-entry.js','offline-page.js']};sources.update(mods);sources['config.js']=sources['config.js'].replace('!allowedDevHosts.has(location.hostname) || window.CADENZA_DEV !== true ||','window.CADENZA_DEV !== true ||')
 sources["config.js"]=sources["config.js"].replace("import.meta.url", "'https://dev.cadenzaapp.ch/js/config.js'")
 html=fixture_html(root);page.set_content(html)
 page.evaluate("""()=>{window.CADENZA_DEV=true;document.documentElement.dataset.environment='dev';let items={cadenza_language_v1:"fr"};Object.defineProperty(window,'localStorage',{value:{getItem:k=>items[k]??null,setItem:(k,v)=>items[k]=String(v),removeItem:k=>delete items[k]}});window.fetch=async()=>new Response(JSON.stringify({links:[]}));window.confirm=()=>true;}""")
 page.evaluate(r"""async sources=>{const urls={};function url(name){if(urls[name])return urls[name];let text=sources[name].replace(/(from\s+)["']([^"']+)["']/g,(_,prefix,dep)=>prefix+'"'+url(dep.split('/').pop())+'"');return urls[name]=URL.createObjectURL(new Blob([text],{type:'text/javascript'}));}await import(url('app.js'));}""",sources)
 page.wait_for_selector('#view-home:not(.hidden)',timeout=10000);page.wait_for_timeout(300)
 assert page.locator('#account-pending button').count()==3
 assert page.locator('#home-week [data-week-day]').count()==7
 page.locator('#open-create').click()
 assert page.locator('#quick-create[open]').is_visible()
 page.keyboard.press('Escape')
 assert page.locator('#quick-create').is_hidden()
 page.locator('#open-create').click()
 page.select_option('#quick-group','g2')
 page.locator('#quick-create [data-action=event]').click()
 page.wait_for_selector('#modal-rehearsal.open')
 assert page.locator('#header-group').input_value()=='g2'
 page.locator('#reh-type-holder [data-etype=concert]').click()
 assert page.locator('#reh-type-holder [aria-pressed=true]').get_attribute('data-etype')=='concert'
 page.locator('[data-close=modal-rehearsal]').click()
 page.locator('#nav-home').click()
 page.wait_for_selector('#home-next [data-event-detail]')
 page.screenshot(path=str(output/'home.png'),full_page=True)
 exact=page.locator('#home-next [data-event-detail]').get_attribute('data-event-detail');page.locator('#home-next [data-event-detail]').click();page.wait_for_selector('#rc8-event-dialog[open]');assert 'Haydn' in page.locator('#rc8-event-content').inner_text();page.screenshot(path=str(output/'event-detail.png'));page.locator('[data-open-exact]').click();page.wait_for_selector('#agenda-list [data-event-id] .agenda-actions');assert page.locator(f'#agenda-list [data-event-id={exact}] .agenda-actions').is_visible();page.locator('#btn-open-rehearsal').click();page.locator('#reh-date').fill(ds(5));page.evaluate('window.confirm=()=>false');page.locator('[data-close=modal-rehearsal]').click();assert page.locator('#modal-rehearsal.open').is_visible();page.evaluate('window.confirm=()=>true');page.locator('[data-close=modal-rehearsal]').click();assert page.locator('#modal-rehearsal').is_hidden();page.locator('#nav-home').click()

 page.locator('#home-all-polls').click();assert page.locator('#account-pending button').count()==6
 page.locator('#account-pending button').first.click();page.wait_for_selector('#modal-poll-detail.open');assert page.locator('#poll-detail-content .rc6-warning').is_visible();page.keyboard.press('Escape');page.locator('#nav-home').click();
 page.locator('#nav-global-agenda').click();page.locator('[data-calendar-view=week]').click();assert page.locator('#week-grid').is_visible()
 # The fixture is two days in the future. On weekends it falls in the next week.
 if today.weekday()>=5:page.locator('#month-next').click()
 page.locator('#week-grid [data-day="'+ds(2)+'"]').click()
 page.screenshot(path=str(output/'week.png'),full_page=True);page.locator('.rc6-filter summary').click();page.screenshot(path=str(output/'filters.png'));assert page.locator('#agenda-filter').evaluate('(e)=>e.getBoundingClientRect().width>200');page.locator('#filter-none').click();assert page.locator('[data-filter-group]:checked').count()==0;page.locator('#filter-all').click();assert page.locator('[data-filter-group]:checked').count()==2;page.locator('[data-filter-group=g1]').uncheck();page.locator('#agenda-show-polls').check();assert page.locator('#week-grid .proposed').count()>0;assert page.locator('#week-grid [data-account-open=g1]').count()==0;page.locator('#filter-all').click();page.locator('.rc6-filter summary').click()
 page.locator('[data-calendar-view=month]').click();assert page.locator('#account-events .rc6-map-links').count()==0;page.screenshot(path=str(output/'agenda.png'));assert page.locator('#month-grid .rc8-proposed-dot').count()>0;page.locator('#month-grid [data-day]').first.click();page.locator('#agenda-date-absence').click();assert page.locator('#global-absence-panel').is_visible();assert page.locator('#account-start').input_value()
 page.locator('#nav-groups').click();page.locator('.rc6-group-options summary').first.click();page.locator('[data-group-favorite]').first.check();page.wait_for_timeout(300);page.screenshot(path=str(output/'groups.png'),full_page=True)
 page.locator('#nav-account').click();page.screenshot(path=str(output/'account.png'),full_page=True);page.locator('[data-account-page=appearance]').click();page.locator('#account-theme').select_option('dark');assert page.locator('html').get_attribute('data-theme')=='dark';page.locator('#account-back').click();page.locator('[data-account-page=storage]').click();page.locator('#account-offline').check();page.wait_for_timeout(200);assert page.evaluate('!!localStorage.getItem("cadenza_rc6_offline")');page.locator('#account-offline-clear').click();assert not page.evaluate('!!localStorage.getItem("cadenza_rc6_offline")');page.locator('#nav-home').click();page.locator('#home-all-polls').click();page.wait_for_timeout(1800);page.set_viewport_size({'width':1440,'height':900});page.screenshot(path=str(output/'desktop.png'),full_page=True);print('BROWSER errors:',errors);assert not errors,errors
 # End-to-end form round trip in the mocked database.
 page.locator('#nav-groups').click();page.locator('#groups-join').click();page.locator('#rc8-create').click();page.locator('#create-ensemble-name').fill('Ensemble personnalisé');page.locator('#create-formation').select_option('__custom__');assert page.locator('#create-formation-custom').is_visible();page.locator('#create-formation-custom').fill('Orchestre symphonique');page.locator('#create-member-name').fill('Camille');page.locator('#create-member-instrument').fill('Violon');page.locator('#btn-submit-create').click();page.wait_for_selector('#modal-invite.open');page.evaluate("document.querySelector('#modal-invite').classList.remove('open')");page.locator('[data-tab=ensemble]').click();page.locator('#ensemble-tab-settings').click();page.locator('#btn-open-edit-ensemble').click();assert page.locator('#edit-ensemble-formation').input_value()=='__custom__';assert page.locator('#edit-ensemble-formation-custom').input_value()=='Orchestre symphonique';page.locator('#edit-ensemble-formation-custom').fill('Chœur mixte');page.locator('#form-edit-ensemble button[type=submit]').click();page.wait_for_selector('#modal-edit-ensemble.open',state='hidden');page.locator('#btn-open-edit-ensemble').click();assert page.locator('#edit-ensemble-formation-custom').input_value()=='Chœur mixte';assert not errors,errors
 # Guest state: exercise real sign-in UI against simulated Firebase Auth.
 guest=ctx.new_page();guest_errors=[];guest.on('pageerror',lambda e:guest_errors.append(str(e)));guest.set_viewport_size({'width':390,'height':844});guest.set_content(html)
 guest.evaluate("""()=>{window.CADENZA_DEV=true;document.documentElement.dataset.environment='dev';let items={cadenza_language_v1:'fr'};Object.defineProperty(window,'localStorage',{value:{getItem:k=>items[k]??null,setItem:(k,v)=>items[k]=String(v),removeItem:k=>delete items[k]}});window.fetch=async()=>new Response(JSON.stringify({links:[]}));}""")
 guest_sources=dict(sources);guest_sources['firebase-auth.js']=mods['firebase-auth.js'].replace('const auth={currentUser:u}','const auth={currentUser:null}')
 guest.evaluate(r"""async sources=>{const urls={};function url(name){if(urls[name])return urls[name];let text=sources[name].replace(/(from\s+)["']([^"']+)["']/g,(_,prefix,dep)=>prefix+'"'+url(dep.split('/').pop())+'"');return urls[name]=URL.createObjectURL(new Blob([text],{type:'text/javascript'}));}await import(url('app.js'));}""",guest_sources)
 guest.wait_for_selector('#view-auth:not(.hidden)');guest.screenshot(path=str(output/'login.png'));guest.locator('#auth-password-toggle').click();assert guest.locator('#auth-password').get_attribute('type')=='text';guest.locator('#auth-register').click();assert guest.locator('#auth-heading').inner_text()=='Créer un compte';assert guest.locator('#auth-reset').is_hidden();assert guest.locator('#auth-password').get_attribute('autocomplete')=='new-password';guest.screenshot(path=str(output/'signup.png'));guest.locator('#auth-register').click();assert guest.locator('#auth-reset').is_visible();guest.locator('#auth-email').fill('camille@example.test');guest.locator('#auth-reset').click();assert 'réinitialisation' in guest.locator('#auth-status').inner_text();assert not guest_errors,guest_errors
 page.locator('[data-close=modal-edit-ensemble]').click();page.locator('#nav-home').click();page.wait_for_timeout(100)
 for width in [320,390,768,1440]:
  page.set_viewport_size({'width':width,'height':844})
  for nav in ['home','global-agenda','groups','account']:
   page.locator('#nav-'+nav).click();page.wait_for_timeout(80)
   assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1'),(width,nav)
 page.set_viewport_size({'width':390,'height':844});page.locator('#nav-groups').click();page.locator('#groups-list .hub-group').first.click();page.wait_for_selector('#view-agenda:not(.hidden)');page.locator('[data-tab=avail]').click();page.screenshot(path=str(output/'polls.png'),full_page=True);page.locator('#btn-invite-top').click();assert page.locator('#ensemble-panel-settings').is_visible();assert page.locator('#toggle-auto-remind-eve').is_visible();page.screenshot(path=str(output/'group-settings.png'),full_page=True);assert not errors,errors
 print('RC8 extra paths passed: filters, custom formation, auth UI; browser errors:',errors+guest_errors)
 b.close()
print("Screenshots:",output)
