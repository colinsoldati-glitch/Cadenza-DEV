import { APP_VERSION, CALENDAR_SERVICE_URL, copyTextReliable, auth, db, ref, get, update, onValue, state, $, esc, genId, saveSession, showToast, formatShortDateFr, getEventMeta } from './config.js';
import { createUserWithEmailAndPassword, signInWithEmailAndPassword, signOut, sendEmailVerification, sendPasswordResetEmail, onAuthStateChanged, updateProfile, updatePassword, verifyBeforeUpdateEmail, reauthenticateWithCredential, EmailAuthProvider, deleteUser } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';
import { language, locale, localizePeriod } from './i18n.js';
import { deleteToken } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-messaging.js';
import { mergeLegacyAbsences, absenceWrites, projectHub, accountDeletionWrites } from './account-model.js';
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
const colors=['#315b92','#8c487e','#237a71','#a45b28','#6353a1','#54722e','#a04649'];
const colorFor=id=>assignedColors.get(id)||colors[0];
function assignColors(data,account){assignedColors=new Map(data.map(({id})=>[id,/^#[0-9a-fA-F]{6}$/.test(account?.colors?.[id]||'')?account.colors[id]:colors[Array.from(id).reduce((h,c)=>(Math.imul(h,31)+c.charCodeAt(0))>>>0,0)%colors.length]]));}
const txt=(fr,en,de)=>esc(tr(fr,en,de));
const todayISO=()=>{const n=new Date();return `${n.getFullYear()}-${String(n.getMonth()+1).padStart(2,'0')}-${String(n.getDate()).padStart(2,'0')}`;};
let lastHub=null, monthCursor=new Date(), selectedDay=null, filterGroup="", editAbsence=null;
const hubViews=["home","global-agenda","groups","account"];
let hubView=null,hubEpoch=0,hubOff=[],hubTimer=null,deleting=false;
const setHtml=(id,html)=>{const el=$(id);if(el._hubHtml!==html){el.innerHTML=html;el._hubHtml=html;}};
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
function renderIdentity(){const u=auth.currentUser;if(!u)return;const name=(u.displayName||'').trim(); $('home-greeting').textContent=name?tr(`Bonjour ${name}`,`Hello ${name}`,`Hallo ${name}`):tr('Bonjour !','Hello!','Hallo!');$('account-title').textContent=name||tr('Mon profil','My profile','Mein Profil');$('account-email').textContent=u.email||'';$('account-avatar').textContent=name?Array.from(name.trim())[0].toLocaleUpperCase(language):'♪';if(document.activeElement!==$('account-name'))$('account-name').value=name;}
function showHub(view){if(!currentUid()||deleting)return;const wasHub=!!hubView;hubView=view;state.unsubscribeEnsemble?.();state.unsubscribeEnsemble=null;state.currentEnsembleData=null;state.verifiedPopupEnsembleId=null;
 ['view-install-tuto','view-onboarding','view-agenda','view-avail','view-ensemble','app-nav'].forEach(id=>$(id).classList.add('hidden'));
 hubViews.forEach(v=>$(`view-${v}`).classList.toggle('hidden',v!==view));$('app-header').classList.remove('hidden');$('btn-invite-top').classList.add('hidden');$('header-ensemble-name').textContent=({home:tr('Mon espace','My space','Mein Bereich'),'global-agenda':tr('Mon agenda','My agenda','Mein Kalender'),groups:tr('Mes ensembles','My ensembles','Meine Ensembles'),account:tr('Mon compte','My account','Mein Konto')})[view];setHubNav(view);refreshGroupPicker();renderIdentity();renderRecoveryHints();window.scrollTo(0,0);if(lastHub?.uid===currentUid())renderHub(lastHub.data,lastHub.account);if(!wasHub)startHubWatch();}
export function showAccountOverview(){showHub('account');}
export function showHome(){showHub('home');}
export function showGlobalAgenda(){showHub('global-agenda');}
export function showGroups(){showHub('groups');}
export function hideAccountOverview(){stopHub();hubViews.forEach(v=>$(`view-${v}`).classList.add('hidden'));}
function openGroup(id,poll){if(!state.session.ensembles[id])return;hideAccountOverview();state.session.activeEnsembleId=id;saveSession();enterHook(id,poll||null);}
function joinGroup(){hideAccountOverview();['join-code-field','create-card','onboarding-divider'].forEach(id=>$(id).classList.remove('hidden'));$('join-code').value='';$('join-existing-members-box').classList.add('hidden');onboardingHook();}
function setStatus(message){$('account-status').textContent=message;$('home-status').textContent=message;$('agenda-status').textContent=message;$('groups-status').textContent=message;}
function showError(e){const map={'auth/invalid-credential':tr('Mot de passe actuel incorrect.','Incorrect current password.','Aktuelles Passwort falsch.'),'auth/wrong-password':tr('Mot de passe actuel incorrect.','Incorrect current password.','Aktuelles Passwort falsch.'),'auth/email-already-in-use':tr('Cette adresse est déjà utilisée.','This address is already in use.','Diese Adresse wird bereits verwendet.'),'auth/requires-recent-login':tr('Reconnectez-vous puis réessayez.','Sign in again and retry.','Bitte erneut anmelden und versuchen.')};const m=map[e.code]||e.message;setStatus(m);showToast(m);}
function listMarkup(data){return data.map(({id,s,d})=>`<button type="button" class="hub-group" style="--group-color:${colorFor(id)}" data-account-open="${esc(id)}"><span class="hub-group-icon" aria-hidden="true">♪</span><span class="hub-group-copy"><strong>${esc(d.name)}</strong><small>${esc(s.instrument)} · ${Object.keys(d.members||{}).length} ${txt('membre(s)','member(s)','Mitglied(er)')}</small></span><span class="hub-arrow" aria-hidden="true">›</span></button>`).join('')||`<p class="hub-empty">${txt('Aucun ensemble lié.','No linked ensembles.','Keine verknüpften Ensembles.')}</p>`;}
const dateChip=d=>`<span class="hub-date"><strong>${esc(d.slice(8,10))}</strong><small>${esc(new Date(`${d}T12:00:00`).toLocaleDateString(locale,{month:'short'}))}</small></span>`;
const timeLabel=p=>p.timeMode==='day'?tr('Journée entière','All day','Ganztägig'):p.period?localizePeriod(p.period):[p.startTime,p.endTime].filter(Boolean).join(' – ');
function renderHub(data,account){lastHub={uid:currentUid(),data,account};assignColors(data,account);const today=todayISO();const groups=listMarkup(data);setHtml('home-groups',groups);setHtml('account-overview-list',groups);$('home-today').textContent=new Date().toLocaleDateString(locale,{weekday:'long',day:'numeric',month:'long'});
 const {events,pending}=projectHub(data,today);
 $('home-pending-badge').textContent=pending.length;
 const row=(r,poll)=>`<button type="button" class="hub-event" style="--group-color:${colorFor(r.ens)}" data-account-open="${esc(r.ens)}" ${poll?`data-poll-id="${esc(r.id)}"`:''}>${dateChip(r.date)}<span class="hub-event-copy"><span class="hub-group-label">${esc(r.ensemble)}</span><strong>${esc(getEventMeta(r.eventType).label)}${timeLabel(r)?' · '+esc(timeLabel(r)):''}</strong>${r.location?`<small>${esc(r.location)}</small>`:''}</span><span class="hub-arrow" aria-hidden="true">›</span></button>`;
 setHtml('home-next',events.slice(0,1).map(r=>row(r,false)).join('')||`<p class="hub-empty">${txt('Aucun événement à venir.','No upcoming events.','Keine kommenden Termine.')}</p>`);
 setHtml('account-pending',pending.map(r=>row(r,true)).join('')||`<p class="hub-empty hub-clear">✓ ${txt('Toutes vos réponses sont à jour.','All your votes are up to date.','Alle Antworten sind aktuell.')}</p>`);
 renderGlobalAgenda(data,account,row);renderGroups(data,pending,events);
 const abs=Object.values(account?.absences||{}).sort((a,b)=>a.startDate.localeCompare(b.startDate));const ar=a=>`<div class="hub-absence"><span class="absence-mark" aria-hidden="true">–</span><div><strong>${esc(formatShortDateFr(a.startDate))}${a.endDate!==a.startDate?' – '+esc(formatShortDateFr(a.endDate)):''}</strong>${a.reason?`<small>${esc(a.reason)}</small>`:''}</div><button type="button" class="btn-secondary" data-account-edit="${esc(a.id)}">${txt('Modifier','Edit','Bearbeiten')}</button><button type="button" class="btn-del-subtle" data-account-delete="${esc(a.id)}">${txt('Supprimer','Delete','Löschen')}</button></div>`;
 const upcoming=abs.filter(a=>a.endDate>=today),past=abs.filter(a=>a.endDate<today);$('account-absence-count').textContent=upcoming.length;setHtml('account-absences',upcoming.map(ar).join('')||`<p class="hub-empty">${txt('Aucune absence à venir.','No upcoming absences.','Keine kommenden Abwesenheiten.')}</p>`);$('account-past').classList.toggle('hidden',!past.length);setHtml('account-past-absences',past.map(ar).join(''));
 setHtml('account-notifications',data.map(({id,s,d})=>{const enabled=d.members[s.memberId].pushEnabled===true;return `<div class="hub-notification" style="--group-color:${colorFor(id)}"><div class="hub-notification-head"><strong>${esc(d.name)}</strong><button type="button" class="btn-secondary" data-push-group="${esc(id)}" data-push-enabled="${enabled}" aria-pressed="${enabled}">${enabled?txt('Désactiver','Disable','Deaktivieren'):txt('Activer','Enable','Aktivieren')}</button></div><div class="hub-notification-actions"><span>${enabled?txt('Alertes actives','Alerts on','Mitteilungen aktiv'):txt('Alertes désactivées','Alerts off','Mitteilungen aus')}</span>${enabled?`<button type="button" class="btn-secondary" data-test-group="${esc(id)}">${txt('Tester','Test','Testen')}</button>`:''}</div><label class="toggle-row"><input type="checkbox" data-reminder-group="${esc(id)}" ${d.autoRemindEve!==false?'checked':''}><span>${txt('Rappel collectif la veille à 19h','Group reminder the day before at 19:00','Gruppenerinnerung am Vortag um 19 Uhr')}</span></label></div>`;}).join('')||`<p class="hub-empty">${txt('Aucun ensemble lié.','No linked ensembles.','Keine verknüpften Ensembles.')}</p>`);
 refreshGroupPicker();renderRecoveryHints();renderGlobalLink();}
async function startHubWatch(){const epoch=++hubEpoch,uid=currentUid();hubOff.forEach(fn=>fn());hubOff=[];clearTimeout(hubTimer);setStatus(tr('Synchronisation…','Syncing…','Synchronisierung…'));try{const account=await val(path(uid))||{};if(epoch!==hubEpoch||!hubView)return;const links=account.memberships||{};let acc=account;const snapshots=new Map();const owners=await Promise.all(Object.entries(links).map(async ([id,mid])=>[id,mid,await val(`profileOwners/${id}/${mid}`)]));if(epoch!==hubEpoch||!hubView)return;const valid=owners.filter(([id,mid,owner])=>owner===uid);const ready=new Set();const paint=()=>{if(epoch!==hubEpoch||!hubView||deleting)return;clearTimeout(hubTimer);hubTimer=setTimeout(()=>{if(epoch!==hubEpoch||ready.size!==valid.length)return;const data=valid.flatMap(([id,mid])=>{const d=snapshots.get(id),m=d?.members?.[mid];return m?[{id,s:{memberId:mid,name:m.name,instrument:m.instrument,ensembleName:d.name},d}]:[];});state.session.ensembles=Object.fromEntries(data.map(({id,s})=>[id,s]));renderHub(data,acc);setStatus('');},40);};for(const [id] of valid)hubOff.push(onValue(ref(db,`ensembles/${id}`),snap=>{snapshots.set(id,snap.val());ready.add(id);paint();},showError));hubOff.push(onValue(ref(db,path(uid)),snap=>{const next=snap.val()||{};if(JSON.stringify(next.memberships||{})!==JSON.stringify(links)){if(epoch===hubEpoch&&!deleting)startHubWatch();return;}acc=next;paint();},showError));paint();}catch(e){if(epoch===hubEpoch)showError(e);}}
async function reauth(password){const u=auth.currentUser;if(!u?.email)throw Error('Account unavailable');await reauthenticateWithCredential(u,EmailAuthProvider.credential(u.email,password));return u;}
async function deletePersonalAccount(password){const u=await reauth(password),uid=u.uid;deleting=true;try{const account=await val(path(uid))||{};const groups=await Promise.all(Object.entries(account.memberships||{}).map(async ([id,mid])=>{const [d,owner]=await Promise.all([val(`ensembles/${id}`),val(`profileOwners/${id}/${mid}`)]);return {id,mid,d,owner};}));const writes=accountDeletionWrites(uid,groups);await u.getIdToken(true);await update(ref(db),writes);if(state.messagingInstance)try{await deleteToken(state.messagingInstance);}catch(e){console.warn('FCM token cleanup',e);}try{await deleteUser(u);}catch(e){throw Error(tr('Données personnelles effacées, mais suppression de la connexion non confirmée. Réessayez la suppression du compte.','Personal data removed, but sign-in deletion was not confirmed. Retry account deletion.','Persönliche Daten gelöscht, aber Kontolöschung nicht bestätigt. Bitte erneut versuchen.'));}localStorage.removeItem(`cadenza_active_${uid}`);localStorage.removeItem(`cadenza_global_calendar_${uid}`);location.reload();}finally{deleting=false;if(hubView&&auth.currentUser)startHubWatch();}}
export function initAccountUI(){
 $('btn-account-top').onclick=showAccountOverview;$('btn-open-transfer').textContent=tr('Mon compte et mes ensembles','My account and ensembles','Mein Konto und Ensembles');$('account-version').textContent=`Cadenza · ${APP_VERSION}`;
 $('home-recover').onclick=showAccountOverview;$('nav-home').onclick=showHome;$('nav-account').onclick=showAccountOverview;$('nav-global-agenda').onclick=showGlobalAgenda;$('nav-groups').onclick=showGroups;$('home-agenda').onclick=showGlobalAgenda;$('groups-join').onclick=joinGroup;initRc5Controls();$('header-group').onchange=e=>{const id=e.target.value;if(id==='+')joinGroup();else if(id)openGroup(id);else showHome();};$('home-join').onclick=$('account-join').onclick=joinGroup;$('account-tutorial').onclick=tutorialHook;$('ensemble-account-notifications').onclick=()=>{showAccountOverview();$('account-notification-menu').open=true;$('account-notifications').scrollIntoView({block:'center'});};
 $('account-logout').onclick=async()=>{const b=$('account-logout');b.disabled=true;try{if(state.messagingInstance){try{await deleteToken(state.messagingInstance);}catch(err){if(!confirm(tr('Impossible de révoquer les notifications de cet appareil. Se déconnecter quand même ?','Could not revoke notifications for this device. Sign out anyway?','Benachrichtigungen konnten nicht widerrufen werden. Trotzdem abmelden?')))return;}}await signOut(auth);location.reload();}catch(e){showError(e);}finally{b.disabled=false;}};
 $('account-refresh').onclick=startHubWatch;
 const submit=(id,fn)=>{$(id).onsubmit=async e=>{e.preventDefault();const b=e.target.querySelector('button[type="submit"]');if(b.disabled)return;b.disabled=true;try{await fn(e.target);}catch(err){showError(err);}finally{for(const input of e.target.querySelectorAll('input[type="password"]'))input.value='';b.disabled=false;}};};
 submit('account-name-form',async()=>{const displayName=$('account-name').value.trim();if(!displayName)return;await updateProfile(auth.currentUser,{displayName});renderIdentity();showToast(tr('Nom enregistré.','Name saved.','Name gespeichert.'));});
 submit('account-email-form',async f=>{const u=await reauth($('account-email-password').value);await verifyBeforeUpdateEmail(u,$('account-new-email').value.trim());f.reset();showToast(tr('Lien envoyé à la nouvelle adresse. Confirmez puis reconnectez-vous.','Link sent to the new address. Confirm, then sign in again.','Link an neue Adresse gesendet. Bestätigen und erneut anmelden.'));});
 submit('account-password-form',async f=>{const p=$('account-new-password').value;if(p.length<8||p!==$('account-confirm-password').value)throw Error(tr('Les mots de passe doivent correspondre (8 caractères minimum).','Passwords must match (8 characters minimum).','Passwörter müssen übereinstimmen (mindestens 8 Zeichen).'));const u=await reauth($('account-current-password').value);await updatePassword(u,p);f.reset();showToast(tr('Mot de passe modifié.','Password updated.','Passwort geändert.'));});
 submit('account-delete-form',async()=>{if(!$('account-delete-confirm').checked||!confirm(tr('Supprimer définitivement votre compte ? Les votes collectifs seront conservés.','Permanently delete your account? Shared votes will remain.','Konto endgültig löschen? Gemeinsame Abstimmungen bleiben erhalten.')))return;await deletePersonalAccount($('account-delete-password').value);});
 $('account-start').onchange=()=>{const v=$('account-start').value;$('account-end').min=v;if(!$('account-end').value||$('account-end').value<v)$('account-end').value=v;};
 submit('account-absence-form',async f=>{const startDate=$('account-start').value,endDate=$('account-end').value,reason=$('account-reason').value.trim();if(!startDate||!endDate||endDate<startDate)throw Error(tr('Dates invalides.','Invalid dates.','Ungültige Daten.'));const id=editAbsence||genId('una');const createdAt=lastHub?.account?.absences?.[id]?.createdAt||Date.now();await updateGlobalAbsences({[id]:{id,startDate,endDate,reason,createdAt}});editAbsence=null;resetAbsenceEditor();f.reset();$('account-end').min='';$('account-add-details').open=false;showToast(tr('Absence enregistrée.','Absence saved.','Abwesenheit gespeichert.'));});
 const handle=async e=>{const b=e.target.closest('button');if(!b||b.disabled)return;try{if(b.dataset.recoverEns){const id=b.dataset.recoverEns,s=hints[id];if(!confirm(tr(`Rattacher le profil ${s.name} à votre compte ?`,`Link ${s.name} to your account?`,`Profil ${s.name} mit deinem Konto verbinden?`)))return;b.disabled=true;await claimProfile(id,s.memberId);if(hubView)startHubWatch();}
 if(b.dataset.accountOpen)return openGroup(b.dataset.accountOpen,b.dataset.pollId);
 if(b.dataset.accountEdit){const a=lastHub?.account?.absences?.[b.dataset.accountEdit];if(a){editAbsence=a.id;$('account-start').value=a.startDate;$('account-end').min=a.startDate;$('account-end').value=a.endDate;$('account-reason').value=a.reason||'';$('account-add-details').open=true;$('account-add-absence').textContent=tr('Enregistrer','Save','Speichern');$('absence-cancel-edit').classList.remove('hidden');$('account-add-details').scrollIntoView({block:'center'});}return;}
 if(b.dataset.accountDelete&&confirm(tr('Supprimer cette absence de tous vos ensembles ?','Delete this absence from all ensembles?','Abwesenheit aus allen Ensembles löschen?'))){b.disabled=true;await updateGlobalAbsences({[b.dataset.accountDelete]:null});}
 if(b.dataset.pushGroup){b.disabled=true;await pushHook(b.dataset.pushGroup,b.dataset.pushEnabled==='true');}
 if(b.dataset.testGroup){b.disabled=true;await testHook(b.dataset.testGroup);}
 }catch(err){showError(err);}finally{b.disabled=false;}};
 hubViews.forEach(v=>$(`view-${v}`).addEventListener('click',handle));$('account-notifications').addEventListener('change',async e=>{const id=e.target.dataset.reminderGroup;if(!id)return;const checked=e.target.checked;e.target.disabled=true;try{await update(ref(db,`ensembles/${id}/autoRemindEve`),checked);}catch(err){e.target.checked=!checked;showError(err);}finally{e.target.disabled=false;}});$('onboarding-account').onclick=showAccountOverview;
}
export async function requireAccount(){
  const screen=$('view-auth'), status=$('auth-status'), form=$('auth-form');
  const splash=$('startup-screen');const showAuth=()=>{clearTimeout(window.cadenzaStartupTimer);splash.classList.add('hidden');screen.classList.remove('hidden');};const loading=()=>{clearTimeout(window.cadenzaStartupTimer);window.cadenzaStartupTimer=setTimeout(()=>$('startup-retry').classList.remove('hidden'),15000);screen.classList.add('hidden');splash.classList.remove('hidden');$('startup-message').textContent=tr('Chargement de votre espace…','Loading your space…','Dein Bereich wird geladen…');};
  const setStatus=s=>status.textContent=s;
  const email=()=>$('auth-email').value.trim();const pass=()=>$('auth-password').value;
  const error=e=>{const messages={'auth/invalid-credential':tr('Adresse ou mot de passe incorrect.','Incorrect email or password.','E-Mail oder Passwort falsch.'),'auth/email-already-in-use':tr('Un compte existe déjà pour cette adresse. Connectez-vous ou réinitialisez le mot de passe.','An account already exists. Sign in or reset your password.','Ein Konto existiert bereits. Melde dich an oder setze das Passwort zurück.'),'auth/operation-not-allowed':tr('La connexion e-mail/mot de passe doit être activée dans Firebase.','Enable email/password sign-in in Firebase.','E-Mail/Passwort in Firebase aktivieren.')};setStatus(messages[e.code]||tr('Action impossible : ','Unable to continue: ','Aktion fehlgeschlagen: ')+(e.code||e.message));};
  return new Promise(resolve=>{
    let done=false, operating=false;
    const check=async user=>{if(done)return;if(!user){showAuth();setStatus('');$('auth-verify-actions').classList.add('hidden');form.classList.remove('hidden');return;}
      if(!user.emailVerified){showAuth();form.classList.add('hidden');$('auth-verify-actions').classList.remove('hidden');setStatus(tr('Confirmez votre adresse e-mail, puis cliquez sur « J’ai confirmé ».','Verify your email, then click “I verified”.','Bestätige deine E-Mail und klicke auf „Bestätigt“.'));return;}
      done=true;loading();try{await user.getIdToken();try{await loadMemberships();}catch(e){if(!String(e.code||e.message).toLowerCase().includes("permission"))throw e;await user.reload();if(!user.emailVerified){done=false;return check(user);}await user.getIdToken(true);await loadMemberships();}screen.classList.add('hidden');resolve(user);}catch(e){done=false;$('startup-message').textContent=tr('Connexion indisponible. Réessayez.','Connection unavailable. Retry.','Verbindung nicht verfügbar. Erneut versuchen.');$('startup-retry').classList.remove('hidden');}
    };
    const action=fn=>async e=>{e?.preventDefault();if(operating)return;operating=true;try{await fn();}catch(err){error(err);}finally{operating=false;}};
    form.onsubmit=action(async()=>{await signInWithEmailAndPassword(auth,email(),pass());});
    $('auth-register').onclick=action(async()=>{if(!form.reportValidity())return;if(pass().length<8){setStatus(tr('8 caractères au minimum.','At least 8 characters.','Mindestens 8 Zeichen.'));return;}const c=await createUserWithEmailAndPassword(auth,email(),pass());await sendEmailVerification(c.user);});
    $('auth-reset').onclick=action(async()=>{if(!$('auth-email').reportValidity())return;try{await sendPasswordResetEmail(auth,email());}catch(err){if(err.code!=='auth/user-not-found')throw err;}setStatus(tr('Si ce compte existe, un e-mail de réinitialisation a été demandé.','If this account exists, a reset email was requested.','Falls das Konto existiert, wurde eine Reset-E-Mail angefordert.'));});
    $('auth-verified').onclick=action(async()=>{await auth.currentUser?.reload();await auth.currentUser?.getIdToken(true);await check(auth.currentUser);});
    $('auth-resend').onclick=action(async()=>{await sendEmailVerification(auth.currentUser);setStatus(tr('E-mail envoyé.','Email sent.','E-Mail gesendet.'));});
    $('auth-switch').onclick=action(async()=>{await signOut(auth);setStatus('');});
    onAuthStateChanged(auth,user=>{if(done){if(!user)location.reload();return;}check(user);},e=>{console.warn(e.code);$('startup-message').textContent=tr('Connexion indisponible. Réessayez.','Connection unavailable. Retry.','Verbindung nicht verfügbar. Erneut versuchen.');$('startup-retry').classList.remove('hidden');});
  });
}

function renderGroups(data,pending,events){
 const markup=data.map(({id,s,d})=>{const n=pending.filter(p=>p.ens===id).length,next=events.find(p=>p.ens===id);return `<article class="rc5-group-card" style="--group-color:${colorFor(id)}"><button type="button" class="hub-group" data-account-open="${esc(id)}"><span class="hub-group-icon">♪</span><span class="hub-group-copy"><strong>${esc(d.name)}</strong><small>${esc(s.instrument||'')} · ${Object.keys(d.members||{}).length} ${txt('membre(s)','member(s)','Mitglied(er)')}</small></span><span class="hub-arrow">›</span></button><div class="rc5-group-meta"><span>${n} ${txt('vote(s) attendu(s)','pending vote(s)','offene Stimme(n)')}${next?' · '+esc(formatShortDateFr(next.date)):''}</span><label>${txt('Couleur','Color','Farbe')} <input type="color" data-group-color="${esc(id)}" value="${colorFor(id)}" aria-label="${txt('Couleur de l’ensemble','Ensemble color','Ensemblefarbe')}"></label></div></article>`;}).join('');setHtml('groups-list',markup||`<p class="hub-empty">${txt('Aucun ensemble lié.','No linked ensembles.','Keine verknüpften Ensembles.')}</p>`);
}
const isoLocal=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
function renderGlobalAgenda(data,account,row){
 const options=`<option value="">${txt('Tous les ensembles','All ensembles','Alle Ensembles')}</option>`+data.map(({id,d})=>`<option value="${esc(id)}">${esc(d.name)}</option>`).join('');setHtml('agenda-filter',options);if(!data.some(g=>g.id===filterGroup))filterGroup='';$('agenda-filter').value=filterGroup;
 const all=data.flatMap(({id,d})=>Object.values(d.rehearsals||{}).filter(e=>/^\d{4}-\d{2}-\d{2}$/.test(e?.date||'')).map(e=>({...e,ens:id,ensemble:d.name}))).filter(e=>!filterGroup||e.ens===filterGroup).sort((a,b)=>(a.date+(a.startTime||'')).localeCompare(b.date+(b.startTime||'')));
 const y=monthCursor.getFullYear(),m=monthCursor.getMonth(),first=new Date(y,m,1),offset=(first.getDay()+6)%7,days=new Date(y,m+1,0).getDate(),today=todayISO();
 $('month-title').textContent=first.toLocaleDateString(locale,{month:'long',year:'numeric'});
 const headers=Array.from({length:7},(_,i)=>`<span class="rc5-weekday">${esc(new Date(2024,0,1+i).toLocaleDateString(locale,{weekday:'short'}))}</span>`).join('');
 const cells=Array.from({length:Math.ceil((offset+days)/7)*7},(_,i)=>{const day=new Date(y,m,i-offset+1),date=isoLocal(day),dots=[...new Set(all.filter(e=>e.date===date).map(e=>e.ens))],abs=Object.values(account.absences||{}).some(a=>a.startDate<=date&&a.endDate>=date);return `<button type="button" data-day="${date}" class="rc5-day ${day.getMonth()!==m?'other':''} ${date===today?'today':''} ${date===selectedDay?'selected':''} ${abs?'absent':''}" aria-pressed="${date===selectedDay}" aria-label="${esc(day.toLocaleDateString(locale,{dateStyle:'full'}))}${abs?', '+txt('indisponible','unavailable','abwesend'):''}, ${dots.length} ${txt('ensemble(s)','ensemble(s)','Ensemble(s)')}"><span>${day.getDate()}</span><span class="rc5-dots">${dots.slice(0,4).map(id=>`<i style="background:${colorFor(id)}"></i>`).join('')}${dots.length>4?'<i class="more-dot"></i>':''}</span></button>`;}).join('');setHtml('month-grid',headers+cells);
 const visible=all.filter(e=>selectedDay?e.date===selectedDay:e.date>=today);$('agenda-list-heading').textContent=selectedDay?new Date(selectedDay+'T12:00:00').toLocaleDateString(locale,{dateStyle:'full'}):tr('À venir','Upcoming','Demnächst');$('agenda-clear-date').classList.toggle('hidden',!selectedDay);setHtml('account-events',visible.map(e=>row(e,false)).join('')||`<p class="hub-empty">${txt('Aucun événement pour cette sélection.','No events for this selection.','Keine Termine für diese Auswahl.')}</p>`);
}
function repaint(){if(lastHub?.uid===currentUid())renderHub(lastHub.data,lastHub.account);}
function resetAbsenceEditor(){editAbsence=null;$('account-add-absence').textContent=tr('Déclarer une période d’absence','Declare an absence','Abwesenheit melden');$('absence-cancel-edit').classList.add('hidden');}
function initRc5Controls(){
 const segment=absence=>{$('global-events-panel').classList.toggle('hidden',absence);$('global-absence-panel').classList.toggle('hidden',!absence);$('global-events-tab').setAttribute('aria-pressed',String(!absence));$('global-absence-tab').setAttribute('aria-pressed',String(absence));};$('global-events-tab').onclick=()=>segment(false);$('global-absence-tab').onclick=()=>segment(true);
 $('month-prev').onclick=()=>{monthCursor=new Date(monthCursor.getFullYear(),monthCursor.getMonth()-1,1);selectedDay=null;repaint();};$('month-next').onclick=()=>{monthCursor=new Date(monthCursor.getFullYear(),monthCursor.getMonth()+1,1);selectedDay=null;repaint();};$('month-today').onclick=()=>{monthCursor=new Date();selectedDay=null;repaint();};$('agenda-clear-date').onclick=()=>{selectedDay=null;repaint();};$('month-grid').onclick=e=>{const b=e.target.closest('[data-day]');if(b){selectedDay=b.dataset.day;monthCursor=new Date(selectedDay+'T12:00:00');repaint();}};$('agenda-filter').onchange=e=>{filterGroup=e.target.value;repaint();};
 $('groups-list').onchange=async e=>{const id=e.target.dataset.groupColor,color=e.target.value;if(!id||!/^#[0-9a-fA-F]{6}$/.test(color)||!state.session.ensembles[id])return;try{await update(ref(db),{[`${path(currentUid())}/colors/${id}`]:color});}catch(err){showError(err);repaint();}};
 const cancel=document.createElement('button');cancel.type='button';cancel.id='absence-cancel-edit';cancel.className='btn-secondary btn-full hidden';cancel.textContent=tr('Annuler','Cancel','Abbrechen');cancel.onclick=()=>{$('account-absence-form').reset();$('account-end').min='';resetAbsenceEditor();};$('account-absence-form').append(cancel);
 const theme=$('account-theme'),mq=matchMedia('(prefers-color-scheme: dark)');theme.value=localStorage.getItem('cadenza_theme_v1')||'auto';const apply=()=>{document.documentElement.dataset.theme=theme.value==='auto'?(mq.matches?'dark':'light'):theme.value;document.querySelector('meta[name="theme-color"]').content=document.documentElement.dataset.theme==='dark'?'#121820':'#ffffff';};theme.onchange=()=>{localStorage.setItem('cadenza_theme_v1',theme.value);apply();};mq.addEventListener?.('change',apply);apply();
 $('global-calendar-open').onclick=()=>{const p=$('global-calendar-panel');p.classList.toggle('hidden');p.open=!p.classList.contains('hidden');if(p.open)p.scrollIntoView({block:'start'});};
 const call=async(action,body)=>{const res=await fetch(`${CALENDAR_SERVICE_URL}/api/${action}`,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${await auth.currentUser.getIdToken()}`},body:JSON.stringify(body),credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(15000)});if(!res.ok)throw Error(tr('Service calendrier indisponible.','Calendar service unavailable.','Kalenderdienst nicht verfügbar.'));return res.json();};
 const action=(id,fn)=>{$(id).onclick=async()=>{const b=$(id);if(b.disabled)return;b.disabled=true;try{await fn();$('global-calendar-status').textContent='';}catch(e){$('global-calendar-status').textContent=e.message;}finally{b.disabled=false;renderGlobalLink();}};};
 action('global-calendar-create',async()=>{if(globalToken())return;if(!Object.keys(state.session.ensembles).length)throw Error(tr('Rejoignez d’abord un ensemble.','Join an ensemble first.','Tritt zuerst einem Ensemble bei.'));const d=await call('subscribe-global',{language});if(!/^[a-f0-9]{64}$/.test(d.token||''))throw Error('Invalid token');localStorage.setItem(globalTokenKey(),d.token);});action('global-calendar-copy',async()=>{if(!await copyTextReliable(`${CALENDAR_SERVICE_URL}/${globalToken()}.ics`))throw Error(tr('Copie impossible.','Unable to copy.','Kopieren fehlgeschlagen.'));showToast(tr('Lien copié.','Link copied.','Link kopiert.'));});action('global-calendar-revoke',async()=>{if(!confirm(tr('Révoquer ce lien ?','Revoke this link?','Link widerrufen?')))return;await call('revoke',{token:globalToken()});localStorage.removeItem(globalTokenKey());});
}
const globalTokenKey=()=>`cadenza_global_calendar_${currentUid()}`;
function globalToken(){const token=localStorage.getItem(globalTokenKey());return /^[a-f0-9]{64}$/.test(token||'')?token:null;}
function renderGlobalLink(){const t=globalToken();$('global-calendar-create').classList.toggle('hidden',!!t);$('global-calendar-ready').classList.toggle('hidden',!t);$('global-calendar-url').value=t?`${CALENDAR_SERVICE_URL}/${t}.ics`:'';if(t)$('global-calendar-apple').href=`${CALENDAR_SERVICE_URL}/${t}.ics`.replace(/^https:/,'webcal:');else $('global-calendar-apple').removeAttribute('href');}
