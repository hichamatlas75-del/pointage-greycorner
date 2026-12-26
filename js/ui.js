/**
 * =========================================================================
 * GREY CORNER • POINTAGE & PRÉSENCES
 * Module 4 : Interface Utilisateur & Contrôleur d'Administration
 * =========================================================================
 */

// ─────────────────────────────────────────────────────────────────────────
// 1. UI SERVICE & TOAST & AFFICHAGE DU POINTAGE
// ─────────────────────────────────────────────────────────────────────────
const UIService = (() => {
  let toastTimer = null;

  // SÉCURITÉ : Échappement des caractères HTML pour prévenir les injections XSS
  function escapeHtml(str) {
    if (typeof str !== "string") return "";
    return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
              .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function toast(msg) {
    const t = document.getElementById("toast");
    if (!t) return;
    t.textContent = msg;
    t.style.display = "block";
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.style.display = "none"; }, 2600);
  }

  function updateGpsDot(state) {
    const dot = document.getElementById("gpsDot");
    if (dot) dot.className = "gps-dot " + state;
  }

  function setPunchButtonEnabled(enabled) {
    const btn = document.getElementById("btn");
    const wrap = document.getElementById("btnMainWrap");
    if (!btn || !wrap) return;
    btn.disabled = !enabled;
    if (enabled) wrap.classList.add("gps-ready");
    else wrap.classList.remove("gps-ready");
  }

  function showRetryGPS(show) {
    const b = document.getElementById("btnRetryGPS");
    if (b) b.style.display = show ? "block" : "none";
  }

  function updateGpsUI({ text, textColor, dotState, canPunch, showRetry }) {
    const status = document.getElementById("status");
    if (status) {
      status.textContent = text || "";
      status.style.color = textColor || "var(--muted)";
    }
    updateGpsDot(dotState || "searching");
    setPunchButtonEnabled(!!canPunch);
    showRetryGPS(!!showRetry);
  }

  function renderPointedBox(hhmm, dStr, meta = null) {
    const zone = document.getElementById("pointage-zone");
    if (!zone) return;
    const status = document.getElementById("status");

    const wrap = document.getElementById("btnMainWrap");
    if (wrap) wrap.style.display = "none";
    showRetryGPS(false);
    setPunchButtonEnabled(false);

    let box = document.getElementById("pointedBox");
    if (!box) {
      box = document.createElement("div");
      box.id = "pointedBox";
      zone.appendChild(box);
    }

    const hasHP = meta ? Boolean(meta.hasHP) : false;
    const isLate = meta ? Boolean(meta.isLate) : false;
    const lateMin = meta ? Number(meta.lateMin || 0) : 0;

    if (hasHP && !isLate) {
      // 1. À l'heure avec HP : Smiley souriant avec pouce de bravo 😊👍
      box.className = "pointed-box pointed-ontime";
      if (status) {
        status.textContent = "À l'heure 😊👍";
        status.style.color = "var(--emerald-neon)";
      }
      updateGpsDot("ok");
      box.innerHTML = `
        <div class="pointed-check pointed-check-ontime">
          <span style="font-size:22px;line-height:1">😊👍</span>
        </div>
        <div class="pointed-msg pointed-msg-ontime">Bravo ! Vous êtes à l'heure 😊👍</div>
        <div class="pointed-time">${escapeHtml(hhmm) || "—"}</div>
        <div class="label-caps mt-2" style="font-size:9.5px;color:var(--text-secondary)">${escapeHtml(dStr)}</div>
      `;
    } else if (hasHP && isLate) {
      if (lateMin <= 15) {
        // 2a. Léger retard (1 à 15 min) : Emoji tolérance ⏰😐 (Orange)
        box.className = "pointed-box pointed-mild-late";
        if (status) {
          status.textContent = `Retard +${lateMin} min ⏰😐`;
          status.style.color = "var(--amber-electric)";
        }
        updateGpsDot("ok");
        box.innerHTML = `
          <div class="pointed-check pointed-check-mild-late">
            <span style="font-size:22px;line-height:1">⏰😐</span>
          </div>
          <div class="pointed-msg pointed-msg-mild-late">Léger retard : +${escapeHtml(String(lateMin))} min ⏰😐</div>
          <div class="pointed-time pointed-time-mild-late">${escapeHtml(hhmm) || "—"}</div>
          <div class="label-caps mt-2" style="font-size:9.5px;color:var(--text-secondary)">${escapeHtml(dStr)}</div>
        `;
      } else {
        // 2b. Retard avéré (> 15 min) : Emoji alerte 😔👎 (Rouge)
        box.className = "pointed-box pointed-late";
        if (status) {
          status.textContent = `Retard +${lateMin} min 😔👎`;
          status.style.color = "var(--coral-electric)";
        }
        updateGpsDot("ok");
        box.innerHTML = `
          <div class="pointed-check pointed-check-late">
            <span style="font-size:22px;line-height:1">😔👎</span>
          </div>
          <div class="pointed-msg pointed-msg-late">Attention : Retard de +${escapeHtml(String(lateMin))} min 😔👎</div>
          <div class="pointed-time pointed-time-late">${escapeHtml(hhmm) || "—"}</div>
          <div class="label-caps mt-2" style="font-size:9.5px;color:var(--text-secondary)">${escapeHtml(dStr)}</div>
        `;
      }
    } else {
      // 3. HP non attribué : Présence standard
      box.className = "pointed-box";
      if (status) {
        status.textContent = "Pointé ✓";
        status.style.color = "var(--emerald-neon)";
      }
      updateGpsDot("ok");
      box.innerHTML = `
        <div class="pointed-check">✓</div>
        <div class="label-caps mb-1" style="color:var(--emerald-neon);letter-spacing:.15em">Présence enregistrée</div>
        <div class="pointed-time">${escapeHtml(hhmm) || "—"}</div>
        <div class="label-caps mt-2" style="font-size:9.5px;color:var(--text-secondary)">${escapeHtml(dStr)}</div>
      `;
    }
    box.style.display = "block";
  }

  // Remet la zone de pointage à neuf (changement de jour)
  function resetPunchZone() {
    document.getElementById("pointedBox")?.remove();
    const wrap = document.getElementById("btnMainWrap");
    if (wrap) wrap.style.display = "";
    updateGpsUI({ text: "Localisation GPS…", dotState: "searching", canPunch: false, showRetry: false });
  }

  // Ménage : pas de bouton, la présence suit le planning
  function renderAutoBox(dStr, plan) {
    const zone = document.getElementById("pointage-zone");
    if (!zone) return;
    const wrap = document.getElementById("btnMainWrap");
    if (wrap) wrap.style.display = "none";
    updateGpsUI({
      text: "Pointage automatique",
      textColor: "var(--emerald-neon)",
      dotState: "ok",
      canPunch: false,
      showRetry: false
    });
    let box = document.getElementById("pointedBox");
    if (!box) {
      box = document.createElement("div");
      box.id = "pointedBox";
      zone.appendChild(box);
    }
    const off = !plan || plan.off || !plan.hP;
    const shiftTitle = off
      ? "Aujourd'hui"
      : (plan.inMatin && plan.inSoir ? "Double service" : (plan.inMatin ? "Service du matin" : "Service du soir"));
    box.className = "pointed-box";
    box.innerHTML = `
      <div class="label-caps mb-1" style="color:var(--emerald-neon);letter-spacing:.15em">${shiftTitle}</div>
      <div class="pointed-time">${off ? "Repos" : escapeHtml(plan.hP)}</div>
      <div style="font-size:12px;font-weight:700;margin-top:10px;color:var(--text-secondary)">${off ? "Aucun service prévu au planning." : "Rien à faire : votre présence suit le planning."}</div>
      <div class="label-caps mt-2" style="font-size:9.5px;color:var(--text-secondary)">${escapeHtml(dStr)}</div>
    `;
    box.style.display = "block";
  }

  // Fenêtre d'information simple (icône, titre, message, bouton OK)
  function showPopup(icon, title, message) {
    document.getElementById("infoPopup")?.remove();
    const overlay = document.createElement("div");
    overlay.id = "infoPopup";
    overlay.className = "modal-overlay";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-labelledby", "infoPopupTitle");
    overlay.innerHTML = `
      <div class="modal-card" style="text-align:center">
        <div style="font-size:34px;line-height:1.2">${escapeHtml(icon)}</div>
        <div id="infoPopupTitle" style="font-size:16px;font-weight:900;color:#fff;margin:8px 0">${escapeHtml(title)}</div>
        <div style="font-size:13px;line-height:1.5;color:var(--text-secondary);white-space:pre-line">${escapeHtml(message)}</div>
        <div class="modal-actions"><button type="button" class="btn-submit-late">OK</button></div>
      </div>`;
    const close = () => overlay.remove();
    overlay.addEventListener("click", e => { if (e.target === overlay) close(); });
    overlay.querySelector("button").addEventListener("click", close);
    document.body.appendChild(overlay);
    overlay.querySelector("button").focus();
  }

  function initNetworkListener() {
    const bar = document.getElementById("offlineBar");
    function updateNetworkStatus() {
      if (!bar) return;
      if (navigator.onLine) bar.style.display = "none";
      else bar.style.display = "block";
    }
    window.addEventListener("online", updateNetworkStatus);
    window.addEventListener("offline", updateNetworkStatus);
    updateNetworkStatus();
  }

  function showLateReasonModal({ retardMin, effectiveHP, hA, onSubmit, onSkip }) {
    const modal = document.getElementById("lateModal");
    const badge = document.getElementById("lateModalBadge");
    const times = document.getElementById("lateModalTimes");
    const textarea = document.getElementById("lateReasonInput");
    const btnSkip = document.getElementById("btnSkipLateReason");
    const btnSubmit = document.getElementById("btnSubmitLateReason");
    const pills = document.querySelectorAll(".late-pill-btn");

    if (!modal) {
      if (onSkip) onSkip();
      return;
    }

    if (badge) badge.textContent = `⏰ Retard constaté : +${retardMin} min`;
    if (times) times.textContent = `Heure prévue : ${effectiveHP || "--"} • Arrivée : ${hA || "--"}`;
    if (textarea) textarea.value = "";

    let selectedPillReason = "";
    pills.forEach(pill => {
      pill.classList.remove("active");
      pill.onclick = () => {
        if (pill.classList.contains("active")) {
          pill.classList.remove("active");
          selectedPillReason = "";
        } else {
          pills.forEach(p => p.classList.remove("active"));
          pill.classList.add("active");
          selectedPillReason = pill.getAttribute("data-reason") || "";
        }
      };
    });

    function cleanup() {
      modal.classList.add("hidden");
      if (btnSkip) btnSkip.onclick = null;
      if (btnSubmit) btnSubmit.onclick = null;
      pills.forEach(p => p.onclick = null);
    }

    if (btnSkip) {
      btnSkip.onclick = () => {
        cleanup();
        if (onSkip) onSkip();
      };
    }

    if (btnSubmit) {
      btnSubmit.onclick = () => {
        const textReason = textarea ? textarea.value.trim() : "";
        let finalReason = selectedPillReason;
        if (textReason) {
          finalReason = finalReason ? `${finalReason} : ${textReason}` : textReason;
        }
        cleanup();
        if (onSubmit) onSubmit(finalReason);
      };
    }

    modal.classList.remove("hidden");
    if (textarea) setTimeout(() => textarea.focus(), 150);
  }

  function renderMaladieBox(dStr) {
    const zone = document.getElementById("pointage-zone");
    if (!zone) return;
    const status = document.getElementById("status");

    const wrap = document.getElementById("btnMainWrap");
    if (wrap) wrap.style.display = "none";
    showRetryGPS(false);
    setPunchButtonEnabled(false);

    let box = document.getElementById("pointedBox");
    if (!box) {
      box = document.createElement("div");
      box.id = "pointedBox";
      zone.appendChild(box);
    }

    box.className = "pointed-box pointed-maladie";
    if (status) {
      status.textContent = "Arrêt Maladie 🩺";
      status.style.color = "var(--gold)";
    }
    updateGpsDot("ok");
    box.innerHTML = `
      <div class="pointed-check" style="background:rgba(234,179,8,0.15);border:1px solid rgba(234,179,8,0.4);color:var(--gold);width:52px;height:52px;border-radius:50%;display:flex;align-items:center;justify-content:center;margin:0 auto 10px auto">
        <span style="font-size:24px;line-height:1">🩺</span>
      </div>
      <div class="pointed-msg" style="color:var(--gold);font-weight:700;font-size:13px;line-height:1.4">
        🩺 Vous êtes déclaré(e) en Arrêt Maladie aujourd'hui. Reposez-vous bien !
      </div>
      <div class="label-caps mt-2" style="font-size:9.5px;color:var(--text-secondary)">${escapeHtml(dStr)} • Certificat médical RH validé</div>
    `;
    box.style.display = "block";
  }

  return {
    escapeHtml,
    toast,
    showPopup,
    resetPunchZone,
    renderAutoBox,
    updateGpsDot,
    setPunchButtonEnabled,
    showRetryGPS,
    updateGpsUI,
    renderPointedBox,
    initNetworkListener,
    renderMaladieBox,
    showLateReasonModal
  };
})();

// ─────────────────────────────────────────────────────────────────────────
// 2. ADMIN & BROADCAST CONTROLLER
// ─────────────────────────────────────────────────────────────────────────
const AdminController = (() => {
  let currentRole = null;

  async function openAdmin(silent = false) {
    if (currentRole !== "gerant") return;
    const wrap = document.getElementById("adminWrap");
    if (!wrap) return;
    wrap.style.display = "flex";
    document.getElementById("selection")?.classList.add("hidden");
    document.getElementById("action")?.classList.add("hidden");
    const planPanel = document.getElementById("planningPanel");
    if (planPanel) planPanel.style.display = "none";

    const list = document.getElementById("adminList");
    if (list) list.innerHTML = `<div style="text-align:center;padding:16px;color:var(--text-muted);font-size:11px">Chargement des présences du jour… ⏳</div>`;

    const dStr = TimeService.currentDateStr();
    let punchesMap = {};
    let presencesMap = {};
    let motifsMap = {};

    // Lectures indépendantes : un refus sur les motifs ne doit pas vider toute la supervision
    const read = path => withTimeout(db.ref(path).once("value"), 8000).then(s => s.val() || {});
    const [puRes, prRes, moRes] = await Promise.allSettled([
      read("punches/" + dStr),
      read("presences/" + dStr),
      read("broadcast/motifs/" + dStr)
    ]);
    if (puRes.status === "rejected") {
      console.warn("Erreur chargement supervision:", puRes.reason);
      if (list) list.innerHTML = `<div style="text-align:center;padding:16px;color:#fca5a5;font-size:12px">⚠️ Pointages illisibles (réseau ou droits d'accès).<br>Fermez puis rouvrez la supervision.</div>`;
      ["adminStatPresent", "adminStatLate", "adminStatPending"].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.textContent = "–";
      });
      return;
    }
    punchesMap = puRes.value;
    if (prRes.status === "fulfilled") presencesMap = prRes.value;
    if (moRes.status === "fulfilled") motifsMap = moRes.value;

    // Horaires Bar/Service du jour nécessaires pour juger les retards
    const firstSheetStaff = TeamService.getEquipeList().find(e => e.t === "bar" || e.t === "service");
    if (firstSheetStaff) await TeamService.ensureTodayShifts(SecurityService.keyStaff(firstSheetStaff.n));

    const equipe = TeamService.getEquipeList().slice().sort((a, b) => a.n.localeCompare(b.n));
    let presentCount = 0;
    let lateCount = 0;
    let pendingCount = 0;

    const frag = document.createDocumentFragment();

    equipe.forEach(emp => {
      const staffKey = SecurityService.keyStaff(emp.n);
      const pu = punchesMap[staffKey] || null;
      const pr = presencesMap[staffKey] || null;

      const isAuto = TeamService.isAutoPunch(staffKey);
      const recordedHA = pu?.hA || pr?.hA || "";
      const blocked = pr?.off === true || isExplicitMaladie(pr) || isExplicitMaladie(pu);
      const hA = recordedHA || (isAuto && !blocked ? TeamService.getAutoArrival(staffKey, dStr) : "");
      const effectiveHP = TeamService.getEffectiveHP(staffKey, dStr, pr?.hP || pu?.hP || "", hA);
      const isMaladie = !hA && (isExplicitMaladie(pr) || isExplicitMaladie(pu));
      const isOff = !hA && !isMaladie && (pr?.off === true || (pr?.off !== false && TeamService.isPlannedOff(staffKey, dStr)));
      let isLate = false;
      let lateMin = 0;

      if (hA && effectiveHP) {
        lateMin = HistoryService.calculateLateMinutes(effectiveHP, hA, staffKey, dStr);
        isLate = lateMin > 0;
      } else if (pu?.retard || pr?.retard) {
        isLate = true;
        lateMin = pu?.retardMin || pr?.retardMin || 0;
      }

      const moRaw = motifsMap[staffKey];
      const moVal = typeof moRaw === "string" ? moRaw : (moRaw?.motif || moRaw?.reason || "");
      const motif = (pu?.motif || pr?.motif || moVal || "").trim();

      if (hA) {
        presentCount++;
        if (isLate) lateCount++;
      } else if (!isMaladie && !isOff) {
        pendingCount++;
      }

      const row = document.createElement("div");
      row.className = "admin-staff-row";

      // Ligne supérieure : Nom, Poste, Statut, Bouton Reset
      let statusBadge = "";
      if (hA) {
        if (isAuto && !isLate) {
          statusBadge = `<span class="admin-status-badge admin-status-ontime">✓ Auto (${escapeHtml(hA)})</span>`;
        } else if (isLate) {
          if (lateMin <= 15) {
            statusBadge = `<span class="admin-status-badge admin-status-mild">⏰ +${lateMin}m (${escapeHtml(hA)})</span>`;
          } else {
            statusBadge = `<span class="admin-status-badge admin-status-late">😔 +${lateMin}m (${escapeHtml(hA)})</span>`;
          }
        } else if (!effectiveHP) {
          // Aucun horaire connu : on ne peut pas affirmer « à l'heure »
          statusBadge = `<span class="admin-status-badge admin-status-none">Pointé (${escapeHtml(hA)})</span>`;
        } else {
          statusBadge = `<span class="admin-status-badge admin-status-ontime">✓ À l'heure (${escapeHtml(hA)})</span>`;
        }
      } else if (isMaladie) {
        statusBadge = `<span class="admin-status-badge admin-status-mild">🩺 Maladie</span>`;
      } else if (isOff) {
        statusBadge = `<span class="admin-status-badge admin-status-none">Repos</span>`;
      } else if (isAuto) {
        statusBadge = `<span class="admin-status-badge admin-status-none">Auto · prévue ${escapeHtml(effectiveHP)}</span>`;
      } else {
        statusBadge = `<span class="admin-status-badge admin-status-none">Non pointé</span>`;
      }

      const safeName = escapeHtml(emp.n);
      const safeRole = escapeHtml(emp.t || "service");

      row.innerHTML = `
        <div class="admin-staff-top">
          <div class="admin-staff-name">
            <span>${safeName}</span>
            <span class="admin-staff-role">${safeRole}</span>
          </div>
          <div style="display:flex;align-items:center;gap:6px">
            ${statusBadge}
            <button class="btn-reset-one" type="button" data-staff="${safeName}">Reset</button>
          </div>
        </div>
        ${motif ? `<div class="admin-motif-box">💬 Motif : « ${escapeHtml(motif)} »</div>` : (isLate && lateMin > 15 ? `<div class="admin-motif-box" style="border-color:var(--text-muted);color:var(--text-secondary);background:rgba(255,255,255,0.03)">⚠️ Aucun motif renseigné</div>` : "")}
      `;

      row.querySelector(".btn-reset-one")?.addEventListener("click", () => {
        if (confirm("Réinitialiser le mobile de " + emp.n + " ?")) {
          db.ref(`broadcast/resets/${staffKey}`).set(Date.now());
          UIService.toast("Signal reset envoyé ✅");
        }
      });

      frag.appendChild(row);
    });

    if (list) {
      list.replaceChildren(frag);
    }

    // Mise à jour des compteurs statistiques
    const elPres = document.getElementById("adminStatPresent");
    const elLate = document.getElementById("adminStatLate");
    const elPend = document.getElementById("adminStatPending");
    if (elPres) elPres.textContent = presentCount;
    if (elLate) elLate.textContent = lateCount;
    if (elPend) elPend.textContent = pendingCount;

    if (!silent) UIService.toast("Supervision RH & Gérant activée 🛠️");
  }

  function init() {
    const btnRefresh = document.getElementById("btnRefreshAdmin");
    btnRefresh?.addEventListener("click", async () => {
      if (currentRole !== "gerant" || btnRefresh.disabled) return;
      btnRefresh.disabled = true;
      const prev = btnRefresh.textContent;
      btnRefresh.textContent = "⏳ …";
      try {
        await openAdmin(true);
        UIService.toast("Supervision actualisée ✅");
      } finally {
        btnRefresh.disabled = false;
        btnRefresh.textContent = prev;
      }
    });

    document.getElementById("btnCloseAdmin")?.addEventListener("click", () => {
      document.getElementById("adminWrap").style.display = "none";
      document.getElementById("planningPanel").style.display = "block";
      const selected = StorageService.getSelectedStaff();
      if (selected) {
        document.getElementById("selection").classList.add("hidden");
        document.getElementById("action").classList.remove("hidden");
      } else {
        document.getElementById("selection").classList.remove("hidden");
        document.getElementById("action").classList.add("hidden");
      }
    });

    document.getElementById("btnResetAll")?.addEventListener("click", () => {
      if (currentRole !== "gerant") return;
      if (confirm("Réinitialiser TOUS les mobiles des équipes ?")) {
        db.ref("broadcast/resetPunchesAt").set(Date.now());
        UIService.toast("Signal de réinitialisation globale envoyé ✅");
      }
    });

    // Triple-clic sur le logo pour ouvrir la supervision
    let logoClicks = 0, logoTimer;
    document.getElementById("logo")?.addEventListener("click", () => {
      logoClicks++;
      clearTimeout(logoTimer);
      if (logoClicks === 3) {
        logoClicks = 0;
        if (currentRole === "gerant") openAdmin(false);
        else UIService.toast("Supervision : réservée au gérant");
      }
      logoTimer = setTimeout(() => { logoClicks = 0; }, 650);
    });
  }

  function attachBroadcastListener() {
    const bc = db.ref("broadcast");
    const selected = StorageService.getSelectedStaff();

    if (selected) {
      const staffKey = SecurityService.keyStaff(selected);
      bc.child("resets/" + staffKey).on("value", s => {
        if (!StorageService.isNewResetSignal(`reset_one__${staffKey}`, s.val())) return;
        UIService.toast("Reset reçu ✅");
        StorageService.resetAll();
        setTimeout(() => location.reload(), 250);
      });
    }

    bc.child("resetPunchesAt").on("value", s => {
      if (!StorageService.isNewResetSignal("resetPunchesAt", s.val())) return;
      UIService.toast("Reset global reçu ✅");
      StorageService.resetAll();
      setTimeout(() => location.reload(), 250);
    });

    bc.child("resetPinsAt").on("value", s => {
      if (!StorageService.isNewResetSignal("resetPinsAt", s.val())) return;
      UIService.toast("Reset PIN reçu ✅");
      localStorage.removeItem("gc_device_pin");
      StorageService.clearSelectedStaff();
      setTimeout(() => location.reload(), 250);
    });
  }

  return {
    init,
    setRole: (r) => { currentRole = r; },
    getRole: () => currentRole,
    attachBroadcastListener
  };
})();
