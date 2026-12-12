import { homeCalendar, initWorkspace, nextEvent, timelineRow } from './workspace.js';
import { APP_VERSION, CALENDAR_SERVICE_URL, copyTextReliable, auth, db, ref, get, update, onValue, state, $, esc, genId, saveSession, showToast, formatShortDateFr, getEventMeta } from './config.js';
import { createUserWithEmailAndPassword, signInWithEmailAndPassword, signOut, sendEmailVerification, sendPasswordResetEmail, onAuthStateChanged, updateProfile, updatePassword, verifyBeforeUpdateEmail, reauthenticateWithCredential, EmailAuthProvider, deleteUser } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';
import { language, locale, localizePeriod, localizeFormation } from './i18n.js';
import { deleteToken } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-messaging.js';
import { mergeLegacyAbsences, absenceWrites, projectHub, accountDeletionWrites } from './account-model.js';
import { addDays, weekStart, conflictKeys, voteAdvice, groupOrder, offlineProjection } from './planning-model.js';
const LEGACY='cadenza_legacy_profiles_v1';
const tr=(fr,en,de)=>({fr,en,de}[language]||fr);
const readLocal=k=>{try{return JSON.parse(localStorage.getItem(k)||'null');}catch{return null;}};
if(!localStorage.getItem(LEGACY))localStorage.setItem(LEGACY,JSON.stringify(readLocal('cadenza_session_v1')?.ensembles||{}));
const hints=readLocal(LEGACY)||{};
const keyOk=k=>typeof k==='string'&&/^[a-zA-Z0-9_-]{1,150}$/.test(k);
const val=async path=>(await get(ref(db,path))).val();
const path=(uid)=>`accounts/${uid}`;
export function currentUid(){return auth.currentUser?.uid;}
let busy=false;
export async function loadMemberships(){
  const uid=currentUid();if(!uid)throw Error('Not signed in');
  const initialAccount=await val(path(uid))||{};const links=initialAccount.memberships||{};
  const initialData=[];const entries=await Promise.all(Object.entries(links).map(async ([ens,mid])=>{
    const [d,owner]=await Promise.all([val(`ensembles/${ens}`),val(`profileOwners/${ens}/${mid}`)]);
    const m=d?.members?.[mid];if(!m||owner!==uid)return null;const entry={memberId:mid,name:m.name,instrument:m.instrument,ensembleName:d.name};initialData.push({id:ens,s:entry,d});return [ens,entry];
  }));
  state.session.ensembles=Object.fromEntries(entries.filter(Boolean));
  const saved=readLocal(`cadenza_active_${uid}`);state.session.activeEnsembleId=state.session.ensembles[saved]?saved:Object.keys(state.session.ensembles)[0]||null;
  lastHub={uid,data:initialData,account:initialAccount};saveSession();return state.session.ensembles;
}
export async function claimProfile(ens,mid,newMember=null,newEnsemble=null){
  if(!keyOk(ens)||!keyOk(mid)||!currentUid())throw Error('Invalid membership');
  if(busy)throw Error(tr('Une récupération est déjà en cours.','Recovery already in progress.','Wiederherstellung läuft bereits.'));
  busy=true;const uid=currentUid();
  try{
    const [account,d,owner]=await Promise.all([val(path(uid)),val(`ensembles/${ens}`),val(`profileOwners/${ens}/${mid}`)]);
    const previous=account?.memberships?.[ens];
    if(previous&&previous!==mid&&d?.members?.[previous])throw Error(tr('Ce compte est déjà lié à un autre profil de cet ensemble.','This account already has a profile in this ensemble.','Dieses Konto ist bereits mit einem anderen Profil verbunden.'));
    if(owner&&owner!==uid)throw Error(tr('Ce profil est déjà rattaché à un autre compte. Contactez le responsable.','This profile belongs to another account. Contact the manager.','Dieses Profil gehört bereits zu einem anderen Konto.'));
    if(newEnsemble&&d)throw Error('Ensemble ID already exists');
    if(newMember&&d?.members?.[mid])throw Error('Member ID already exists');
    const m=newMember||newEnsemble?.members?.[mid]||d?.members?.[mid];if(!m)throw Error(tr('Profil introuvable.','Profile not found.','Profil nicht gefunden.'));
    const links={...(account?.memberships||{}),[ens]:mid};
    const canonical=account?.absences||{};
    const merged=previous===mid&&owner===uid?canonical:mergeLegacyAbsences(canonical,m.unavailabilities||{},ens,mid);
    const writes={ [`${path(uid)}/memberships/${ens}`]:mid,[`profileOwners/${ens}/${mid}`]:uid,[`${path(uid)}/revision`]:(account?.revision||0)+1 };
    if(newEnsemble){writes[`ensembles/${ens}`]=newEnsemble;newEnsemble.members[mid]={...m,...(Object.keys(merged).length?{unavailabilities:merged}:{})};}
    else if(newMember)writes[`ensembles/${ens}/members/${mid}`]={...m,...(Object.keys(merged).length?{unavailabilities:merged}:{})};
    // Preserve old keys on first import where possible; canonical additions and all replicas commit together.
    for(const [id,u] of Object.entries(merged))if(!canonical[id])writes[`${path(uid)}/absences/${id}`]=u;
    for(const [e,member] of Object.entries(links)){
      if(e===ens&&(newMember||newEnsemble))continue;
      const ed=e===ens?d:await val(`ensembles/${e}`);if(!ed?.members?.[member])continue;
      writes[`ensembles/${e}/members/${member}/unavailabilities`]=Object.keys(merged).length?merged:null;
    }
    await update(ref(db),writes);
    await loadMemberships();state.session.activeEnsembleId=ens;saveSession();
    renderRecoveryHints();return m;
  }finally{busy=false;}
}
export async function updateGlobalAbsences(changes){
  const uid=currentUid();if(!uid)throw Error('Not signed in');
  const account=await val(path(uid))||{},links=account.memberships||{};
  const valid={};await Promise.all(Object.entries(links).map(async ([ens,mid])=>{const [m,owner]=await Promise.all([val(`ensembles/${ens}/members/${mid}`),val(`profileOwners/${ens}/${mid}`)]);if(m&&owner===uid)valid[ens]=mid;}));
  await update(ref(db),{...absenceWrites(uid,valid,changes),[`${path(uid)}/revision`]:(account.revision||0)+1});
}
export async function unlinkEnsemble(ens){const uid=currentUid(),account=await val(path(uid))||{};await update(ref(db),{[`${path(uid)}/memberships/${ens}`]:null,[`${path(uid)}/revision`]:(account.revision||0)+1});}
let enterHook=()=>{}, onboardingHook=()=>{}, tabHook=()=>{}, pushHook=()=>{}, testHook=()=>{}, tutorialHook=()=>{};
export function registerAccountHooks(h){enterHook=h.enter;onboardingHook=h.onboarding;tabHook=h.tab;pushHook=h.push;testHook=h.test;tutorialHook=h.tutorial;}
let assignedColors=new Map();
const colors=['#18776c','#a86034','#7568af','#3771a1','#ac5677','#557432','#b24d49'];
export const colorFor=id=>assignedColors.get(id)||colors[0];
function assignColors(data,account){assignedColors=new Map(data.map(({id})=>[id,/^#[0-9a-fA-F]{6}$/.test(account?.colors?.[id]||'')?account.colors[id]:colors[Array.from(id).reduce((h,c)=>(Math.imul(h,31)+c.charCodeAt(0))>>>0,0)%colors.length]]));}
const txt=(fr,en,de)=>esc(tr(fr,en,de));
const todayISO=()=>{const n=new Date();return `${n.getFullYear()}-${String(n.getMonth()+1).padStart(2,'0')}-${String(n.getDate()).padStart(2,'0')}`;};
let lastHub=null, monthCursor=new Date(), selectedDay=null, filterGroups=null, calendarView="month", showProposals=false, allPending=false, editAbsence=null;
const hubViews=["home","global-agenda","groups","account"];
let hubConnected=false,hubSyncedAt=0;
let hubView=null,hubEpoch=0,hubOff=[],hubTimer=null,deleting=false;
function setHtml(id,html){
  const el=$(id);
  if(el._hubHtml===html)return;
  const focus=el.contains(document.activeElement)?document.activeElement:null;
  const key=focus?.dataset?.day || focus?.dataset?.weekDay;
  const filterKey=focus?.dataset?.filterGroup;
  el.innerHTML=html;
  el._hubHtml=html;
  if(key)el.querySelector(`[data-day="${CSS.escape(key)}"],[data-week-day="${CSS.escape(key)}"]`)?.focus({preventScroll:true});
  if(filterKey)el.querySelector(`[data-filter-group="${CSS.escape(filterKey)}"]`)?.focus({preventScroll:true});
  if(focus?.id)$(focus.id)?.focus({preventScroll:true});
}
function stopHub(){hubEpoch++;clearTimeout(hubTimer);hubOff.forEach(fn=>fn());hubOff=[];hubView=null;}
export function refreshGroupPicker(active=''){
 const select=$('header-group');if(!select)return;
 const options=`<option value="">${txt('Mes ensembles','My ensembles','Meine Ensembles')}</option>`+Object.entries(state.session.ensembles).map(([id,s])=>`<option value="${esc(id)}">${esc(s.ensembleName||id)}</option>`).join('')+`<option value="+">${txt('+ Créer ou rejoindre','+ Create or join','+ Erstellen oder beitreten')}</option>`;
 if(select._options!==options){select.innerHTML=options;select._options=options;}select.value=active;
}
export function setHubNav(view){$('hub-nav').classList.remove('hidden');for(const v of hubViews){const b=$(`nav-${v}`);b.classList.toggle('active',v===view);if(v===view)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');}}
function renderRecoveryHints(){
 const box=$('account-recovery');if(!box)return;
 const items=Object.entries(hints).filter(([ens,s])=>keyOk(ens)&&keyOk(s?.memberId)&&!state.session.ensembles[ens]);
 box.innerHTML=items.length?`<h3>${txt('Anciens profils sur cet appareil','Previous profiles on this device','Frühere Profile auf diesem Gerät')}</h3><p>${txt('Ne récupérez que vos propres profils.','Only recover your own profiles.','Nur eigene Profile wiederherstellen.')}</p>`+items.map(([e,s])=>`<button type="button" class="btn-secondary btn-full" data-recover-ens="${esc(e)}">${esc(s.name)} · ${esc(s.ensembleName||e)}</button>`).join(''):'';
 box.classList.toggle('hidden',!items.length);$('home-recovery').classList.toggle('hidden',!items.length);
}
function renderIdentity(){const u=auth.currentUser;if(!u)return;const name=(u.displayName||'').trim(); $('home-greeting').textContent=name?tr(`Bonjour, ${name}`,`Hello, ${name}`,`Hallo, ${name}`):tr('Bonjour !','Hello!','Hallo!');$('account-title').textContent=name||tr('Mon profil','My profile','Mein Profil');$('account-email').textContent=u.email||'';$('account-verified').textContent=u.emailVerified?tr('✓ Adresse vérifiée','✓ Verified address','✓ E-Mail bestätigt'):'';$('account-avatar').textContent=name?Array.from(name.trim())[0].toLocaleUpperCase(language):'♪';if(document.activeElement!==$('account-name'))$('account-name').value=name;}
const hubScroll=new Map();
function showHub(view){if(!currentUid()||deleting)return;$('app-header').removeAttribute('aria-busy');
 if(view!=='global-agenda') document.querySelector('.rc7-filter').open=false;
 if(view==='account')openSettings(null);const wasHub=!!hubView;if(hubView&&hubView!==view)hubScroll.set(hubView,window.scrollY);hubView=view;state.unsubscribeEnsemble?.();state.unsubscribeEnsemble=null;state.currentEnsembleData=null;state.verifiedPopupEnsembleId=null;
 ['view-install-tuto','view-onboarding','view-agenda','view-avail','view-ensemble','app-nav'].forEach(id=>$(id).classList.add('hidden'));
 hubViews.forEach(v=>$(`view-${v}`).classList.toggle('hidden',v!==view));$('app-header').classList.remove('hidden');$('btn-invite-top').classList.add('hidden');$('header-ensemble-name').textContent=({home:tr('Mon espace','My space','Mein Bereich'),'global-agenda':tr('Mon agenda','My agenda','Mein Kalender'),groups:tr('Mes ensembles','My ensembles','Meine Ensembles'),account:tr('Mon compte','My account','Mein Konto')})[view];setHubNav(view);refreshGroupPicker();renderIdentity();renderRecoveryHints();if(lastHub?.uid===currentUid())renderHub(lastHub.data,lastHub.account);else for(const id of ['home-next','account-pending','home-groups','groups-list'])$(id).innerHTML='<div class="rc6-skeleton" aria-hidden="true"></div>';requestAnimationFrame(()=>{if(hubView===view)window.scrollTo(0,hubScroll.get(view)||0);});if(!wasHub)startHubWatch();}
export function showAccountOverview(){showHub('account');}
export function showHome(){showHub('home');}
export function showGlobalAgenda(){showHub('global-agenda');}
export function showGroups(){showHub('groups');}
export function hideAccountOverview(){stopHub();hubViews.forEach(v=>$(`view-${v}`).classList.add('hidden'));}
function openGroup(id,poll,eventId,action){if(!state.session.ensembles[id])return;if(hubView)hubScroll.set(hubView,window.scrollY);hideAccountOverview();state.session.activeEnsembleId=id;saveSession();enterHook(id,poll||null,eventId||null,action);}
function joinGroup(){hideAccountOverview();['join-code-field','create-card','onboarding-divider'].forEach(id=>$(id).classList.remove('hidden'));$('join-code').value='';$('join-existing-members-box').classList.add('hidden');onboardingHook();setOnboardingChoice(null);}
function setStatus(message){$('account-status').textContent=message;$('home-status').textContent=message;$('agenda-status').textContent=message;$('groups-status').textContent=message;}
function showError(e){const map={'auth/invalid-credential':tr('Mot de passe actuel incorrect.','Incorrect current password.','Aktuelles Passwort falsch.'),'auth/wrong-password':tr('Mot de passe actuel incorrect.','Incorrect current password.','Aktuelles Passwort falsch.'),'auth/email-already-in-use':tr('Cette adresse est déjà utilisée.','This address is already in use.','Diese Adresse wird bereits verwendet.'),'auth/requires-recent-login':tr('Reconnectez-vous puis réessayez.','Sign in again and retry.','Bitte erneut anmelden und versuchen.')};const m=map[e.code]||e.message;setStatus(m);showToast(m);}
function memberCount(d) {
 const count=Object.keys(d.members||{}).length;
 return count+' '+(count===1?txt('membre','member','Mitglied'):txt('membres','members','Mitglieder'));
}
function listMarkup(data,prefs={}){return data.map(({id,s,d})=>`<button type="button" class="hub-group" style="--group-color:${colorFor(id)}" data-account-open="${esc(id)}"><span class="hub-group-icon" aria-hidden="true">${groupIcon(prefs[id]?.icon)}</span><span class="hub-group-copy"><strong>${esc(d.name)}</strong><small>${s.instrument?esc(s.instrument)+' · ':''}${memberCount(d)}</small></span><span class="hub-arrow" aria-hidden="true">›</span></button>`).join('')||`<p class="hub-empty">${txt('Aucun ensemble lié.','No linked ensembles.','Keine verknüpften Ensembles.')}</p>`;}
const dateChip=d=>`<span class="hub-date"><strong>${esc(d.slice(8,10))}</strong><small>${esc(new Date(`${d}T12:00:00`).toLocaleDateString(locale,{month:'short'}))}</small></span>`;
const timeLabel=p=>p.timeMode==='day'?tr('Journée entière','All day','Ganztägig'):p.period?localizePeriod(p.period):[p.startTime,p.endTime].filter(Boolean).join(' – ');
function renderHub(data,account){
 lastHub={uid:currentUid(),data,account};
 assignColors(data,account);
 const today=todayISO();
 data=groupOrder(data,account.groupPreferences);
 const hub=projectHub(data,today),now=new Date();
 const hhmm=`${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')}`;
 const events=hub.events.filter(e=>e.date!==today||!e.endTime||e.endTime>=hhmm),pending=hub.pending;
 if(navigator.onLine && hubConnected && hubSyncedAt) saveOffline(events,hubSyncedAt);
 refreshGroupPicker();
 renderRecoveryHints();
 if(hubView==='groups')return renderGroups(data,pending,events,account);
 const conflicts=conflictKeys(events);
 const clashes=r=>conflicts.has(`${r.ens}/${r.id}`);
 const row=(r,poll)=>timelineRow(r,{poll,color:colorFor(r.ens),time:timeLabel(r),chip:dateChip(r.date),conflict:clashes(r)});
 if(hubView==='home'){
   const all=data.flatMap(({id,d})=>Object.values(d.rehearsals||{}).map(e=>({date:e.date,ens:id})));
   homeCalendar(all,account,colorFor,setHtml);
   $('home-today').textContent=now.toLocaleDateString(locale,{weekday:'long',day:'numeric',month:'long',year:'numeric'});
   $('home-pending-badge').textContent=pending.length;
   $('view-home').classList.toggle('first-visit',!data.length);
   setHtml('home-groups',listMarkup(data,account.groupPreferences));
   const next=events[0];
   setHtml('home-next',nextEvent(next,{hasGroups:!!data.length,time:next && timeLabel(next),conflict:next && clashes(next)}));
 setHtml('account-pending',(allPending?pending:pending.slice(0,3)).map(r=>row(r,true)).join('')||`<p class="hub-empty hub-clear">✓ ${txt('Toutes vos réponses sont à jour.','All your votes are up to date.','Alle Antworten sind aktuell.')}</p>`);
 $('home-all-polls').classList.toggle('hidden',pending.length<=3);$('home-all-polls').textContent=allPending?tr('Afficher moins','Show less','Weniger anzeigen'):tr(`Voir tous les sondages (${pending.length})`,`See all polls (${pending.length})`,`Alle Umfragen (${pending.length})`);
   return;
 }
 if(hubView==='global-agenda') renderGlobalAgenda(data,account,row);
 if(hubView==='account')setHtml('account-overview-list',listMarkup(data,account.groupPreferences));
 const abs=Object.values(account?.absences||{}).sort((a,b)=>a.startDate.localeCompare(b.startDate));const ar=a=>`<div class="hub-absence"><span class="absence-mark" aria-hidden="true">–</span><div><strong>${esc(formatShortDateFr(a.startDate))}${a.endDate!==a.startDate?' – '+esc(formatShortDateFr(a.endDate)):''}</strong>${a.reason?`<small>${esc(a.reason)}</small>`:''}</div><button type="button" class="btn-secondary" data-account-edit="${esc(a.id)}">${txt('Modifier','Edit','Bearbeiten')}</button><button type="button" class="btn-del-subtle" data-account-delete="${esc(a.id)}">${txt('Supprimer','Delete','Löschen')}</button></div>`;
 const upcoming=abs.filter(a=>a.endDate>=today),past=abs.filter(a=>a.endDate<today);$('account-absence-count').textContent=upcoming.length;setHtml('account-absences',upcoming.map(ar).join('')||`<p class="hub-empty">${txt('Aucune absence à venir.','No upcoming absences.','Keine kommenden Abwesenheiten.')}</p>`);$('account-past').classList.toggle('hidden',!past.length);setHtml('account-past-absences',past.map(ar).join(''));
 setHtml('account-notifications',data.map(({id,s,d})=>{const enabled=d.members[s.memberId].pushEnabled===true;return `<div class="hub-notification" style="--group-color:${colorFor(id)}"><div class="hub-notification-head"><strong>${esc(d.name)}</strong><button type="button" class="btn-secondary" data-push-group="${esc(id)}" data-push-enabled="${enabled}" role="switch" aria-label="${esc(d.name)} – ${txt('Notifications','Notifications','Mitteilungen')}" aria-checked="${enabled}">${enabled?txt('Désactiver','Disable','Deaktivieren'):txt('Activer','Enable','Aktivieren')}</button></div><div class="hub-notification-actions"><span>${enabled?txt('Alertes actives','Alerts on','Mitteilungen aktiv'):txt('Alertes désactivées','Alerts off','Mitteilungen aus')}</span>${enabled?`<button type="button" class="btn-secondary" data-test-group="${esc(id)}">${txt('Tester','Test','Testen')}</button>`:''}</div></div>`;}).join('')||`<p class="hub-empty">${txt('Aucun ensemble lié.','No linked ensembles.','Keine verknüpften Ensembles.')}</p>`);
 renderGlobalLink();
}
async function startHubWatch(){const epoch=++hubEpoch,uid=currentUid();hubConnected=false;hubOff.forEach(fn=>fn());hubOff=[];clearTimeout(hubTimer);setStatus(tr('Synchronisation…','Syncing…','Synchronisierung…'));try{const account=await val(path(uid))||{};if(epoch!==hubEpoch||!hubView)return;const links=account.memberships||{};hubOff.push(onValue(ref(db,'.info/connected'),snap=>{hubConnected=snap.val()===true;}));let acc=account;const snapshots=new Map();const owners=await Promise.all(Object.entries(links).map(async ([id,mid])=>[id,mid,await val(`profileOwners/${id}/${mid}`)]));if(epoch!==hubEpoch||!hubView)return;const valid=owners.filter(([id,mid,owner])=>owner===uid);const ready=new Set();const paint=()=>{if(epoch!==hubEpoch||!hubView||deleting)return;clearTimeout(hubTimer);hubTimer=setTimeout(()=>{if(epoch!==hubEpoch||ready.size!==valid.length)return;const data=valid.flatMap(([id,mid])=>{const d=snapshots.get(id),m=d?.members?.[mid];return m?[{id,s:{memberId:mid,name:m.name,instrument:m.instrument,ensembleName:d.name},d}]:[];});state.session.ensembles=Object.fromEntries(data.map(({id,s})=>[id,s]));if(hubConnected)hubSyncedAt=Date.now();renderHub(data,acc);setStatus('');},40);};for(const [id] of valid)hubOff.push(onValue(ref(db,`ensembles/${id}`),snap=>{snapshots.set(id,snap.val());ready.add(id);paint();},showError));hubOff.push(onValue(ref(db,path(uid)),snap=>{const next=snap.val()||{};if(JSON.stringify(next.memberships||{})!==JSON.stringify(links)){if(epoch===hubEpoch&&!deleting)startHubWatch();return;}acc=next;paint();},showError));paint();}catch(e){if(epoch===hubEpoch)showError(e);}}
async function reauth(password){const u=auth.currentUser;if(!u?.email)throw Error('Account unavailable');await reauthenticateWithCredential(u,EmailAuthProvider.credential(u.email,password));return u;}
async function deletePersonalAccount(password){const u=await reauth(password),uid=u.uid;deleting=true;try{const account=await val(path(uid))||{};const groups=await Promise.all(Object.entries(account.memberships||{}).map(async ([id,mid])=>{const [d,owner]=await Promise.all([val(`ensembles/${id}`),val(`profileOwners/${id}/${mid}`)]);return {id,mid,d,owner};}));const writes=accountDeletionWrites(uid,groups);await u.getIdToken(true);await update(ref(db),writes);clearOffline();if(state.messagingInstance)try{await deleteToken(state.messagingInstance);}catch(e){console.warn('FCM token cleanup',e);}try{await deleteUser(u);}catch(e){throw Error(tr('Données personnelles effacées, mais suppression de la connexion non confirmée. Réessayez la suppression du compte.','Personal data removed, but sign-in deletion was not confirmed. Retry account deletion.','Persönliche Daten gelöscht, aber Kontolöschung nicht bestätigt. Bitte erneut versuchen.'));}localStorage.removeItem(`cadenza_active_${uid}`);localStorage.removeItem(`cadenza_global_calendar_${uid}`);location.reload();}finally{deleting=false;if(hubView&&auth.currentUser)startHubWatch();}}
function quickAdd(action,id) {
 if(action==='group')return joinGroup();
 if(action==='absence'){
   if (!prepareNewAbsence()) return;
   hubScroll.delete('global-agenda');
   showGlobalAgenda();
   $('global-absence-tab').click();
   $('account-add-details').open=true;
   requestAnimationFrame(()=>{
     $('account-start').focus({preventScroll:true});
     $('account-add-details').scrollIntoView({block:'center'});
   });
   return;
 }
 if(!state.session.ensembles[id])return;
 if(!hubView && state.currentEnsembleData && state.session.activeEnsembleId===id){
   tabHook(action==='poll'?'avail':'agenda');
   $(action==='poll'?'btn-open-poll':'btn-open-rehearsal').click();
 }else openGroup(id,null,null,action);
}
function showCalendarDate(date, month) {
 selectedDay=date;
 monthCursor=month || new Date(date+'T12:00:00');
 calendarView='month';
 hubScroll.delete('global-agenda');
 $('global-events-tab').click();
 showGlobalAgenda();
 if(!date)return;
 requestAnimationFrame(()=>{
   const title=$('agenda-list-heading');
   if(title.getBoundingClientRect().top>innerHeight*.65)title.scrollIntoView({block:'center'});
 });
}
export function initAccountUI(){
 initWorkspace({onAdd:quickAdd, onDate:showCalendarDate, onMonth:repaint, onGroups:showGroups});
 $('btn-account-top').onclick=showAccountOverview;$('btn-open-transfer').textContent=tr('Mon compte et mes ensembles','My account and ensembles','Mein Konto und Ensembles');$('account-version').textContent=`Cadenza · ${APP_VERSION}`;
 $('home-recover').onclick=showAccountOverview;$('home-all-polls').onclick=()=>{allPending=!allPending;repaint();};$('home-week-agenda').onclick=()=>{$('global-events-tab').click();calendarView='week';monthCursor=new Date();selectedDay=null;showGlobalAgenda();};$('nav-home').onclick=showHome;$('nav-account').onclick=showAccountOverview;$('nav-global-agenda').onclick=showGlobalAgenda;$('nav-groups').onclick=showGroups;
 $('groups-join').onclick=joinGroup;initRc5Controls();$('header-group').onchange=e=>{const id=e.target.value;if(id==='+')joinGroup();else if(id)openGroup(id);else showGroups();};$('home-join').onclick=showGroups;$('account-join').onclick=joinGroup;$('account-tutorial').onclick=tutorialHook;$('ensemble-account-notifications').onclick=()=>{showAccountOverview();openSettings('notifications');};
 $('account-logout').onclick=async()=>{const b=$('account-logout');b.disabled=true;try{if(state.messagingInstance){try{await deleteToken(state.messagingInstance);}catch(err){if(!confirm(tr('Impossible de révoquer les notifications de cet appareil. Se déconnecter quand même ?','Could not revoke notifications for this device. Sign out anyway?','Benachrichtigungen konnten nicht widerrufen werden. Trotzdem abmelden?')))return;}}clearOffline();await signOut(auth);location.reload();}catch(e){showError(e);}finally{b.disabled=false;}};
 $('account-refresh').onclick=startHubWatch;
 const submit=(id,fn)=>{$(id).onsubmit=async e=>{e.preventDefault();const b=e.target.querySelector('button[type="submit"]');if(b.disabled)return;b.disabled=true;try{await fn(e.target);}catch(err){showError(err);}finally{for(const input of e.target.querySelectorAll('input[type="password"]'))input.value='';b.disabled=false;}};};
 submit('account-name-form',async()=>{const displayName=$('account-name').value.trim();if(!displayName)return;await updateProfile(auth.currentUser,{displayName});renderIdentity();showToast(tr('Nom enregistré.','Name saved.','Name gespeichert.'));});
 submit('account-email-form',async f=>{const u=await reauth($('account-email-password').value);await verifyBeforeUpdateEmail(u,$('account-new-email').value.trim());f.reset();showToast(tr('Lien envoyé à la nouvelle adresse. Confirmez puis reconnectez-vous.','Link sent to the new address. Confirm, then sign in again.','Link an neue Adresse gesendet. Bestätigen und erneut anmelden.'));});
 submit('account-password-form',async f=>{const p=$('account-new-password').value;if(p.length<8||p!==$('account-confirm-password').value)throw Error(tr('Les mots de passe doivent correspondre (8 caractères minimum).','Passwords must match (8 characters minimum).','Passwörter müssen übereinstimmen (mindestens 8 Zeichen).'));const u=await reauth($('account-current-password').value);await updatePassword(u,p);f.reset();showToast(tr('Mot de passe modifié.','Password updated.','Passwort geändert.'));});
 submit('account-delete-form',async()=>{if(!$('account-delete-confirm').checked||!confirm(tr('Supprimer définitivement votre compte ? Les votes collectifs seront conservés.','Permanently delete your account? Shared votes will remain.','Konto endgültig löschen? Gemeinsame Abstimmungen bleiben erhalten.')))return;await deletePersonalAccount($('account-delete-password').value);});
 $('account-start').onchange=()=>{const v=$('account-start').value;$('account-end').min=v;if(!$('account-end').value||$('account-end').value<v)$('account-end').value=v;};
 submit('account-absence-form',async f=>{const startDate=$('account-start').value,endDate=$('account-end').value,reason=$('account-reason').value.trim();if(!startDate||!endDate||endDate<startDate)throw Error(tr('Dates invalides.','Invalid dates.','Ungültige Daten.'));const id=editAbsence||genId('una');const createdAt=lastHub?.account?.absences?.[id]?.createdAt||Date.now();await updateGlobalAbsences({[id]:{id,startDate,endDate,reason,createdAt}});editAbsence=null;resetAbsenceEditor();f.reset();$('account-end').min='';$('account-add-details').open=false;showToast(tr('Absence enregistrée.','Absence saved.','Abwesenheit gespeichert.'));});
 const handle=async e=>{const b=e.target.closest('button');if(!b||b.disabled)return;try{if(b.dataset.recoverEns){const id=b.dataset.recoverEns,s=hints[id];if(!confirm(tr(`Rattacher le profil ${s.name} à votre compte ?`,`Link ${s.name} to your account?`,`Profil ${s.name} mit deinem Konto verbinden?`)))return;b.disabled=true;await claimProfile(id,s.memberId);if(hubView)startHubWatch();}
 if(b.dataset.eventDetail)return showEventDetail(b.dataset.accountOpen,b.dataset.eventDetail);
 if(b.dataset.accountOpen)return openGroup(b.dataset.accountOpen,b.dataset.pollId);
 if(b.dataset.accountEdit){const a=lastHub?.account?.absences?.[b.dataset.accountEdit];if(a){editAbsence=a.id;$('account-add-details').querySelector('summary').textContent=tr('Modifier l’absence','Edit absence','Abwesenheit bearbeiten');$('account-start').value=a.startDate;$('account-end').min=a.startDate;$('account-end').value=a.endDate;$('account-reason').value=a.reason||'';$('account-add-details').open=true;$('account-add-absence').textContent=tr('Enregistrer','Save','Speichern');$('absence-cancel-edit').classList.remove('hidden');$('account-add-details').scrollIntoView({block:'center'});}return;}
 if(b.dataset.accountDelete&&confirm(tr('Supprimer cette absence de tous vos ensembles ?','Delete this absence from all ensembles?','Abwesenheit aus allen Ensembles löschen?'))){b.disabled=true;await updateGlobalAbsences({[b.dataset.accountDelete]:null});}
 if(b.dataset.pushGroup){b.disabled=true;await pushHook(b.dataset.pushGroup,b.dataset.pushEnabled==='true');}
 if(b.dataset.testGroup){b.disabled=true;await testHook(b.dataset.testGroup);}
 }catch(err){showError(err);}finally{b.disabled=false;}};
 hubViews.forEach(v=>$(`view-${v}`).addEventListener('click',handle));$('account-notifications').addEventListener('change',async e=>{const id=e.target.dataset.reminderGroup;if(!id)return;const checked=e.target.checked;e.target.disabled=true;try{await update(ref(db,`ensembles/${id}/autoRemindEve`),checked);}catch(err){e.target.checked=!checked;showError(err);}finally{e.target.disabled=false;}});$('onboarding-account').onclick=showAccountOverview;$('rc8-onboarding-home').onclick=showHome;$('rc8-recover').onclick=()=>{setOnboardingChoice('recover');$('join-code').focus();};$('rc8-join').onclick=()=>setOnboardingChoice('join');$('rc8-create').onclick=()=>setOnboardingChoice('create');
}
export async function requireAccount(){
  const screen=$('view-auth'), status=$('auth-status'), form=$('auth-form');
  const splash=$('startup-screen');const showAuth=()=>{clearTimeout(window.cadenzaStartupTimer);splash.classList.add('hidden');screen.classList.remove('hidden');};const loading=()=>{clearTimeout(window.cadenzaStartupTimer);window.cadenzaStartupTimer=setTimeout(()=>$('startup-retry').classList.remove('hidden'),15000);screen.classList.add('hidden');splash.classList.remove('hidden');$('startup-message').textContent=tr('Chargement de votre espace…','Loading your space…','Dein Bereich wird geladen…');};
  const setStatus=s=>status.textContent=s;
  const toggle=$('auth-password-toggle');const resetVisibility=()=>{$('auth-password').type='password';toggle.setAttribute('aria-pressed','false');toggle.setAttribute('aria-label',tr('Afficher le mot de passe','Show password','Passwort anzeigen'));};toggle.onclick=()=>{if($('auth-password').type==='text')resetVisibility();else{$('auth-password').type='text';toggle.setAttribute('aria-pressed','true');toggle.setAttribute('aria-label',tr('Masquer le mot de passe','Hide password','Passwort verbergen'));}};const email=()=>$('auth-email').value.trim();const pass=()=>$('auth-password').value;let registerMode=false;const setAuthMode=(register)=>{registerMode=register;resetVisibility();$('auth-heading').textContent=register?tr('Créer un compte','Create an account','Konto erstellen'):tr('Connexion','Sign in','Anmelden');$('auth-submit').textContent=register?tr('Créer mon compte','Create my account','Mein Konto erstellen'):tr('Se connecter','Sign in','Anmelden');$('auth-register').textContent=register?tr('Revenir à la connexion','Back to sign in','Zur Anmeldung zurück'):tr('Créer un compte','Create an account','Konto erstellen');$('auth-password').autocomplete=register?'new-password':'current-password';$('auth-password').minLength=register?8:0;$('auth-reset').classList.toggle('hidden',register);$('auth-register-hint').classList.toggle('hidden',!register);setStatus('');};
  const error=e=>{const messages={'auth/invalid-credential':tr('Adresse ou mot de passe incorrect.','Incorrect email or password.','E-Mail oder Passwort falsch.'),'auth/email-already-in-use':tr('Un compte existe déjà pour cette adresse. Connectez-vous ou réinitialisez le mot de passe.','An account already exists. Sign in or reset your password.','Ein Konto existiert bereits. Melde dich an oder setze das Passwort zurück.'),'auth/operation-not-allowed':tr('La connexion e-mail/mot de passe doit être activée dans Firebase.','Enable email/password sign-in in Firebase.','E-Mail/Passwort in Firebase aktivieren.')};setStatus(messages[e.code]||tr('Action impossible : ','Unable to continue: ','Aktion fehlgeschlagen: ')+(e.code||e.message));};
  return new Promise(resolve=>{
    let done=false, operating=false;
    const check=async user=>{if(done)return;if(!user){if(typeof clearOffline==='function')clearOffline();showAuth();setAuthMode(false);$('auth-verify-actions').classList.add('hidden');form.classList.remove('hidden');return;}
      if(!user.emailVerified){if(typeof clearOffline==='function')clearOffline();showAuth();resetVisibility();$('auth-heading').textContent=tr('Vérifiez votre adresse e-mail','Verify your email','Bestätige deine E-Mail');form.classList.add('hidden');$('auth-verify-actions').classList.remove('hidden');setStatus(tr('Confirmez votre adresse e-mail, puis cliquez sur « J’ai confirmé ».','Verify your email, then click “I verified”.','Bestätige deine E-Mail und klicke auf „Bestätigt“.'));return;}
      done=true;loading();try{if(typeof reconcileOffline==='function')reconcileOffline(user.uid);await user.getIdToken();try{await loadMemberships();}catch(e){if(!String(e.code||e.message).toLowerCase().includes("permission"))throw e;await user.reload();if(!user.emailVerified){done=false;return check(user);}await user.getIdToken(true);await loadMemberships();}screen.classList.add('hidden');resolve(user);}catch(e){done=false;$('startup-message').textContent=tr('Connexion indisponible. Réessayez.','Connection unavailable. Retry.','Verbindung nicht verfügbar. Erneut versuchen.');$('startup-retry').classList.remove('hidden');}
    };
    const action=fn=>async e=>{e?.preventDefault();if(operating)return;operating=true;const buttons=[...screen.querySelectorAll('button')];buttons.forEach(b=>b.disabled=true);screen.setAttribute('aria-busy','true');try{await fn();}catch(err){error(err);}finally{operating=false;buttons.forEach(b=>b.disabled=false);screen.removeAttribute('aria-busy');}};
    form.onsubmit=action(async()=>{if(registerMode){if(pass().length<8){setStatus(tr('8 caractères au minimum.','At least 8 characters.','Mindestens 8 Zeichen.'));return;}const c=await createUserWithEmailAndPassword(auth,email(),pass());await sendEmailVerification(c.user);}else await signInWithEmailAndPassword(auth,email(),pass());});
    $('auth-register').onclick=()=>{if(!operating)setAuthMode(!registerMode);};
    $('auth-reset').onclick=action(async()=>{if(!$('auth-email').reportValidity())return;try{await sendPasswordResetEmail(auth,email());}catch(err){if(err.code!=='auth/user-not-found')throw err;}setStatus(tr('Si ce compte existe, un e-mail de réinitialisation a été demandé.','If this account exists, a reset email was requested.','Falls das Konto existiert, wurde eine Reset-E-Mail angefordert.'));});
    $('auth-verified').onclick=action(async()=>{await auth.currentUser?.reload();await auth.currentUser?.getIdToken(true);await check(auth.currentUser);});
    $('auth-resend').onclick=action(async()=>{await sendEmailVerification(auth.currentUser);setStatus(tr('E-mail envoyé.','Email sent.','E-Mail gesendet.'));});
    $('auth-switch').onclick=action(async()=>{await signOut(auth);setStatus('');});
    onAuthStateChanged(auth,user=>{if(done){if(!user){if(typeof clearOffline==='function')clearOffline();location.reload();}return;}check(user);},e=>{console.warn(e.code);$('startup-message').textContent=tr('Connexion indisponible. Réessayez.','Connection unavailable. Retry.','Verbindung nicht verfügbar. Erneut versuchen.');$('startup-retry').classList.remove('hidden');});
  });
}

function renderGroups(data,pending,events,account){
 const markup=data.map(({id,s,d})=>{const n=pending.filter(p=>p.ens===id).length,next=events.find(p=>p.ens===id),pref=account.groupPreferences?.[id]||{};return `<article class="rc5-group-card rc6-group-card" style="--group-color:${colorFor(id)}"><button type="button" class="hub-group" data-account-open="${esc(id)}"><span class="hub-group-icon">${groupIcon(pref.icon)}</span><span class="hub-group-copy"><strong>${pref.favorite?'★ ':''}${esc(d.name)}</strong><small>${esc(localizeFormation(d.formation||'Ensemble'))}${s.instrument?' · '+esc(s.instrument):''} · ${memberCount(d)}</small></span><span class="hub-arrow">›</span></button><div class="rc6-group-info"><div class="rc7-group-next-label">${txt('Prochain rendez-vous','Next event','Nächster Termin')}</div>${next?`<button type="button" class="rc7-group-next" data-account-open="${esc(id)}" data-event-detail="${esc(next.id)}">${dateChip(next.date)}<span><strong>${esc(getEventMeta(next.eventType).label)}</strong><span class="rc7-group-date">${esc(new Date(next.date+'T12:00:00').toLocaleDateString(locale,{weekday:'long',day:'numeric',month:'long',year:'numeric'}))}</span>${timeLabel(next)?`<span class="rc7-group-time">${esc(timeLabel(next))}</span>`:''}${next.location?`<small>${esc(next.location)}</small>`:''}</span><span class="hub-arrow" aria-hidden="true">›</span></button>`:`<p class="rc7-no-next">${txt('Aucun événement à venir','No upcoming events','Keine kommenden Termine')}</p>`}<button type="button" class="rc7-group-votes ${n?'pending':'complete'}" ${n?`data-account-open="${esc(id)}" data-poll-id="${esc(pending.find(p=>p.ens===id).id)}"`:"disabled"}><svg viewBox="0 0 24 24" aria-hidden="true">${n?'<circle cx="12" cy="12" r="9"/><path d="M12 7v5m0 4h.01"/>':'<path d="M5 12l4 4L19 6"/>'}</svg><strong>${n?`${n} ${n===1?txt('réponse attendue','pending vote','offene Stimme'):txt('réponses attendues','pending votes','offene Stimmen')}`:txt('Réponses à jour','Votes up to date','Antworten aktuell')}</strong></button></div><details class="rc6-group-options" data-group-options="${esc(id)}"><summary aria-label="${txt('Personnaliser','Customize','Anpassen')}"><span>${txt('Personnaliser','Customize','Anpassen')}</span></summary><label>${txt('Couleur','Color','Farbe')} <input type="color" data-group-color="${esc(id)}" value="${colorFor(id)}"></label><label>${txt('Icône','Icon','Symbol')} <select data-group-icon="${esc(id)}">${Object.entries(groupIcons).map(([k,v])=>`<option value="${k}" ${pref.icon===k?'selected':''}>${v} ${esc(groupIconLabel(k))}</option>`).join('')}</select></label><label class="toggle-row"><input type="checkbox" data-group-favorite="${esc(id)}" ${pref.favorite?'checked':''}>${txt('Épingler cet ensemble','Pin this ensemble','Ensemble anheften')}</label></details></article>`;}).join('');const opened=[...$('groups-list').querySelectorAll('details[open]')].map(x=>x.dataset.groupOptions);setHtml('groups-list',markup||`<p class="hub-empty">${txt('Aucun ensemble lié.','No linked ensembles.','Keine verknüpften Ensembles.')}</p>`);for(const d of $('groups-list').querySelectorAll('details'))if(opened.includes(d.dataset.groupOptions))d.open=true;
}
const isoLocal=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
function renderGlobalAgenda(data,account,row){
 const ids=new Set(data.map(g=>g.id));if(filterGroups)filterGroups=new Set([...filterGroups].filter(id=>ids.has(id)));
 const filteredCount=filterGroups?filterGroups.size:data.length;const activeCount=(filterGroups?data.length-filteredCount:0)+(showProposals?1:0);$('filter-count').textContent=activeCount;$('filter-count').classList.toggle('hidden',!activeCount);setHtml('agenda-filter',`<div class="rc7-filter-actions"><span>${filteredCount}/${data.length}</span><button type="button" class="rc7-text-button" id="filter-all">${txt('Tout sélectionner','Select all','Alle auswählen')}</button><button type="button" class="rc7-text-button" id="filter-none">${txt('Tout désélectionner','Deselect all','Alle abwählen')}</button></div><div class="rc7-filter-rows">`+data.map(({id,d})=>`<label class="rc7-filter-row"><span class="rc6-filter-dot" style="background:${colorFor(id)}"></span><span>${esc(d.name)}</span><input type="checkbox" data-filter-group="${esc(id)}" ${!filterGroups||filterGroups.has(id)?'checked':''}></label>`).join('')+'</div>');
 const confirmed=data.flatMap(({id,d})=>Object.values(d.rehearsals||{}).filter(e=>/^\d{4}-\d{2}-\d{2}$/.test(e?.date||'')).map(e=>({...e,ens:id,ensemble:d.name})));const proposals=showProposals?data.flatMap(({id,d})=>Object.values(d.polls||{}).filter(e=>/^\d{4}-\d{2}-\d{2}$/.test(e?.date||'')).map(e=>({...e,ens:id,ensemble:d.name,proposed:true}))):[];
 const all=[...confirmed,...proposals].filter(e=>!filterGroups||filterGroups.has(e.ens)).sort((a,b)=>(a.date+(a.startTime||'')).localeCompare(b.date+(b.startTime||'')));const y=monthCursor.getFullYear(),m=monthCursor.getMonth(),first=new Date(y,m,1),offset=(first.getDay()+6)%7,days=new Date(y,m+1,0).getDate(),today=todayISO();
 const week=weekStart(isoLocal(monthCursor)),weekEnd=addDays(week,6);const clash=conflictKeys(confirmed.filter(e=>e.date>=today));$('agenda-conflicts').classList.toggle('hidden',!clash.size);$('agenda-conflicts').onclick=()=>showConflictDetails(confirmed.filter(e=>clash.has(`${e.ens}/${e.id}`)));$('agenda-conflicts').textContent=tr(`${clash.size} événements à venir se chevauchent.`,`${clash.size} upcoming events overlap.`,`${clash.size} kommende Termine überschneiden sich.`);
 $('calendar-grid-card').classList.toggle('hidden',calendarView==='list');$('month-grid').classList.toggle('hidden',calendarView!=='month');$('week-grid').classList.toggle('hidden',calendarView!=='week');for(const b of document.querySelectorAll('[data-calendar-view]'))b.setAttribute('aria-pressed',String(b.dataset.calendarView===calendarView));
 $('month-title').textContent=calendarView==='week'?`${formatShortDateFr(week)} – ${formatShortDateFr(weekEnd)}`:first.toLocaleDateString(locale,{month:'long',year:'numeric'});
 $('month-prev').setAttribute('aria-label',calendarView==='week'?tr('Semaine précédente','Previous week','Vorherige Woche'):tr('Mois précédent','Previous month','Vorheriger Monat'));
 $('month-next').setAttribute('aria-label',calendarView==='week'?tr('Semaine suivante','Next week','Nächste Woche'):tr('Mois suivant','Next month','Nächster Monat'));
 const byDate=new Map();
 for(const e of all){if(!byDate.has(e.date))byDate.set(e.date,[]);byDate.get(e.date).push(e);}
 const headers=Array.from({length:7},(_,i)=>`<span class="rc5-weekday">${esc(new Date(2024,0,1+i).toLocaleDateString(locale,{weekday:'short'}))}</span>`).join('');
 const dayAttributes=(d,date,abs)=>{
   const label=[d.toLocaleDateString(locale,{dateStyle:'full'}),abs&&tr('indisponible','unavailable','abwesend'),byDate.has(date)&&tr('Événements','Events','Termine')].filter(Boolean).join(', ');
   return `aria-pressed="${date===selectedDay}" ${date===today?'aria-current="date"':''} aria-label="${esc(label)}"`;
 };
 const cells=Array.from({length:Math.ceil((offset+days)/7)*7},(_,i)=>{const day=new Date(y,m,i-offset+1),date=isoLocal(day),dots=[...new Set((byDate.get(date)||[]).map(e=>`${e.ens}|${e.proposed?1:0}`))],abs=Object.values(account.absences||{}).some(a=>a.startDate<=date&&a.endDate>=date);return `<button type="button" data-day="${date}" class="rc5-day ${day.getMonth()!==m?'other':''} ${date===today?'today':''} ${date===selectedDay?'selected':''} ${abs?'absent':''}" ${dayAttributes(day,date,abs)}><span>${day.getDate()}</span><span class="rc5-dots">${dots.slice(0,4).map(key=>{const [id,proposed]=key.split("|");return `<i class="${proposed==='1'?'rc8-proposed-dot':''}" style="--dot-color:${colorFor(id)};background:${proposed==='1'?'transparent':colorFor(id)}"></i>`;}).join('')}${dots.length>4?'<i class="more-dot"></i>':''}</span></button>`;}).join('');setHtml('month-grid',headers+cells);
 setHtml('week-grid',Array.from({length:7},(_,i)=>{const date=addDays(week,i),d=new Date(date+'T12:00:00'),es=byDate.get(date)||[],abs=Object.values(account.absences||{}).some(a=>a.startDate<=date&&a.endDate>=date);return `<div class="rc6-week-column ${abs?'absent':''}"><button type="button" data-day="${date}" ${dayAttributes(d,date,abs)}>${esc(d.toLocaleDateString(locale,{weekday:'short'}))} <strong>${d.getDate()}</strong></button><div class="rc7-week-events">${es.map(e=>`<button type="button" class="rc6-week-event ${e.proposed?'proposed':''}" style="--group-color:${colorFor(e.ens)}" data-account-open="${esc(e.ens)}" ${e.proposed?`data-poll-id="${esc(e.id)}"`:`data-event-detail="${esc(e.id)}"`}><small>${esc(timeLabel(e))}</small><strong>${esc(e.ensemble)}</strong><small>${esc(getEventMeta(e.eventType).label)}</small>${e.proposed?`<small>${txt('Proposé','Proposed','Vorgeschlagen')}</small>`:''}</button>`).join('')}</div></div>`;}).join(''));
 const visible=all.filter(e=>selectedDay?e.date===selectedDay:calendarView==='week'?e.date>=week&&e.date<=weekEnd:calendarView==='month'?e.date.slice(0,7)===isoLocal(first).slice(0,7):e.date>=today);$('agenda-list-heading').textContent=selectedDay?new Date(selectedDay+'T12:00:00').toLocaleDateString(locale,{dateStyle:'full'}):calendarView==='list'?tr('À venir','Upcoming','Demnächst'):tr('Événements de la période','Events in this period','Termine im Zeitraum');$('agenda-clear-date').classList.toggle('hidden',!selectedDay);$('agenda-date-absence').classList.toggle('hidden',!selectedDay);setHtml('account-events',visible.map((e,i)=>`${calendarView==='list'&&(!i||visible[i-1].date!==e.date)?`<h3 class="rc8-date-heading">${esc(new Date(e.date+'T12:00:00').toLocaleDateString(locale,{dateStyle:'full'}))}</h3>`:''}<div class="rc6-event-wrap ${e.proposed?'proposed':''}">${row(e,!!e.proposed)}</div>`).join('')||`<p class="hub-empty">${txt('Aucun événement pour cette sélection.','No events for this selection.','Keine Termine für diese Auswahl.')}</p>`);
}
function repaint(){if(lastHub?.uid===currentUid())renderHub(lastHub.data,lastHub.account);}
function resetAbsenceEditor() {
 editAbsence=null;
 $('account-add-details').querySelector('summary').textContent=tr('Nouvelle absence','New absence','Neue Abwesenheit');
 $('account-add-absence').textContent=tr('Enregistrer l’absence','Save absence','Abwesenheit speichern');
 $('absence-cancel-edit').classList.add('hidden');
}
function prepareNewAbsence(date='') {
 // A draft may remain open when moving between the agenda and the other pages.
 const draft=[$('account-start').value,$('account-end').value,$('account-reason').value];
 if(editAbsence){
   const previous=lastHub?.account?.absences?.[editAbsence];
   const saved=[previous?.startDate,previous?.endDate,previous?.reason||''];
   if(draft.some((v,i)=>v!==saved[i]) && !confirm(tr('Abandonner les modifications non enregistrées ?','Discard unsaved changes?','Ungespeicherte Änderungen verwerfen?')))return false;
   $('account-absence-form').reset();
   $('account-end').min='';
   resetAbsenceEditor();
 }
 if(date){
   $('account-start').value=$('account-end').value=date;
   $('account-end').min=date;
 }
 return true;
}
function initRc5Controls(){
 const segment=absence=>{$('global-events-panel').classList.toggle('hidden',absence);$('global-absence-panel').classList.toggle('hidden',!absence);$('global-events-tab').setAttribute('aria-pressed',String(!absence));$('global-absence-tab').setAttribute('aria-pressed',String(absence));};$('global-events-tab').onclick=()=>segment(false);$('global-absence-tab').onclick=()=>segment(true);
 const move=n=>{monthCursor=calendarView==='week'?new Date(addDays(isoLocal(monthCursor),7*n)+'T12:00:00'):new Date(monthCursor.getFullYear(),monthCursor.getMonth()+n,1);selectedDay=null;repaint();};$('month-prev').onclick=()=>move(-1);$('month-next').onclick=()=>move(1);$('month-today').onclick=()=>{monthCursor=new Date();selectedDay=null;repaint();};$('agenda-clear-date').onclick=()=>{selectedDay=null;repaint();};const chooseDay=e=>{
   const b=e.target.closest('[data-day]');
   if(!b)return;
   selectedDay=selectedDay===b.dataset.day?null:b.dataset.day;
   monthCursor=new Date(b.dataset.day+'T12:00:00');
   repaint();
   const heading=$('agenda-list-heading');
   if(selectedDay&&heading.getBoundingClientRect().top>innerHeight-130)heading.scrollIntoView({block:'center'});
 };$('month-grid').onclick=chooseDay;$('week-grid').onclick=chooseDay;
 for(const b of document.querySelectorAll('[data-calendar-view]'))b.onclick=()=>{calendarView=b.dataset.calendarView;selectedDay=null;repaint();};$('agenda-show-polls').onchange=e=>{showProposals=e.target.checked;repaint();};$('agenda-filter').onchange=e=>{const id=e.target.dataset.filterGroup;if(!id)return;if(!filterGroups)filterGroups=new Set(lastHub.data.map(g=>g.id));if(e.target.checked)filterGroups.add(id);else filterGroups.delete(id);repaint();};$('agenda-filter').onclick=e=>{if(e.target.id==='filter-all'){filterGroups=null;repaint();}else if(e.target.id==='filter-none'){filterGroups=new Set();repaint();}};$('filter-close').onclick=()=>{$('filter-close').closest('details').open=false;document.querySelector('.rc7-filter summary').focus();};document.addEventListener('keydown',e=>{if(e.key==='Escape'&&document.querySelector('.rc7-filter[open]')){document.querySelector('.rc7-filter').open=false;document.querySelector('.rc7-filter summary').focus();}});$('agenda-date-absence').onclick=()=>{if(!selectedDay||!prepareNewAbsence(selectedDay))return;segment(true);$('account-add-details').open=true;$('account-add-details').scrollIntoView({block:'center'});};$('home-week').onclick=e=>{const b=e.target.closest('[data-week-day]');if(b)showCalendarDate(b.dataset.weekDay);};
 $('groups-list').onchange=async e=>{const id=e.target.dataset.groupColor||e.target.dataset.groupIcon||e.target.dataset.groupFavorite;if(!id||!state.session.ensembles[id])return;let field,value;if(e.target.dataset.groupColor){field=`colors/${id}`;value=e.target.value;if(!/^#[0-9a-fA-F]{6}$/.test(value))return;}else if(e.target.dataset.groupIcon){field=`groupPreferences/${id}/icon`;value=e.target.value;if(!Object.hasOwn(groupIcons,value))return;}else{field=`groupPreferences/${id}/favorite`;value=e.target.checked;}try{await update(ref(db),{[`${path(currentUid())}/${field}`]:value});}catch(err){showError(err);repaint();}};
 initSettings();
 const cancel=document.createElement('button');cancel.type='button';cancel.id='absence-cancel-edit';cancel.className='btn-secondary btn-full hidden';cancel.textContent=tr('Annuler','Cancel','Abbrechen');cancel.onclick=()=>{$('account-absence-form').reset();$('account-end').min='';resetAbsenceEditor();$('account-add-details').open=false;};$('account-absence-form').append(cancel);
 const theme=$('account-theme'),mq=matchMedia('(prefers-color-scheme: dark)');theme.value=localStorage.getItem('cadenza_theme_v1')||'auto';const apply=()=>{document.documentElement.dataset.theme=theme.value==='auto'?(mq.matches?'dark':'light'):theme.value;document.querySelector('meta[name="theme-color"]').content=document.documentElement.dataset.theme==='dark'?'#142525':'#ffffff';
 for(const b of document.querySelectorAll('[data-palette]'))b.setAttribute('aria-pressed',String(b.dataset.palette===theme.value));};theme.onchange=()=>{localStorage.setItem('cadenza_theme_v1',theme.value);apply();};mq.addEventListener?.('change',apply);apply();
 $('global-calendar-open').onclick=async()=>{const p=$('global-calendar-panel');p.classList.toggle('hidden');p.open=!p.classList.contains('hidden');if(p.open){p.scrollIntoView({block:'start'});const b=$('global-calendar-create');b.disabled=true;try{await refreshSubscriptions();}finally{b.disabled=false;}}};
 const call=calendarCall;
 const action=(id,fn)=>{$(id).onclick=async()=>{const b=$(id);if(b.disabled)return;b.disabled=true;try{await fn();$('global-calendar-status').textContent='';}catch(e){$('global-calendar-status').textContent=e.message;}finally{b.disabled=false;renderGlobalLink();}};};
 action('global-calendar-create',async()=>{if(globalToken())return;if(!Object.keys(state.session.ensembles).length)throw Error(tr('Rejoignez d’abord un ensemble.','Join an ensemble first.','Tritt zuerst einem Ensemble bei.'));const d=await call('subscribe-global',{language});if(!/^[a-f0-9]{64}$/.test(d.token||''))throw Error('Invalid token');localStorage.setItem(globalTokenKey(),d.token);await refreshSubscriptions();});action('global-calendar-copy',async()=>{if(!await copyTextReliable(`${CALENDAR_SERVICE_URL}/${globalToken()}.ics`))throw Error(tr('Copie impossible.','Unable to copy.','Kopieren fehlgeschlagen.'));showToast(tr('Lien copié.','Link copied.','Link kopiert.'));});action('global-calendar-revoke',async()=>{if(!confirm(tr('Révoquer ce lien ?','Revoke this link?','Link widerrufen?')))return;await call('revoke',{token:globalToken()});localStorage.removeItem(globalTokenKey());await refreshSubscriptions();});
}
const globalTokenKey=()=>`cadenza_global_calendar_${currentUid()}`;
function globalToken(){const token=localStorage.getItem(globalTokenKey());return /^[a-f0-9]{64}$/.test(token||'')?token:null;}
function renderGlobalLink(){const t=globalToken();$('global-calendar-create').classList.toggle('hidden',!!t);$('global-calendar-ready').classList.toggle('hidden',!t);$('global-calendar-url').value=t?`${CALENDAR_SERVICE_URL}/${t}.ics`:'';if(t)$('global-calendar-apple').href=`${CALENDAR_SERVICE_URL}/${t}.ics`.replace(/^https:/,'webcal:');else $('global-calendar-apple').removeAttribute('href');}

const groupIcons={music:'♪',duo:'♫',orchestra:'♬',star:'★',note:'♩'};const groupIconLabel=k=>({music:tr('Musique','Music','Musik'),duo:tr('Duo','Duo','Duo'),orchestra:tr('Orchestre','Orchestra','Orchester'),star:tr('Étoile','Star','Stern'),note:tr('Note','Note','Note')})[k];
const iconPaths={music:'<path d="M9 18V5l12-2v13M9 9l12-2"/><ellipse cx="6" cy="18" rx="3" ry="2"/><ellipse cx="18" cy="16" rx="3" ry="2"/>',duo:'<path d="M8 17V6l5-2v10M17 19V9l4-1"/><ellipse cx="5" cy="17" rx="3" ry="2"/><ellipse cx="14" cy="19" rx="3" ry="2"/>',orchestra:'<circle cx="12" cy="7" r="3"/><path d="M6 20v-2a6 6 0 0 1 12 0v2M4 12a3 3 0 1 1 0-6M20 12a3 3 0 1 0 0-6M2 20v-2a4 4 0 0 1 3-4M22 20v-2a4 4 0 0 0-3-4"/>',star:'<path d="m12 3 2.8 5.8 6.4.9-4.6 4.5 1.1 6.4-5.7-3-5.7 3 1.1-6.4-4.6-4.5 6.4-.9Z"/>',note:'<path d="M10 18V4l8 3v4l-8-3"/><ellipse cx="7" cy="18" rx="3" ry="2"/>'};
function groupIcon(key){return `<svg viewBox="0 0 24 24" aria-hidden="true">${iconPaths[key]||iconPaths.music}</svg>`;}


export function adviceForPoll(p){const uid=currentUid();const data=lastHub?.uid===uid?lastHub.data:[];const events=data.flatMap(({id,d})=>Object.values(d.rehearsals||{}).map(e=>({...e,ens:id})));const current=state.currentEnsembleData;if(current){const ens=state.session.activeEnsembleId;for(let i=events.length-1;i>=0;i--)if(events[i].ens===ens)events.splice(i,1);events.push(...Object.values(current.rehearsals||{}).map(e=>({...e,ens})));}return voteAdvice(p,events,lastHub?.uid===uid?lastHub.account.absences:current?.members?.[state.session.ensembles[state.session.activeEnsembleId]?.memberId]?.unavailabilities);}
function openSettings(key){const menu=$('account-menu'),sub=$('account-subpage');if(!menu||!sub)return;menu.classList.toggle('hidden',!!key);sub.classList.toggle('hidden',!key);for(const page of sub.querySelectorAll('[data-settings-page]'))page.classList.toggle('hidden',page.dataset.settingsPage!==key);if(key==='subscriptions')refreshSubscriptions();
 if(key)$('account-back').focus({preventScroll:true});window.scrollTo(0,0);}
const OFFLINE='cadenza_rc6_offline';const optKey=uid=>`cadenza_offline_opt_${uid}`;
function clearOffline(){localStorage.removeItem(OFFLINE);}
function reconcileOffline(uid){const saved=readLocal(OFFLINE);if(saved&&saved.uid!==uid)clearOffline();}
function saveOffline(events,stamp){const uid=currentUid();if(!uid||localStorage.getItem(optKey(uid))!=='1')return;try{localStorage.setItem(OFFLINE,JSON.stringify({uid,...offlineProjection(events,stamp)}));}catch{}}
function initSettings(){for(const b of document.querySelectorAll('[data-account-page]'))b.onclick=()=>openSettings(b.dataset.accountPage);$('account-back').onclick=()=>openSettings(null);$('account-calendar-global').onclick=()=>{showGlobalAgenda();const p=$('global-calendar-panel');if(p.classList.contains('hidden'))$('global-calendar-open').click();else{p.open=true;p.scrollIntoView({block:'start'});refreshSubscriptions();}};$('account-calendar-refresh').onclick=refreshSubscriptions;$('account-offline').checked=localStorage.getItem(optKey(currentUid()))==='1';$('account-offline').onchange=e=>{if(e.target.checked){localStorage.setItem(optKey(currentUid()),'1');repaint();}else{localStorage.removeItem(optKey(currentUid()));clearOffline();}};$('account-offline-clear').onclick=()=>{clearOffline();localStorage.removeItem(optKey(currentUid()));$('account-offline').checked=false;showToast(tr('Copie effacée.','Copy cleared.','Kopie gelöscht.'));};}
async function calendarCall(action,body){const res=await fetch(`${CALENDAR_SERVICE_URL}/api/${action}`,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${await auth.currentUser.getIdToken()}`},body:JSON.stringify(body),credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(15000)});if(!res.ok)throw Error(tr('Service calendrier indisponible.','Calendar service unavailable.','Kalenderdienst nicht verfügbar.'));return res.json();}
let subscriptionEpoch=0;
async function refreshSubscriptions(){const uid=currentUid(),epoch=++subscriptionEpoch;if(!uid)return;const status=$('account-calendar-status');try{const legacy=[globalToken(),...Object.entries(state.session.ensembles).map(([id,s])=>localStorage.getItem(`cadenza_calendar_v1:${id}:${s.memberId}`))].filter(t=>/^[a-f0-9]{64}$/.test(t||''));const adopted=[];for(const token of new Set(legacy)){const r=await calendarCall('adopt',{token});if(r.ok&&r.link)adopted.push(r.link);}const d=await calendarCall('list',{});if(uid!==currentUid()||epoch!==subscriptionEpoch)return;const links=[...new Map([...(Array.isArray(d.links)?d.links:[]),...adopted].filter(l=>/^[a-f0-9]{64}$/.test(l.token||'')).map(l=>[l.token,l])).values()];const global=links.find(l=>l.kind==='global');if(global)localStorage.setItem(globalTokenKey(),global.token);else localStorage.removeItem(globalTokenKey());for(const [id,s] of Object.entries(state.session.ensembles)){const k=`cadenza_calendar_v1:${id}:${s.memberId}`,l=links.find(x=>x.ensembleId===id&&x.memberId===s.memberId);if(l)localStorage.setItem(k,l.token);else localStorage.removeItem(k);}const root=$('account-calendar-links');root.replaceChildren();for(const l of links){const card=document.createElement('div');card.className='rc6-subscription';const title=document.createElement('strong');title.textContent=l.kind==='global'?tr('Agenda global','Global calendar','Gesamtkalender'):state.session.ensembles[l.ensembleId]?.ensembleName||l.ensembleId;card.append(title);for(const [label,handler] of [[tr('Copier le lien','Copy link','Link kopieren'),async()=>{if(await copyTextReliable(`${CALENDAR_SERVICE_URL}/${l.token}.ics`))showToast(tr('Lien copié.','Link copied.','Link kopiert.'));}],[tr('Révoquer','Revoke','Widerrufen'),async()=>{if(!confirm(tr('Révoquer ce lien ?','Revoke this link?','Link widerrufen?')))return;await calendarCall('revoke',{token:l.token});if(globalToken()===l.token)localStorage.removeItem(globalTokenKey());const k=`cadenza_calendar_v1:${l.ensembleId}:${l.memberId}`;if(localStorage.getItem(k)===l.token)localStorage.removeItem(k);await refreshSubscriptions();}]]){const b=document.createElement('button');b.type='button';b.className='btn-secondary';b.textContent=label;b.onclick=async()=>{b.disabled=true;try{await handler();}catch(e){showError(e);}finally{b.disabled=false;}};card.append(b);}root.append(card);}status.textContent=links.length?'':tr('Aucun abonnement enregistré.','No saved subscriptions.','Keine gespeicherten Abonnements.');renderGlobalLink();}catch(e){if(epoch===subscriptionEpoch){status.textContent=e.message;$('global-calendar-status').textContent=e.message;}}}

export async function refreshVoteAdviceMany(polls){const uid=currentUid();if(!uid)return null;const load=async()=>{const account=await val(path(uid))||{},links=account.memberships||{};const data=await Promise.all(Object.entries(links).map(async ([id,mid])=>{const [d,owner]=await Promise.all([val(`ensembles/${id}`),val(`profileOwners/${id}/${mid}`)]);return owner===uid&&d?.members?.[mid]?{id,d}:null;}));if(uid!==currentUid())return null;const events=data.filter(Boolean).flatMap(({id,d})=>Object.values(d.rehearsals||{}).map(e=>({...e,ens:id})));return polls.map(p=>voteAdvice(p,events,account.absences));};let timer;try{return await Promise.race([load(),new Promise(resolve=>{timer=setTimeout(()=>resolve(null),3500);})]);}catch{return null;}finally{clearTimeout(timer);}}

// RC8: the global agenda opens a read-only event sheet; editing remains in the ensemble.
function setOnboardingChoice(choice){
 if(choice==='create'||choice==='join')requestAnimationFrame(()=>$(choice==='create'?'create-ensemble-name':'join-code').focus({preventScroll:true}));
 const root=$('view-onboarding');root.dataset.choice=choice||'';$('rc8-recovery-note').classList.toggle('hidden',choice!=='recover');}
function showEventDetail(ens,id){const group=lastHub?.data?.find(g=>g.id===ens),e=group?.d?.rehearsals?.[id];if(!e||!state.session.ensembles[ens])return;const dlg=$('rc8-event-dialog'),root=$('rc8-event-content');root.innerHTML=`<div class="rc8-detail-head"><small>${esc(group.d.name)}</small><button type="button" class="btn-secondary" data-dismiss aria-label="${txt('Fermer','Close','Schließen')}">×</button></div><h2 id="rc8-event-title">${esc(getEventMeta(e.eventType).label)}</h2><p>${esc(new Date(e.date+'T12:00:00').toLocaleDateString(locale,{dateStyle:'full'}))}</p><strong>${esc(timeLabel(e))}</strong>${[['Lieu','Location','Ort',e.location],['Programme','Programme','Programm',e.program],['Notes','Notes','Notizen',e.notes],['Raccord','Soundcheck','Anspielprobe',e.soundcheckTime],['Tenue','Dress code','Kleidung',e.dressCode],['Cachet','Fee','Honorar',e.concertFee]].filter(x=>x[3]).map(x=>`<div class="rc8-detail-field"><small>${txt(x[0],x[1],x[2])}</small><p>${esc(x[3])}</p></div>`).join('')}<button type="button" class="btn-primary btn-full" data-open-exact>${txt('Ouvrir dans l’ensemble','Open in ensemble','Im Ensemble öffnen')}</button>`;root.querySelector('[data-dismiss]').onclick=()=>dlg.close();root.querySelector('[data-open-exact]').onclick=()=>{dlg.close();openGroup(ens,null,id);};if(!dlg.open)dlg.showModal();}
function showConflictDetails(events){const dlg=$('rc8-event-dialog'),root=$('rc8-event-content');root.innerHTML=`<div class="rc8-detail-head"><h2 id="rc8-event-title">${txt('Conflits horaires','Time conflicts','Terminkonflikte')}</h2><button type="button" class="btn-secondary" data-dismiss aria-label="${txt('Fermer','Close','Schließen')}">×</button></div>${events.map(e=>`<button type="button" class="hub-event" data-ens="${esc(e.ens)}" data-id="${esc(e.id)}"><span>${esc(e.ensemble)}<br>${esc(formatShortDateFr(e.date))} · ${esc(timeLabel(e))}</span></button>`).join('')}`;root.querySelector('[data-dismiss]').onclick=()=>dlg.close();root.querySelectorAll('[data-ens]').forEach(b=>b.onclick=()=>showEventDetail(b.dataset.ens,b.dataset.id));if(!dlg.open)dlg.showModal();}

export async function refreshVoteAdvice(p){return (await refreshVoteAdviceMany([p]))?.[0]||null;}
