const { test, describe, beforeEach } = require("node:test");
const assert = require("node:assert/strict");

const { StorageService, StaffPhotoService, SecurityService, withTimeout } = require("../js/services.js");
const { TeamService } = require("../js/plannings.js");

const TEAM = [
  { n: "BOUCHNAK NAOUAL", t: "cuisine" }, { n: "MOUJAHID IMANE", t: "cuisine" }, { n: "ZAIR FATIMA", t: "cuisine" },
  { n: "SBAI HAKIMA", t: "menage" }, { n: "NOUVELLE TEST", t: "menage" },
  { n: "EL GOURRAMY SOUAD", t: "menage" }, { n: "ABOUARSA EDDRISSIA", t: "menage" }, { n: "GARDE ALI", t: "securite" },
  { n: "EN-NHAILI SOUMIA", t: "caisse" }, { n: "SLIMANE AHMED", t: "service" }, { n: "ALAMI FATIMA", t: "service" }
];

describe("Non-régression : resets, plannings et identification", () => {
  beforeEach(() => TeamService._setEquipe(TEAM));

  test("Un reset n'est exécuté qu'une fois et survit à resetAll", () => {
    assert.equal(StorageService.isNewResetSignal("t", 100), false, "ancien reset : simple point de départ");
    assert.equal(StorageService.isNewResetSignal("t", 200), true, "nouveau reset : exécuté");
    StorageService.setSelectedStaff("X");
    StorageService.resetAll();
    assert.equal(StorageService.getSelectedStaff(), null);
    assert.equal(StorageService.isNewResetSignal("t", 200), false, "ne doit pas se rejouer");
  });

  test("Un appareil sans aucun reset connu reçoit bien le premier", () => {
    assert.equal(StorageService.isNewResetSignal("vide", null), false);
    assert.equal(StorageService.isNewResetSignal("vide", 50), true);
  });

  test("withTimeout abandonne une promesse sans réponse", async () => {
    await assert.rejects(withTimeout(new Promise(() => {}), 20), { code: "TIMEOUT" });
  });

  test("Le planning cuisine ne s'applique qu'aux bonnes personnes", () => {
    const mardi = "2026-12-22";
    assert.equal(TeamService.getEffectiveHP("BOUCHNAK_NAOUAL", mardi), "15:00");
    assert.equal(TeamService.getEffectiveHP("MOUJAHID_IMANE", mardi), "07:00");
    assert.equal(TeamService.getEffectiveHP("SLIMANE_AHMED", mardi), "");
    assert.equal(TeamService.getEffectiveHP("ALAMI_FATIMA", mardi), "");
  });

  test("Ménage hors planning : l'horaire dépend du pointage, pas de l'heure de consultation", () => {
    assert.equal(TeamService.getEffectiveHP("NOUVELLE_TEST", "2026-12-21"), "");
    assert.equal(TeamService.getEffectiveHP("NOUVELLE_TEST", "2026-12-21", "", "06:40"), "06:30");
    assert.equal(TeamService.getEffectiveHP("NOUVELLE_TEST", "2026-12-21", "", "12:10"), "12:00");
  });

  test("Souad et Edrissia : même horaire, sur deux semaines", () => {
    const S1 = ["12:00", "", "12:00", "06:30", "14:00", "06:30", "14:00"]; // lundi 21/12/2026
    const S2 = ["", "12:00", "06:30", "12:00", "06:30", "14:00", "06:30"]; // lundi 28/12/2026
    [...S1, ...S2].forEach((hP, i) => {
      const day = new Date(Date.UTC(2026, 11, 21 + i)).toISOString().slice(0, 10);
      for (const k of ["EL_GOURRAMY_SOUAD", "ABOUARSA_EDDRISSIA"]) {
        assert.equal(TeamService.getEffectiveHP(k, day), hP, `${k} ${day}`);
        assert.equal(TeamService.isPlannedOff(k, day), hP === "", `${k} repos ${day}`);
      }
    });
    // Hakima et Fouzia inchangées
    assert.equal(TeamService.getEffectiveHP("SBAI_HAKIMA", "2026-12-21"), "12:00");
    assert.equal(TeamService.getEffectiveHP("SBAI_HAKIMA", "2026-12-22"), "06:30");
  });

  test("Repos prévus", () => {
    assert.equal(TeamService.isPlannedOff("GARDE_ALI", "2026-12-21"), true);
    assert.equal(TeamService.isPlannedOff("EN-NHAILI_SOUMIA", "2026-12-22"), true);
    assert.equal(TeamService.isPlannedOff("NOUVELLE_TEST", "2026-12-21"), false);
  });

  test("Équipe : CIN conservé, exclusion sur nom et prénom", () => {
    const out = TeamService.normalizeSnapshot([
      { nom: "Tazi", prenom: "Souad", poste: "service", cin: "AB1" },
      { nom: "El Gourramy", prenom: "Souad", poste: "menage" },
      { nom: "El Gorramy", prenom: "Anissa", poste: "menage" },
      { nom: "El Azhary", prenom: "Najia", poste: "menage" }
    ]);
    assert.deepEqual(out, [
      { n: "TAZI SOUAD", t: "service", cin: "AB1" },
      { n: "EL GOURRAMY SOUAD", t: "menage" }
    ]);
    assert.equal(StaffPhotoService.getPhotoUrl("EL GOURRAMY SOUAD"), "images/ELGORRAMY_SOUAD.jpg");
    assert.equal(StaffPhotoService.getPhotoUrl("TAZI SOUAD"), null);
  });

  test("Photos : pas de visage attribué sur un prénom courant", () => {
    ["BENANI MOHAMED", "TAZI YOUSSEF", "ALAMI FATIMA ZAHRA", "ALAOUI SARA"].forEach(n =>
      assert.equal(StaffPhotoService.getPhotoUrl(n), null, n));
    assert.equal(StaffPhotoService.getPhotoUrl("KHAOULA BELQASIM"), "images/BELQASIM_KHAOULA.jpg");
    assert.equal(StaffPhotoService.getPhotoUrl("EN-NHAILI SOUMIA"), "images/EN-NHAILI_SOUMIA.jpg");
  });
});
