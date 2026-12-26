/**
 * =========================================================================
 * GREY CORNER • POINTAGE & PRÉSENCES
 * Module 6 : Contrôleur de Pointage & Cycle de Vie Applicatif
 * =========================================================================
 */

// ─────────────────────────────────────────────────────────────────────────
// 0. SÉCURITÉ : Fonction d'échappement HTML anti-XSS (globale)
// ─────────────────────────────────────────────────────────────────────────
function escapeHtml(str) {
  if (typeof str !== "string") return "";
  return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

// ─────────────────────────────────────────────────────────────────────────
// 1. PUNCH & POINTAGE CONTROLLER
// ─────────────────────────────────────────────────────────────────────────
const PunchController = (() => {
  async function sendToSheetBackground({ date, empNode, empKey, hA, retard, retardMin, motif, timestamp }) {
    // SÉCURITÉ : Authentification par token Firebase au lieu d'un secret statique
    let idToken = "";
    try {
      if (auth.currentUser) {
        idToken = await auth.currentUser.getIdToken(/* forceRefresh */ false);
      }
    } catch (e) {}

    const params = new URLSearchParams({
      action: "punch",
      idToken,
      date,
      empNode,
      empKey,
      hA,
      retard: String(!!retard),
      retardMin: String(retardMin || 0),
      motif: String(motif || "").trim(),
      status: "punch",
      timestamp: String(timestamp)
    });
    const url = Config.endpoints.gasExecUrl + "?" + params.toString();
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 6000);
      await fetch(url, { cache: "no-store", signal: ctrl.signal, keepalive: true });
      clearTimeout(t);
    } catch (e) {}
  }

  let busy = false; // Un seul pointage à la fois

  function announceAlreadyPunched(staffKey, dStr, hA, presHP) {
    StorageService.setPunchedLocal(dStr, staffKey, hA);
    FeedbackService.trigger("success");
    UIService.toast("Déjà pointé aujourd'hui ✅");
    renderServerPunch(staffKey, dStr, hA, presHP);
    HistoryService.loadHistorique(staffKey);
  }

  function renderServerPunch(staffKey, dStr, hA, presHP) {
    const effectiveHP = TeamService.getEffectiveHP(staffKey, dStr, presHP || "", hA);
    const lateMin = effectiveHP ? HistoryService.calculateLateMinutes(effectiveHP, hA, staffKey, dStr) : 0;
    UIService.renderPointedBox(hA, dStr, { hasHP: Boolean(effectiveHP), isLate: lateMin > 0, lateMin });
  }

  // Lit le pointage et la présence RH du jour. Lève une erreur TIMEOUT si le réseau ne répond pas ;
  // une lecture simplement refusée est traitée comme une absence de donnée.
  async function readToday(staffKey, dStr) {
    const [pu, pr] = await withTimeout(Promise.allSettled([
      db.ref(`punches/${dStr}/${staffKey}`).once("value"),
      db.ref(`presences/${dStr}/${staffKey}`).once("value")
    ]), 8000);
    return {
      punch: pu.status === "fulfilled" ? pu.value.val() : null,
      presence: pr.status === "fulfilled" ? pr.value.val() : null
    };
  }

  function showNotSaved(toastMsg, statusMsg) {
    FeedbackService.trigger("error");
    UIService.toast(toastMsg);
    UIService.updateGpsUI({
      text: statusMsg,
      textColor: "var(--coral-electric)",
      dotState: "bad",
      canPunch: true, // Permet de réessayer : le GPS est de toute façon revérifié à chaque appui
      showRetry: false
    });
  }

  async function handlePunch() {
    if (busy) return;
    busy = true;
    try {
      await runPunch();
    } catch (e) {
      console.error("[Pointage] Erreur inattendue:", e);
      showNotSaved("Erreur : pointage NON enregistré ❌", "Non enregistré — réessayez");
    } finally {
      busy = false;
    }
  }

  async function runPunch() {
    FeedbackService.trigger("tap");

    const selected = StorageService.getSelectedStaff();
    if (!selected) {
      FeedbackService.trigger("error");
      UIService.toast("Aucun profil sélectionné ❌");
      return;
    }

    const staffKey = SecurityService.keyStaff(selected);
    const dStr = TimeService.currentDateStr();
    const hA = TimeService.currentTimeHHMM();
    const ts = TimeService.getTrustedDate().getTime();

    UIService.setPunchButtonEnabled(false);

    // Ménage : pointage automatique, jamais manuel
    if (TeamService.isAutoPunch(staffKey)) {
      await refreshToday(staffKey);
      return;
    }

    // 1. Vérification locale
    if (StorageService.isPunchedLocal(dStr, staffKey)) {
      const localTime = StorageService.getPunchedTimeLocal(dStr, staffKey);
      FeedbackService.trigger("success");
      UIService.toast("Déjà pointé aujourd'hui ✅");
      UIService.renderPointedBox(localTime || hA, dStr);
      return;
    }

    // 2. Vérification sur Firebase (cas reconnexion ou saisie gérant)
    let today;
    try {
      today = await readToday(staffKey, dStr);
    } catch (e) {
      showNotSaved("Pas de réseau : pointage NON enregistré 📡", "Pas de réseau — réessayez");
      return;
    }
    if (isExplicitMaladie(today.presence) || isExplicitMaladie(today.punch)) {
      FeedbackService.trigger("error");
      UIService.toast("Arrêt Maladie déclaré aujourd'hui 🩺");
      UIService.renderMaladieBox(dStr);
      return;
    }
    const existingHA = today.punch?.hA || today.presence?.hA || null;
    if (existingHA) {
      announceAlreadyPunched(staffKey, dStr, existingHA, today.presence?.hP);
      return;
    }

    // 3. Contrôle GPS EN DIRECT (Anti-Triche & Vérification immédiate sur place)
    UIService.toast("Vérification GPS en direct… 🛰️");
    const liveGps = await GpsService.verifyLivePosition(true);
    if (!liveGps || !liveGps.ok) {
      FeedbackService.trigger("error");
      UIService.toast(liveGps?.text || "Position GPS non validée (hors zone) ❌");
      return;
    }

    UIService.setPunchButtonEnabled(false);

    // 4. Calcul du retard
    await TeamService.ensureTodayShifts(staffKey);
    const effectiveHP = TeamService.getEffectiveHP(staffKey, dStr, today.presence?.hP || "", hA);
    const hasHP = Boolean(effectiveHP);
    const retardMin = hasHP ? HistoryService.calculateLateMinutes(effectiveHP, hA, staffKey, dStr) : 0;
    const retard = retardMin > 0;

    // 5. Enregistrement IMMÉDIAT, avant toute question à l'employé.
    // Schéma exact et strict conforme aux règles de sécurité Firebase Database
    UIService.toast("Enregistrement en cours… ⏳");
    const saving = db.ref(`punches/${dStr}/${staffKey}`).set({
      empKey: staffKey,
      hA: String(hA),
      retard,
      retardMin,
      timestamp: Number(ts)
    });
    try {
      try {
        await withTimeout(saving, 10000);
      } catch (e) {
        if (e?.code !== "TIMEOUT") throw e;
        // L'écriture reste en file dans Firebase et part au retour du réseau, avec l'heure d'arrivée
        // d'origine. Le bouton reste donc bloqué : réappuyer enregistrerait une heure plus tardive.
        FeedbackService.trigger("error");
        UIService.updateGpsUI({
          text: "Réseau coupé — gardez l'app ouverte",
          textColor: "var(--amber-electric)",
          dotState: "searching",
          canPunch: false,
          showRetry: false
        });
        UIService.showPopup("📡", "Pointage en attente",
          `Votre arrivée de ${hA} n'est PAS encore enregistrée.\nGardez l'application ouverte : elle sera envoyée dès le retour du réseau.`);
        await saving;
        document.getElementById("infoPopup")?.remove();
      }
    } catch (e) {
      // Écriture refusée : peut-être déjà pointé depuis un autre appareil ou par le gérant
      console.error("Écriture du pointage refusée:", e);
      document.getElementById("infoPopup")?.remove();
      const now = await readToday(staffKey, dStr).catch(() => null);
      const serverHA = now?.punch?.hA || now?.presence?.hA || null;
      if (serverHA) {
        announceAlreadyPunched(staffKey, dStr, serverHA, now.presence?.hP);
        return;
      }
      // Jamais de repli « sans retard » : mieux vaut une erreur visible qu'une donnée fausse
      showNotSaved(`Pointage NON enregistré (${e?.code || e?.message || "erreur"}) ❌`, "Non enregistré — réessayez");
      return;
    }

    StorageService.setPunchedLocal(dStr, staffKey, hA);
    FeedbackService.trigger(retard ? "late" : "success");
    if (hasHP) {
      if (retard) {
        if (retardMin <= 15) {
          UIService.toast(`Pointage validé : Léger retard +${retardMin} min ⏰😐`);
        } else {
          UIService.toast(`Pointage validé : Retard +${retardMin} min 😔👎`);
        }
      } else {
        UIService.toast(`Pointage validé ! Bravo, à l'heure 😊👍`);
      }
    } else {
      UIService.toast("Pointage validé avec succès ✅");
    }
    UIService.renderPointedBox(hA, dStr, { hasHP, isLate: retard, lateMin: retardMin });

    // Envoi unique vers Google Sheets : après le motif, ou à la fermeture de l'app
    let sheetSent = false;
    const sendSheet = motif => {
      if (sheetSent) return;
      sheetSent = true;
      sendToSheetBackground({
        date: dStr,
        empNode: selected || Config.endpoints.empNodeDefault,
        empKey: staffKey,
        hA,
        retard,
        retardMin,
        motif,
        timestamp: ts
      });
    };

    // 6. Explication facultative UNIQUEMENT si retard > 15 minutes (le pointage est déjà enregistré)
    let motif = "";
    if (retardMin > 15) {
      const onPageHide = () => sendSheet("");
      window.addEventListener("pagehide", onPageHide);
      motif = await new Promise(resolve => {
        UIService.showLateReasonModal({
          retardMin,
          effectiveHP,
          hA,
          onSubmit: reason => resolve(String(reason || "").trim()),
          onSkip: () => resolve("")
        });
      });
      window.removeEventListener("pagehide", onPageHide);
      if (motif) await saveMotif({ dStr, staffKey, motif, hA, retardMin, ts });
    }
    sendSheet(motif);
    HistoryService.loadHistorique(staffKey);
  }

  // Enregistrement multi-points du motif (broadcast/motifs et punches/motif)
  async function saveMotif({ dStr, staffKey, motif, hA, retardMin, ts }) {
    const write = (path, value) => withTimeout(db.ref(path).set(value), 8000).then(() => true, () => false);
    const path = `broadcast/motifs/${dStr}/${staffKey}`;
    const [inBroadcast, inPunch] = await Promise.all([
      write(path, { empKey: staffKey, motif, hA: String(hA), retardMin, timestamp: Number(ts) })
        .then(ok => ok || write(path, motif)),
      write(`punches/${dStr}/${staffKey}/motif`, motif)
    ]);
    if (inBroadcast || inPunch) {
      UIService.toast("Motif transmis à la direction ✅");
    } else {
      console.error("Motif NON enregistré : réseau ou règles Firebase (broadcast/motifs).");
      UIService.toast("⚠️ Motif non transmis (votre pointage est bien enregistré)");
    }
  }

  // État du jour à l'ouverture et à chaque changement de jour
  async function refreshToday(staffKey) {
    const dStr = TimeService.currentDateStr();
    if (TeamService.isAutoPunch(staffKey)) {
      const plan = TeamService.getMenagePlanningInfo(staffKey, dStr);
      UIService.renderAutoBox(dStr, plan);
      const { punch, presence } = await readToday(staffKey, dStr).catch(() => ({ punch: null, presence: null }));
      if (isExplicitMaladie(presence) || isExplicitMaladie(punch)) {
        UIService.renderMaladieBox(dStr);
      } else if (presence?.off === true) {
        UIService.renderAutoBox(dStr, { off: true });
      } else if (punch?.hA || presence?.hA) {
        renderServerPunch(staffKey, dStr, punch?.hA || presence?.hA, presence?.hP || punch?.hP || "");
      } else if (presence?.hP && presence.hP !== plan?.hP) {
        const min = TimeService.timeToMin(presence.hP);
        UIService.renderAutoBox(dStr, {
          ...plan,
          off: false,
          hP: presence.hP,
          inMatin: min !== null && min < 690,
          inSoir: min === null || min >= 690
        });
      }
      return;
    }
    if (StorageService.isPunchedLocal(dStr, staffKey)) {
      UIService.renderPointedBox(StorageService.getPunchedTimeLocal(dStr, staffKey), dStr);
      return;
    }
    // Vérification directe sur Firebase (cas déconnexion/reconnexion ou saisie gérant)
    const today = await readToday(staffKey, dStr).catch(() => ({ punch: null, presence: null }));
    if (busy) return;
    // Détection & blocage prioritaire si arrêt maladie validé par RH
    if (isExplicitMaladie(today.presence) || isExplicitMaladie(today.punch)) {
      UIService.renderMaladieBox(dStr);
      return;
    }
    const serverTime = today.punch?.hA || today.presence?.hA || null;
    if (serverTime) {
      StorageService.setPunchedLocal(dStr, staffKey, serverTime);
      renderServerPunch(staffKey, dStr, serverTime, today.presence?.hP);
    } else {
      GpsService.checkGPS(false);
    }
  }

  function init() {
    const btn = document.getElementById("btn");
    if (btn) btn.addEventListener("click", handlePunch);

    const btnRetry = document.getElementById("btnRetryGPS");
    if (btnRetry) btnRetry.addEventListener("click", () => GpsService.checkGPS(true));

    const btnTest = document.getElementById("btnTestFeedback");
    if (btnTest) {
      btnTest.addEventListener("click", () => {
        FeedbackService.trigger("success");
        UIService.toast("Test Son & Vibreur réussi ! 🔊📳");
      });
    }

    const wrap = document.getElementById("btnMainWrap");
    if (wrap) {
      wrap.addEventListener("click", (e) => {
        const b = document.getElementById("btn");
        if (b && b.disabled) {
          if (busy) {
            UIService.toast("Pointage en cours, patientez… ⏳");
            return;
          }
          FeedbackService.trigger("error");
          UIService.toast("Validation GPS en cours ou hors zone 📍");
        }
      });
    }
  }

  return { init, refreshToday, isBusy: () => busy };
})();

// ─────────────────────────────────────────────────────────────────────────
// 2. AUTH & APPLICATION LIFECYCLE
// ─────────────────────────────────────────────────────────────────────────
const App = (() => {
  let homeInt = null;

  async function fetchSheetMessage() {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 6500);
      const r = await fetch(Config.endpoints.urgentMsgSheet, { cache: "no-store", signal: ctrl.signal });
      clearTimeout(t);
      const text = await r.text();
      const json = JSON.parse(text.substr(47).slice(0, -2));
      const rows = json?.table?.rows || [];
      return {
        type: String(rows[0]?.c?.[0]?.v || "").trim().toUpperCase(),
        msg: String(rows[0]?.c?.[1]?.v || "").trim()
      };
    } catch (e) {
      return { type: "", msg: "" };
    }
  }

  async function loadHomeAndBanner() {
    const { type, msg } = await fetchSheetMessage();

    const bannerWrap = document.getElementById("banner-wrap");
    const banner = document.getElementById("banner");
    const bannerTitle = document.getElementById("bannerTitle");
    const bannerContent = document.getElementById("bannerContent");

    if (!msg) {
      if (bannerWrap) bannerWrap.style.display = "none";
      return;
    }

    const isUrgent = (type === "URGENT" || msg.toUpperCase().includes("URGENT"));

    if (bannerWrap && banner) {
      bannerWrap.style.display = "flex";
      banner.className = "banner " + (isUrgent ? "msg-urgent" : "msg-info");
      if (bannerTitle) {
        bannerTitle.textContent = isUrgent ? "🚨 Note urgente" : "📢 Note de service";
        bannerTitle.style.color = isUrgent ? "var(--coral-electric)" : "var(--cyan-neon)";
      }
      if (bannerContent) {
        bannerContent.textContent = msg;
      }
    }
  }

  function showLoginUI() {
    document.getElementById("sessionBar").classList.add("hidden");
    document.getElementById("publicHome").classList.remove("hidden");
    document.getElementById("app-pointage").classList.add("hidden");
    loadHomeAndBanner();
    clearInterval(homeInt);
    homeInt = setInterval(loadHomeAndBanner, 30000);
  }

  function showLoggedUI(role) {
    document.getElementById("sessionBar").classList.remove("hidden");
    document.getElementById("publicHome").classList.add("hidden");
    document.getElementById("app-pointage").classList.remove("hidden");
    document.getElementById("roleLabel").textContent = (role === "gerant") ? "Gérant" : "Équipe";
    loadHomeAndBanner();
  }

  function showPinBlockIfNeeded() {
    const pb = document.getElementById("pinBlock");
    if (pb) {
      if (!StorageService.hasDevicePin()) pb.classList.remove("hidden");
      else pb.classList.add("hidden");
    }
  }

  function renderStaffSelectionList(equipe) {
    const sel = document.getElementById("selection");
    if (!sel) return;
    sel.innerHTML = `<div class="label-caps text-center mb-3 mt-1">Choisir ton profil</div>`;

    if (!equipe.length) {
      const msg = document.createElement("div");
      msg.style.cssText = "text-align:center;font-size:11px;font-weight:700;color:var(--muted);margin-top:16px";
      msg.textContent = "Aucun collaborateur configuré (settings/equipe).";
      sel.appendChild(msg);
      return;
    }

    const defaultCats = Config.categories;
    const existingCats = Array.from(new Set(equipe.map(e => e.t)));
    const cats = Array.from(new Set([...defaultCats, ...existingCats]));

    cats.forEach(cat => {
      const staff = equipe.filter(e => e.t === cat);
      if (!staff.length) return;

      const h = document.createElement("div");
      h.className = "drawer-header";
      h.innerHTML = `<span class="poste-badge">${escapeHtml(cat)} (${staff.length})</span><span class="gold" style="font-size:11px;opacity:.7">▼</span>`;

      const cont = document.createElement("div");
      cont.className = "hidden grid grid-cols-1 sm:grid-cols-2 gap-2 py-3";
      h.onclick = () => cont.classList.toggle("hidden");

      staff.slice().sort((a, b) => a.n.localeCompare(b.n)).forEach(emp => {
        const photo = StaffPhotoService.getPhotoUrl(emp.n);
        const initials = StaffPhotoService.getInitials(emp.n);
        // SÉCURITÉ : Échappement des valeurs utilisateur avant insertion HTML
        const safeName = escapeHtml(emp.n);
        const safeInitials = escapeHtml(initials);
        const safeCat = escapeHtml(cat);

        const card = document.createElement("div");
        card.className = "staff-card";
        card.innerHTML = `
          <div class="staff-thumb">
            ${photo 
              ? `<img src="${escapeHtml(photo)}" class="staff-thumb-img" alt="${safeName}" onerror="this.style.display='none'; this.nextElementSibling.style.display='flex';" />
                 <div class="staff-thumb-fallback" style="display:none">${safeInitials}</div>`
              : `<div class="staff-thumb-fallback">${safeInitials}</div>`
            }
          </div>
          <div class="staff-info">
            <div class="staff-name">${safeName}</div>
            <div class="staff-sub">${safeCat}</div>
          </div>
        `;
        card.onclick = () => {
          if (confirm("Assigner cet appareil à " + emp.n + " ?")) {
            StorageService.setSelectedStaff(emp.n);
            location.reload();
          }
        };
        cont.appendChild(card);
      });

      sel.appendChild(h);
      sel.appendChild(cont);
    });
  }

  // L'app reste souvent ouverte plusieurs jours : au changement de date (ou passage d'heure Auto), on met à jour l'écran
  let displayedDay = "";
  let lastAutoArrival = null;
  function checkDayChange() {
    const today = TimeService.currentDateStr();
    const selected = StorageService.getSelectedStaff();
    const logged = Boolean(selected && AdminController.getRole());

    if (!displayedDay) {
      displayedDay = today;
      if (logged) {
        const staffKey = SecurityService.keyStaff(selected);
        if (TeamService.isAutoPunch(staffKey)) lastAutoArrival = TeamService.getAutoArrival(staffKey, today);
      }
      return;
    }

    if (today === displayedDay) {
      if (!logged || PunchController.isBusy()) return;
      const staffKey = SecurityService.keyStaff(selected);
      if (!TeamService.isAutoPunch(staffKey)) return;
      const currentAuto = TeamService.getAutoArrival(staffKey, today);
      if (lastAutoArrival === null) {
        lastAutoArrival = currentAuto;
        return;
      }
      if (currentAuto !== lastAutoArrival) {
        lastAutoArrival = currentAuto;
        PunchController.refreshToday(staffKey);
        HistoryService.loadHistorique(staffKey);
      }
      return;
    }

    if (PunchController.isBusy()) return;
    displayedDay = today;
    lastAutoArrival = null;

    HistoryService.goToToday();
    TeamService.syncTodayGoogleSheets();
    if (!logged) return;
    const staffKey = SecurityService.keyStaff(selected);
    if (TeamService.isAutoPunch(staffKey)) lastAutoArrival = TeamService.getAutoArrival(staffKey, today);
    UIService.resetPunchZone();
    PunchController.refreshToday(staffKey);
    HistoryService.loadHistorique(staffKey);
    const member = TeamService.getEquipeList().find(e => SecurityService.keyStaff(e.n) === staffKey);
    AdvanceService.bindEmployee(staffKey, selected, member || null);
  }

  function setupEventHandlers() {
    // Toggle formulaire de login avec focus ergonomique
    document.getElementById("btnShowLogin")?.addEventListener("click", () => {
      const wrap = document.getElementById("loginWrap");
      if (!wrap) return;
      const isHidden = wrap.classList.toggle("hidden");
      showPinBlockIfNeeded();
      if (!isHidden) {
        setTimeout(() => document.getElementById("loginEmail")?.focus(), 80);
      }
    });

    document.getElementById("loginPass")?.addEventListener("keydown", e => {
      if (e.key === "Enter") document.getElementById("btnLogin")?.click();
    });

    // Soumission connexion avec gestion d'erreurs enrichie et déblocage garanti
    document.addEventListener("click", async e => {
      const btn = e.target.closest("#btnLogin");
      if (!btn) return;

      const email = (document.getElementById("loginEmail")?.value || "").trim();
      const pass = (document.getElementById("loginPass")?.value || "").trim();
      const pin = (document.getElementById("loginPin")?.value || "").trim();
      const msgEl = document.getElementById("loginMsg");
      if (msgEl) msgEl.textContent = "";

      if (!email || !pass) {
        if (msgEl) msgEl.textContent = "Email et mot de passe requis.";
        return;
      }

      if (!StorageService.hasDevicePin() && !/^\d{4}$/.test(pin)) {
        if (msgEl) msgEl.textContent = "PIN requis (4 chiffres) pour initialiser cet appareil.";
        const pb = document.getElementById("pinBlock");
        if (pb) pb.classList.remove("hidden");
        document.getElementById("loginPin")?.focus();
        return;
      }

      btn.disabled = true;
      const prevText = btn.textContent;
      btn.textContent = "Connexion en cours…";

      try {
        const timeoutPromise = new Promise((_, reject) =>
          setTimeout(() => reject(new Error("TIMEOUT")), 8000)
        );
        const res = await Promise.race([
          auth.signInWithEmailAndPassword(email, pass),
          timeoutPromise
        ]);

        let role = null;
        try {
          const roleTimeout = new Promise((_, reject) =>
            setTimeout(() => reject(new Error("ROLE_TIMEOUT")), 4000)
          );
          const userSnap = await Promise.race([
            db.ref("users/" + res.user.uid).once("value"),
            roleTimeout
          ]);
          role = userSnap ? userSnap.val() : null;
        } catch (dbErr) {
          console.warn("[Auth] Lecture rôle users:", dbErr);
        }

        // SÉCURITÉ : rôle illisible → accès Équipe, jamais Gérant. Le rôle réel est relu au rechargement.
        if (!role) role = "equipe";

        if (role !== "gerant" && role !== "equipe") {
          await auth.signOut();
          if (msgEl) msgEl.textContent = "Compte non autorisé (accès restreint Gérant/Équipe).";
          btn.disabled = false;
          btn.textContent = prevText;
          return;
        }

        if (!StorageService.hasDevicePin() && /^\d{4}$/.test(pin)) {
          const hashed = await SecurityService.hashPin(pin);
          StorageService.setDevicePinHash(hashed);
        }
        location.reload();
      } catch (err) {
        console.error("[Auth] Erreur login:", err);
        let errorMsg = "Erreur de connexion.";
        if (err?.message === "TIMEOUT") {
          errorMsg = "Délai dépassé. Vérifiez votre connexion ou réessayez ⚠️";
        } else if (err?.code === "auth/invalid-credential" || err?.code === "auth/wrong-password" || err?.code === "auth/user-not-found") {
          errorMsg = "Email ou mot de passe incorrect ❌";
        } else if (err?.code === "auth/invalid-email") {
          errorMsg = "Format d'email invalide ❌";
        } else if (err?.code === "auth/too-many-requests") {
          errorMsg = "Trop de tentatives. Veuillez patienter 1 minute ⏳";
        } else if (err?.code === "auth/network-request-failed") {
          errorMsg = "Connexion réseau impossible. Vérifiez votre connexion Internet 📡";
        } else if (err?.message) {
          errorMsg = err.message;
        }
        if (msgEl) msgEl.textContent = errorMsg;
      } finally {
        btn.disabled = false;
        btn.textContent = prevText;
      }
    });

    // Déconnexion
    document.getElementById("btnLogout")?.addEventListener("click", async () => {
      try { await auth.signOut(); } catch (e) {}
      location.reload();
    });

    // Réinitialisation de l'appareil (Code PIN) avec protection anti-brute-force
    document.getElementById("btnResetDevice")?.addEventListener("click", async () => {
      // 0. Si le gérant est connecté, déblocage direct sans blocage PIN
      const currentRole = AdminController.getRole ? AdminController.getRole() : null;
      if (currentRole === "gerant") {
        if (confirm("Réinitialiser cet appareil et débloquer la sélection de l'équipe ?")) {
          StorageService.clearSelectedStaff();
          UIService.toast("Appareil réinitialisé (Gérant) ✅");
          setTimeout(() => location.reload(), 300);
        }
        return;
      }

      // 1. Vérification du verrouillage temporel anti-brute-force
      const lockUntil = Number(localStorage.getItem("gc_pin_locked_until") || 0);
      if (Date.now() < lockUntil) {
        const remainingSec = Math.ceil((lockUntil - Date.now()) / 1000);
        UIService.toast(`Appareil temporairement verrouillé (${remainingSec}s) ⏳`);
        return;
      }

      const storedHash = StorageService.getDevicePinHash();
      if (!storedHash) {
        const newPin = prompt("Aucun PIN défini sur cet appareil.\nCréez un PIN à 4 chiffres :");
        if (newPin === null) return;
        if (!/^\d{4}$/.test(newPin)) { UIService.toast("PIN invalide (4 chiffres) ❌"); return; }
        const hashed = await SecurityService.hashPin(newPin);
        StorageService.setDevicePinHash(hashed);
        UIService.toast("Code PIN créé ✅");
        return;
      }

      const pin = prompt("Entrez le code PIN (4 chiffres) pour réinitialiser cet appareil :");
      if (pin === null) return;
      const isValid = await SecurityService.verifyPin(pin, storedHash);

      if (isValid) {
        localStorage.removeItem("gc_pin_failed_attempts");
        localStorage.removeItem("gc_pin_locked_until");
        StorageService.resetAll();
        UIService.toast("Appareil réinitialisé avec succès ✅");
        setTimeout(() => location.reload(), 400);
      } else {
        let attempts = Number(localStorage.getItem("gc_pin_failed_attempts") || 0) + 1;
        localStorage.setItem("gc_pin_failed_attempts", String(attempts));

        if (attempts >= 5) {
          localStorage.setItem("gc_pin_locked_until", String(Date.now() + 15 * 60 * 1000));
          UIService.toast("Trop d'échecs : verrouillé 15 minutes ❌");
        } else if (attempts >= 3) {
          localStorage.setItem("gc_pin_locked_until", String(Date.now() + 60 * 1000));
          UIService.toast("Code PIN incorrect : attente 1 minute requise ❌");
        } else {
          UIService.toast(`Code PIN incorrect (${attempts}/3) ❌`);
        }
      }
    });

    // Changement direct de collaborateur pour Gérant
    document.getElementById("btnSwitchStaff")?.addEventListener("click", () => {
      if (confirm("Changer de profil collaborateur ?")) {
        StorageService.clearSelectedStaff();
        location.reload();
      }
    });
  }

  function init() {
    UIService.initNetworkListener();
    HistoryService.initControls();
    PunchController.init();
    AdminController.init();
    if (typeof AdvanceService !== "undefined") {
      AdvanceService.init();
    }
    setupEventHandlers();

    checkDayChange();
    setInterval(checkDayChange, 30000);
    window.addEventListener("pageshow", checkDayChange);
    window.addEventListener("focus", checkDayChange);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) checkDayChange(); });

    auth.onAuthStateChanged(async user => {
      try {
        let roleTimedOut = false;
        if (!user) {
          AdminController.setRole(null);
          if (typeof AdvanceService !== "undefined") AdvanceService.detachListener();
          showLoginUI();
          showPinBlockIfNeeded();
          return;
        }

        let role = null;
        const roleRead = db.ref("users/" + user.uid).once("value");
        try {
          role = (await withTimeout(roleRead, 5000)).val();
        } catch (snapErr) {
          roleTimedOut = snapErr?.code === "TIMEOUT";
          console.warn("[Auth] Erreur lecture rôle snapshot:", snapErr);
        }

        // SÉCURITÉ : le rôle vient uniquement de users/{uid}, jamais de l'adresse email
        if (!role) role = "equipe";

        if (role !== "gerant" && role !== "equipe") {
          await auth.signOut();
          AdminController.setRole(null);
          if (typeof AdvanceService !== "undefined") AdvanceService.detachListener();
          showLoginUI();
          showPinBlockIfNeeded();
          return;
        }

        AdminController.setRole(role);
        showLoggedUI(role);
        showPinBlockIfNeeded();
        AdminController.attachBroadcastListener();

        // Réseau lent : dès que le vrai rôle arrive, le gérant retrouve ses droits
        if (roleTimedOut) {
          roleRead.then(snap => {
            if (snap.val() !== "gerant") return;
            role = "gerant";
            AdminController.setRole(role);
            document.getElementById("roleLabel").textContent = "Gérant";
            if (StorageService.getSelectedStaff()) {
              document.getElementById("btnSwitchStaff")?.classList.remove("hidden");
            }
          }).catch(() => {});
        }

        TeamService.attachListener(equipeList => {
          const selected = StorageService.getSelectedStaff();
          const btnSwitch = document.getElementById("btnSwitchStaff");
          if (role === "gerant" && selected) {
            btnSwitch?.classList.remove("hidden");
          } else {
            btnSwitch?.classList.add("hidden");
          }
        const adminOpen = document.getElementById("adminWrap")?.style.display === "flex";
        if (selected) {
          const staffKey = SecurityService.keyStaff(selected);
          const exists = equipeList.some(e => SecurityService.keyStaff(e.n) === staffKey);
          if (!exists) {
            StorageService.clearSelectedStaff();
            location.reload();
            return;
          }

          if (!adminOpen) {
            document.getElementById("selection").classList.add("hidden");
            document.getElementById("action").classList.remove("hidden");
            document.getElementById("planningPanel").style.display = "block";
          }
          document.getElementById("username").textContent = selected;

          // Photo ou Monogramme & Badge de rôle
          const staffObj = equipeList.find(e => SecurityService.keyStaff(e.n) === staffKey || e.n === selected);
          const roleName = staffObj?.t ? staffObj.t.toUpperCase() : "SERVICE";

          const avatarContainer = document.getElementById("avatarContainer");
          const photoUrl = StaffPhotoService.getPhotoUrl(selected);
          const initials = StaffPhotoService.getInitials(selected);

          if (avatarContainer) {
            // SÉCURITÉ : Échappement des valeurs avant injection HTML
            const safeSelected = escapeHtml(selected);
            const safeInitials = escapeHtml(initials);
            if (photoUrl) {
              avatarContainer.innerHTML = `
                <img src="${escapeHtml(photoUrl)}" alt="${safeSelected}" class="avatar-photo" onerror="this.style.display='none'; this.nextElementSibling.style.display='flex';" />
                <div class="avatar-inner" style="display:none">${safeInitials}</div>
              `;
            } else {
              avatarContainer.innerHTML = `<div class="avatar-inner">${safeInitials}</div>`;
            }
          }

          const badgeEl = document.getElementById("userRoleBadge");
          if (badgeEl) badgeEl.textContent = roleName;

          PunchController.refreshToday(staffKey);
          HistoryService.loadHistorique(staffKey);
          if (typeof AdvanceService !== "undefined") {
            AdvanceService.bindEmployee(staffKey, selected, staffObj);
          }
        } else {
          if (typeof AdvanceService !== "undefined") {
            AdvanceService.detachListener();
          }
          if (!adminOpen) {
            document.getElementById("selection").classList.remove("hidden");
            document.getElementById("action").classList.add("hidden");
            document.getElementById("planningPanel").style.display = "block";
          }
          renderStaffSelectionList(equipeList);
        }
      });
    } catch (globalAuthErr) {
      console.error("[Auth] Erreur critique onAuthStateChanged:", globalAuthErr);
      showLoginUI();
      showPinBlockIfNeeded();
    }
    });
  }

  return { init };
})();

// Lancement de l'application
document.addEventListener("DOMContentLoaded", () => App.init());
