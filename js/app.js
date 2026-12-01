import { requireAccount, initAccountUI, registerAccountHooks, showAccountOverview, showHome } from "./accounts.js";
import { locale, language, localizeFormation, localizePeriod } from "./i18n.js";
import * as C18 from "./i18n.js";
import { APP_VERSION, KEYS, $ } from "./config.js";
import {
  registerUiHooks, initFormSelectors, initCalendarControls, initModalGlobalListeners
} from "./ui.js";
import {
  openAdminPinPrompt, maybeDisplayLatestAnnouncement, dismissWhatsNewModal, initAdminListeners
} from "./admin.js";
import {
  registerPollsHooks, archiveFailedPollsIfNeeded, renderPolls, openExactPoll,
  updatePollConflictsWarning, checkEditPollArchiveLock, resetPollSlots, initPollsListeners
} from "./polls.js";
import {
  registerAgendaHooks, renderAgenda, initAgendaListeners
  ,openExactEvent
} from "./agenda.js";
import {
  registerEnsembleHooks, initServiceWorkerAndPush, showInstallTutorial,
  proceedAfterTutorial, publishEnsembleNotification, switchTab, togglePushForGroup, testPushForGroup, initEnsembleListeners, enterEnsemble, showOnboarding
} from "./ensemble.js";

C18.initLanguage();
$("app-version-label").textContent = APP_VERSION;

// Connexion des modules entre eux (évite les dépendances circulaires)
registerUiHooks({
  updatePollConflictsWarning,
  checkEditPollArchiveLock,
  resetPollSlots,
  dismissWhatsNewModal
});

registerPollsHooks({
  publishEnsembleNotification,
  switchTab
});

registerAgendaHooks({
  publishEnsembleNotification,
  switchTab
});

registerEnsembleHooks({
  archiveFailedPollsIfNeeded,
  renderPolls,
  openExactPoll,
  openExactEvent,
  renderAgenda,
  openAdminPinPrompt,
  maybeDisplayLatestAnnouncement
});

// Initialisation de l'interface et des écouteurs
initFormSelectors();
initCalendarControls();
initModalGlobalListeners();

initPollsListeners();
initAgendaListeners();
initEnsembleListeners();

// Démarrage de l'application
(async function init() {
  const p = new URLSearchParams(window.location.search);
  if (p.get("ensemble")) {
    localStorage.setItem(KEYS.invite, JSON.stringify({
      ensembleId: p.get("ensemble"),
      memberId: p.get("member") || null
    }));
  }
  await requireAccount();
  initAdminListeners();
  registerAccountHooks({enter:enterEnsemble,onboarding:showOnboarding,tab:switchTab,push:togglePushForGroup,test:testPushForGroup,tutorial:showInstallTutorial});
  initAccountUI();
  // Messaging must not delay the first authenticated screen.
  initServiceWorkerAndPush().catch(err=>console.warn("Push initialization",err));
  const isStandalone = window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
  if (isStandalone) localStorage.setItem(KEYS.tuto, "1");
  // Home is the default even on the first authenticated visit. The install guide remains in Account.
  if (!localStorage.getItem(KEYS.invite)) showHome();
  else await proceedAfterTutorial();
  clearTimeout(window.cadenzaStartupTimer);$("startup-screen").classList.add("hidden");
  maybeDisplayLatestAnnouncement();
})().catch(err=>{console.error("Startup",err);$("startup-message").textContent=C18.t("Connexion indisponible. Réessayez.");$("startup-retry").classList.remove("hidden");});
