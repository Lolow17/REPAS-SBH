/* ===== Logique commune (identique dans la page et dans le script) ===== */
function cleanList_(a) {
  var out = [];
  (a || []).forEach(function (x) { x = String(x == null ? '' : x).trim(); if (x && out.indexOf(x) < 0) out.push(x); });
  return out;
}
function concernes_(db, list) { return cleanList_(list).filter(function (j) { return db.joueurs.indexOf(j) >= 0; }); }
function acces_(db, code) { return !!(db.config && db.config.codeSecret) && String(code || '').trim() === String(db.config.codeSecret); }
function jourSBH_(now) { return new Date(now - 4 * 3600000).toISOString().slice(0, 10); }
function uid_(p) { return p + Date.now().toString(36) + Math.floor(Math.random() * 46656).toString(36); }
/* Cotes fixes : verrouillées au moment de la mise (style bookmaker) */
var COTE_BASE = 100, COTE_MARGE = 0.95, COTE_MIN = 1.05, COTE_MAX = 25, SECRET_MULT = 5;
function multPari_(p, c) { return p.secret ? Math.round(c * SECRET_MULT * 100) / 100 : c; }
function coteDe(nOptions, total, surOption) {
  var c = COTE_MARGE * (total + COTE_BASE * nOptions) / (surOption + COTE_BASE);
  return Math.round(Math.max(COTE_MIN, Math.min(COTE_MAX, c)) * 100) / 100;
}
function cotesPari(p, mises) {
  var tot = 0, par = {}, out = {};
  p.options.forEach(function (o) { par[o] = 0; });
  mises.forEach(function (m) { if (m.pari === p.id) { tot += m.montant; par[m.option] = (par[m.option] || 0) + m.montant; } });
  p.options.forEach(function (o) { out[o] = multPari_(p, coteDe(p.options.length, tot, par[o] || 0)); });
  return out;
}
function fixCotes_(db) {
  db.paris.forEach(function (p) {
    if (p.statut === 'regle') return;
    var ms = db.mises.filter(function (m) { return m.pari === p.id; }).sort(function (x, y) { return x.ts - y.ts; });
    if (!ms.some(function (m) { return !m.cote; })) return;
    var tot = 0, par = {};
    ms.forEach(function (m) {
      if (!m.cote) m.cote = multPari_(p, coteDe(p.options.length, tot, par[m.option] || 0));
      tot += m.montant; par[m.option] = (par[m.option] || 0) + m.montant;
    });
  });
}
function gainsPari(p, mises) {
  var g = {}, total = 0, win = 0;
  var ms = mises.filter(function (m) { return m.pari === p.id; });
  if (ms.length && ms.every(function (m) { return m.cote; })) {
    ms.forEach(function (m) { g[m.joueur] = (g[m.joueur] || 0) + (m.option === p.gagnant ? Math.floor(m.montant * m.cote) : 0); });
    return g;
  }
  /* anciens paris (avant les cotes fixes) : pari mutuel */
  ms.forEach(function (m) { total += m.montant; if (m.option === p.gagnant) win += m.montant; });
  ms.forEach(function (m) {
    var v = win > 0 ? (m.option === p.gagnant ? Math.floor(m.montant * total / win) : 0) : m.montant;
    g[m.joueur] = (g[m.joueur] || 0) + v;
  });
  return g;
}
var PC_GAIN = 100; /* skegs pour celui qui inflige un Pour combien */
/* --- Réglages des récompenses (modifiables par l'admin) --- */
var JEUX_K = ['pc', 'p4', 'bn', 'pfc', 'pendu', 'morpion'];
function cfgJeux_(db) {
  var c = (db.config && db.config.jeux) || {}, o = {};
  var def = { pc: PC_GAIN, p4: P4_GAIN, bn: BN_GAIN, pfc: PFC_GAIN, pendu: PENDU_GAIN, morpion: MORPION_GAIN };
  JEUX_K.forEach(function (k) { var x = c[k] || {}; o[k] = { gain: x.gain != null ? x.gain : def[k], perteOn: !!x.perteOn, perte: x.perte || 0 }; });
  o.ration = c.ration != null ? c.ration : BONUS_JOUR;
  o.roue = c.roue && c.roue.length ? c.roue : ROUE;
  return o;
}
function fin_(db, k, g) {
  if (g.mise) { g.gain = g.mise; g.perte = g.mise; return; }
  var c = cfgJeux_(db)[k]; g.gain = c.gain; g.perte = c.perteOn ? c.perte : 0;
}
/* Mise optionnelle : le gagnant prend la mise, le perdant la perd */
function miseLue_(db, a) {
  var m = Math.floor(Number(a.mise) || 0);
  if (m < 0 || m > 100000) throw new Error('Mise invalide.');
  if (m && !(calcSoldes(db)[a.joueur] >= m)) throw new Error('Pas assez de skegs pour cette mise.');
  return m;
}
function misePeut_(db, joueur, m) { if (m && !(calcSoldes(db)[joueur] >= m)) throw new Error('Pas assez de skegs pour suivre cette mise.'); }
function perdantDe_(g) { return g.gagnant === g.j1 ? g.j2 : g.j1; }
function detailSoldes(db) {
  var d = {};
  db.joueurs.forEach(function (j) { d[j] = { depart: db.config.depart, ration: 0, paris: 0, enJeu: 0, pc: 0, p4: 0, bn: 0, pfc: 0, pendu: 0, morpion: 0, roue: 0, cadeau: 0, ajust: 0, banque: 0, vir: 0, boutique: 0, spec: 0, tournoi: 0, kh: 0 }; });
  var regle = {}; db.paris.forEach(function (p) { if (p.statut === 'regle') regle[p.id] = 1; });
  db.mises.forEach(function (m) { var x = d[m.joueur]; if (!x) return; if (regle[m.pari]) x.paris -= m.montant; else x.enJeu += m.montant; });
  (db.bonus || []).forEach(function (b) { if (d[b.joueur]) d[b.joueur].ration += b.montant; });
  [['p4', db.p4], ['bn', db.bn], ['pfc', db.pfc], ['pendu', db.pendu], ['morpion', db.morpion]].forEach(function (t) {
    (t[1] || []).forEach(function (g) {
      if (!g.gagnant) return;
      if (g.gain && d[g.gagnant]) d[g.gagnant][t[0]] += g.gain;
      var l = perdantDe_(g); if (g.perte && d[l]) d[l][t[0]] -= g.perte;
    });
  });
  (db.roue || []).forEach(function (x) { if (d[x.joueur]) d[x.joueur].roue += x.montant; });
  (db.cadeaux || []).forEach(function (x) { if (d[x.joueur]) d[x.joueur].cadeau += x.montant; });
  (db.ajust || []).forEach(function (x) { if (d[x.joueur]) d[x.joueur].ajust += x.montant; });
  (db.defis || []).forEach(function (x) {
    if (x.statut !== 'fini' || !x.perdant) return;
    var w = x.perdant === x.de ? x.a : x.de;
    if (d[w]) d[w].pc += (x.gain || 10);
    if (x.perte && d[x.perdant]) d[x.perdant].pc -= x.perte;
  });
  db.paris.forEach(function (p) {
    if (p.statut !== 'regle') return;
    var g = gainsPari(p, db.mises);
    for (var j in g) if (d[j]) d[j].paris += g[j];
  });
  khGains_(db, function (j, v) { if (d[j]) d[j].kh += v; });
  extrasDetail_(db, d);
  return d;
}
function calcSoldes(db) {
  var d = detailSoldes(db), s = {};
  for (var j in d) { var x = d[j], t = 0; for (var k in x) t += k === 'enJeu' ? -x[k] : x[k]; s[j] = t; }
  return s;
}
/* --- Pour combien ? --- */
var BONUS_JOUR = 50;
var DUEL_REVEAL = 5000, DUEL_TTL_ATTENTE = 10 * 60000, DUEL_TTL_JEU = 20 * 60000;
function duelActif_(d) { return d.statut === 'attente' || d.statut === 'jeu'; }
function advanceDuel(d, now) {
  if (d.statut === 'attente') { if (now - d.maj > DUEL_TTL_ATTENTE) { d.statut = 'expire'; d.maj = d.maj + DUEL_TTL_ATTENTE; } return; }
  if (d.statut !== 'jeu') return;
  var m = d.manches[d.manches.length - 1];
  if (!m.revealAt) { if (now - d.maj > DUEL_TTL_JEU) { d.statut = 'expire'; d.maj = d.maj + DUEL_TTL_JEU; } return; }
  if (now < m.revealAt) return;
  if (m.de === m.a) { d.statut = 'fini'; d.perdant = d.manches.length === 1 ? d.a : d.de; d.maj = m.revealAt; }
  else if (d.manches.length === 1 && d.reverse) { d.manches.push({ max: Math.max(1, Math.floor(m.max / 2)), de: 0, a: 0, revealAt: 0 }); d.maj = m.revealAt; }
  else { d.statut = 'fini'; d.perdant = ''; d.maj = m.revealAt; }
}
function maskDuel_(d) {
  var c = JSON.parse(JSON.stringify(d));
  c.manches = c.manches.map(function (m) {
    if (m.de && m.a) return m;
    return { max: m.max, de: m.de ? -1 : 0, a: m.a ? -1 : 0, revealAt: 0 };
  });
  return c;
}
function statsPC(db) {
  var s = {};
  db.joueurs.forEach(function (j) { s[j] = { inflige: 0, subi: 0, reverse: 0, refuse: 0, joues: 0, lances: 0 }; });
  (db.defis || []).forEach(function (d) {
    if (s[d.de]) s[d.de].lances++;
    if (d.statut === 'refuse' && s[d.a]) s[d.a].refuse++;
    if (d.statut !== 'fini') return;
    [d.de, d.a].forEach(function (j) {
      if (!s[j]) return;
      s[j].joues++;
      if (!d.perdant) return;
      if (d.perdant === j) { s[j].subi++; if (j === d.de) s[j].reverse++; }
      else s[j].inflige++;
    });
  });
  return s;
}
/* --- 4 en ligne --- */
var P4_GAIN = 10, P4_TTL_ATTENTE = 10 * 60000, P4_TTL_COUP = 30 * 60000;
function p4Actif_(g) { return g.statut === 'attente' || g.statut === 'jeu'; }
function advanceP4(g, now) {
  if (g.statut === 'attente' && now - g.maj > P4_TTL_ATTENTE) { g.statut = 'expire'; g.maj += P4_TTL_ATTENTE; }
  else if (g.statut === 'jeu' && now - g.maj > P4_TTL_COUP) { g.statut = 'expire'; g.maj += P4_TTL_COUP; }
}
function p4Ligne_(grille, idx) {
  var v = grille[idx], r0 = Math.floor(idx / 7), c0 = idx % 7, dirs = [[0, 1], [1, 0], [1, 1], [1, -1]];
  for (var k = 0; k < 4; k++) {
    var dr = dirs[k][0], dc = dirs[k][1], cells = [idx];
    for (var s = -1; s <= 1; s += 2) {
      var r = r0 + dr * s, c = c0 + dc * s;
      while (r >= 0 && r < 6 && c >= 0 && c < 7 && grille[r * 7 + c] === v) { cells.push(r * 7 + c); r += dr * s; c += dc * s; }
    }
    if (cells.length >= 4) return cells;
  }
  return null;
}
function statsP4(db) {
  var s = {};
  db.joueurs.forEach(function (j) { s[j] = { v: 0, d: 0, n: 0, gain: 0 }; });
  (db.p4 || []).forEach(function (g) {
    if (g.statut !== 'fini') return;
    [g.j1, g.j2].forEach(function (j) {
      if (!s[j]) return;
      if (!g.gagnant) s[j].n++;
      else if (g.gagnant === j) { s[j].v++; s[j].gain += g.gain || 0; }
      else s[j].d++;
    });
  });
  return s;
}
/* --- Bataille navale (grille 8x8, flotte 4-3-3-2) --- */
var BN_N = 8, BN_FLOTTE = [4, 3, 3, 2], BN_GAIN = 30, BN_TTL_ATTENTE = 10 * 60000, BN_TTL_COUP = 30 * 60000;
function bnActif_(g) { return g.statut === 'attente' || g.statut === 'place' || g.statut === 'jeu'; }
function advanceBN(g, now) {
  if (g.statut === 'attente' && now - g.maj > BN_TTL_ATTENTE) { g.statut = 'expire'; g.maj += BN_TTL_ATTENTE; }
  else if ((g.statut === 'place' || g.statut === 'jeu') && now - g.maj > BN_TTL_COUP) { g.statut = 'expire'; g.maj += BN_TTL_COUP; }
}
function bnFlotte_() {
  for (var essai = 0; essai < 200; essai++) {
    var pris = {}, flotte = [], ok = true;
    for (var k = 0; k < BN_FLOTTE.length && ok; k++) {
      var L = BN_FLOTTE[k], place = false;
      for (var t = 0; t < 100 && !place; t++) {
        var h = Math.random() < 0.5, r = Math.floor(Math.random() * (h ? BN_N : BN_N - L + 1)), c = Math.floor(Math.random() * (h ? BN_N - L + 1 : BN_N));
        var cells = [];
        for (var i = 0; i < L; i++) cells.push((r + (h ? 0 : i)) * BN_N + (c + (h ? i : 0)));
        var libre = cells.every(function (x) {
          var xr = Math.floor(x / BN_N), xc = x % BN_N;
          for (var dr = -1; dr <= 1; dr++) for (var dc = -1; dc <= 1; dc++) {
            var rr = xr + dr, cc = xc + dc;
            if (rr >= 0 && rr < BN_N && cc >= 0 && cc < BN_N && pris[rr * BN_N + cc]) return false;
          }
          return true;
        });
        if (libre) { cells.forEach(function (x) { pris[x] = 1; }); flotte.push(cells); place = true; }
      }
      if (!place) ok = false;
    }
    if (ok) return flotte;
  }
  return null;
}
function bnValide_(f) {
  if (!Array.isArray(f) || f.length !== BN_FLOTTE.length) return null;
  var tailles = f.map(function (s) { return Array.isArray(s) ? s.length : 0; }).sort(), att = BN_FLOTTE.slice().sort();
  if (tailles.join() !== att.join()) return null;
  var vu = {}, out = [];
  for (var k = 0; k < f.length; k++) {
    var s = f[k].map(function (x) { return Math.floor(Number(x)); }).sort(function (a, b) { return a - b; });
    for (var i = 0; i < s.length; i++) { if (!(s[i] >= 0 && s[i] < BN_N * BN_N) || vu[s[i]]) return null; vu[s[i]] = 1; }
    var h = s.length === 1 || s[1] - s[0] === 1;
    for (var j = 1; j < s.length; j++) {
      if (h && (s[j] - s[j - 1] !== 1 || Math.floor(s[j] / BN_N) !== Math.floor(s[0] / BN_N))) return null;
      if (!h && s[j] - s[j - 1] !== BN_N) return null;
    }
    out.push(s);
  }
  return out;
}
function bnCoules_(flotte, tirs) {
  var t = {}; (tirs || []).forEach(function (x) { t[x] = 1; });
  return flotte.filter(function (s) { return s.every(function (x) { return t[x]; }); });
}
function bnVue_(g, moi) {
  var c = { id: g.id, j1: g.j1, j2: g.j2, statut: g.statut, tour: g.tour, gagnant: g.gagnant, gain: g.gain, abandon: g.abandon, ts: g.ts, maj: g.maj, pret: g.pret, dernier: g.dernier, nbTirs: (g.tirs[1] || []).length + (g.tirs[2] || []).length };
  var r = moi === g.j1 ? 1 : (moi === g.j2 ? 2 : 0);
  if (!r || !g.flotte[1]) return c;
  var e = 3 - r, fini = g.statut === 'fini';
  function marques(flotte, tirs) {
    var cases = {}; flotte.forEach(function (s) { s.forEach(function (x) { cases[x] = 1; }); });
    var m = {}; (tirs || []).forEach(function (x) { m[x] = cases[x] ? 'x' : 'o'; }); return m;
  }
  c.vue = {
    moi: r,
    maFlotte: g.flotte[r],
    mesTirs: marques(g.flotte[e], g.tirs[r]),
    sesTirs: marques(g.flotte[r], g.tirs[e]),
    coulesChezLui: fini ? g.flotte[e] : bnCoules_(g.flotte[e], g.tirs[r]),
    nbCoulesChezMoi: bnCoules_(g.flotte[r], g.tirs[e]).length,
    flotteLui: fini ? g.flotte[e] : null
  };
  return c;
}
function statsBN(db) {
  var s = {};
  db.joueurs.forEach(function (j) { s[j] = { v: 0, d: 0, gain: 0 }; });
  (db.bn || []).forEach(function (g) {
    if (g.statut !== 'fini' || !g.gagnant) return;
    [g.j1, g.j2].forEach(function (j) {
      if (!s[j]) return;
      if (g.gagnant === j) { s[j].v++; s[j].gain += g.gain || 0; } else s[j].d++;
    });
  });
  return s;
}
/* --- Pierre-feuille-ciseaux (2 manches gagnantes) --- */
var PFC_GAIN = 10, PFC_TTL_ATTENTE = 10 * 60000, PFC_TTL_COUP = 30 * 60000;
var PFC_BAT = { pierre: 'ciseaux', feuille: 'pierre', ciseaux: 'feuille' };
function jxActif_(g) { return g.statut === 'attente' || g.statut === 'jeu'; }
function advanceJx_(g, now, ttlA, ttlJ) {
  if (g.statut === 'attente' && now - g.maj > ttlA) { g.statut = 'expire'; g.maj += ttlA; }
  else if (g.statut === 'jeu' && now - g.maj > ttlJ) { g.statut = 'expire'; g.maj += ttlJ; }
}
function pfcVue_(g, moi) {
  var c = JSON.parse(JSON.stringify(g)), r = moi === g.j1 ? 1 : (moi === g.j2 ? 2 : 0);
  c.manches = c.manches.map(function (m) {
    if (m[1] && m[2]) return m;
    return { 1: m[1] ? (r === 1 ? m[1] : '?') : '', 2: m[2] ? (r === 2 ? m[2] : '?') : '' };
  });
  return c;
}
/* --- Pendu --- */
var PENDU_GAIN = 20, PENDU_ERR = 7, PENDU_TTL_ATTENTE = 30 * 60000, PENDU_TTL_COUP = 60 * 60000;
function penduNorm_(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z \-']/g, '').replace(/\s+/g, ' ').trim();
}
function penduMotif_(g) {
  return g.mot.split('').map(function (ch) { return /[A-Z]/.test(ch) && g.lettres.indexOf(ch) < 0 ? '_' : ch; }).join('');
}
function penduVue_(g, moi) {
  var c = JSON.parse(JSON.stringify(g));
  c.motif = penduMotif_(g);
  if (!(moi === g.j1 || g.statut === 'fini' || g.statut === 'expire')) delete c.mot;
  return c;
}
/* --- Roue de la fortune (1 tour par jour) --- */
var ROUE = [10, 50, 0, 20, -20, 100, 5, 30];
function statsJx_(db, list) {
  var s = {};
  db.joueurs.forEach(function (j) { s[j] = { v: 0, d: 0, gain: 0 }; });
  (list || []).forEach(function (g) {
    if (g.statut !== 'fini' || !g.gagnant) return;
    [g.j1, g.j2].forEach(function (j) {
      if (!s[j]) return;
      if (g.gagnant === j) { s[j].v++; s[j].gain += g.gain || 0; } else s[j].d++;
    });
  });
  return s;
}
/* --- Morpion (une grille gagnante, nul = on rejoue) --- */
var MORPION_GAIN = 10;
var MO_LIGNES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
function moLigne_(g, v) { for (var i = 0; i < 8; i++) { var l = MO_LIGNES[i]; if (g[l[0]] === v && g[l[1]] === v && g[l[2]] === v) return l; } return null; }
function jxListe_(db, act) { return act.indexOf('pfc_') === 0 ? db.pfc : act.indexOf('pendu_') === 0 ? db.pendu : db.morpion; }
function jxCle_(act) { return act.split('_')[0]; }
function jxInit_(db, now) {
  db.pfc = db.pfc || []; db.pendu = db.pendu || []; db.roue = db.roue || []; db.morpion = db.morpion || [];
  db.morpion.forEach(function (g) { advanceJx_(g, now, PFC_TTL_ATTENTE, PFC_TTL_COUP); });
  db.pfc.forEach(function (g) { advanceJx_(g, now, PFC_TTL_ATTENTE, PFC_TTL_COUP); });
  db.pendu.forEach(function (g) { advanceJx_(g, now, PENDU_TTL_ATTENTE, PENDU_TTL_COUP); });
  tournoiMaj_(db);
  khInit_(db, now);
}
/* ===================== Extras : banque, boutique, spectateurs, tournoi, actu, titres, semaine, bilan ===================== */
var BOUTIQUE = [
  { k: 'surnom', l: 'Surnom imposé 24 h', d: 'Son surnom s\'affiche partout pendant 24 h', prix: 150, texte: true },
  { k: 'musique', l: 'Tu choisis la musique dans le véhicule', d: 'Au prochain trajet, c\'est toi le DJ', prix: 100 },
  { k: 'cafe', l: 'Il paie le café', d: 'Le prochain café est pour lui', prix: 80 },
  { k: 'vaisselle', l: 'Corvée de vaisselle', d: 'Il s\'occupe de la vaisselle', prix: 200 },
  { k: 'libre', l: 'Gage libre', d: 'Tu écris le gage toi-même', prix: 300, texte: true }
];
function boutique_(db) {
  var c = db.config && db.config.boutique;
  return (c && c.length ? c : BOUTIQUE).map(function (x) { return { k: x.k, l: x.l, d: x.d || '', prix: x.prix, texte: !!x.texte, off: !!x.off }; });
}
var PRET_TAUX = 0.2, PRET_PALIERS = [100, 250, 500], SPEC_COTE = 1.8, SPEC_MAX = 200;
var JEU_LBL = { p4: '4 en ligne', bn: 'Bataille navale', pfc: 'Pierre-feuille-ciseaux', pendu: 'Pendu', morpion: 'Morpion', pc: 'Pour combien' };
function detteDe_(db, j) {
  var t = 0;
  (db.prets || []).forEach(function (p) { if (p.joueur === j) t += p.du - (p.remb || []).reduce(function (s, r) { return s + r.m; }, 0); });
  return t;
}
function specRegle_(db, s) {
  var g = (db[s.jeu] || []).filter(function (x) { return x.id === s.partie; })[0];
  if (!g) return 0;
  if (g.statut === 'fini' && g.gagnant) return s.pour === g.gagnant ? Math.floor(s.montant * (s.cote || SPEC_COTE)) - s.montant : -s.montant;
  if (g.statut === 'fini' || g.statut === 'annule' || g.statut === 'expire' || g.statut === 'refuse') return 0;
  return -s.montant;
}
function specOuvert_(k, g) {
  if (k === 'p4') return g.statut === 'jeu' && g.coups < 6;
  if (k === 'morpion') return g.statut === 'jeu' && !g.nuls && g.grille.filter(function (v) { return v; }).length < 2;
  if (k === 'pfc') return g.statut === 'jeu' && g.manches.length === 1 && !(g.manches[0][1] && g.manches[0][2]);
  if (k === 'bn') return g.statut === 'place' || (g.statut === 'jeu' && (g.tirs[1].length + g.tirs[2].length) < 6);
  return false;
}
function extrasDetail_(db, d) {
  (db.prets || []).forEach(function (p) { if (d[p.joueur]) d[p.joueur].banque += p.montant - (p.remb || []).reduce(function (s, r) { return s + r.m; }, 0); });
  (db.virements || []).forEach(function (v) { if (d[v.de]) d[v.de].vir -= v.montant; if (d[v.a]) d[v.a].vir += v.montant; });
  (db.gages || []).forEach(function (g) { if (d[g.par]) d[g.par].boutique -= g.prix; });
  (db.specs || []).forEach(function (s) { if (d[s.joueur]) d[s.joueur].spec += specRegle_(db, s); });
  (db.tournois || []).forEach(function (t) { if (t.gagnant && t.prix && d[t.gagnant]) d[t.gagnant].tournoi += t.prix; });
}
/* --- Tournoi : avance tout seul quand les matchs sont joués --- */
function tournoiMaj_(db) {
  (db.tournois || []).forEach(function (t) {
    if (t.statut !== 'jeu') return;
    var tour = t.tours[t.tours.length - 1];
    tour.m.forEach(function (m) {
      if (m.w || !m.b) return;
      var g = (db[t.jeu] || []).filter(function (x) {
        return x.statut === 'fini' && x.gagnant && x.maj > tour.ts && ((x.j1 === m.a && x.j2 === m.b) || (x.j1 === m.b && x.j2 === m.a));
      }).sort(function (x, y) { return x.maj - y.maj; })[0];
      if (g) { m.w = g.gagnant; m.partie = g.id; }
    });
    if (!tour.m.every(function (m) { return m.w; })) return;
    var w = tour.m.map(function (m) { return m.w; });
    if (w.length === 1) { t.statut = 'fini'; t.gagnant = w[0]; t.fin = tour.m[0].partie ? (db[t.jeu].filter(function (x) { return x.id === tour.m[0].partie; })[0] || {}).maj || tour.ts : tour.ts; return; }
    var nt = { ts: Math.max.apply(null, tour.m.map(function (m) { var g = m.partie && db[t.jeu].filter(function (x) { return x.id === m.partie; })[0]; return g ? g.maj : tour.ts; })), m: [] };
    for (var i = 0; i < w.length; i += 2) nt.m.push({ a: w[i], b: w[i + 1] || '', w: w[i + 1] ? '' : w[i] });
    t.tours.push(nt);
    tournoiMaj_(db);
  });
}
/* --- Fil d'actu --- */
function actu_(db) {
  var E = [], add = function (id, ts, x, q) { if (ts) E.push({ id: id, ts: ts, x: x, q: q || [] }); };
  ['p4', 'bn', 'pfc', 'morpion'].forEach(function (k) {
    (db[k] || []).forEach(function (g) {
      if (g.statut === 'fini' && g.gagnant) { var l = perdantDe_(g); add(k + g.id, g.maj, g.gagnant + (g.abandon ? ' gagne par abandon contre ' : ' bat ') + l + ' · ' + JEU_LBL[k] + (g.gain ? ' (+' + g.gain + ')' : ''), [g.gagnant, l]); }
    });
  });
  (db.pendu || []).forEach(function (g) {
    if (g.statut !== 'fini' || !g.gagnant) return;
    if (g.abandon) add('pendu' + g.id, g.maj, g.gagnant + ' gagne par abandon contre ' + perdantDe_(g) + ' · Pendu', [g.j1, g.j2]);
    else add('pendu' + g.id, g.maj, g.gagnant === g.j1 ? g.j1 + ' a pendu ' + g.j2 + ' avec le mot ' + g.mot : g.j2 + ' a trouvé le mot de ' + g.j1 + ' : ' + g.mot, [g.j1, g.j2]);
  });
  (db.defis || []).forEach(function (d) {
    if (d.statut === 'fini' && d.perdant) add('pc' + d.id, d.maj, d.perdant + ' se prend le défi de ' + (d.perdant === d.de ? d.a + ' (reverse !)' : d.de) + ' : « ' + d.defi + ' »', [d.de, d.a]);
    else if (d.statut === 'refuse') add('pc' + d.id, d.maj, d.a + ' se dégonfle et refuse le Pour combien de ' + d.de, [d.de, d.a]);
  });
  (db.roue || []).forEach(function (r) { if (Math.abs(r.montant) >= 50 && !r.bonus) add('ro' + r.joueur + r.ts, r.ts, r.joueur + ' tourne la roue : ' + (r.montant > 0 ? '+' : '') + r.montant, [r.joueur]); });
  var cg = {}; (db.cadeaux || []).forEach(function (c) { (cg[c.groupe] = cg[c.groupe] || []).push(c); });
  Object.keys(cg).forEach(function (k) { var L = cg[k]; add('ca' + k, L[0].ts, 'L\'admin offre +' + L[0].montant + ' skegs à ' + (L.length === db.joueurs.length ? 'tout le monde' : L.map(function (c) { return c.joueur; }).join(', ')) + (L[0].message ? ' : « ' + L[0].message + ' »' : ''), L.map(function (c) { return c.joueur; })); });
  db.paris.forEach(function (p) { if (p.statut === 'regle' && p.regleTs && !p.secret) add('pa' + p.id, p.regleTs, 'Pari terminé : « ' + p.titre + ' » → ' + p.gagnant, []); });
  (db.gages || []).forEach(function (g) { add('ga' + g.id, g.ts, g.par + ' impose à ' + g.cible + ' : ' + g.label + (g.texte ? ' « ' + g.texte + ' »' : ''), [g.par, g.cible]); if (g.fait) add('gf' + g.id, g.fait, g.cible + ' a fait son gage : ' + g.label, [g.cible]); });
  (db.virements || []).forEach(function (v) { add('vi' + v.id, v.ts, v.de + ' envoie ' + v.montant + ' skegs à ' + v.a + (v.message ? ' : « ' + v.message + ' »' : ''), [v.de, v.a]); });
  (db.prets || []).forEach(function (p) { add('pr' + p.id, p.ts, p.joueur + ' emprunte ' + p.montant + ' skegs à la banque', [p.joueur]); });
  (db.tournois || []).forEach(function (t) { add('to' + t.id, t.ts, 'Nouveau tournoi : ' + t.nom + ' (' + JEU_LBL[t.jeu] + ')' + (t.prix ? ', ' + t.prix + ' skegs au vainqueur' : ''), []); if (t.gagnant) add('tw' + t.id, t.fin || t.ts, t.gagnant + ' remporte le tournoi ' + t.nom + (t.prix ? ' (+' + t.prix + ')' : ''), [t.gagnant]); });
  ((db.kh && db.kh.parties) || []).forEach(function (p) { if (p.statut === 'fini' && p.podium && p.podium[0]) add('kh' + p.id, p.fin, p.podium[0].j + ' remporte le CacaHoot « ' + p.titre + ' »' + (p.podium[0].prix ? ' (+' + p.podium[0].prix + ')' : ''), p.podium.map(function (x) { return x.j; })); });
  return E.sort(function (a, b) { return b.ts - a.ts; }).slice(0, 80);
}
/* --- Semaine (du lundi 0 h heure de Saint-Barth) --- */
function debutSemaine_(now) { var d = new Date(now - 4 * 3600000); var j = (d.getUTCDay() + 6) % 7; return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - j) + 4 * 3600000; }
function gainsPeriode_(db, de, a) {
  var s = {}; db.joueurs.forEach(function (j) { s[j] = 0; });
  var dans = function (ts) { return ts >= de && ts < a; };
  ['p4', 'bn', 'pfc', 'pendu', 'morpion'].forEach(function (k) { (db[k] || []).forEach(function (g) { if (g.statut === 'fini' && g.gagnant && dans(g.maj)) { if (g.gagnant in s) s[g.gagnant] += g.gain || 0; var l = perdantDe_(g); if (l in s) s[l] -= g.perte || 0; } }); });
  (db.defis || []).forEach(function (x) { if (x.statut === 'fini' && x.perdant && dans(x.maj)) { var w = x.perdant === x.de ? x.a : x.de; if (w in s) s[w] += x.gain || 10; if (x.perdant in s) s[x.perdant] -= x.perte || 0; } });
  (db.roue || []).forEach(function (r) { if (dans(r.ts) && r.joueur in s) s[r.joueur] += r.montant; });
  db.paris.forEach(function (p) { if (p.statut !== 'regle' || !p.regleTs || !dans(p.regleTs)) return; var g = gainsPari(p, db.mises); db.mises.forEach(function (m) { if (m.pari === p.id && m.joueur in s) s[m.joueur] -= m.montant; }); for (var j in g) if (j in s) s[j] += g[j]; });
  (db.specs || []).forEach(function (x) { var g = (db[x.jeu] || []).filter(function (y) { return y.id === x.partie; })[0]; if (g && g.statut === 'fini' && dans(g.maj) && x.joueur in s) s[x.joueur] += specRegle_(db, x); });
  khGains_(db, function (j, v, p) { if (dans(p.fin) && j in s) s[j] += v; });
  return s;
}
/* --- Titres --- */
function titres_(db, soldes) {
  var T = {}; db.joueurs.forEach(function (j) { T[j] = []; });
  var top = function (scores, min, titre, bas) {
    var best = null, bv = bas ? Infinity : -Infinity;
    for (var j in scores) { var v = scores[j]; if (bas ? v < bv : v > bv) { bv = v; best = j; } }
    if (best && (bas ? bv <= min : bv >= min) && T[best]) T[best].push(titre);
  };
  var cnt = function () { var o = {}; db.joueurs.forEach(function (j) { o[j] = 0; }); return o; };
  var net = {}; for (var jn in soldes) net[jn] = soldes[jn] - detteDe_(db, jn);
  top(net, -Infinity, 'Banquier');
  var bourreau = cnt(), reverse = cnt(), pendus = cnt(), strat = cnt(), amiral = cnt(), oracle = cnt(), parieur = cnt(), roue = cnt(), bavard = cnt(), dego = cnt(), gage = cnt();
  (db.defis || []).forEach(function (d) { if (d.statut === 'fini' && d.perdant) { var w = d.perdant === d.de ? d.a : d.de; if (w in bourreau) bourreau[w]++; if (d.perdant === d.de && d.a in reverse) reverse[d.a]++; } if (d.statut === 'refuse' && d.a in dego) dego[d.a]++; });
  (db.pendu || []).forEach(function (g) { if (g.statut === 'fini' && g.gagnant === g.j1 && !g.abandon && g.j2 in pendus) pendus[g.j2]++; });
  ['p4', 'morpion'].forEach(function (k) { (db[k] || []).forEach(function (g) { if (g.statut === 'fini' && g.gagnant in strat) strat[g.gagnant]++; }); });
  (db.bn || []).forEach(function (g) { if (g.statut === 'fini' && g.gagnant in amiral) amiral[g.gagnant]++; });
  db.paris.forEach(function (p) { if (p.statut === 'regle') db.mises.forEach(function (m) { if (m.pari === p.id && m.option === p.gagnant && m.joueur in oracle) oracle[m.joueur]++; }); });
  db.mises.forEach(function (m) { if (m.joueur in parieur) parieur[m.joueur] += m.montant; });
  (db.roue || []).forEach(function (r) { if (r.joueur in roue) roue[r.joueur] += r.montant; });
  (db.chat || []).forEach(function (m) { if (m.joueur in bavard) bavard[m.joueur]++; });
  (db.gages || []).forEach(function (g) { if (g.cible in gage) gage[g.cible]++; });
  top(bourreau, 2, 'Bourreau'); top(reverse, 1, 'Roi du reverse'); top(pendus, 2, 'Pendu en série'); top(strat, 3, 'Stratège');
  top(amiral, 1, 'Amiral'); top(oracle, 2, 'Oracle'); top(parieur, 150, 'Parieur fou'); top(roue, 150, 'Chanceux'); top(roue, -100, 'Kamikaze de la roue', true);
  top(bavard, 30, 'Bavard'); top(dego, 2, 'Dégonflé'); top(gage, 2, 'Souffre-douleur');
  db.joueurs.forEach(function (j) { if (soldes[j] < 0) T[j].unshift('En faillite'); });
  return T;
}
/* --- Bilan perso (façon « Wrapped ») --- */
function bilan_(db, moi, detail) {
  if (!moi || db.joueurs.indexOf(moi) < 0) return null;
  var jeux = {}, contre = {}, battu = {}, coups = [], add = function (v, txt) { coups.push({ v: v, t: txt }); };
  ['p4', 'bn', 'pfc', 'pendu', 'morpion'].forEach(function (k) {
    (db[k] || []).forEach(function (g) {
      if (g.statut !== 'fini' || (g.j1 !== moi && g.j2 !== moi)) return;
      jeux[k] = (jeux[k] || 0) + 1;
      var autre = g.j1 === moi ? g.j2 : g.j1;
      if (g.gagnant === moi) { battu[autre] = (battu[autre] || 0) + 1; add(g.gain || 0, JEU_LBL[k] + ' contre ' + autre); }
      else if (g.gagnant) { contre[autre] = (contre[autre] || 0) + 1; add(-(g.perte || 0), JEU_LBL[k] + ' contre ' + autre); }
    });
  });
  (db.defis || []).forEach(function (d) { if (d.statut === 'fini' && (d.de === moi || d.a === moi)) { jeux.pc = (jeux.pc || 0) + 1; var autre = d.de === moi ? d.a : d.de; if (d.perdant === autre) { battu[autre] = (battu[autre] || 0) + 1; add(d.gain || 10, 'Pour combien contre ' + autre); } else if (d.perdant === moi) { contre[autre] = (contre[autre] || 0) + 1; add(-(d.perte || 0), 'Pour combien contre ' + autre); } } });
  (db.roue || []).forEach(function (r) { if (r.joueur === moi) add(r.montant, 'Roue de l\'infortune'); });
  db.paris.forEach(function (p) { if (p.statut !== 'regle') return; var g = gainsPari(p, db.mises)[moi] || 0, mis = 0; db.mises.forEach(function (m) { if (m.pari === p.id && m.joueur === moi) mis += m.montant; }); if (mis) add(g - mis, 'Pari « ' + p.titre + ' »'); });
  var maxK = function (o) { var b = '', v = 0; for (var k in o) if (o[k] > v) { v = o[k]; b = k; } return b ? { k: b, n: v } : null; };
  coups.sort(function (a, b) { return b.v - a.v; });
  var nbParis = 0; db.mises.forEach(function (m) { if (m.joueur === moi) nbParis++; });
  var nbMsg = (db.chat || []).filter(function (m) { return m.joueur === moi; }).length;
  return {
    detail: detail[moi], jeux: jeux, favori: maxK(jeux), nemesis: maxK(contre), victime: maxK(battu),
    top: coups.length && coups[0].v > 0 ? coups[0] : null, flop: coups.length && coups[coups.length - 1].v < 0 ? coups[coups.length - 1] : null,
    nbParis: nbParis, nbMsg: nbMsg, gagnees: Object.keys(battu).reduce(function (s, k) { return s + battu[k]; }, 0), perdues: Object.keys(contre).reduce(function (s, k) { return s + contre[k]; }, 0)
  };
}
/* --- Actions --- */
function extrasAction_(db, a, now, fail) {
  var sol = function (j) { return calcSoldes(db)[j]; };
  var cib = function () { if (db.joueurs.indexOf(a.cible) < 0 || a.cible === a.joueur) fail('Choisis un collègue.'); };
  if (a.action === 'reagir') {
    if (db.joueurs.indexOf(a.joueur) < 0) fail('Choisis ton nom.');
    var R = ['GG', 'MDR', 'RIP', 'AÏE'];
    if (R.indexOf(a.r) < 0 || !a.id) fail('Réaction inconnue.');
    db.reac = db.reac || {}; var o = db.reac[a.id] = db.reac[a.id] || {};
    var avait = (o[a.r] || []).indexOf(a.joueur) >= 0;
    R.forEach(function (r) { o[r] = (o[r] || []).filter(function (j) { return j !== a.joueur; }); });
    if (!avait) o[a.r].push(a.joueur);
    return true;
  }
  if (a.action === 'pret') {
    if (db.joueurs.indexOf(a.joueur) < 0) fail('Joueur inconnu.');
    var m = Math.floor(Number(a.montant));
    if (PRET_PALIERS.indexOf(m) < 0) fail('Montant de prêt invalide.');
    if (detteDe_(db, a.joueur) > 0) fail('Rembourse d\'abord ton prêt en cours.');
    db.prets = db.prets || [];
    db.prets.push({ id: uid_('l'), joueur: a.joueur, montant: m, du: Math.round(m * (1 + PRET_TAUX)), remb: [], ts: now }); return true;
  }
  if (a.action === 'rembourser') {
    var dt = detteDe_(db, a.joueur), r = Math.floor(Number(a.montant));
    if (!(dt > 0)) fail('Tu n\'as pas de dette.');
    if (!(r >= 1)) fail('Montant invalide.');
    r = Math.min(r, dt);
    if (r > sol(a.joueur)) fail('Pas assez de skegs.');
    (db.prets || []).filter(function (p) { return p.joueur === a.joueur; }).forEach(function (p) {
      var reste = p.du - p.remb.reduce(function (s, x) { return s + x.m; }, 0), x = Math.min(reste, r);
      if (x > 0) { p.remb.push({ m: x, ts: now }); r -= x; }
    });
    return true;
  }
  if (a.action === 'virement') {
    if (db.joueurs.indexOf(a.joueur) < 0) fail('Joueur inconnu.'); cib();
    var v = Math.floor(Number(a.montant));
    if (!(v >= 1)) fail('Montant invalide.');
    if (v > sol(a.joueur)) fail('Pas assez de skegs.');
    db.virements = db.virements || [];
    db.virements.push({ id: uid_('v'), de: a.joueur, a: a.cible, montant: v, message: String(a.message || '').trim().slice(0, 120), ts: now }); return true;
  }
  if (a.action === 'acheter') {
    if (db.joueurs.indexOf(a.joueur) < 0) fail('Joueur inconnu.'); cib();
    var it = boutique_(db).filter(function (x) { return x.k === a.item && !x.off; })[0];
    if (!it) fail('Cet article n\'est plus en vente.');
    var tx = String(a.texte || '').trim().slice(0, it.k === 'surnom' ? 24 : 120);
    if (it.texte && !tx) fail(it.k === 'surnom' ? 'Écris le surnom.' : 'Écris le gage.');
    if (it.prix > sol(a.joueur)) fail('Pas assez de skegs.');
    db.gages = db.gages || [];
    db.gages.push({ id: uid_('k'), par: a.joueur, cible: a.cible, item: it.k, label: it.l, texte: tx, prix: it.prix, ts: now, fait: 0 });
    if (it.k === 'surnom') { db.surnoms = db.surnoms || {}; db.surnoms[a.cible] = { texte: tx, par: a.joueur, jusqua: now + 24 * 3600000 }; }
    return true;
  }
  if (a.action === 'gage_fait') {
    var gg = (db.gages || []).filter(function (x) { return x.id === a.id; })[0];
    if (!gg) fail('Gage introuvable.');
    if (gg.cible !== a.joueur) fail('Ce gage ne te concerne pas.');
    gg.fait = gg.fait || now; return true;
  }
  if (a.action === 'spec_miser') {
    if (db.joueurs.indexOf(a.joueur) < 0) fail('Joueur inconnu.');
    if (['p4', 'bn', 'pfc', 'morpion'].indexOf(a.jeu) < 0) fail('Jeu inconnu.');
    var g = (db[a.jeu] || []).filter(function (x) { return x.id === a.partie; })[0];
    if (!g) fail('Partie introuvable.');
    if (g.j1 === a.joueur || g.j2 === a.joueur) fail('Tu ne peux pas parier sur ta propre partie.');
    if (!specOuvert_(a.jeu, g)) fail('Trop tard, la partie est déjà bien lancée.');
    if (a.pour !== g.j1 && a.pour !== g.j2) fail('Choisis un des deux joueurs.');
    db.specs = db.specs || [];
    if (db.specs.some(function (s) { return s.partie === g.id && s.joueur === a.joueur; })) fail('Tu as déjà parié sur cette partie.');
    var sm = Math.floor(Number(a.montant));
    if (!(sm >= 1 && sm <= SPEC_MAX)) fail('Mise entre 1 et ' + SPEC_MAX + ' skegs.');
    if (sm > sol(a.joueur)) fail('Pas assez de skegs.');
    db.specs.push({ id: uid_('s'), jeu: a.jeu, partie: g.id, joueur: a.joueur, pour: a.pour, montant: sm, cote: SPEC_COTE, ts: now }); return true;
  }
  return false;
}
function extrasAdmin_(db, a, now, fail) {
  if (a.action === 'mission_fin') { var dd = String(a.date || '').trim(); if (dd && !/^\d{4}-\d{2}-\d{2}$/.test(dd)) fail('Date invalide.'); db.config.finMission = dd; return true; }
  if (a.action === 'tournoi_creer') {
    var jeu = a.jeu, nom = String(a.nom || '').trim().slice(0, 40) || 'Tournoi';
    if (['morpion', 'p4', 'pfc', 'bn'].indexOf(jeu) < 0) fail('Jeu invalide.');
    var P = cleanList_(a.joueurs).filter(function (j) { return db.joueurs.indexOf(j) >= 0; });
    if (P.length < 3) fail('Il faut au moins 3 participants.');
    for (var i = P.length - 1; i > 0; i--) { var k = Math.floor(Math.random() * (i + 1)), x = P[i]; P[i] = P[k]; P[k] = x; }
    var tour = { ts: now, m: [] };
    for (var n = 0; n < P.length; n += 2) tour.m.push({ a: P[n], b: P[n + 1] || '', w: P[n + 1] ? '' : P[n] });
    db.tournois = db.tournois || [];
    db.tournois.push({ id: uid_('t'), nom: nom, jeu: jeu, prix: Math.max(0, Math.min(100000, Math.round(Number(a.prix) || 0))), joueurs: P, tours: [tour], statut: 'jeu', gagnant: '', ts: now });
    return true;
  }
  if (a.action === 'annonce') { var at = String(a.titre || '').trim().slice(0, 60), ax = String(a.texte || '').trim().slice(0, 200); if (!at || !ax) fail('Titre et texte obligatoires.'); db.annonces = db.annonces || []; db.annonces.push({ id: uid_('n'), titre: at, texte: ax, url: String(a.url || '').slice(0, 60), ts: now }); db.annonces = db.annonces.slice(-20); return true; }
  if (a.action === 'boutique_config') {
    if (a.reset) { delete db.config.boutique; return true; }
    var L = (Array.isArray(a.items) ? a.items : []).slice(0, 20).map(function (x, i) {
      var l = String(x.l || '').trim().slice(0, 50), prix = Math.round(Number(x.prix));
      if (!l) fail('Article ' + (i + 1) + ' : il manque le nom.');
      if (!(prix >= 1 && prix <= 100000)) fail('« ' + l + ' » : prix invalide.');
      var k = String(x.k || '').replace(/[^a-z0-9]/gi, '').slice(0, 20) || uid_('i');
      return { k: k, l: l, d: String(x.d || '').trim().slice(0, 80), prix: prix, texte: !!x.texte, off: !!x.off };
    });
    if (!L.length) fail('Il faut au moins un article.');
    var vus = {}; L.forEach(function (x) { if (vus[x.k]) x.k = uid_('i'); vus[x.k] = 1; });
    db.config.boutique = L; return true;
  }
  if (a.action === 'roue_bonus') {
    var RB = cleanList_(a.joueurs).filter(function (j) { return db.joueurs.indexOf(j) >= 0; });
    if (!RB.length) fail('Choisis au moins un joueur.');
    var nc = cfgJeux_(db).roue.length, ri = Math.floor(Number(a.idx));
    if (!(ri >= -1 && ri < nc)) fail('Résultat invalide.');
    var nb = Math.max(1, Math.min(10, Math.floor(Number(a.nb) || 1)));
    db.roueBonus = db.roueBonus || [];
    RB.forEach(function (j) { for (var q = 0; q < nb; q++) db.roueBonus.push({ id: uid_('r'), joueur: j, idx: ri, ts: now, fait: 0 }); });
    db.roueBonus = db.roueBonus.filter(function (b) { return !b.fait || now - b.fait < 30 * 86400000; });
    return true;
  }
  if (a.action === 'roue_bonus_suppr') { db.roueBonus = (db.roueBonus || []).filter(function (b) { return b.id !== a.id || b.fait; }); return true; }
  if (a.action === 'tournoi_supprimer') { db.tournois = (db.tournois || []).filter(function (t) { return t.id !== a.id; }); return true; }
  if (a.action === 'gage_supprimer') { db.gages = (db.gages || []).filter(function (x) { return x.id !== a.id; }); return true; }
  return false;
}
function extrasEtat_(db, now, moi, soldes, detail) {
  var surn = {}; for (var j in (db.surnoms || {})) if (db.surnoms[j].jusqua > now) surn[j] = db.surnoms[j];
  var A = actu_(db), reac = {}; A.forEach(function (e) { if (db.reac && db.reac[e.id]) reac[e.id] = db.reac[e.id]; });
  var dS = debutSemaine_(now);
  var direct = [];
  ['p4', 'bn', 'pfc', 'morpion'].forEach(function (k) { (db[k] || []).forEach(function (g) { if ((g.statut === 'jeu' || g.statut === 'place') && g.j1 !== moi && g.j2 !== moi) direct.push({ jeu: k, id: g.id, j1: g.j1, j2: g.j2, ouvert: specOuvert_(k, g), ts: g.ts }); }); });
  var dettes = {}; db.joueurs.forEach(function (x) { var dt = detteDe_(db, x); if (dt > 0) dettes[x] = dt; });
  return {
    surnoms: surn, actu: A, reac: reac, titres: titres_(db, soldes),
    semaine: gainsPeriode_(db, dS, dS + 7 * 86400000), semainePrec: gainsPeriode_(db, dS - 7 * 86400000, dS), debutSemaine: dS,
    boutique: boutique_(db), gages: (db.gages || []).slice(-60).reverse(), dettes: dettes, pretTaux: PRET_TAUX, pretPaliers: PRET_PALIERS,
    prets: moi ? (db.prets || []).filter(function (p) { return p.joueur === moi; }) : [],
    virements: moi ? (db.virements || []).filter(function (v) { return v.de === moi || v.a === moi; }).slice(-30).reverse() : [],
    direct: direct, specs: (db.specs || []).slice(-150), specCote: SPEC_COTE, specMax: SPEC_MAX,
    tournois: (db.tournois || []).slice(-10).reverse(), finMission: db.config.finMission || '',
    bilan: bilan_(db, moi, detail),
    roueBonusMoi: moi ? (db.roueBonus || []).filter(function (b) { return b.joueur === moi && !b.fait; }).length : 0,
    roueBonusAttente: (db.roueBonus || []).filter(function (b) { return !b.fait; }).map(function (b) { return { id: b.id, joueur: b.joueur, ts: b.ts }; })
  };
}
function publicState(db, now, code, moi) {
  now = now || Date.now(); db.defis = db.defis || []; fixCotes_(db); jxInit_(db, now);
  var acc = acces_(db, code), cj = cfgJeux_(db);
  var paris = db.paris.filter(function (p) { return !p.secret || acc; });
  var vis = {}; paris.forEach(function (p) { vis[p.id] = 1; });
  var mises = db.mises.filter(function (m) { return vis[m.pari]; });
  var cotes = {}; paris.forEach(function (p) { if (p.statut !== 'regle') cotes[p.id] = cotesPari(p, db.mises); });
  db.defis.forEach(function (d) { advanceDuel(d, now); });
  var defis = db.defis.slice().sort(function (x, y) { return y.ts - x.ts; }).slice(0, 40).map(maskDuel_);
  db.p4 = db.p4 || []; db.p4.forEach(function (g) { advanceP4(g, now); });
  var p4 = db.p4.slice().sort(function (x, y) { return y.ts - x.ts; }).slice(0, 30);
  db.bn = db.bn || []; db.bn.forEach(function (g) { advanceBN(g, now); });
  var bn = db.bn.slice().sort(function (x, y) { return y.ts - x.ts; }).slice(0, 30).map(function (g) { return bnVue_(g, moi || ''); });
  var st = { ok: true, joueurs: db.joueurs, depart: db.config.depart, paris: paris, mises: mises, secretOk: acc, secretActif: !!db.config.codeSecret, soldes: calcSoldes(db), defis: defis, statsPC: statsPC(db), now: now, cotes: cotes, p4: p4, statsP4: statsP4(db), p4Gain: cj.p4.gain, bn: bn, statsBN: statsBN(db), bnGain: cj.bn.gain, bnN: BN_N,
    pfc: db.pfc.slice().sort(function (x, y) { return y.ts - x.ts; }).slice(0, 30).map(function (g) { return pfcVue_(g, moi || ''); }), statsPFC: statsJx_(db, db.pfc), pfcGain: cj.pfc.gain,
    morpion: db.morpion.slice().sort(function (x, y) { return y.ts - x.ts; }).slice(0, 30), statsMorpion: statsJx_(db, db.morpion), morpionGain: cj.morpion.gain,
    pendu: db.pendu.slice().sort(function (x, y) { return y.ts - x.ts; }).slice(0, 30).map(function (g) { return penduVue_(g, moi || ''); }), statsPendu: statsJx_(db, db.pendu), penduGain: cj.pendu.gain, penduErr: PENDU_ERR,
    cadeaux: (db.cadeaux || []).slice(-80).reverse(), ajust: (db.ajust || []).slice(-60).reverse(), chat: moi ? (db.chat || []).filter(function (m) { return m.joueur === moi || m.cible === moi; }).slice(-300) : [],
    jeux: cj, roue: cj.roue, roueJour: db.roue.filter(function (x) { return x.jour === jourSBH_(now); }).map(function (x) { return { joueur: x.joueur, jour: x.jour, idx: x.idx, montant: x.montant, ts: x.ts }; }),
    bonusMontant: cj.ration, detail: detailSoldes(db), pcGain: cj.pc.gain, bonusPris: (db.bonus || []).filter(function (b) { return b.jour === jourSBH_(now); }).map(function (b) { return b.joueur; }) };
  var ex = extrasEtat_(db, now, moi, st.soldes, st.detail); for (var k in ex) st[k] = ex[k];
  st.kh = khVue_(db, now, moi);
  return st;
}
function applyAction(db, a, now) {
  now = now || Date.now(); db.defis = db.defis || []; fixCotes_(db); jxInit_(db, now);
  db.defis.forEach(function (d) { advanceDuel(d, now); });
  function fail(m) { throw new Error(m); }
  function findPari(id) {
    var p = db.paris.filter(function (x) { return x.id === id; })[0];
    if (!p) fail('Ce pari n\'existe plus.');
    return p;
  }
  db.p4 = db.p4 || []; db.p4.forEach(function (g) { advanceP4(g, now); });
  function findP4(id) {
    var g = db.p4.filter(function (x) { return x.id === id; })[0];
    if (!g) fail('Cette partie n\'existe plus.');
    return g;
  }
  db.bn = db.bn || []; db.bn.forEach(function (g) { advanceBN(g, now); });
  function findBN(id) {
    var g = db.bn.filter(function (x) { return x.id === id; })[0];
    if (!g) fail('Cette partie n\'existe plus.');
    return g;
  }
  function roleBN(g) {
    var r = a.joueur === g.j1 ? 1 : (a.joueur === g.j2 ? 2 : 0);
    if (!r) fail('Tu ne joues pas cette partie.');
    return r;
  }
  function findDuel(id) {
    var d = db.defis.filter(function (x) { return x.id === id; })[0];
    if (!d) fail('Ce défi n\'existe plus.');
    return d;
  }
  if (String(a.action || '').indexOf('kh_') === 0) return khAction_(db, a, now);
  if (a.action === 'secret_check') {
    if (!db.config.codeSecret) fail('Section pas encore disponible.');
    if (!acces_(db, a.code)) fail('Code incorrect.');
    return;
  }
  if (a.action === 'bn_lancer') {
    if (db.joueurs.indexOf(a.joueur) < 0 || db.joueurs.indexOf(a.cible) < 0) fail('Joueur inconnu.');
    if (a.joueur === a.cible) fail('Tu ne peux pas jouer contre toi-même.');
    db.bn.forEach(function (g) {
      if (!bnActif_(g)) return;
      if (g.j1 === a.joueur || g.j2 === a.joueur) fail('Tu as déjà une bataille en cours.');
      if (g.j1 === a.cible || g.j2 === a.cible) fail(a.cible + ' a déjà une bataille en cours.');
    });
    db.bn.push({ id: uid_('b'), mise: miseLue_(db, a), j1: a.joueur, j2: a.cible, statut: 'attente', flotte: {}, tirs: { 1: [], 2: [] }, pret: { 1: false, 2: false }, tour: 0, gagnant: '', gain: 0, abandon: '', dernier: null, ts: now, maj: now });
    return;
  }
  if (a.action === 'bn_repondre') {
    var b0 = findBN(a.id);
    if (b0.statut !== 'attente') fail('Cette partie n\'attend plus de réponse.');
    if (a.joueur !== b0.j2) fail('Cette invitation ne t\'est pas adressée.');
    if (!a.accepte) { b0.statut = 'refuse'; b0.maj = now; return; }
    misePeut_(db, a.joueur, b0.mise);
    b0.flotte = { 1: bnFlotte_(), 2: bnFlotte_() }; b0.statut = 'place'; b0.maj = now;
    return;
  }
  if (a.action === 'bn_melanger') {
    var b1 = findBN(a.id), r1 = roleBN(b1);
    if (b1.statut !== 'place') fail('Le placement est terminé.');
    if (b1.pret[r1]) fail('Tu es déjà prêt.');
    b1.flotte[r1] = bnFlotte_(); b1.maj = now;
    return;
  }
  if (a.action === 'bn_placer') {
    var b5 = findBN(a.id), r5 = roleBN(b5);
    if (b5.statut !== 'place') fail('Le placement est terminé.');
    if (b5.pret[r5]) fail('Tu es déjà prêt.');
    var fl = bnValide_(a.flotte);
    if (!fl) fail('Flotte invalide.');
    b5.flotte[r5] = fl; b5.pret[r5] = true; b5.maj = now;
    if (b5.pret[1] && b5.pret[2]) { b5.statut = 'jeu'; b5.tour = Math.random() < 0.5 ? 1 : 2; }
    return;
  }
  if (a.action === 'bn_pret') {
    var b2 = findBN(a.id), r2 = roleBN(b2);
    if (b2.statut !== 'place') fail('Le placement est terminé.');
    b2.pret[r2] = true; b2.maj = now;
    if (b2.pret[1] && b2.pret[2]) { b2.statut = 'jeu'; b2.tour = Math.random() < 0.5 ? 1 : 2; }
    return;
  }
  if (a.action === 'bn_tirer') {
    var b3 = findBN(a.id), r3 = roleBN(b3);
    if (b3.statut !== 'jeu') fail('Cette partie n\'est pas en cours.');
    if (b3.tour !== r3) fail('Ce n\'est pas ton tour.');
    var cell = Math.floor(Number(a.cell));
    if (!(cell >= 0 && cell < BN_N * BN_N)) fail('Case invalide.');
    if (b3.tirs[r3].indexOf(cell) >= 0) fail('Tu as déjà tiré ici.');
    b3.tirs[r3].push(cell); b3.maj = now;
    var cible = b3.flotte[3 - r3], navire = cible.filter(function (s) { return s.indexOf(cell) >= 0; })[0];
    var res = 'eau';
    if (navire) res = navire.every(function (x) { return b3.tirs[r3].indexOf(x) >= 0; }) ? 'coule' : 'touche';
    b3.dernier = { joueur: a.joueur, cell: cell, res: res };
    if (bnCoules_(cible, b3.tirs[r3]).length === cible.length) { b3.statut = 'fini'; b3.gagnant = a.joueur; fin_(db, 'bn', b3); }
    else b3.tour = 3 - r3;
    return;
  }
  if (a.action === 'bn_abandon') {
    var b4 = findBN(a.id);
    if (a.joueur !== b4.j1 && a.joueur !== b4.j2) fail('Tu ne joues pas cette partie.');
    if (b4.statut === 'attente') { b4.statut = 'annule'; b4.maj = now; return; }
    if (!bnActif_(b4)) return;
    if (b4.statut === 'place') { b4.statut = 'annule'; b4.maj = now; return; }
    b4.statut = 'fini'; b4.abandon = a.joueur; b4.gagnant = a.joueur === b4.j1 ? b4.j2 : b4.j1; fin_(db, 'bn', b4); b4.maj = now;
    return;
  }
  if (a.action === 'p4_lancer') {
    if (db.joueurs.indexOf(a.joueur) < 0 || db.joueurs.indexOf(a.cible) < 0) fail('Joueur inconnu.');
    if (a.joueur === a.cible) fail('Tu ne peux pas jouer contre toi-même.');
    db.p4.forEach(function (g) {
      if (!p4Actif_(g)) return;
      if (g.j1 === a.joueur || g.j2 === a.joueur) fail('Tu as déjà une partie en cours.');
      if (g.j1 === a.cible || g.j2 === a.cible) fail(a.cible + ' a déjà une partie en cours.');
    });
    db.p4.push({ id: uid_('g'), mise: miseLue_(db, a), j1: a.joueur, j2: a.cible, statut: 'attente', grille: [], tour: 0, coups: 0, dernier: -1, gagnant: '', gain: 0, ligne: [], abandon: '', ts: now, maj: now });
    return;
  }
  if (a.action === 'p4_repondre') {
    var g0 = findP4(a.id);
    if (g0.statut !== 'attente') fail('Cette partie n\'attend plus de réponse.');
    if (a.joueur !== g0.j2) fail('Cette invitation ne t\'est pas adressée.');
    if (!a.accepte) { g0.statut = 'refuse'; g0.maj = now; return; }
    misePeut_(db, a.joueur, g0.mise);
    var cases = []; for (var i = 0; i < 42; i++) cases.push(0);
    g0.grille = cases; g0.tour = Math.random() < 0.5 ? 1 : 2; g0.statut = 'jeu'; g0.maj = now;
    return;
  }
  if (a.action === 'p4_jouer') {
    var g1 = findP4(a.id);
    if (g1.statut !== 'jeu') fail('Cette partie n\'est pas en cours.');
    var role = a.joueur === g1.j1 ? 1 : (a.joueur === g1.j2 ? 2 : 0);
    if (!role) fail('Tu ne joues pas cette partie.');
    if (g1.tour !== role) fail('Ce n\'est pas ton tour.');
    var col = Math.floor(Number(a.col));
    if (!(col >= 0 && col <= 6)) fail('Colonne invalide.');
    var idx = -1;
    for (var r = 5; r >= 0; r--) { if (!g1.grille[r * 7 + col]) { idx = r * 7 + col; break; } }
    if (idx < 0) fail('Cette colonne est pleine.');
    g1.grille[idx] = role; g1.coups++; g1.dernier = idx; g1.maj = now;
    var ligne = p4Ligne_(g1.grille, idx);
    if (ligne) { g1.statut = 'fini'; g1.gagnant = a.joueur; fin_(db, 'p4', g1); g1.ligne = ligne; }
    else if (g1.coups >= 42) { g1.statut = 'fini'; g1.gagnant = ''; }
    else g1.tour = 3 - role;
    return;
  }
  if (a.action === 'p4_abandon') {
    var g2 = findP4(a.id);
    if (a.joueur !== g2.j1 && a.joueur !== g2.j2) fail('Tu ne joues pas cette partie.');
    if (g2.statut === 'attente') { g2.statut = 'annule'; g2.maj = now; return; }
    if (g2.statut !== 'jeu') return;
    g2.statut = 'fini'; g2.abandon = a.joueur; g2.gagnant = a.joueur === g2.j1 ? g2.j2 : g2.j1; fin_(db, 'p4', g2); g2.maj = now;
    return;
  }
  if (a.action === 'defi_lancer') {
    var txt = String(a.defi || '').trim().slice(0, 120);
    if (db.joueurs.indexOf(a.joueur) < 0 || db.joueurs.indexOf(a.cible) < 0) fail('Joueur inconnu.');
    if (a.joueur === a.cible) fail('Tu ne peux pas te défier toi-même.');
    if (!txt) fail('Il faut écrire le défi.');
    db.defis.forEach(function (d) {
      if (!duelActif_(d)) return;
      if (d.de === a.joueur || d.a === a.joueur) fail('Tu as déjà un défi en cours.');
      if (d.de === a.cible || d.a === a.cible) fail(a.cible + ' a déjà un défi en cours.');
    });
    db.defis.push({ id: uid_('d'), de: a.joueur, a: a.cible, defi: txt, reverse: false, max: 0, statut: 'attente', manches: [], perdant: '', gain: 0, perte: 0, mise: miseLue_(db, a), ts: now, maj: now });
    fin_(db, 'pc', db.defis[db.defis.length - 1]);
    return;
  }
  if (a.action === 'defi_repondre') {
    var r0 = findDuel(a.id);
    if (r0.statut !== 'attente') fail('Ce défi n\'attend plus de réponse.');
    if (a.joueur !== r0.a) fail('Ce défi ne t\'est pas adressé.');
    if (!a.accepte) { r0.statut = 'refuse'; r0.maj = now; return; }
    misePeut_(db, a.joueur, r0.mise);
    var mx = Math.floor(Number(a.max));
    if (!(mx >= 2 && mx <= 1000)) fail('Le max doit être entre 2 et 1000.');
    r0.reverse = !!a.reverse; r0.max = mx; r0.manches = [{ max: mx, de: 0, a: 0, revealAt: 0 }]; r0.statut = 'jeu'; r0.maj = now;
    return;
  }
  if (a.action === 'defi_jouer') {
    var j0 = findDuel(a.id);
    if (j0.statut !== 'jeu') fail('Ce défi n\'est pas en cours.');
    var role = a.joueur === j0.de ? 'de' : (a.joueur === j0.a ? 'a' : '');
    if (!role) fail('Tu ne joues pas ce défi.');
    var mc = j0.manches[j0.manches.length - 1];
    if (mc.revealAt) fail('Cette manche est déjà jouée.');
    if (mc[role]) fail('Tu as déjà donné ton nombre.');
    var nb = Math.floor(Number(a.nombre));
    if (!(nb >= 1 && nb <= mc.max)) fail('Le nombre doit être entre 1 et ' + mc.max + '.');
    mc[role] = nb; j0.maj = now;
    if (mc.de && mc.a) mc.revealAt = now + DUEL_REVEAL;
    return;
  }
  if (a.action === 'defi_annuler') {
    var x0 = findDuel(a.id);
    if (a.joueur !== x0.de && a.joueur !== x0.a) fail('Tu ne joues pas ce défi.');
    if (!duelActif_(x0)) return;
    x0.statut = 'annule'; x0.maj = now;
    return;
  }
  if (a.action === 'pari_proposer') {
    var tp = String(a.titre || '').trim().slice(0, 140), op = cleanList_(a.options);
    if (db.joueurs.indexOf(a.joueur) < 0) fail('Joueur inconnu.');
    if (!tp) fail('Il faut une question.');
    if (op.length < 2) fail('Il faut au moins 2 options.');
    if (op.length > 30) fail('30 options maximum.');
    var jr = jourSBH_(now);
    if (a.secret && !acces_(db, a.code)) fail('Code incorrect.');
    if (db.paris.some(function (x) { return x.auteur === a.joueur && x.jour === jr; })) fail('Tu as déjà utilisé ton crédit du jour. Reviens demain.');
    db.paris.push({ id: uid_('p'), titre: tp, options: op, statut: 'ouvert', gagnant: '', auteur: a.joueur, jour: jr, concernes: concernes_(db, a.concernes), secret: !!a.secret });
    return;
  }
  if (a.action === 'pari_retirer') {
    var pr = findPari(a.id);
    if (pr.auteur !== a.joueur) fail('Ce pari n\'est pas à toi.');
    if (pr.secret && !acces_(db, a.code)) fail('Code incorrect.');
    if (db.mises.some(function (m) { return m.pari === pr.id; })) fail('Il y a déjà des mises, seul l\'admin peut le supprimer.');
    db.paris = db.paris.filter(function (x) { return x.id !== pr.id; });
    return;
  }
  if (a.action === 'pfc_lancer' || a.action === 'pendu_lancer' || a.action === 'morpion_lancer') {
    var pend = a.action === 'pendu_lancer', L0 = jxListe_(db, a.action);
    if (db.joueurs.indexOf(a.joueur) < 0 || db.joueurs.indexOf(a.cible) < 0) fail('Joueur inconnu.');
    if (a.joueur === a.cible) fail('Tu ne peux pas jouer contre toi-même.');
    L0.forEach(function (g) {
      if (!jxActif_(g)) return;
      if (g.j1 === a.joueur || g.j2 === a.joueur) fail('Tu as déjà une partie en cours.');
      if (g.j1 === a.cible || g.j2 === a.cible) fail(a.cible + ' a déjà une partie en cours.');
    });
    var base = { id: uid_(pend ? 'h' : a.action === 'morpion_lancer' ? 'x' : 'f'), mise: miseLue_(db, a), j1: a.joueur, j2: a.cible, statut: 'attente', gagnant: '', gain: 0, abandon: '', ts: now, maj: now };
    if (pend) {
      var mot = penduNorm_(a.mot), nl = mot.replace(/[^A-Z]/g, '').length;
      if (nl < 3) fail('Le mot doit faire au moins 3 lettres.');
      if (mot.length > 30) fail('30 caractères maximum.');
      base.mot = mot; base.lettres = []; base.erreurs = 0;
    } else if (a.action === 'morpion_lancer') { base.grille = [0, 0, 0, 0, 0, 0, 0, 0, 0]; base.tour = 0; base.premier = 0; base.nuls = 0; base.ligne = []; }
    else { base.manches = []; base.score = { 1: 0, 2: 0 }; }
    L0.push(base);
    return;
  }
  if (a.action === 'pfc_repondre' || a.action === 'pendu_repondre' || a.action === 'morpion_repondre') {
    var gr = jxListe_(db, a.action).filter(function (x) { return x.id === a.id; })[0];
    if (!gr) fail('Cette partie n\'existe plus.');
    if (gr.statut !== 'attente') fail('Cette partie n\'attend plus de réponse.');
    if (a.joueur !== gr.j2) fail('Cette invitation ne t\'est pas adressée.');
    gr.maj = now;
    if (!a.accepte) { gr.statut = 'refuse'; return; }
    misePeut_(db, a.joueur, gr.mise);
    gr.statut = 'jeu';
    if (gr.manches) gr.manches = [{ 1: '', 2: '' }];
    if (gr.grille) { gr.tour = Math.random() < 0.5 ? 1 : 2; gr.premier = gr.tour; }
    return;
  }
  if (a.action === 'pfc_jouer') {
    var gf = db.pfc.filter(function (x) { return x.id === a.id; })[0];
    if (!gf) fail('Cette partie n\'existe plus.');
    if (gf.statut !== 'jeu') fail('Cette partie n\'est pas en cours.');
    var rf = a.joueur === gf.j1 ? 1 : (a.joueur === gf.j2 ? 2 : 0);
    if (!rf) fail('Tu ne joues pas cette partie.');
    if (!PFC_BAT[a.choix]) fail('Choix invalide.');
    var mf = gf.manches[gf.manches.length - 1];
    if (mf[rf]) fail('Tu as déjà joué cette manche.');
    mf[rf] = a.choix; gf.maj = now;
    if (mf[1] && mf[2]) {
      if (PFC_BAT[mf[1]] === mf[2]) gf.score[1]++;
      else if (PFC_BAT[mf[2]] === mf[1]) gf.score[2]++;
      if (gf.score[1] >= 2 || gf.score[2] >= 2) { gf.statut = 'fini'; gf.gagnant = gf.score[1] >= 2 ? gf.j1 : gf.j2; fin_(db, 'pfc', gf); }
      else gf.manches.push({ 1: '', 2: '' });
    }
    return;
  }
  if (a.action === 'pendu_jouer') {
    var gp = db.pendu.filter(function (x) { return x.id === a.id; })[0];
    if (!gp) fail('Cette partie n\'existe plus.');
    if (gp.statut !== 'jeu') fail('Cette partie n\'est pas en cours.');
    if (a.joueur !== gp.j2) fail('C\'est ' + gp.j2 + ' qui devine.');
    var le = String(a.lettre || '').toUpperCase();
    if (!/^[A-Z]$/.test(le)) fail('Lettre invalide.');
    if (gp.lettres.indexOf(le) >= 0) fail('Lettre déjà proposée.');
    gp.lettres.push(le); gp.maj = now;
    if (gp.mot.indexOf(le) < 0) gp.erreurs++;
    if (penduMotif_(gp).indexOf('_') < 0) { gp.statut = 'fini'; gp.gagnant = gp.j2; fin_(db, 'pendu', gp); }
    else if (gp.erreurs >= PENDU_ERR) { gp.statut = 'fini'; gp.gagnant = gp.j1; fin_(db, 'pendu', gp); }
    return;
  }
  if (a.action === 'morpion_jouer') {
    var gm = db.morpion.filter(function (x) { return x.id === a.id; })[0];
    if (!gm) fail('Cette partie n\'existe plus.');
    if (gm.statut !== 'jeu') fail('Cette partie n\'est pas en cours.');
    var rm = a.joueur === gm.j1 ? 1 : (a.joueur === gm.j2 ? 2 : 0);
    if (!rm) fail('Tu ne joues pas cette partie.');
    if (gm.tour !== rm) fail('Ce n\'est pas ton tour.');
    var cm = Math.floor(Number(a.cell));
    if (!(cm >= 0 && cm <= 8) || gm.grille[cm]) fail('Case déjà prise.');
    gm.grille[cm] = rm; gm.dernier = cm; gm.maj = now;
    var lm = moLigne_(gm.grille, rm);
    if (lm) { gm.statut = 'fini'; gm.gagnant = a.joueur; gm.ligne = lm; fin_(db, 'morpion', gm); }
    else if (gm.grille.every(function (v) { return v; })) {
      gm.nuls++; gm.grille = [0, 0, 0, 0, 0, 0, 0, 0, 0]; gm.dernier = -1;
      gm.premier = 3 - gm.premier; gm.tour = gm.premier;
    } else gm.tour = 3 - rm;
    return;
  }
  if (a.action === 'pfc_abandon' || a.action === 'pendu_abandon' || a.action === 'morpion_abandon') {
    var ga = jxListe_(db, a.action).filter(function (x) { return x.id === a.id; })[0];
    if (!ga) fail('Cette partie n\'existe plus.');
    if (a.joueur !== ga.j1 && a.joueur !== ga.j2) fail('Tu ne joues pas cette partie.');
    if (ga.statut === 'attente') { ga.statut = 'annule'; ga.maj = now; return; }
    if (ga.statut !== 'jeu') return;
    ga.statut = 'fini'; ga.abandon = a.joueur; ga.gagnant = a.joueur === ga.j1 ? ga.j2 : ga.j1; fin_(db, jxCle_(a.action), ga); ga.maj = now;
    return;
  }
  if (a.action === 'roue') {
    if (db.joueurs.indexOf(a.joueur) < 0) fail('Joueur inconnu.');
    var jrr = jourSBH_(now), cases = cfgJeux_(db).roue;
    var bon = (db.roueBonus || []).filter(function (b) { return b.joueur === a.joueur && !b.fait; })[0];
    if (bon) {
      var bi = bon.idx >= 0 && bon.idx < cases.length ? bon.idx : Math.floor(Math.random() * cases.length);
      bon.fait = now;
      db.roue.push({ joueur: a.joueur, jour: jrr, idx: bi, montant: cases[bi], ts: now, bonus: 1 });
      return;
    }
    if (db.roue.some(function (x) { return x.joueur === a.joueur && x.jour === jrr && !x.bonus; })) fail('Tu as déjà tourné la roue aujourd\'hui. Reviens demain.');
    var ix = Math.floor(Math.random() * cases.length);
    db.roue.push({ joueur: a.joueur, jour: jrr, idx: ix, montant: cases[ix], ts: now });
    return;
  }
  if (a.action === 'chat') {
    if (db.joueurs.indexOf(a.joueur) < 0) fail('Choisis ton nom pour écrire.');
    var tx = String(a.texte || '').replace(/\s+/g, ' ').trim().slice(0, 300);
    if (!tx) fail('Message vide.');
    if (db.joueurs.indexOf(a.cible) < 0 || a.cible === a.joueur) fail('Choisis à qui écrire.');
    db.chat = db.chat || [];
    var der = null; for (var ci = db.chat.length - 1; ci >= 0; ci--) { if (db.chat[ci].joueur === a.joueur) { der = db.chat[ci]; break; } }
    if (der && now - der.ts < 1500) fail('Doucement, un message à la fois.');
    db.chat.push({ id: uid_('m'), joueur: a.joueur, texte: tx, cible: a.cible, jeu: String(a.jeu || '').slice(0, 12), ts: now });
    if (db.chat.length > 3000) db.chat = db.chat.slice(-2500);
    return;
  }
  if (extrasAction_(db, a, now, fail)) return;
  if (a.action === 'push_sub' || a.action === 'push_unsub') return;
  if (a.action === 'bonus') {
    if (db.joueurs.indexOf(a.joueur) < 0) fail('Joueur inconnu.');
    db.bonus = db.bonus || [];
    var jb = jourSBH_(now);
    if (db.bonus.some(function (b) { return b.joueur === a.joueur && b.jour === jb; })) fail('Bonus déjà récupéré aujourd\'hui. Reviens demain.');
    db.bonus.push({ joueur: a.joueur, jour: jb, montant: cfgJeux_(db).ration, ts: now });
    return;
  }
  if (a.action === 'miser') {
    var p = findPari(a.pari), montant = Math.floor(Number(a.montant));
    if (db.joueurs.indexOf(a.joueur) < 0) fail('Joueur inconnu.');
    if (p.secret && !acces_(db, a.code)) fail('Code incorrect.');
    if (p.statut !== 'ouvert') fail('Les mises sont fermées sur ce pari.');
    if ((p.concernes || []).indexOf(a.joueur) >= 0) fail('Tu es concerné par ce pari, tu ne peux pas miser dessus.');
    if (p.options.indexOf(a.option) < 0) fail('Option inconnue.');
    if (!(montant >= 1)) fail('Mise invalide.');
    if (montant > calcSoldes(db)[a.joueur]) fail('Pas assez de skegs.');
    var cote = cotesPari(p, db.mises)[a.option];
    db.mises.push({ id: uid_('m'), pari: p.id, joueur: a.joueur, option: a.option, montant: montant, cote: cote, ts: now });
    return;
  }
  if (String(a.pin || '') !== String(db.config.pin)) fail('Code admin incorrect.');
  if (a.action === 'pin_check') return;
  if (extrasAdmin_(db, a, now, fail)) return;
  if (a.action === 'pari_save') {
    var titre = String(a.titre || '').trim(), options = cleanList_(a.options);
    if (!titre) fail('Il faut une question.');
    if (options.length < 2) fail('Il faut au moins 2 options.');
    if (a.id) {
      var e = findPari(a.id);
      if (e.statut === 'regle') fail('Ce pari est déjà réglé.');
      db.mises.forEach(function (m) {
        if (m.pari === e.id && options.indexOf(m.option) < 0) fail('Impossible de retirer « ' + m.option + ' » : il y a déjà des mises dessus.');
      });
      e.titre = titre; e.options = options;
      if (a.concernes) {
        e.concernes = concernes_(db, a.concernes);
        db.mises = db.mises.filter(function (m) { return !(m.pari === e.id && e.concernes.indexOf(m.joueur) >= 0); });
      }
    } else {
      if (a.secret && !acces_(db, a.code)) fail('Code incorrect.');
      db.paris.push({ id: uid_('p'), titre: titre, options: options, statut: 'ouvert', gagnant: '', auteur: '', jour: jourSBH_(now), concernes: concernes_(db, a.concernes), secret: !!a.secret });
    }
    return;
  }
  if (a.action === 'defi_supprimer') {
    findDuel(a.id);
    db.defis = db.defis.filter(function (x) { return x.id !== a.id; });
    return;
  }
  if (a.action === 'p4_supprimer') {
    findP4(a.id);
    db.p4 = db.p4.filter(function (x) { return x.id !== a.id; });
    return;
  }
  if (a.action === 'bn_supprimer') {
    findBN(a.id);
    db.bn = db.bn.filter(function (x) { return x.id !== a.id; });
    return;
  }
  if (a.action === 'pfc_supprimer' || a.action === 'pendu_supprimer' || a.action === 'morpion_supprimer') {
    var k0 = jxCle_(a.action);
    if (!db[k0].some(function (x) { return x.id === a.id; })) fail('Cette partie n\'existe plus.');
    db[k0] = db[k0].filter(function (x) { return x.id !== a.id; });
    return;
  }
  if (a.action === 'cadeau') {
    var dest = cleanList_(a.joueurs).filter(function (j) { return db.joueurs.indexOf(j) >= 0; });
    var mt = Math.round(Number(a.montant)), msg = String(a.message || '').trim().slice(0, 200);
    if (!dest.length) fail('Choisis au moins un joueur.');
    if (!(mt >= 1 && mt <= 100000)) fail('Montant entre 1 et 100000.');
    db.cadeaux = db.cadeaux || [];
    var grp = uid_('c');
    dest.forEach(function (j, i) { db.cadeaux.push({ id: grp + '_' + i, groupe: grp, joueur: j, montant: mt, message: msg, ts: now }); });
    return;
  }
  if (a.action === 'solde_fixer') {
    if (db.joueurs.indexOf(a.cible) < 0) fail('Joueur inconnu.');
    var vf = Math.round(Number(a.valeur));
    if (!isFinite(vf) || Math.abs(vf) > 10000000) fail('Montant invalide.');
    var delta = a.mode === 'fixer' ? vf - calcSoldes(db)[a.cible] : vf;
    if (!delta) fail('Rien à changer.');
    db.ajust = db.ajust || [];
    db.ajust.push({ id: uid_('a'), joueur: a.cible, montant: delta, avant: calcSoldes(db)[a.cible], motif: String(a.motif || '').trim().slice(0, 120), ts: now });
    return;
  }
  if (a.action === 'ajust_supprimer') {
    db.ajust = (db.ajust || []).filter(function (x) { return x.id !== a.id; });
    return;
  }
  if (a.action === 'chat_supprimer') {
    db.chat = (db.chat || []).filter(function (x) { return x.id !== a.id; });
    return;
  }
  if (a.action === 'cadeau_supprimer') {
    db.cadeaux = (db.cadeaux || []).filter(function (x) { return x.id !== a.id; });
    return;
  }
  if (a.action === 'jeux_config') {
    var nj = {}, src = a.jeux || {};
    var num = function (v, min, max, nom) { var n = Math.round(Number(v)); if (!(n >= min && n <= max)) fail(nom + ' : nombre entre ' + min + ' et ' + max + '.'); return n; };
    var noms = { pc: 'Pour combien', p4: '4 en ligne', bn: 'Bataille navale', pfc: 'Pierre-feuille-ciseaux', pendu: 'Pendu', morpion: 'Morpion' };
    JEUX_K.forEach(function (k) {
      var x = src[k] || {};
      nj[k] = { gain: num(x.gain, 0, 100000, noms[k] + ' (gain)'), perteOn: !!x.perteOn, perte: num(x.perte || 0, 0, 100000, noms[k] + ' (perte)') };
    });
    nj.ration = num(src.ration, 0, 100000, 'Ration du jour');
    if (!Array.isArray(src.roue) || src.roue.length < 4 || src.roue.length > 12) fail('La roue doit avoir entre 4 et 12 cases.');
    nj.roue = src.roue.map(function (v, i) { return num(v, -100000, 100000, 'Roue (case ' + (i + 1) + ')'); });
    db.config.jeux = nj;
    return;
  }
  if (a.action === 'defis_vider') {
    db.defis = [];
    return;
  }
  if (a.action === 'pari_statut') {
    var q = findPari(a.id);
    if (a.statut !== 'ouvert' && a.statut !== 'ferme') fail('Statut invalide.');
    q.statut = a.statut; q.gagnant = '';
    return;
  }
  if (a.action === 'pari_regler') {
    var r = findPari(a.id);
    if (r.options.indexOf(a.gagnant) < 0) fail('Option inconnue.');
    r.statut = 'regle'; r.gagnant = a.gagnant; r.regleTs = now;
    return;
  }
  if (a.action === 'pari_supprimer') {
    findPari(a.id);
    db.paris = db.paris.filter(function (x) { return x.id !== a.id; });
    db.mises = db.mises.filter(function (m) { return m.pari !== a.id; });
    return;
  }
  if (a.action === 'config') {
    var joueurs = cleanList_(a.joueurs), depart = Math.floor(Number(a.depart));
    if (!joueurs.length) fail('La liste des joueurs est vide.');
    if (!(depart >= 1)) fail('Nombre de skegs invalide.');
    db.joueurs = joueurs; db.config.depart = depart;
    if (a.newPin) db.config.pin = String(a.newPin).trim();
    if (a.newCodeSecret) db.config.codeSecret = String(a.newCodeSecret).trim();
    return;
  }
  fail('Action inconnue.');
}
/* ===================== Kahoot : quiz en direct ===================== */
var KH_PREP = 4000, KH_REP = 8000, KH_LOBBY_TTL = 45 * 60000, KH_PRIX = [300, 150, 75], KH_DUREES = [10, 20, 30, 60];
function khInit_(db, now) {
  db.kh = db.kh || {}; db.kh.quiz = db.kh.quiz || []; db.kh.parties = db.kh.parties || [];
  db.kh.parties.forEach(function (p) { khAvance_(p, now); });
}
function khActive_(db) { return db.kh.parties.filter(function (p) { return p.statut === 'lobby' || p.statut === 'jeu'; })[0] || null; }
function khAvance_(p, now) {
  if (p.statut === 'lobby') { if (now - p.ts > KH_LOBBY_TTL) { p.statut = 'annule'; p.fin = p.ts + KH_LOBBY_TTL; } return; }
  if (p.statut !== 'jeu') return;
  for (var g = 0; g < 1000; g++) {
    var q = p.qs[p.qi];
    if (p.phase === 'prep') {
      if (now < p.ph + KH_PREP) return;
      p.phase = 'q'; p.ph += KH_PREP; p.tq[p.qi] = p.ph; continue;
    }
    if (p.phase === 'q') {
      var fin = p.ph + q.d * 1000, R = p.rep[p.qi] || {}, n = 0, last = 0;
      for (var j in R) { n++; if (R[j].ts > last) last = R[j].ts; }
      if (p.joueurs.length && n >= p.joueurs.length) fin = Math.min(fin, last);
      if (now < fin) return;
      p.phase = 'rep'; p.ph = fin; continue;
    }
    if (p.phase === 'rep') {
      if (now < p.ph + KH_REP) return;
      if (p.qi < p.qs.length - 1) { p.qi++; p.phase = 'prep'; p.ph += KH_REP; continue; }
      p.statut = 'fini'; p.fin = p.ph + KH_REP; khPodium_(p); return;
    }
    return;
  }
}
/* Points façon Kahoot : 1000 si réponse immédiate, 500 au gong */
function khPts_(p, qi, r) {
  var q = p.qs[qi];
  if (!r || r.c !== q.ok || !p.tq[qi]) return 0;
  var t = Math.max(0, Math.min(1, (r.ts - p.tq[qi]) / (q.d * 1000)));
  return Math.round(1000 * (1 - t / 2));
}
function khScores_(p) {
  var S = {}, n = p.statut === 'fini' ? p.qs.length : (p.statut === 'jeu' ? p.qi + (p.phase === 'rep' ? 1 : 0) : 0);
  p.joueurs.forEach(function (j) { S[j] = { j: j, s: 0, bons: 0, tps: 0, der: 0 }; });
  for (var i = 0; i < n; i++) {
    var R = p.rep[i] || {};
    p.joueurs.forEach(function (j) {
      var r = R[j], pt = khPts_(p, i, r);
      S[j].s += pt; if (pt) S[j].bons++;
      S[j].tps += r && p.tq[i] ? r.ts - p.tq[i] : p.qs[i].d * 1000;
      if (i === n - 1) S[j].der = pt;
    });
  }
  return Object.keys(S).map(function (k) { return S[k]; }).sort(function (a, b) { return b.s - a.s || a.tps - b.tps; });
}
function khPodium_(p) {
  p.podium = khScores_(p).filter(function (x) { return x.s > 0; }).slice(0, 3).map(function (x, i) { return { j: x.j, s: x.s, prix: (p.prix || [])[i] || 0 }; });
}
function khGains_(db, cb) {
  ((db.kh && db.kh.parties) || []).forEach(function (p) { if (p.statut === 'fini') (p.podium || []).forEach(function (x) { if (x.prix) cb(x.j, x.prix, p); }); });
}
function khVue_(db, now, moi) {
  khInit_(db, now);
  var act = khActive_(db), fini = db.kh.parties.filter(function (p) { return p.statut === 'fini'; }).sort(function (a, b) { return b.fin - a.fin; });
  var p = act || (fini[0] && now - fini[0].fin < 30 * 60000 ? fini[0] : null), c = null;
  if (p) {
    c = { id: p.id, titre: p.titre, statut: p.statut, joueurs: p.joueurs, n: p.qs.length, prix: p.prix, ts: p.ts, fin: p.fin || 0, podium: p.podium || [] };
    if (p.statut === 'jeu') {
      var q = p.qs[p.qi], R = p.rep[p.qi] || {};
      c.qi = p.qi; c.phase = p.phase; c.ph = p.ph; c.tq = p.tq[p.qi] || 0;
      c.fin = p.phase === 'prep' ? p.ph + KH_PREP : p.phase === 'q' ? p.ph + q.d * 1000 : p.ph + KH_REP;
      c.q = { t: q.t, q: q.q, img: q.img || '', ch: p.phase === 'prep' ? [] : q.ch, d: q.d };
      c.repondu = Object.keys(R).length;
      if (moi && R[moi]) c.moi = { c: R[moi].c };
      if (p.phase === 'rep') {
        c.q.ok = q.ok; c.dist = q.ch.map(function (x, i) { var k = 0; for (var j in R) if (R[j].c === i) k++; return k; });
        if (c.moi) c.moi.pts = khPts_(p, p.qi, R[moi]);
      }
    }
    c.classement = khScores_(p).map(function (x) { return { j: x.j, s: x.s, bons: x.bons, der: x.der }; });
  }
  return {
    partie: c, prep: KH_PREP, rep: KH_REP, prixDef: KH_PRIX, durees: KH_DUREES,
    quiz: db.kh.quiz.map(function (q) { return { id: q.id, titre: q.titre, n: q.qs.length }; }),
    hist: fini.slice(0, 6).map(function (x) { return { id: x.id, titre: x.titre, fin: x.fin, n: x.joueurs.length, podium: x.podium || [] }; })
  };
}
function khQuizLu_(q) {
  var fail = function (m) { throw new Error(m); };
  var titre = String(q && q.titre || '').trim().slice(0, 60);
  if (!titre) fail('Donne un titre au quiz.');
  var qs = (q.qs || []).map(function (x, i) {
    var n = 'Question ' + (i + 1) + ' : ';
    var t = x.t === 'vf' ? 'vf' : 'qcm', txt = String(x.q || '').trim().slice(0, 200);
    if (!txt) fail(n + 'il manque l\'énoncé.');
    var ch = t === 'vf' ? ['Vrai', 'Faux'] : (x.ch || []).map(function (c) { return String(c || '').trim().slice(0, 80); });
    if (t === 'qcm' && (ch.length < 2 || ch.length > 4 || ch.some(function (c) { return !c; }))) fail(n + 'il faut 2 à 4 réponses remplies.');
    var ok = Math.floor(Number(x.ok));
    if (!(ok >= 0 && ok < ch.length)) fail(n + 'choisis la bonne réponse.');
    var d = Number(x.d); if (KH_DUREES.indexOf(d) < 0) d = 20;
    var img = String(x.img || '').replace(/[^a-z0-9]/gi, '').slice(0, 40);
    return { t: t, q: txt, img: img, ch: ch, ok: ok, d: d };
  });
  if (!qs.length) fail('Ajoute au moins une question.');
  if (qs.length > 50) fail('50 questions maximum.');
  return { titre: titre, qs: qs };
}
function khAction_(db, a, now) {
  var fail = function (m) { throw new Error(m); };
  var admin = function () { if (String(a.pin || '') !== String(db.config.pin)) fail('Code admin incorrect.'); };
  var K = db.kh, act = khActive_(db);
  var trouve = function () { var p = K.parties.filter(function (x) { return x.id === a.id; })[0]; if (!p) fail('Cette partie n\'existe plus.'); return p; };
  if (a.action === 'kh_quiz_save') {
    admin(); var v = khQuizLu_(a.quiz || {});
    var ex = a.quiz.id && K.quiz.filter(function (x) { return x.id === a.quiz.id; })[0];
    if (ex) { ex.titre = v.titre; ex.qs = v.qs; ex.maj = now; }
    else { if (K.quiz.length >= 60) fail('60 quiz maximum.'); K.quiz.push({ id: uid_('k'), titre: v.titre, qs: v.qs, ts: now, maj: now }); }
    return;
  }
  if (a.action === 'kh_quiz_suppr') { admin(); K.quiz = K.quiz.filter(function (x) { return x.id !== a.id; }); return; }
  if (a.action === 'kh_lancer') {
    admin();
    if (act) fail('Une partie est déjà en cours.');
    var qz = K.quiz.filter(function (x) { return x.id === a.quizId; })[0];
    if (!qz) fail('Ce quiz n\'existe plus.');
    var prix = [0, 1, 2].map(function (i) { var v2 = Math.floor(Number((a.prix || [])[i]) || 0); if (v2 < 0 || v2 > 100000) fail('Récompense invalide.'); return v2; });
    K.parties.push({ id: uid_('kp'), quizId: qz.id, titre: qz.titre, qs: JSON.parse(JSON.stringify(qz.qs)), prix: prix, statut: 'lobby', joueurs: [], rep: {}, tq: [], qi: 0, phase: '', ph: 0, ts: now, fin: 0, podium: [] });
    if (K.parties.length > 60) K.parties = K.parties.slice(-50);
    return;
  }
  if (a.action === 'kh_rejoindre') {
    if (db.joueurs.indexOf(a.joueur) < 0) fail('Choisis d\'abord ton nom.');
    var p1 = trouve();
    if (p1.statut !== 'lobby' && p1.statut !== 'jeu') fail('Cette partie est terminée.');
    if (p1.joueurs.indexOf(a.joueur) < 0) p1.joueurs.push(a.joueur);
    return;
  }
  if (a.action === 'kh_quitter') {
    var p5 = trouve();
    if (p5.statut !== 'lobby') fail('La partie a déjà commencé.');
    p5.joueurs = p5.joueurs.filter(function (j) { return j !== a.joueur; });
    return;
  }
  if (a.action === 'kh_demarrer') {
    admin(); var p2 = trouve();
    if (p2.statut !== 'lobby') fail('Cette partie a déjà commencé.');
    if (!p2.joueurs.length) fail('Personne n\'a encore rejoint la partie.');
    p2.statut = 'jeu'; p2.qi = 0; p2.phase = 'prep'; p2.ph = now; p2.debut = now;
    return;
  }
  if (a.action === 'kh_repondre') {
    var p3 = trouve();
    if (p3.joueurs.indexOf(a.joueur) < 0) fail('Rejoins la partie pour répondre.');
    if (p3.statut === 'jeu' && p3.phase === 'prep' && p3.qi === Number(a.qi)) fail('Attends que les réponses s\'affichent.');
    if (p3.statut !== 'jeu' || p3.phase !== 'q' || p3.qi !== Number(a.qi)) fail('Trop tard pour cette question !');
    var R = p3.rep[p3.qi] = p3.rep[p3.qi] || {};
    if (R[a.joueur]) fail('Tu as déjà répondu.');
    var c = Math.floor(Number(a.c));
    if (!(c >= 0 && c < p3.qs[p3.qi].ch.length)) fail('Réponse invalide.');
    R[a.joueur] = { c: c, ts: now };
    khAvance_(p3, now);
    return;
  }
  if (a.action === 'kh_annuler') {
    admin(); var p4 = trouve();
    if (p4.statut !== 'lobby' && p4.statut !== 'jeu') fail('Cette partie est déjà terminée.');
    p4.statut = 'annule'; p4.fin = now;
    return;
  }
  if (a.action === 'kh_partie_suppr') { admin(); trouve(); K.parties = K.parties.filter(function (x) { return x.id !== a.id; }); return; }
  fail('Action inconnue.');
}
/* ===== Fin de la logique commune ===== */

export { applyAction, cfgJeux_, publicState, khVue_ };
