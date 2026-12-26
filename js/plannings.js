/**
 * =========================================================================
 * GREY CORNER • POINTAGE & PRÉSENCES
 * Module 3 : Plannings & Règles Métier (Cuisine, Bar, Service, Caisse, Équipe)
 * =========================================================================
 */

// Compatibilité Node.js pour l'exécution des tests automatisés
if (typeof SecurityService === "undefined" && typeof require !== "undefined") {
  Object.assign(global, require("./services.js"));
}

const TeamService = (() => {
  let equipeList = [];
  let equipeMap = new Map();
  let listenerAttached = false;

  function normalizeSnapshot(val) {
    if (!val) {
      return [];
    }
    const arr = Array.isArray(val)
      ? val.filter(Boolean)
      : Object.keys(val).sort((a, b) => Number(a) - Number(b)).map(k => val[k]).filter(Boolean);

    const out = [], seen = new Set();
    for (const x of arr) {
      const nom = SecurityService.normalizeText(x.nom);
      const prenom = SecurityService.normalizeText(x.prenom);
      const poste = SecurityService.normalizeRole(x.poste);
      if (!nom || !prenom) continue;

      const normNom = nom.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
      const normPrenom = prenom.normalize("NFD").replace(/[\u0300-\u036f]/g, "");

      // Exclusion des collaborateurs retirés, sur nom ET prénom : Najia El Azhary, Anissa El Gorramy.
      // Souad El Gorramy fait toujours partie de l'équipe ménage (avec Edrissia).
      const fullNorm = `${normNom} ${normPrenom}`;
      if (/AZHAR[YI]/.test(fullNorm) || (/GOU?R+AM[YI]/.test(fullNorm) && fullNorm.includes("ANISSA"))) continue;

      const full = `${nom} ${prenom}`;
      if (seen.has(full)) continue;
      seen.add(full);
      const member = { n: full, t: poste };
      const cin = String(x.cin || x.CIN || "").trim();
      if (cin) member.cin = cin;
      out.push(member);
    }
    return out;
  }

  function isSecuriteRole(empKey) {
    if (!empKey) return false;
    const e = equipeMap.get(empKey);
    return !!e && (e.t === "securite" || e.t === "sécurité");
  }

  /**
   * Reconnaît un collaborateur par MOTS ENTIERS ("SLIMANE" n'est pas "IMANE").
   * - le nom de famille suffit ;
   * - le prénom seul ne suffit que dans le bon poste, et si aucun collègue de ce poste
   *   ne porte déjà le nom de famille attendu.
   */
  function matchPerson(empKey, { last, first, role }) {
    const tokens = SecurityService.nameTokens(empKey);
    const hasLast = toks => toks.some(t => last.includes(t));
    if (hasLast(tokens)) return true;
    if (!tokens.some(t => first.includes(t))) return false;
    const e = equipeMap.get(empKey);
    if (e && e.t !== role) return false;
    return !equipeList.some(x => x.t === role && hasLast(SecurityService.nameTokens(x.n)));
  }

  // ─── PLANNING FIXE CUISINE (Hebdomadaire) ───
  // 0 = Dimanche, 1 = Lundi, 2 = Mardi, 3 = Mercredi, 4 = Jeudi, 5 = Vendredi, 6 = Samedi
  const PLANNING_CUISINE = {
    1: { // Lundi
      NAOUAL:  { hP: "15:00", off: false, shift: "15h — F.S" },
      KHAOULA: { hP: "07:00", off: false, shift: "07h — 14h" },
      FATIMA:  { hP: "07:00", off: false, shift: "07h — 14h" },
      JIHANE:  { hP: "12:00", off: false, shift: "12h — 21h" },
      IMANE:   { hP: "",      off: true,  shift: "OFF" },
      ANAS:    { hP: "14:00", off: false, shift: "14h — F.S" },
      JAWAD:   { hP: "",      off: true,  shift: "OFF" },
      SAAD:    { hP: "14:00", off: false, shift: "14h — F.S" }
    },
    2: { // Mardi
      NAOUAL:  { hP: "15:00", off: false, shift: "15h — F.S" },
      KHAOULA: { hP: "",      off: true,  shift: "OFF" },
      FATIMA:  { hP: "07:00", off: false, shift: "07h — 14h" },
      JIHANE:  { hP: "15:00", off: false, shift: "15h — F.S" },
      IMANE:   { hP: "07:00", off: false, shift: "07h — 14h" },
      ANAS:    { hP: "12:00", off: false, shift: "12h — 21h" },
      JAWAD:   { hP: "12:00", off: false, shift: "12h — 15h / 17h - F.S" },
      SAAD:    { hP: "",      off: true,  shift: "OFF" }
    },
    3: { // Mercredi
      NAOUAL:  { hP: "",      off: true,  shift: "OFF" },
      KHAOULA: { hP: "07:00", off: false, shift: "07h — 14h" },
      FATIMA:  { hP: "",      off: true,  shift: "OFF" },
      JIHANE:  { hP: "14:00", off: false, shift: "14h — F.S" },
      IMANE:   { hP: "07:00", off: false, shift: "07h — 14h" },
      ANAS:    { hP: "",      off: true,  shift: "OFF" },
      JAWAD:   { hP: "15:00", off: false, shift: "15h — F.S" },
      SAAD:    { hP: "12:00", off: false, shift: "12h — 15h / 17h - F.S" }
    },
    4: { // Jeudi
      NAOUAL:  { hP: "15:00", off: false, shift: "15h — F.S" },
      KHAOULA: { hP: "07:00", off: false, shift: "07h — 14h" },
      FATIMA:  { hP: "07:00", off: false, shift: "07h — 14h" },
      JIHANE:  { hP: "",      off: true,  shift: "OFF" },
      IMANE:   { hP: "12:00", off: false, shift: "12h — 21h" },
      ANAS:    { hP: "15:00", off: false, shift: "15h — F.S" },
      JAWAD:   { hP: "12:00", off: false, shift: "12h — 21h" },
      SAAD:    { hP: "14:00", off: false, shift: "14h — F.S" }
    },
    5: { // Vendredi
      NAOUAL:  { hP: "15:00", off: false, shift: "15h — F.S" },
      KHAOULA: { hP: "07:00", off: false, shift: "07h — 14h" },
      FATIMA:  { hP: "07:00", off: false, shift: "07h — 14h" },
      JIHANE:  { hP: "12:00", off: false, shift: "12h — 15h / 17h - F.S" },
      IMANE:   { hP: "12:00", off: false, shift: "12h — 21h" },
      ANAS:    { hP: "13:00", off: false, shift: "13h — F.S" },
      JAWAD:   { hP: "14:00", off: false, shift: "14h — F.S" },
      SAAD:    { hP: "15:00", off: false, shift: "15h — F.S" }
    },
    6: { // Samedi
      NAOUAL:  { hP: "15:00", off: false, shift: "15h — F.S" },
      KHAOULA: { hP: "07:00", off: false, shift: "07h — 15h" },
      FATIMA:  { hP: "07:00", off: false, shift: "07h — 15h" },
      JIHANE:  { hP: "14:00", off: false, shift: "14h — F.S" },
      IMANE:   { hP: "11:00", off: false, shift: "11h — 18h" },
      ANAS:    { hP: "14:00", off: false, shift: "14h — F.S" },
      JAWAD:   { hP: "14:00", off: false, shift: "14h — F.S" },
      SAAD:    { hP: "13:00", off: false, shift: "13h — F.S" }
    },
    0: { // Dimanche
      NAOUAL:  { hP: "15:00", off: false, shift: "15h — F.S" },
      KHAOULA: { hP: "07:00", off: false, shift: "07h — 15h" },
      FATIMA:  { hP: "07:00", off: false, shift: "07h — 15h" },
      JIHANE:  { hP: "14:00", off: false, shift: "14h — F.S" },
      IMANE:   { hP: "11:00", off: false, shift: "11h — 18h" },
      ANAS:    { hP: "14:00", off: false, shift: "14h — F.S" },
      JAWAD:   { hP: "14:00", off: false, shift: "14h — F.S" },
      SAAD:    { hP: "14:00", off: false, shift: "14h — 21h" }
    }
  };

  const CUISINE_STAFF = {
    NAOUAL:  { last: ["BOUCHNAK"], first: ["NAOUAL"] },
    KHAOULA: { last: ["BELQASSE", "BELQASIM", "BELQASSIM", "BELQASMI", "BELQAS"], first: ["KHAOULA"] },
    FATIMA:  { last: ["ZAIR"], first: ["FATIMA"] },
    JIHANE:  { last: ["MAJDOUB"], first: ["JIHANE"] },
    IMANE:   { last: ["MOUJAHID"], first: ["IMANE"] },
    ANAS:    { last: ["BOURAHMA"], first: ["ANAS"] },
    JAWAD:   { last: ["LEMSSIEH", "LAMSSIAH"], first: ["JAWAD", "JAOUAD"] },
    SAAD:    { last: ["OUDGHRI", "OUDGHIRI", "OUDGHRISSAAD"], first: ["SAAD"] }
  };

  function matchCuisineStaffKey(nameOrKey) {
    if (!nameOrKey) return null;
    const key = SecurityService.keyStaff(nameOrKey);
    const tokens = SecurityService.nameTokens(key);
    if (tokens.includes("KARIMA") || tokens.includes("SERGINI")) return null;
    if (tokens.includes("IDRISSI") && tokens.includes("SAAD")) return "SAAD";
    const members = Object.keys(CUISINE_STAFF);
    // Le nom de famille l'emporte sur le prénom
    return members.find(m => tokens.some(t => CUISINE_STAFF[m].last.includes(t)))
      || members.find(m => matchPerson(key, { ...CUISINE_STAFF[m], role: "cuisine" }))
      || null;
  }

  function isCuisineRole(empKey) {
    if (!empKey) return false;
    const member = matchCuisineStaffKey(empKey);
    if (member) return true;
    const e = equipeMap.get(empKey);
    if (e && (e.t === "cuisine")) return true;
    return false;
  }

  function getCuisinePlanning(empKey, dateISO) {
    if (!dateISO) return null;
    const member = matchCuisineStaffKey(empKey);
    if (!member) return null;
    const [yy, mm, dd] = String(dateISO).split("-").map(Number);
    if (!yy || !mm || !dd) return null;
    const dt = new Date(Date.UTC(yy, mm - 1, dd));
    const dayOfWeek = dt.getUTCDay();
    return PLANNING_CUISINE[dayOfWeek]?.[member] || null;
  }

  // Plannings dynamiques Google Sheets
  const BAR_SHEET_URL = "https://docs.google.com/spreadsheets/d/1mfwB4zNHS79YsNH4vTMUGOdWeQwC3htMgPtDWsrMbWg/gviz/tq?tqx=out:csv&gid=294813093&headers=1";
  const SERVICE_SHEET_URL = "https://docs.google.com/spreadsheets/d/1aKrmu7Hdf1tb4_0QFCGC6VYjUVlRKeDJYLYs9qIM6Aw/gviz/tq?tqx=out:csv&gid=0&headers=1";

  let todaySheetShifts = new Map();
  let todaySheetDate = "";   // Les horaires ci-dessus ne valent QUE pour cette date
  let sheetSync = null;

  function syncTodayGoogleSheets() {
    sheetSync = runSheetSync();
    return sheetSync;
  }

  // Attend (sans bloquer indéfiniment) les horaires Bar/Service du jour avant de calculer un retard
  async function ensureTodayShifts(empKey) {
    const role = equipeMap.get(empKey)?.t;
    if (role !== "bar" && role !== "service") return;
    const known = () => todaySheetDate === TimeService.currentDateStr() && todaySheetShifts.has(empKey);
    if (known()) return;
    try { await withTimeout(sheetSync || syncTodayGoogleSheets(), 5000); } catch (e) {}
    if (known()) return;
    try { await withTimeout(syncTodayGoogleSheets(), 5000); } catch (e) {}
  }

  async function runSheetSync() {
    try {
      const todayISO = TimeService.currentDateStr();
      if (todaySheetDate !== todayISO) {
        todaySheetShifts = new Map();
        todaySheetDate = todayISO;
      }
      const [yy, mm, dd] = todayISO.split("-").map(Number);
      const targetDate = new Date(yy, mm - 1, dd);
      targetDate.setHours(0, 0, 0, 0);

      function parseCsvLine(line) {
        const out = []; let cur = ""; let inQ = false;
        for (let i = 0; i < line.length; i++) {
          const ch = line[i];
          if (ch === '"') { if (inQ && line[i+1]==='"') { cur+='"'; i++; } else inQ=!inQ; continue; }
          if (ch === ',' && !inQ) { out.push(cur.trim()); cur=""; continue; }
          cur += ch;
        }
        out.push(cur.trim());
        return out;
      }

      function parseDateLabel(label) {
        if (!label) return null;
        let s = String(label).toLowerCase().trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\./g, "");
        let m = s.match(/\b(\d{4})[\/-](\d{1,2})[\/-](\d{1,2})\b/);
        if (m) { const d = new Date(+m[1], +m[2]-1, +m[3]); d.setHours(0,0,0,0); return d; }
        m = s.match(/\b(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})\b/);
        if (m) { const d = new Date(+m[3], +m[2]-1, +m[1]); d.setHours(0,0,0,0); return d; }
        const months = {
          "janvier":0,"janv":0, "fevrier":1,"fev":1, "mars":2, "mar":2, "avril":3,"avr":3,
          "mai":4, "juin":5, "juillet":6,"juil":6, "aout":7, "septembre":8,"sept":8,
          "octobre":9,"oct":9, "novembre":10,"nov":10, "decembre":11,"dec":11
        };
        m = s.match(/\b(\d{1,2})\s+([a-z]+)(?:\s+(\d{4}))?/);
        if (m && months.hasOwnProperty(m[2])) {
          const d = new Date(m[3] ? +m[3] : targetDate.getFullYear(), months[m[2]], +m[1]);
          d.setHours(0,0,0,0);
          return d;
        }
        return null;
      }

      async function processSheet(url, roleFilter) {
        const resp = await fetch(url, { cache: "no-store" });
        const text = await resp.text();
        const rows = text.split(/\r?\n/).map(r => r.trim()).filter(Boolean);
        for (let i = 1; i < rows.length; i++) {
          const c = parseCsvLine(rows[i]);
          if (!c[0] || c[0].toUpperCase().includes("DATE")) continue;
          const rDate = parseDateLabel(c[0]);
          if (rDate && rDate.getFullYear() === targetDate.getFullYear() &&
              rDate.getMonth() === targetDate.getMonth() &&
              rDate.getDate() === targetDate.getDate()) {
            const matin = (c[1] || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
            const soir  = (c[2] || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

            equipeList.forEach(emp => {
              if (roleFilter && emp.t !== roleFilter) return;
              const empKey = SecurityService.keyStaff(emp.n);
              const fullName = String(emp.n || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
              const words = fullName.split(/[\s_-]+/).filter(w => w.length >= 3 && w !== "el" && w !== "al");

              function checkMatch(shiftText) {
                if (!shiftText) return false;
                if (words.some(w => shiftText.includes(w))) return true;
                if ((fullName.includes("laziz") || fullName.includes("alaoui") || fullName.includes("aziz")) && (shiftText.includes("aziz") || shiftText.includes("laziz"))) return true;
                if ((fullName.includes("mokhtar") || fullName.includes("ktami")) && shiftText.includes("mokhtar")) return true;
                if ((fullName.includes("zakaria") || fullName.includes("kafouni")) && (shiftText.includes("zakaria") || shiftText.includes("zakariae"))) return true;
                if ((fullName.includes("mostafa") || fullName.includes("mustapha") || fullName.includes("elkobbi")) && (shiftText.includes("mostafa") || shiftText.includes("mustapha") || shiftText.includes("mosatafe"))) return true;
                if ((fullName.includes("anas") || fullName.includes("bourahma")) && (shiftText.includes("anas") || shiftText.includes("anass"))) return true;
                return false;
              }

              const inMatin = checkMatch(matin);
              const inSoir  = checkMatch(soir);

              // Service & Bar : passage de 07:00 à 06:45 à partir du lundi 28 septembre 2026
              const shiftMatin = (todayISO >= "2026-09-28") ? "06:45" : "07:00";
              if (inMatin) todaySheetShifts.set(empKey, shiftMatin);
              else if (inSoir) todaySheetShifts.set(empKey, "14:30");
            });
            break;
          }
        }
      }

      await Promise.allSettled([
        processSheet(BAR_SHEET_URL, "bar"),
        processSheet(SERVICE_SHEET_URL, "service")
      ]);
    } catch (e) {
      console.warn("Échec synchronisation Google Sheets Bar/Service:", e);
    }
  }

  function isSoumia(empKey) {
    return matchPerson(empKey, { last: ["NHAILI", "NHAJLI", "ENNHAILI"], first: ["SOUMIA"], role: "caisse" });
  }

  function getSoumiaPlanning(dateISO) {
    if (!dateISO) return null;
    const [yy, mm, dd] = String(dateISO).split("-").map(Number);
    if (!yy || !mm || !dd) return null;
    const dt = new Date(Date.UTC(yy, mm - 1, dd));
    const dayOfWeek = dt.getUTCDay();
    if (dayOfWeek === 2) {
      return { off: true, hP: null, shift: "OFF" };
    }
    return { off: false, hP: "09:00", shift: "09:00" };
  }

  function isSalil(empKey) {
    return matchPerson(empKey, { last: ["SALIL", "SALIH"], first: ["HOUDA"], role: "caisse" });
  }

  function isBenkhada(empKey) {
    return matchPerson(empKey, { last: ["BENKHADA"], first: ["ABDESLAM", "ABDESSLAM", "ABDELSSAM"], role: "caisse" });
  }

  function getCaisseAlternance(empKey, dateISO) {
    if (!dateISO) return null;
    const [yy, mm, dd] = String(dateISO).split("-").map(Number);
    if (!yy || !mm || !dd) return null;
    const isSal = isSalil(empKey);
    const isBen = isBenkhada(empKey);
    if (!isSal && !isBen) return null;

    const dAnchor = Date.UTC(2026, 8, 24);
    const dTarget = Date.UTC(yy, mm - 1, dd);
    const diffDays = Math.round((dTarget - dAnchor) / 86400000);
    const mod = ((diffDays % 2) + 2) % 2;

    if (mod === 0) {
      return isSal
        ? { hP: "07:30", off: false, shift: "07:30" }
        : { hP: "15:00", off: false, shift: "15:00" };
    } else {
      return isSal
        ? { hP: "15:00", off: false, shift: "15:00" }
        : { hP: "07:30", off: false, shift: "07:30" };
    }
  }

  // ─── PLANNING MÉNAGE (Alternance 2 semaines S1 / S2, deux binômes) ───
  // Source : Firebase settings/plannings/menage (écran « Plannings » du dashboard).
  // Copie de secours utilisée tant que Firebase n'a pas répondu.
  const MENAGE_PLANNING_DEFAULT = {
    S1: {
      title: "Semaine 01",
      schedules: [
        { day: "lundi", matin: { staff: "Fouzia" }, soir: { staff: "Edrissia / Souad" } },
        { day: "mardi", matin: { staff: "Edrissia" }, soir: { staff: "Hakima / Fouzia" } },
        { day: "mercredi", matin: { staff: "Hakima" }, soir: { staff: "Edrissia / Souad" } },
        { day: "jeudi", matin: { staff: "Souad" }, soir: { staff: "Hakima / Fouzia" } },
        { day: "vendredi", matin: { staff: "Hakima / Fouzia" }, soir: { staff: "Edrissia / Souad" } },
        { day: "samedi", matin: { staff: "Edrissia / Souad" }, soir: { staff: "Hakima / Fouzia" } },
        { day: "dimanche", matin: { staff: "Hakima / Fouzia" }, soir: { staff: "Edrissia / Souad" } }
      ]
    },
    S2: {
      title: "Semaine 02",
      schedules: [
        { day: "lundi", matin: { staff: "Souad" }, soir: { staff: "Hakima / Fouzia" } },
        { day: "mardi", matin: { staff: "Fouzia" }, soir: { staff: "Edrissia / Souad" } },
        { day: "mercredi", matin: { staff: "Edrissia" }, soir: { staff: "Hakima / Fouzia" } },
        { day: "jeudi", matin: { staff: "Hakima" }, soir: { staff: "Edrissia / Souad" } },
        { day: "vendredi", matin: { staff: "Edrissia / Souad" }, soir: { staff: "Hakima / Fouzia" } },
        { day: "samedi", matin: { staff: "Hakima / Fouzia" }, soir: { staff: "Edrissia / Souad" } },
        { day: "dimanche", matin: { staff: "Edrissia / Souad" }, soir: { staff: "Hakima / Fouzia" } }
      ]
    }
  };
  let menagePlanning = MENAGE_PLANNING_DEFAULT;

  // Accepte le planning Firebase seulement s'il contient bien les 7 jours des deux semaines
  function setMenagePlanning(val) {
    const validDays = new Set(["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"]);
    const week = w => {
      const list = Object.values(val?.[w]?.schedules || {})
        .filter(s => s && s.day)
        .map(s => ({ ...s, day: String(s.day).trim().toLowerCase() }))
        .filter(s => validDays.has(s.day));
      return new Set(list.map(s => s.day)).size === 7 ? { title: w, schedules: list } : null;
    };
    const S1 = week("S1"), S2 = week("S2");
    menagePlanning = (S1 && S2) ? { S1, S2 } : MENAGE_PLANNING_DEFAULT;
    return !!(S1 && S2);
  }

  function getMenageWeekKey(dateISO) {
    if (!dateISO) dateISO = TimeService.currentDateStr();
    const [yy, mm, dd] = String(dateISO).split("-").map(Number);
    if (!yy || !mm || !dd) return "S2";
    const cur = new Date(Date.UTC(yy, mm - 1, dd));
    const dayOfWeek = cur.getUTCDay();
    const diffToMonday = (dayOfWeek === 0 ? -6 : 1 - dayOfWeek);
    const curMonday = new Date(cur);
    curMonday.setUTCDate(cur.getUTCDate() + diffToMonday);

    // Calibration : Semaine du Lundi 5 Octobre 2026 = Semaine 02 (S2)
    const anchorMonday = new Date(Date.UTC(2026, 9, 5));
    const diffWeeks = Math.round((curMonday - anchorMonday) / (7 * 86400000));
    const mod = ((diffWeeks % 2) + 2) % 2;
    return (mod === 0) ? "S2" : "S1";
  }

  function isNajia(empKey) {
    return false;
  }

  const isHakima = empKey => matchPerson(empKey, { last: ["SBAI"], first: ["HAKIMA"], role: "menage" });
  const isFouzia = empKey => matchPerson(empKey, { last: ["EZHAR", "ZHAR", "FOUZIA6ZHAR"], first: ["FOUZIA"], role: "menage" });

  const isSouad = empKey => matchPerson(empKey, { last: ["GORRAMY", "GOURRAMY", "ELGORRAMY", "ELGOURRAMY"], first: ["SOUAD"], role: "menage" });
  const isEdrissia = empKey => matchPerson(empKey, { last: ["ABOUARSA", "ABOUARSSA"], first: ["EDRISSIA", "EDDRISSIA", "IDRISSIA", "DRISSIA"], role: "menage" });

  // Prénom tel qu'il figure dans le planning, ou null
  function getMenageMember(empKey) {
    if (!empKey) return null;
    if (isHakima(empKey)) return "HAKIMA";
    if (isFouzia(empKey)) return "FOUZIA";
    if (isSouad(empKey)) return "SOUAD";
    if (isEdrissia(empKey)) return "EDRISSIA";
    return null;
  }

  // Hakima, Fouzia, Souad et Edrissia ne pointent pas : leur présence suit le planning
  const isAutoPunch = empKey => getMenageMember(empKey) !== null;

  // Heure d'arrivée automatique, ou "" (repos, service pas encore commencé, date hors planning)
  function getAutoArrival(empKey, dateISO) {
    if (!isAutoPunch(empKey) || String(dateISO) < "2026-10-05") return "";
    const today = TimeService.currentDateStr();
    if (dateISO > today) return "";
    const hP = getMenagePlanningInfo(empKey, dateISO)?.hP || "";
    if (dateISO === today && hP > TimeService.currentTimeHHMM()) return "";
    return hP;
  }

  function isMenageRole(empKey) {
    if (!empKey) return false;
    const e = equipeMap.get(empKey);
    if (e && (e.t === "menage" || e.t === "ménage")) return true;
    return isAutoPunch(empKey);
  }

  function getMenagePlanningInfo(empKey, dateISO, currentHA = "") {
    if (!dateISO || !empKey) return null;
    const [yy, mm, dd] = String(dateISO).split("-").map(Number);
    if (!yy || !mm || !dd) return null;
    const dt = new Date(Date.UTC(yy, mm - 1, dd));
    const dayOfWeek = dt.getUTCDay();

    const DAYS_MAP = { 1: "lundi", 2: "mardi", 3: "mercredi", 4: "jeudi", 5: "vendredi", 6: "samedi", 0: "dimanche" };
    const dayName = DAYS_MAP[dayOfWeek];
    if (!dayName) return null;

    const isWeekend = (dayOfWeek === 5 || dayOfWeek === 6 || dayOfWeek === 0);
    const matinTime = "06:30";
    const soirTime = isWeekend ? "14:00" : "12:00";

    const weekKey = getMenageWeekKey(dateISO);
    const weekData = menagePlanning[weekKey];
    const daySchedule = weekData?.schedules?.find(s => s.day === dayName);

    const member = getMenageMember(empKey);

    function matchShift(shiftText) {
      if (!member || !shiftText) return false;
      const tokens = SecurityService.nameTokens(shiftText);
      if (member === "EDRISSIA") return tokens.some(t => ["EDRISSIA", "EDDRISSIA", "IDRISSIA", "DRISSIA"].includes(t));
      return tokens.includes(member);
    }

    let inMatin = false;
    let inSoir = false;

    if (daySchedule) {
      inMatin = matchShift(daySchedule.matin?.staff);
      inSoir = matchShift(daySchedule.soir?.staff);
    }

    // Personne absente du planning fixe : le service est déduit de l'heure de POINTAGE,
    // jamais de l'heure à laquelle on consulte l'écran.
    const isPlanned = member !== null;
    if (!isPlanned) {
      const minCheck = TimeService.timeToMin(currentHA);
      if (minCheck !== null) {
        if (minCheck < 690) inMatin = true;
        else inSoir = true;
      }
    }

    let shiftLabel = "Repos (OFF)";
    let hP = null;
    const off = isPlanned && !inMatin && !inSoir;
    if (!isPlanned) shiftLabel = "Non planifié";

    if (inMatin && inSoir) {
      shiftLabel = `Double (${matinTime} + ${soirTime})`;
      hP = matinTime;
    } else if (inMatin) {
      shiftLabel = `Matin (${matinTime})`;
      hP = matinTime;
    } else if (inSoir) {
      shiftLabel = `Soir (${soirTime})`;
      hP = soirTime;
    }

    return {
      week: weekKey,
      day: dayName,
      inMatin,
      inSoir,
      off,
      hA: hP,
      hP,
      shift: shiftLabel
    };
  }

  // Repos prévu au planning (hors saisie RH dans presences)
  function isPlannedOff(empKey, dateISO) {
    const [y, m, d] = String(dateISO || "").split("-").map(Number);
    if (!y || !m || !d) return false;
    if (isSecuriteRole(empKey)) return new Date(Date.UTC(y, m - 1, d)).getUTCDay() === 1;
    if (isSoumia(empKey)) return !!getSoumiaPlanning(dateISO)?.off;
    if (getCuisinePlanning(empKey, dateISO)?.off) return true;
    return isMenageRole(empKey) && !!getMenagePlanningInfo(empKey, dateISO)?.off;
  }

  // hA (heure de pointage) ne sert qu'au ménage non planifié, pour déduire matin ou soir
  function getEffectiveHP(empKey, dateISO, presHP = "", hA = "") {
    if (presHP) return presHP;
    if (isSoumia(empKey)) {
      const plan = getSoumiaPlanning(dateISO);
      if (plan && !plan.off && plan.hP) return plan.hP;
      return "";
    }
    if (isSalil(empKey) || isBenkhada(empKey)) {
      const plan = getCaisseAlternance(empKey, dateISO);
      if (plan && plan.hP) return plan.hP;
      return "";
    }
    if (isSecuriteRole(empKey)) return "09:00";
    const plan = getCuisinePlanning(empKey, dateISO);
    if (plan && !plan.off && plan.hP) return plan.hP;
    if (dateISO === todaySheetDate && todaySheetShifts.has(empKey)) return todaySheetShifts.get(empKey);
    if (isMenageRole(empKey)) {
      const menagePlan = getMenagePlanningInfo(empKey, dateISO, hA);
      if (menagePlan && !menagePlan.off && menagePlan.hP) return menagePlan.hP;
      return "";
    }
    return "";
  }

  function attachListener(onUpdate) {
    if (listenerAttached) return;
    listenerAttached = true;
    syncTodayGoogleSheets();
    if (typeof db !== "undefined" && db && typeof db.ref === "function") {
      db.ref("settings/plannings/menage").on("value", snap => {
        setMenagePlanning(snap.val());
        if (onUpdate && equipeList.length) onUpdate(equipeList);
      }, err => console.warn("Planning ménage Firebase illisible, copie locale utilisée:", err?.message));
      db.ref("settings/equipe").on("value", snap => {
        equipeList = normalizeSnapshot(snap.val());
        equipeMap = new Map();
        equipeList.forEach(e => equipeMap.set(SecurityService.keyStaff(e.n), e));
        syncTodayGoogleSheets();
        if (onUpdate) onUpdate(equipeList);
      });
    }
  }

  return {
    getEquipeList: () => equipeList,
    isSecuriteRole,
    isCuisineRole,
    isMenageRole,
    isNajia,
    getMenagePlanningInfo,
    getMenageWeekKey,
    getCuisinePlanning,
    getEffectiveHP,
    isPlannedOff,
    isAutoPunch,
    getAutoArrival,
    setMenagePlanning,
    normalizeSnapshot,
    ensureTodayShifts,
    syncTodayGoogleSheets,
    attachListener,
    // Réservé aux tests automatisés
    _setEquipe: list => {
      equipeList = list;
      equipeMap = new Map(list.map(e => [SecurityService.keyStaff(e.n), e]));
    }
  };
})();

// Export CommonJS pour les tests unitaires automatisés
if (typeof module !== "undefined" && module.exports) {
  module.exports = { TeamService };
}