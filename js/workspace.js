import { $, esc, getEventMeta, state } from './config.js';
import { locale, t, localizeLocation } from './i18n.js';
import { addDays, isoLocal, weekStart } from './planning-model.js';

const glyph = d => `<svg viewBox="0 0 24 24" aria-hidden="true" class="glyph"><path d="${d}"/></svg>`;
const calendar = glyph('M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2M8 3v4m8-4v4M3 10h18');
const pin = glyph('M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0ZM15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z');
const clock = glyph('M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 7v5l3 2');
const chevron = glyph('m9 6 6 6-6 6');
const day = iso => new Date(iso+'T12:00:00');
const longDate = new Intl.DateTimeFormat(locale, {weekday:'long',day:'numeric',month:'long'});
const readableDate = iso => Number.isFinite(day(iso).getTime()) ? longDate.format(day(iso)) : iso;
const fullDate = new Intl.DateTimeFormat(locale, {dateStyle:'full'});
const shortDay = new Intl.DateTimeFormat(locale, {weekday:'short'});

export function nextEvent(event, {hasGroups, time, conflict}) {
  const type = event ? getEventMeta(event.eventType).label : '';
  const title = event ? type : hasGroups ? t('Aucun événement à venir.') : t('Votre espace musical');
  const cta = event ? t('Voir les détails') : hasGroups ? t('Planifier un événement') : t('Créer ou rejoindre un ensemble');
  const action = event ? `data-account-open="${esc(event.ens)}" data-event-detail="${esc(event.id)}"`
    : hasGroups ? 'data-start="event"' : 'data-start="group"';
  return `<button type="button" class="feature-event" ${action}>
    <span class="feature-label">${esc(t(event || hasGroups ? 'Prochain rendez-vous' : 'Bienvenue sur Cadenza'))}</span>
    <strong>${esc(title)}</strong>
    ${event ? `<span class="feature-ensemble">${esc(event.ensemble)}</span>
    <span class="feature-when">
      <span>${calendar}${esc(readableDate(event.date))}</span>
      ${time ? `<span>${clock}${esc(time)}</span>` : ''}
    </span>
    ${event.location ? `<span class="feature-location">${pin}<span>${esc(localizeLocation(event.location))}</span></span>` : ''}
    ${conflict ? `<span class="feature-conflict">${esc(t('Conflit horaire'))}</span>` : ''}` : ''}
    <span class="feature-cta">${esc(cta)}${chevron}</span>
  </button>`;
}

export function timelineRow(r, {poll, color, time, chip, conflict}) {
  const type = getEventMeta(r.eventType).label;
  return `<button type="button" class="hub-event" style="--group-color:${color}" data-account-open="${esc(r.ens)}" ${poll ? 'data-poll-id' : 'data-event-detail'}="${esc(r.id)}">
    ${chip}
    <span class="hub-event-copy">
      <strong>${esc(r.ensemble)}</strong>
      <span class="event-meta"><span>${esc(type)}</span>${time ? `<span class="rc7-event-time">${esc(time)}</span>` : ''}</span>
      ${r.location ? `<small>${pin}<span>${esc(localizeLocation(r.location))}</span></small>` : ''}
      ${!poll && conflict ? `<small class="rc6-clash">${esc(t('Conflit horaire'))}</small>` : ''}
    </span>
    ${poll ? `<span class="rc8-vote-cta">${esc(t('Voter'))}</span>` : chevron}
  </button>`;
}

// Calendar dates are local dates. Index the events once for both home formats.
let miniCursor = new Date();
export function homeCalendar(events, account, colorFor, setHtml) {
  const today = isoLocal(new Date()), monday = weekStart(today);
  const first = new Date(miniCursor.getFullYear(),miniCursor.getMonth(),1);
  const start = weekStart(isoLocal(first));
  const days = new Date(first.getFullYear(),first.getMonth()+1,0).getDate();
  const count = 7 * Math.ceil(((first.getDay()+6)%7 + days)/7);
  const dates = new Map();
  for (const e of events) {
    if (!dates.has(e.date)) dates.set(e.date, new Set());
    dates.get(e.date).add(e.ens);
  }
  const absences = Object.values(account.absences || {});
  const button = (date, compact=false) => {
    const d = day(date), colors = [...(dates.get(date) || [])].slice(0,4).map(colorFor);
    const away = absences.some(a=>a?.startDate<=date && a.endDate>=date);
    const classes = [date===today?'today':'', away?'absent':'', !compact&&first.getMonth()!==d.getMonth()?'other':''].join(' ');
    const label = [fullDate.format(d), away?t('indisponible'):'', colors.length?t('Événements'):''].filter(Boolean).join(', ');
    return `<button type="button" class="rc5-day ${classes}" data-week-day="${date}" aria-label="${esc(label)}" ${date===today?'aria-current="date"':''}>
      ${compact?`<small>${esc(shortDay.format(d).replace(/\.$/,''))}</small>`:''}
      <span>${d.getDate()}</span>
      <span class="rc5-dots">${colors.map(c=>`<i style="background:${c}"></i>`).join('')}</span>
    </button>`;
  };
  const datesOfWeek = Array.from({length:7},(_,i)=>addDays(monday,i));
  setHtml('home-week',datesOfWeek.map(date=>button(date,true)).join(''));
  const headers = datesOfWeek.map(date=>`<span class="rc5-weekday">${esc(shortDay.format(day(date)).replace(/\.$/,''))}</span>`).join('');
  setHtml('mini-month',headers+Array.from({length:count},(_,i)=>button(addDays(start,i))).join(''));
  $('mini-date').textContent = first.toLocaleDateString(locale,{month:'long',year:'numeric'});
}

export function initWorkspace({onAdd, onDate, onMonth, onGroups}) {
  const dialog = $('quick-create'), select = $('quick-group');
  function showCreate() {
    const groups = Object.entries(state.session.ensembles);
    select.replaceChildren(...groups.map(([id,group])=>new Option(group.ensembleName || id, id)));
    if (state.session.activeEnsembleId) select.value = state.session.activeEnsembleId;
    if (select.selectedIndex === -1 && groups.length) select.selectedIndex = 0;
    $('quick-team').hidden = !groups.length;
    dialog.showModal();
  }
  $('open-create').onclick = showCreate;
  $('all-ensembles').onclick = onGroups;
  dialog.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (button) {
      dialog.close();
      if (button.dataset.action) onAdd(button.dataset.action, select.value);
    } else if (event.target === dialog) {
      const r=dialog.getBoundingClientRect(), {clientX:x,clientY:y}=event;
      if (x<r.left||x>r.right||y<r.top||y>r.bottom) dialog.close();
    }
  });
  $('home-next').addEventListener('click', e=>{
    const action=e.target.closest('button')?.dataset.start;
    if(action==='group')onAdd(action);
    if(action==='event')showCreate();
  });
  $('home-agenda').onclick = () => onDate(null, new Date(miniCursor));
  $('mini-month').onclick = e => {
    const date=e.target.closest('button')?.dataset.weekDay;
    if(date) onDate(date);
  };
  for(const [id,n] of [['mini-prev',-1],['mini-next',1]]) {
    $(id).onclick = () => {
      miniCursor = new Date(miniCursor.getFullYear(),miniCursor.getMonth()+n,1);
      onMonth();
    };
  }
  const filter = document.querySelector('.rc7-filter');
  document.addEventListener('click',e=>{
    if(filter.open && !e.composedPath().includes(filter)) filter.open=false;
  });
  for (const b of document.querySelectorAll('[data-palette]')) {
    b.onclick = () => {
      $('account-theme').value = b.dataset.palette;
      $('account-theme').dispatchEvent(new Event('change'));
    };
  }
}
