/**
 * =========================================================================
 * GREY CORNER • POINTAGE & PRÉSENCES
 * Module 5 : Historique & Calcul des Retards (7 Jours & Mensuel)
 * =========================================================================
 */

const HistoryService = (() => {
  const JOURS_FR = ["Dim", "Lun", "Mar", "Mer", "Jeu", "Ven", "Sam"];
  const MOIS_FR  = ["jan", "fév", "mar", "avr", "mai", "jun", "jul", "aoû", "sep", "oct", "nov", "déc"];
  const MOIS_LONGS_FR = ["Janvier", "Février", "Mars", "Avril", "Mai", "Juin", "Juillet", "Août", "Septembre", "Octobre", "Novembre", "Décembre"];

  let mode = "month"; // "7d" ou "month"
  let currentDate = new Date();

  function calculateLateMinutes(hP, hA, empKey, dateISO = "") {
    if (!hA) return 0;
    const scheduled = (typeof TeamService !== "undefined" && TeamService.getEffectiveHP)
      ? TeamService.getEffectiveHP(empKey, dateISO || (typeof TimeService !== "undefined" ? TimeService.currentDateStr() : ""), hP, hA)
      : hP;
    if (!scheduled) return 0;
    const toMin = (typeof TimeService !== "undefined" && TimeService.timeToMin)
      ? TimeService.timeToMin
      : (t) => {
          if (!t || typeof t !== "string" || !t.includes(":")) return null;
          const [h, m] = t.split(":").map(Number);
          if (Number.isNaN(h) || Number.isNaN(m)) return null;
          return h * 60 + m;
        };
    const p = toMin(scheduled);
    const a = toMin(hA);
    if (p === null || a === null) return 0;
    return Math.max(0, a - p);
  }

  function getLast7Dates() {
    const dates = [];
    const todayStr = (typeof TimeService !== "undefined") ? TimeService.currentDateStr() : new Date().toISOString().slice(0, 10);
    const [y, m, d] = todayStr.split("-").map(Number);
    const base = new Date(y, m - 1, d);
    for (let i = 0; i < 7; i++) {
      const dd = new Date(base);
      dd.setDate(dd.getDate() - i);
      const iso = `${dd.getFullYear()}-${String(dd.getMonth() + 1).padStart(2, "0")}-${String(dd.getDate()).padStart(2, "0")}`;
      dates.push({ iso, dd });
    }
    return dates;
  }

  function getMonthDates(year, month) {
    const dates = [];
    const todayStr = (typeof TimeService !== "undefined") ? TimeService.currentDateStr() : new Date().toISOString().slice(0, 10);
    const [todayY, todayM, todayD] = todayStr.split("-").map(Number);
    const isCurrentMonth = (year === todayY && month === (todayM - 1));

    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const maxDay = isCurrentMonth ? Math.min(todayD, daysInMonth) : daysInMonth;

    for (let day = maxDay; day >= 1; day--) {
      const dd = new Date(year, month, day);
      const iso = `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      dates.push({ iso, dd });
    }
    return dates;
  }

  // Replace l'historique sur le mois en cours (changement de jour)
  function goToToday() {
    const [y, m] = TimeService.currentDateStr().split("-").map(Number);
    currentDate = new Date(y, m - 1, 1);
  }

  function showLoadError(list) {
    list.innerHTML = `
      <div style="text-align:center;padding:18px 16px;font-size:12px;line-height:1.5;color:#fca5a5">
        ⚠️ Historique indisponible (réseau ou droits d'accès).<br>
        <button type="button" class="btn-gps-retry" style="display:block">🔄 Réessayer</button>
      </div>`;
    list.querySelector("button").addEventListener("click", () => loadHistorique());
    ["kpiPresentCount", "kpiLateCount", "kpiTotalLateMin", "kpiOffCount"].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.textContent = "–";
    });
  }

  let loadSeq = 0; // Ignore les réponses périmées si l'on change vite de mois

  // Cache de session pour les jours passés (< aujourd'hui) afin d'économiser les lectures Firebase.
  // Valeur stockée : { v: <donnée|null> }. Le jour courant est toujours relu en direct.
  const dayCache = new Map();
  let cacheLoadedFor = "";

  function getSessionStorageKey(todayStr, staffKey) {
    return `gc_histo_cache_v1_${todayStr}_${staffKey}`;
  }

  function hydrateSessionCache(todayStr, staffKey) {
    const key = getSessionStorageKey(todayStr, staffKey);
    if (cacheLoadedFor === key) return;
    dayCache.clear();
    cacheLoadedFor = key;
    try {
      if (typeof sessionStorage === "undefined") return;
      const raw = sessionStorage.getItem(key);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") {
        Object.entries(parsed).forEach(([k, v]) => dayCache.set(k, v));
      }
    } catch (e) {}
  }

  function persistSessionCache(todayStr, staffKey) {
    try {
      if (typeof sessionStorage === "undefined") return;
      const key = getSessionStorageKey(todayStr, staffKey);
      const obj = {};
      dayCache.forEach((v, k) => { obj[k] = v; });
      sessionStorage.setItem(key, JSON.stringify(obj));
    } catch (e) {}
  }

  function clearCache() {
    dayCache.clear();
    cacheLoadedFor = "";
  }

  async function loadHistorique(staffKey) {
    const seq = ++loadSeq;
    if (!staffKey) {
      const sel = (typeof StorageService !== "undefined") ? StorageService.getSelectedStaff() : null;
      if (sel && typeof SecurityService !== "undefined") staffKey = SecurityService.keyStaff(sel);
    }
    if (!staffKey) return;

    if (typeof document === "undefined") return;

    const wrap = document.getElementById("histoWrap");
    const list = document.getElementById("histoList");
    const loading = document.getElementById("histoLoading");
    const label = document.getElementById("histoMonthLabel");
    const btnNext = document.getElementById("btnHistoNext");
    const btnPrev = document.getElementById("btnHistoPrev");
    if (!wrap || !list) return;

    wrap.style.display = "block";
    if (loading) loading.textContent = "…";

    const todayStr = TimeService.currentDateStr();
    const [todayY, todayM, todayD] = todayStr.split("-").map(Number);
    const currentYear = currentDate.getFullYear();
    const currentMonth = currentDate.getMonth();

    // Titre
    if (label) {
      label.textContent = (mode === "7d") ? "7 derniers jours" : `${MOIS_LONGS_FR[currentMonth]} ${currentYear}`;
    }

    const isLatestMonth = (currentYear > todayY) || (currentYear === todayY && currentMonth >= (todayM - 1));
    if (btnNext) btnNext.disabled = (mode === "7d") || isLatestMonth;
    if (btnPrev) btnPrev.disabled = (mode === "7d");

    let dates = [];
    if (mode === "7d") {
      dates = getLast7Dates();
    } else {
      dates = getMonthDates(currentYear, currentMonth);
    }

    const isSec = TeamService.isSecuriteRole(staffKey);

    // CONFIDENTIALITÉ : on lit uniquement les lignes du collaborateur, jamais celles de l'équipe.
    // ÉCONOMIE FIREBASE : les jours passés (< aujourd'hui) sont mis en cache pour la session,
    // et on ne teste la seconde variante de clé que si la première est vide.
    hydrateSessionCache(todayStr, staffKey);
    const keys = Array.from(new Set([staffKey, StaffPhotoService.normalize(staffKey)]));
    let cacheDirty = false;

    const readDay = async (node, iso) => {
      const cKey = `${node}|${iso}`;
      const isPast = iso < todayStr;
      if (isPast && dayCache.has(cKey)) return dayCache.get(cKey);
      let found = null;
      for (const k of keys) {
        const val = (await db.ref(`${node}/${iso}/${k}`).once("value")).val();
        if (val !== null && val !== undefined) {
          found = val;
          break;
        }
      }
      if (isPast) {
        dayCache.set(cKey, found);
        cacheDirty = true;
      }
      return found;
    };

    const readOwn = async (node, targetDates = dates) => {
      const map = {};
      await Promise.all(targetDates.map(async ({ iso }) => {
        const found = await readDay(node, iso);
        if (found !== null && found !== undefined) map[iso] = found;
      }));
      return map;
    };

    const [punchRes, presRes] = await Promise.allSettled(
      ["punches", "presences"].map(node => withTimeout(readOwn(node), 10000))
    );
    if (seq !== loadSeq) return;
    if (punchRes.status === "rejected") {
      console.warn("Historique illisible:", punchRes.reason);
      if (loading) loading.textContent = "";
      showLoadError(list);
      return;
    }
    const punchesMap = punchRes.value;
    const presencesMap = presRes.status === "fulfilled" ? presRes.value : {};

    // Ne lire broadcast/motifs que pour les jours où un retard existe sans motif déjà présent dans punches/presences
    const motifDates = dates.filter(({ iso }) => {
      const pu = punchesMap[iso];
      const pr = presencesMap[iso];
      if (!pu && !pr) return false;
      if (pu?.motif || pr?.motif) return false;
      const hA = pu?.hA || pr?.hA || "";
      const hP = TeamService.getEffectiveHP(staffKey, iso, pr?.hP || pu?.hP || "", hA);
      const late = (hA && hP && calculateLateMinutes(hP, hA, staffKey, iso) > 0)
        || (pr && typeof pr.retardMin === "number" && pr.retardMin > 0)
        || (pu && typeof pu.retardMin === "number" && pu.retardMin > 0)
        || Boolean(pu?.retard || pr?.retard);
      return late;
    });
    const motifRes = motifDates.length
      ? await withTimeout(readOwn("broadcast/motifs", motifDates), 8000).then(
          value => ({ status: "fulfilled", value }),
          reason => ({ status: "rejected", reason })
        )
      : { status: "fulfilled", value: {} };
    if (seq !== loadSeq) return;
    const motifsMap = motifRes.status === "fulfilled" ? motifRes.value : {};
    if (cacheDirty) persistSessionCache(todayStr, staffKey);
    // Sans les présences RH, on ne peut pas affirmer qu'un jour sans pointage est une absence
    const absentLabel = presRes.status === "fulfilled" ? "Absent" : "Non pointé";

    if (loading) loading.textContent = "";
    const frag = document.createDocumentFragment();

    let countPresent = 0;
    let countLate = 0;
    let totalLateMin = 0;
    let countOff = 0;

    dates.forEach(({ iso, dd: dt }) => {
      const pu = punchesMap[iso] || null;
      const pr = presencesMap[iso] || null;

      const [, mm, dd] = iso.split("-").map(Number);
      const isMonday = (dt.getDay() === 1);

      const isAuto = TeamService.isAutoPunch(staffKey);
      const blocked = pr?.off === true || isExplicitMaladie(pr) || isExplicitMaladie(pu);
      const hA = pu?.hA || pr?.hA || (isAuto ? (blocked ? "" : TeamService.getAutoArrival(staffKey, iso)) : "") || (!isAuto && StorageService.isPunchedLocal(iso, staffKey) ? StorageService.getPunchedTimeLocal(iso, staffKey) : "");
      const hP = TeamService.getEffectiveHP(staffKey, iso, pr?.hP || pu?.hP || "", hA);
      const isMaladie = (typeof isExplicitMaladie === "function") && (isExplicitMaladie(pr) || isExplicitMaladie(pu));
      const isOff = !isMaladie && (pr?.off === true || (!hA && pr?.off !== false && TeamService.isPlannedOff(staffKey, iso)));

      let lateMin = 0;
      if (hA && hP) {
        lateMin = calculateLateMinutes(hP, hA, staffKey, iso);
      } else if (pr && typeof pr.retardMin === "number" && pr.retardMin > 0) {
        lateMin = pr.retardMin;
      } else if (pu && typeof pu.retardMin === "number" && pu.retardMin > 0) {
        lateMin = pu.retardMin;
      }

      const isLate = (lateMin > 0);
      const isToday = (iso === todayStr);

      if (hA) {
        countPresent++;
        if (isLate) {
          countLate++;
          totalLateMin += lateMin;
        }
        if (isToday && !isAuto) {
          StorageService.setPunchedLocal(todayStr, staffKey, hA);
          UIService.renderPointedBox(hA, todayStr, { hasHP: Boolean(hP || isSec), isLate, lateMin });
        }
      } else if (isMaladie) {
        countOff++;
        if (isToday && typeof UIService !== "undefined" && typeof UIService.renderMaladieBox === "function") {
          UIService.renderMaladieBox(todayStr);
        }
      } else if (isOff) {
        countOff++;
      }

      const jour = JOURS_FR[dt.getDay()];
      const dateFormatted = `${String(dd).padStart(2, "0")} ${MOIS_FR[mm - 1]}`;

      const row = document.createElement("div");
      row.className = "histo-row" + (isToday ? " histo-today" : "");

      let statusHTML = "";
      if (hA) {
        if (isLate) {
          if (lateMin <= 15) {
            statusHTML = `
              <div class="histo-status histo-retard-mild">
                <span class="histo-dot" style="background:var(--amber);box-shadow:0 0 6px rgba(245,158,11,.7)"></span>
                <span style="font-weight:900;color:#fff">${hA}</span>
                <span class="histo-retard-badge histo-retard-badge-mild">+${lateMin} min ⏰😐</span>
              </div>`;
          } else {
            statusHTML = `
              <div class="histo-status histo-retard">
                <span class="histo-dot" style="background:var(--red);box-shadow:0 0 6px rgba(239,68,68,.7)"></span>
                <span style="font-weight:900;color:#fff">${hA}</span>
                <span class="histo-retard-badge">+${lateMin} min 😔👎</span>
              </div>`;
          }
        } else {
          statusHTML = `
            <div class="histo-status histo-present">
              <span class="histo-dot" style="background:var(--green);box-shadow:0 0 5px rgba(16,185,129,.6)"></span>
              <span style="font-weight:900">${hA}</span>
              ${(hP || isSec) ? `<span class="histo-ontime-badge">${isAuto ? "Auto ✓" : "À l'heure 😊👍"}</span>` : ""}
            </div>`;
        }
      } else if (isMaladie) {
        // Badge spécifique Arrêt Maladie (M) validé par direction RH
        statusHTML = `
          <div class="histo-status">
            <span class="histo-dot" style="background:#eab308;box-shadow:0 0 6px rgba(234,179,8,.7)"></span>
            <span class="histo-off-badge" style="border-color:rgba(234,179,8,.4);color:#fef08a;background:rgba(234,179,8,0.15)">🩺 Arrêt Maladie (M)</span>
          </div>`;
      } else if (isOff) {
        statusHTML = `
          <div class="histo-status">
            <span class="histo-dot" style="background:rgba(99,102,241,.6)"></span>
            <span class="histo-off-badge" style="border-color:rgba(99,102,241,.3);color:#a5b4fc">${isSec && isMonday ? "OFF (Lundi)" : "OFF"}</span>
          </div>`;
      } else {
        statusHTML = `
          <div class="histo-status histo-absent">
            <span class="histo-dot" style="background:rgba(232,233,239,.18)"></span>
            ${isToday && isAuto && hP ? `Auto à ${hP}` : isToday ? "Pas encore pointé" : absentLabel}
          </div>`;
      }

      const moRaw = motifsMap[iso];
      const moVal = typeof moRaw === "string" ? moRaw : (moRaw?.motif || moRaw?.reason || "");
      const motif = (pu?.motif || pr?.motif || moVal || "").trim();

      row.innerHTML = `
        <div style="display:flex;flex-direction:column;gap:3px;flex:1;min-width:0">
          <div style="display:flex;align-items:center;justify-content:space-between;width:100%">
            <div style="display:flex;align-items:center;gap:8px">
              <div class="histo-day">${jour}</div>
              <div class="histo-date">${dateFormatted}${isToday ? '&nbsp;<span style="color:var(--gold);font-size:9px">auj.</span>' : ""}</div>
            </div>
            ${statusHTML}
          </div>
          ${motif ? `<div style="font-size:9px;color:#fde68a;background:rgba(245,158,11,0.08);padding:3px 8px;border-radius:6px;border-left:2px solid var(--amber-electric);margin-top:2px">💬 Motif : « ${escapeHtml(motif)} »</div>` : ""}
        </div>
      `;
      frag.appendChild(row);
    });

    list.replaceChildren(frag);

    // Mise à jour des KPIs
    const elPresent = document.getElementById("kpiPresentCount");
    const elLate    = document.getElementById("kpiLateCount");
    const elTotalMin= document.getElementById("kpiTotalLateMin");
    const elOff     = document.getElementById("kpiOffCount");
    if (elPresent) elPresent.textContent = countPresent;
    if (elLate) elLate.textContent = countLate;
    if (elTotalMin) elTotalMin.textContent = totalLateMin > 0 ? `+${totalLateMin}m` : "0m";
    if (elOff) elOff.textContent = countOff;
  }

  function initControls() {
    if (typeof document === "undefined") return;

    const btnPrev = document.getElementById("btnHistoPrev");
    const btnNext = document.getElementById("btnHistoNext");
    const tab7d   = document.getElementById("btnTab7d");
    const tabMonth= document.getElementById("btnTabMonth");

    if (btnPrev) {
      btnPrev.addEventListener("click", () => {
        if (mode === "7d") return;
        currentDate.setMonth(currentDate.getMonth() - 1);
        loadHistorique();
      });
    }

    if (btnNext) {
      btnNext.addEventListener("click", () => {
        if (mode === "7d") return;
        const todayStr = TimeService.currentDateStr();
        const [todayY, todayM] = todayStr.split("-").map(Number);
        const nextDate = new Date(currentDate);
        nextDate.setMonth(nextDate.getMonth() + 1);
        if (nextDate.getFullYear() > todayY || (nextDate.getFullYear() === todayY && nextDate.getMonth() >= todayM)) {
          return;
        }
        currentDate = nextDate;
        loadHistorique();
      });
    }

    if (tab7d) {
      tab7d.addEventListener("click", () => {
        if (mode === "7d") return;
        mode = "7d";
        tab7d.classList.add("active");
        if (tabMonth) tabMonth.classList.remove("active");
        loadHistorique();
      });
    }

    if (tabMonth) {
      tabMonth.addEventListener("click", () => {
        if (mode === "month") return;
        mode = "month";
        tabMonth.classList.add("active");
        if (tab7d) tab7d.classList.remove("active");
        loadHistorique();
      });
    }
  }

  return {
    loadHistorique,
    goToToday,
    clearCache,
    calculateLateMinutes,
    initControls
  };
})();

// Export CommonJS pour les tests unitaires automatisés
if (typeof module !== "undefined" && module.exports) {
  module.exports = { HistoryService };
}
