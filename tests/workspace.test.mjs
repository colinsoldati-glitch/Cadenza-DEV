import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import vm from 'node:vm';

const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const load = name => import('data:text/javascript;base64,' + Buffer.from(read('js/' + name)).toString('base64'));
const planning = await load('planning-model.js');
const {translations} = await load('translations.js');
const source = read('js/workspace.js').replace(/^import .*;$/gm,'').replace(/^export /gm,'');
const escapeSource = read('js/config.js').match(/^export const esc = .*$/m)[0].slice(7);
const { isoLocal, weekStart, addDays } = planning;

// Exercise the same renderer as the app with a DOM limited to its interaction contract.
function setup(lang='fr') {
  const nodes = {};
  const $ = id => nodes[id] ??= {
    listeners:{},
    addEventListener(name, fn) { this.listeners[name] = fn; },
    replaceChildren(...opts) { this.options = opts; },
    showModal() { this.open = true; },
    close() { this.open = false; }
  };
  const ctx = {
    ...planning, $, state:{session:{ensembles:{a:{ensembleName:'Trio'},b:{ensembleName:'Duo'}},activeEnsembleId:'b'}},
    Option: class {constructor(text,value){this.text=text;this.value=value;}},
    document:{querySelector:()=>({}),querySelectorAll:()=>[],addEventListener(){}},
    locale: {fr:'fr-FR',de:'de-CH',en:'en-GB'}[lang],
    t: s => (lang==='fr' ? s : translations[s]?.[lang==='de'?0:1] || s),
    getEventMeta: () => ({label:'Répétition'}), localizeLocation:s=>s,
  };
  vm.runInNewContext(escapeSource+'\n'+source,ctx);
  const html = {}, dates = [], actions = [];
  const render = (events=[],account={}) => ctx.homeCalendar(events,account,()=> '#10665b',(id,value)=>{html[id]=value;});
  ctx.initWorkspace({onAdd:(...args)=>actions.push(args), onDate:(...args)=>dates.push(args), onMonth:()=>render(), onGroups(){}});
  return {ctx, $, html, render, dates, actions};
}
const event = {id:'e"1',ens:'g1',date:'2026-03-29',ensemble:'A & B',location:'<em>Foyer</em>'};
test('the next event opens the right details, keeps text safe, and signals conflicts',()=>{
  const {ctx}=setup();
  const markup = ctx.nextEvent(event,{time:'12:30 – 14:00',conflict:true});
  assert.match(markup,/data-event-detail="e&quot;1"/);
  assert.match(markup,/data-account-open="g1"/);
  assert.match(markup,/A &amp; B/);
  assert.match(markup,/&lt;em&gt;Foyer/);
  assert.match(markup,/dimanche 29 mars/);
  assert.match(markup,/Conflit horaire/);
  assert.doesNotMatch(markup,/data-poll-id/);
  assert.doesNotThrow(()=>ctx.nextEvent({...event,date:'?'},{}));
});
test('empty home actions distinguish getting started from planning a new date',()=>{
  const {ctx}=setup();
  assert.match(ctx.nextEvent(null,{hasGroups:false}),/data-start="group"/);
  assert.match(ctx.nextEvent(null,{hasGroups:true}),/data-start="event"/);
});
test('pending votes lead to the poll in each language',()=>{
  for(const [lang,cta] of [['fr','Voter'],['de','Abstimmen'],['en','Vote']]){
    const {ctx}=setup(lang);
    const html=ctx.timelineRow(event,{poll:true,color:'#123456',chip:'29',time:'12:30'});
    assert.match(html,/data-poll-id="e&quot;1"/);
    assert.ok(html.includes(cta));
    assert.doesNotMatch(html,/data-event-detail|<em>/);
  }
});
test('home dates run from Monday to Sunday with one dot per ensemble and an absence label',()=>{
  const {html,render} = setup();
  const today = isoLocal(new Date());
  render([{date:today,ens:'a'},{date:today,ens:'a'},{date:today,ens:'b'}],
    {absences:{one:{startDate:today,endDate:today}}});
  const days = id => Array.from(html[id].matchAll(/data-week-day="(.*?)"/g),m=>m[1]);
  assert.deepEqual(days('home-week'),Array.from({length:7},(_,i)=>addDays(weekStart(today),i)));
  assert.ok([28,35,42].includes(days('mini-month').length));
  for(const id of ['home-week','mini-month']){
    assert.equal(html[id].match(/<i style=/g).length,2);
    assert.equal(html[id].match(/aria-current="date"/g).length,1);
    assert.match(html[id],/indisponible, Événements/);
  }
});
test('browsing a month then opening the agenda keeps the month, clicking a date selects that date',()=>{
  const {render,$,dates} = setup();
  render();
  const label = $('mini-date').textContent;
  $('mini-next').onclick();
  assert.notEqual($('mini-date').textContent,label);
  $('home-agenda').onclick();
  const now = new Date();
  assert.equal(isoLocal(dates[0][1]),isoLocal(new Date(now.getFullYear(),now.getMonth()+1,1)));
  $('mini-prev').onclick();
  assert.equal($('mini-date').textContent,label);
  $('mini-month').onclick({target:{closest:()=>({dataset:{weekDay:'2026-12-31'}})}});
  assert.deepEqual(dates[1],['2026-12-31']);
});
test('quick create defaults to the active ensemble, submits once and closes on cancel',()=>{
  const {ctx,$,actions}=setup();
  const dialog=$('quick-create');
  const click=action=>dialog.listeners.click({target:{closest:()=>({dataset:{action}})}});
  $('open-create').onclick();
  assert.equal(dialog.open,true);
  assert.equal($('quick-group').value,'b');
  $('quick-group').value='a';
  click('poll');
  assert.equal(dialog.open,false);
  assert.deepEqual(actions,[['poll','a']]);
  ctx.state.session.ensembles={};
  $('open-create').onclick();
  assert.equal($('quick-team').hidden,true);
  click();
  assert.equal(actions.length,1);
});
test('the service worker includes the new code and all local display assets',()=>{
  const shell=JSON.parse(read('sw.js').match(/const APP_SHELL = (\[[\s\S]+?\]);/)[1]);
  for (const item of shell) assert.ok(existsSync(new URL('../'+item,import.meta.url)),item);
  assert.ok(shell.includes('./js/workspace.js'));
  for (const match of read('styles.css').matchAll(/url\("(\.\/[^"]+)"\)/g)) assert.ok(shell.includes(match[1]),match[1]);
});

function absenceForm(){
  const saved={startDate:'2026-12-19',endDate:'2026-12-20',reason:'En tournée'};
  const nodes={
    'account-absence-form':{reset(){for(const name of ['start','end','reason'])nodes['account-'+name].value='';}},
    'account-start':{value:saved.startDate},'account-end':{value:saved.endDate,min:saved.startDate},
    'account-reason':{value:saved.reason},'account-add-details':{querySelector(){return {};}},
    'account-add-absence':{},'absence-cancel-edit':{classList:{add(){}}}
  };
  const ctx={editAbsence:'a1',lastHub:{account:{absences:{a1:saved}}},$:id=>nodes[id],tr:f=>f,confirm:()=>false};
  const accounts=read('js/accounts.js');
  vm.runInNewContext(accounts.slice(accounts.indexOf('function resetAbsenceEditor('),accounts.indexOf('function initRc5Controls(')),ctx);
  return ctx;
}
test('a new absence never reuses an edited record, including when starting from a calendar date',()=>{
  const ctx=absenceForm();
  assert.equal(ctx.prepareNewAbsence('2027-01-01'),true);
  assert.equal(ctx.editAbsence,null);
  assert.equal(ctx.$('account-start').value,'2027-01-01');
  assert.equal(ctx.$('account-end').min,'2027-01-01');
  assert.equal(ctx.$('account-reason').value,'');
  assert.equal(ctx.lastHub.account.absences.a1.reason,'En tournée');
});
test('a cancelled change of absence keeps the original draft',()=>{
  const ctx=absenceForm();
  ctx.$('account-reason').value='Train';
  assert.equal(ctx.prepareNewAbsence(),false);
  assert.equal(ctx.editAbsence,'a1');
  assert.equal(ctx.$('account-reason').value,'Train');
  ctx.confirm=()=>true;
  assert.equal(ctx.prepareNewAbsence(),true);
  assert.equal(ctx.editAbsence,null);
  assert.equal(ctx.$('account-reason').value,'');
});
