import { firebaseConfig } from "./config.js";
import * as Soiree from "../soiree.js";
import { Q } from "./questions.js";

/* Fourchette : une question dont la réponse est un nombre. Chacun donne une fourchette (entre … et …) en secret.
   Ceux dont la fourchette contient la bonne réponse se partagent 100 points : plus elle est serrée, plus la part est grosse. */
const FB = "https://www.gstatic.com/firebasejs/10.12.2/";
const QR_LIB = "https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js";
const LEVELS = [
  { id: 1, name: "Facile", desc: "Des chiffres qu'on a déjà croisés" },
  { id: 2, name: "Moyen", desc: "Il va falloir réfléchir" },
  { id: 3, name: "Difficile", desc: "Pour les curieux" },
  { id: 4, name: "Expert", desc: "Même Wikipédia hésite" }
];
const THEMES = [
  { id: "geo", name: "Géo & voyages" }, { id: "histoire", name: "Histoire" }, { id: "sciences", name: "Sciences & nature" },
  { id: "corps", name: "Corps humain" }, { id: "sport", name: "Sport" }, { id: "culture", name: "Cinéma, musique & jeux" },
  { id: "bouffe", name: "Bouffe & boissons" }, { id: "quotidien", name: "Vie quotidienne" }
];
const TIMERS = [0, 30, 45, 60];
const POT = 100;
const MAX_N = 1e15;
const COLORS = ["#D93A26","#2F62D0","#18825A","#7C47CC","#B86400","#C2307C","#0F7C8F","#5E5C17","#8C3B1F","#3D4A63"];
const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const K = "fct";
const ROOM_MAX_IDLE_MS = 24 * 3600 * 1000;

const app = document.getElementById("app");
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const rid = () => Math.random().toString(36).slice(2, 10);
const rand = n => { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] % n; };
const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = rand(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const safeColor = c => COLORS.includes(c) ? c : COLORS[0];
const nice = t => esc(t).replace(/ ([?!:»])/g, " $1").replace(/« /g, "« ");
const plural = (n, w) => `${n} ${w}${n > 1 ? "s" : ""}`;
const genCode = () => Array.from({ length: 4 }, () => CODE_CHARS[rand(CODE_CHARS.length)]).join("");
const normCode = c => String(c || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 4);
const hashCode = () => { const c = normCode(location.hash.slice(1).split("-")[0]); return c.length === 4 ? c : ""; };
const hashIsTv = () => /-tv$/i.test(location.hash);
const store = {
  get(k) { try { return localStorage.getItem(K + "-" + k); } catch { return null; } },
  set(k, v) { if (Soiree.replaying) return; try { v == null ? localStorage.removeItem(K + "-" + k) : localStorage.setItem(K + "-" + k, v); } catch {} },
  json(k, d) { try { return JSON.parse(this.get(k) || "null") ?? d; } catch { return d; } }
};
const names = list => {
  const ns = list.map(p => p.nick);
  return ns.length <= 1 ? ns.join("") : ns.slice(0, -1).join(", ") + " et " + ns[ns.length - 1];
};
const hashInt = s => { let h = 5381; for (const c of String(s)) h = (h * 33 + c.codePointAt(0)) >>> 0; return h; };
const qkey = t => hashInt(t).toString(36);
const tsMs = ts => ts && ts.toMillis ? ts.toMillis() : (typeof ts === "number" ? ts : 0);
const cleanLevels = l => { const out = [...new Set((Array.isArray(l) ? l : []).map(Number).filter(x => x >= 1 && x <= 4))].sort(); return out.length ? out : [1, 2]; };

/* ---------- numbers ---------- */
// A year shows as is (1789); everything else with French thousands spaces (1 665).
const fmt = (n, unit) => unit === "" ? String(n) : Number(n).toLocaleString("fr-FR");
const withUnit = (n, unit) => fmt(n, unit) + (unit ? " " + unit : "");
/* What a player types: "1665", "1 665", "1.665", "2,5 M", "10k", "3 milliards", "330 m". Always a whole number, never negative.
   A capital M means million; any other word after the number is a unit and is ignored ("330 m" is 330). */
function parseNum(raw) {
  const s = String(raw ?? "").trim().replace(/[\s  ']/g, "");
  const m = s.match(/^(\d[\d.,]*|[.,]\d+)(.*)$/);
  if (!m) return null;
  let num = m[1].replace(/[.,]$/, "");
  const rest = m[2], low = rest.toLowerCase();
  const mult = /^(milliards?|mds?)$/.test(low) ? 1e9 : rest === "M" || /^(millions?|mio)$/.test(low) ? 1e6 : /^(k|mille)$/.test(low) ? 1e3 : 1;
  if (/^\d{1,3}([.,]\d{3})+$/.test(num) && mult === 1) num = num.replace(/[.,]/g, "");
  num = num.replace(",", ".");
  if (!/^(\d+(\.\d+)?|\.\d+)$/.test(num)) return null;
  const v = Math.round(parseFloat(num) * mult);
  return Number.isFinite(v) && v >= 0 && v <= MAX_N ? v : null;
}

/* ---------- the deck ---------- */
const ITEMS = Q.map(([l, th, t, a, u, n]) => ({ t, a, u, l, th, ...(n ? { n } : {}) }));
const themeName = id => THEMES.find(t => t.id === id)?.name || "";
function levelItems(levels, themes) {
  return ITEMS.filter(it => levels.includes(it.l) && (!themes.length || themes.includes(it.th)));
}
function themeCounts(levels) {
  const c = {};
  for (const it of ITEMS) if (levels.includes(it.l)) c[it.th] = (c[it.th] || 0) + 1;
  return c;
}
const poolSize = (levels, themes, maison, customs) => levelItems(levels, themes).length + (maison ? customs.length : 0);
/* Every house question gets played, so the count never goes below them; 0 means the whole pool. */
function dealSize(levels, themes, maison, customs, count) {
  const size = poolSize(levels, themes, maison, customs), house = maison ? customs.length : 0;
  return count > 0 ? Math.min(size, Math.max(count, house)) : size;
}
/* Questions already asked (on this phone or in this room) go to the back of the pile. */
function seenLocal() { return new Set(store.json("seen", [])); }
function markSeen(keys) {
  const s = seenLocal();
  keys.forEach(k => { s.delete(k); s.add(k); });
  store.set("seen", JSON.stringify([...s].slice(-2000)));
}
function buildDeck(levels, themes, maison, customs, count, seen = new Set()) {
  const items = levelItems(levels, themes);
  const fresh = shuffle(items.filter(it => !seen.has(qkey(it.t)))), old = shuffle(items.filter(it => seen.has(qkey(it.t))));
  const house = maison ? customs.map(c => ({ t: c.t, a: c.a, u: c.u || "", l: "m", ...(c.by ? { by: c.by } : {}) })) : [];
  const want = dealSize(levels, themes, maison, customs, count);
  const out = [...house, ...fresh, ...old].slice(0, Math.max(want, house.length));
  // Easy questions first, so the game warms up; house questions come mid-game.
  return shuffle(out).sort((x, y) => (x.l === "m" ? 2.5 : x.l) - (y.l === "m" ? 2.5 : y.l));
}

/* ---------- scoring ----------
   Only the ranges that hold the answer score. They share POT points in proportion to 1 / (number of values they cover):
   a range twice as narrow takes twice as many points. Rounded so the total is always exactly POT. */
function scoreRound(item, gm, players) {
  const rows = players.filter(p => gm[p.id] && !(item.by && p.id === item.by)).map(p => {
    const { lo, hi } = gm[p.id];
    const hit = lo <= item.a && item.a <= hi;
    return { p, lo, hi, hit, exact: hit && lo === hi, off: hit ? 0 : item.a < lo ? lo - item.a : item.a - hi, w: hit ? 1 / (hi - lo + 1) : 0, pts: 0 };
  });
  const W = rows.reduce((s, r) => s + r.w, 0);
  if (W > 0) {
    const raw = rows.map(r => POT * r.w / W);
    rows.forEach((r, i) => { r.pts = Math.floor(raw[i]); });
    let left = POT - rows.reduce((s, r) => s + r.pts, 0);
    rows.map((r, i) => ({ r, f: raw[i] - r.pts })).filter(x => x.r.hit).sort((a, b) => b.f - a.f || (a.r.hi - a.r.lo) - (b.r.hi - b.r.lo))
      .forEach(x => { if (left > 0) { x.r.pts++; left--; } });
  }
  rows.sort((a, b) => b.pts - a.pts || (b.hit - a.hit) || a.off - b.off || (a.hi - a.lo) - (b.hi - b.lo));
  return rows;
}
function totals(players, rounds) {
  const T = Object.fromEntries(players.map(p => [p.id, { p, pts: 0, hits: 0, answered: 0, exact: 0, best: 0, ratios: [] }]));
  for (const { item, gm } of rounds) {
    for (const r of scoreRound(item, gm, players)) {
      const s = T[r.p.id]; if (!s) continue;
      s.pts += r.pts; s.answered++; s.best = Math.max(s.best, r.pts);
      if (r.hit) s.hits++;
      if (r.exact) s.exact++;
      s.ratios.push((r.hi + 1) / (r.lo + 1));
    }
  }
  return Object.values(T).sort((a, b) => b.pts - a.pts || b.hits - a.hits);
}

/* ---------- state ---------- */
const M = {
  mode: "boot", me: null, code: null, tv: false,
  room: null, roomReady: false, players: [], playersReady: false, guesses: [], customs: [],
  pending: null, renaming: false, handover: false, showQR: false, err: "", flash: "", busy: false, fatal: "",
  offline: false, offlineSince: 0, installEvt: null,
  local: null, drafts: { nick: store.get("nick") || "", code: hashCode() }
};
const isMod = () => !M.tv && !!M.room && M.room.hostUid === M.me;
const inRoom = () => !M.tv && M.players.some(p => p.id === M.me);

/* ---------- presence ---------- */
const HEARTBEAT_MS = 25000, HOST_AWAY_MS = 70000, PLAYER_AWAY_MS = 90000;
let skew = 0, lastHb = 0, mySeen = 0;
const serverNow = () => Date.now() - skew;
const awayFor = p => !p ? Infinity : p.id === M.me ? 0 : serverNow() - tsMs(p.seen);
const isOnline = p => awayFor(p) < PLAYER_AWAY_MS;
const hostPlayer = () => M.players.find(p => p.id === M.room?.hostUid);
function heartbeat() {
  if (Soiree.replaying) return;
  if (M.mode !== "room" || !M.code || !inRoom()) return;
  lastHb = Date.now();
  F.updateDoc(rPlayer(M.code, M.me), { seen: F.serverTimestamp() }).catch(() => {});
}
setInterval(heartbeat, HEARTBEAT_MS);
setInterval(() => { if (M.mode === "room") { render(); if (isMod()) hostSync(); } }, 1000);

/* ---------- Firebase ---------- */
let F = null, DB = null, AUTH = null;
async function loadFirebase() {
  const [appMod, authMod, fsMod] = await Promise.all([
    import(FB + "firebase-app.js"), import(FB + "firebase-auth.js"), import(FB + "firebase-firestore.js")
  ]);
  const fbApp = appMod.getApps()[0] || appMod.initializeApp(firebaseConfig);
  AUTH = authMod.getAuth(fbApp);
  DB = fsMod.getFirestore(fbApp);
  Soiree.useEmulators(authMod, AUTH, fsMod, DB);
  F = { ...fsMod, signInAnonymously: authMod.signInAnonymously };
}
const COL = "fcRooms";
const rRoom = code => F.doc(DB, COL, code);
const rPlayer = (code, id) => F.doc(DB, COL, code, "players", id);
const cPlayers = code => F.collection(DB, COL, code, "players");
const rGuess = (code, id) => F.doc(DB, COL, code, "guesses", id);
const cGuesses = code => F.collection(DB, COL, code, "guesses");
const cCustom = code => F.collection(DB, COL, code, "custom");
const rCustom = (code, id) => F.doc(DB, COL, code, "custom", id);

let subs = [], gameSubs = [];
function leaveSubs() { [...subs, ...gameSubs].forEach(u => u()); subs = []; gameSubs = []; }
function onErr(e) {
  M.err = e && e.code === "permission-denied" ? "Accès refusé à cette partie." : "Connexion à la partie perdue. Recharge la page.";
  render();
}
function subGame() {
  gameSubs.forEach(u => u()); gameSubs = [];
  M.guesses = [];
  const g = M.room?.gameId;
  if (!g) return;
  gameSubs.push(F.onSnapshot(F.query(cGuesses(M.code), F.where("gameId", "==", g)), q => {
    M.guesses = q.docs.map(d => d.data()); render(); if (isMod()) hostSync();
  }, onErr));
}
function enterRoom(code, tv = false) {
  Soiree.roomEntered(code, tv);
  leaveSubs();
  Object.assign(M, { mode: "room", tv, code, room: null, roomReady: false, players: [], playersReady: false, guesses: [], customs: [], pending: null, renaming: false, handover: false, offline: false });
  if (!tv) store.set("room", code);
  try { history.replaceState(null, "", "#" + code + (tv ? "-tv" : "")); } catch {}
  subs.push(F.onSnapshot(rRoom(code), { includeMetadataChanges: true }, s => {
    if (!s.exists()) {
      if (s.metadata.fromCache) return;
      M.err = "Cette partie n'existe plus."; exitRoom(); return;
    }
    if (s.metadata.fromCache && !M.offline) M.offlineSince = Date.now();
    M.offline = s.metadata.fromCache;
    const prev = M.room?.gameId, prevRound = M.room?.round;
    M.room = s.data(); M.roomReady = true;
    if (M.room.gameId !== prev) subGame();
    if (prevRound !== undefined && M.room.round !== prevRound) { M.err = ""; M.drafts.lo = ""; M.drafts.hi = ""; }
    if (M.pending && (M.pending.g !== M.room.gameId || M.pending.r !== M.room.round)) M.pending = null;
    if (isMod()) { rememberHosted(code); hostSync(); }
    render();
  }, onErr));
  subs.push(F.onSnapshot(cPlayers(code), q => {
    M.players = q.docs.map(d => { const x = d.data({ serverTimestamps: "estimate" }); return { id: d.id, ...x, nick: String(x.nick || "?").slice(0, 18) }; })
      .sort((a, b) => (a.joinedAt || 0) - (b.joinedAt || 0));
    M.playersReady = true;
    const mine = q.docs.find(d => d.id === M.me), stamp = mine && !mine.metadata.hasPendingWrites && mine.data().seen;
    if (stamp && stamp.toMillis() !== mySeen) {
      if (mySeen && Date.now() - lastHb < 5000) skew = Date.now() - stamp.toMillis();
      mySeen = stamp.toMillis();
    }
    if (inRoom() && Date.now() - lastHb > HEARTBEAT_MS) heartbeat();
    if (isMod()) hostSync();
    render();
  }, onErr));
  subs.push(F.onSnapshot(cCustom(code), q => {
    M.customs = q.docs.map(d => { const x = d.data(); return { id: d.id, t: String(x.text || "").slice(0, 160), a: +x.a || 0, u: String(x.u || "").slice(0, 24), by: x.by || "", at: x.at || 0 }; })
      .filter(c => c.t).sort((a, b) => a.at - b.at);
    if (isMod()) hostSync();
    render();
  }, onErr));
  render();
}
function exitRoom() {
  leaveSubs();
  Object.assign(M, { mode: "home", tv: false, code: null, room: null, players: [], guesses: [], customs: [], pending: null });
  store.set("room", null);
  try { history.replaceState(null, "", location.pathname + location.search); } catch {}
  render();
}
async function joinRoom(code, nick) {
  const ps = await F.getDocs(cPlayers(code));
  const mine = ps.docs.find(d => d.id === M.me);
  lastHb = Date.now();
  if (mine) { await F.updateDoc(rPlayer(code, M.me), { nick, seen: F.serverTimestamp() }); return; }
  const used = new Set(ps.docs.map(d => d.data().color));
  const fav = Soiree.color();
  const color = fav && !used.has(fav) ? fav : COLORS.find(c => !used.has(c)) || COLORS[ps.size % COLORS.length];
  await F.setDoc(rPlayer(code, M.me), { nick, color, joinedAt: Date.now(), seen: F.serverTimestamp() });
}
const freshGame = () => ({ gameId: rid(), phase: "lobby", round: 0, deck: [], revealed: 0, skipped: [], paused: false });
const freshRoom = () => ({ ...freshGame(), levels: [1, 2], themes: [], count: 10, maison: true, apero: false, timer: 0, played: [] });
const patchRoom = p => F.updateDoc(rRoom(M.code), { ...p, touchedAt: F.serverTimestamp() });
const roomCustoms = () => M.customs.map(c => ({ t: c.t, a: c.a, u: c.u, by: c.by }));

/* ---------- moderator's page: automatic steps ---------- */
let hostBusy = false;
async function hostSync() {
  if (Soiree.replaying) return;
  const r = M.room;
  if (!isMod() || hostBusy || !r || r.phase !== "play" || r.paused) return;
  const round = r.round || 1, deck = r.deck || [];
  // House questions added after the start go into the questions not asked yet.
  if (r.maison) {
    const inDeck = new Set(deck.filter(it => it.l === "m").map(it => it.t));
    const missing = roomCustoms().filter(c => !inDeck.has(c.t)).map(c => ({ t: c.t, a: c.a, u: c.u, l: "m", by: c.by }));
    if (missing.length) {
      hostBusy = true;
      try { await patchRoom({ deck: [...deck.slice(0, round), ...shuffle([...deck.slice(round), ...missing])] }); } catch {}
      hostBusy = false;
      return;
    }
  }
  if (r.revealed !== round && (everyoneAnswered(round) || timeLeft(r) === 0)) {
    hostBusy = true;
    try { await reveal(); } catch {}
    hostBusy = false;
  }
}
const currentItem = (r = M.room) => (r?.deck || [])[(r?.round || 1) - 1] || { t: "…", a: 0, u: "", l: 1 };
/* Who has to answer: everyone at the table who is still there, except the author of a house question. */
const answerers = item => M.players.filter(p => !(item.by && p.id === item.by));
function everyoneAnswered(round) {
  const gm = guessMap(round), item = (M.room?.deck || [])[round - 1] || {};
  const present = answerers(item).filter(isOnline);
  return present.length > 0 && Object.keys(gm).length > 0 && present.every(p => gm[p.id]);
}
function timeLeft(r) {
  if (!r.timer || !r.roundAt || r.revealed === r.round) return null;
  const end = tsMs(r.roundAt) + r.timer * 1000;
  const now = r.paused ? tsMs(r.pausedAt) || serverNow() : serverNow();
  return Math.max(0, Math.ceil((end - now) / 1000));
}
function reveal() {
  const r = M.room, item = currentItem(r);
  const key = item && item.l !== "m" ? qkey(item.t) : null;
  if (key) markSeen([key]);
  return patchRoom({ revealed: r.round, revealedAt: F.serverTimestamp(), ...(key ? { played: F.arrayUnion(key) } : {}) });
}
function guessMap(round) {
  const ids = new Set(M.players.map(p => p.id)), gm = {};
  for (const g of M.guesses) if (g.round === round && ids.has(g.uid)) gm[g.uid] = { lo: +g.lo, hi: +g.hi };
  const pv = M.pending;
  if (pv && M.room && pv.g === M.room.gameId && pv.r === round && ids.has(M.me)) gm[M.me] = { lo: pv.lo, hi: pv.hi };
  return gm;
}

/* ---------- cleanup: rooms this phone created, unused for a day ---------- */
function rememberHosted(code) {
  const list = store.json("hosted", []);
  if (!list.includes(code)) { list.push(code); store.set("hosted", JSON.stringify(list.slice(-30))); }
}
async function cleanupOldRooms() {
  const keep = [];
  for (const code of store.json("hosted", [])) {
    try {
      const s = await F.getDoc(rRoom(code));
      if (!s.exists()) continue;
      const r = s.data();
      const last = Math.max(tsMs(r.touchedAt), tsMs(r.createdAt));
      if (r.hostUid !== M.me || code === M.code || Date.now() - last < ROOM_MAX_IDLE_MS) { if (r.hostUid === M.me) keep.push(code); continue; }
      for (const sub of ["guesses", "custom", "players"]) {
        for (const d of (await F.getDocs(F.collection(DB, COL, code, sub))).docs) await F.deleteDoc(d.ref);
      }
      await F.deleteDoc(rRoom(code));
    } catch { keep.push(code); }
  }
  store.set("hosted", JSON.stringify(keep));
}

/* ---------- profile, kept on this phone (and in the account) ---------- */
function profile() {
  return { games: 0, wins: 0, rounds: 0, hits: 0, exact: 0, points: 0, best: 0, titles: {}, recorded: [], ...store.json("profile", {}) };
}
function saveProfile(p) { store.set("profile", JSON.stringify(p)); Soiree.statsSaved(p); }
function recordGame(gameId, players, rounds, titles) {
  const p = profile();
  if (!gameId || p.recorded.includes(gameId) || !players.some(x => x.id === M.me) || !rounds.length) return;
  const T = totals(players, rounds), mine = T.find(s => s.p.id === M.me);
  if (!mine || !mine.answered) return;
  p.games++;
  if (T[0].pts > 0 && T[0].pts === mine.pts) p.wins++;
  p.rounds += mine.answered; p.hits += mine.hits; p.exact += mine.exact; p.points += mine.pts;
  p.best = Math.max(p.best, mine.pts);
  const t = titles[M.me];
  if (t) p.titles[t.title] = (p.titles[t.title] || 0) + 1;
  p.recorded = [...p.recorded, gameId].slice(-50);
  saveProfile(p);
}
const topOf = obj => Object.entries(obj || {}).sort((a, b) => b[1] - a[1])[0];

/* ---------- end-of-game titles ---------- */
const median = a => { const s = a.slice().sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; };
const TITLE_RULES = [
  { label: "Dans le mille", w: 5, score: s => s.exact, why: s => `la réponse exacte ${s.exact > 1 ? s.exact + " fois" : "une fois"}` },
  { label: "Œil de lynx", w: 3, score: s => s.answered >= 3 && s.hits / s.answered >= .5 && median(s.ratios) < 1.6 ? 2 - median(s.ratios) + s.hits / 10 : 0, why: s => `des fourchettes serrées, et justes ${s.hits} fois` },
  { label: "Toujours dans le coup", w: 2, score: s => s.answered >= 3 && s.hits / s.answered >= .7 ? s.hits / s.answered : 0, why: s => `${s.hits} bonnes fourchettes sur ${s.answered}` },
  { label: "Prudent comme un notaire", w: 2, score: s => s.answered >= 3 && median(s.ratios) >= 4 ? Math.log(median(s.ratios)) : 0, why: () => "des fourchettes larges comme une autoroute" },
  { label: "Tête brûlée", w: 2, score: s => s.answered >= 3 && s.hits / s.answered <= .3 && median(s.ratios) < 1.5 ? 1 : 0, why: () => "tout ou rien, surtout rien" },
  { label: "À côté de la plaque", w: 1, score: s => s.answered >= 3 && s.hits === 0 ? 1 : 0, why: () => "aucune bonne fourchette" },
  { label: "Gros coup", w: 1.5, score: s => s.best >= 80 ? s.best / 100 : 0, why: s => `${s.best} points d'un coup` }
];
function computeTitles(players, rounds) {
  const T = totals(players, rounds);
  const cands = [];
  for (const s of T) for (const rule of TITLE_RULES) {
    const sc = rule.score(s);
    if (sc > 0) cands.push({ uid: s.p.id, label: rule.label, title: rule.label, why: rule.why(s), score: sc * rule.w });
  }
  cands.sort((a, b) => b.score - a.score);
  const out = {}, used = new Set();
  for (const c of cands) if (!out[c.uid] && !used.has(c.label)) { out[c.uid] = { title: c.title, why: c.why }; used.add(c.label); }
  for (const p of players) if (!out[p.id]) out[p.id] = { title: "Estimateur du dimanche", why: "a tenté sa chance" };
  return out;
}

/* ---------- shared pieces ---------- */
function av(p, cls = "") {
  const ini = (p.nick || "?").trim().charAt(0) || "?";
  return `<span class="av ${cls}" style="background:${safeColor(p.color)}" aria-hidden="true">${esc(ini)}</span>`;
}
function chip(p, extra = "", cls = "") {
  const room = M.mode === "room" && M.room;
  const mod = room && p.id === M.room.hostUid, away = room && p.id !== M.me && !isOnline(p);
  return `<span class="chip ${cls} ${away ? "dim" : ""}">${av(p)}<span class="nm">${esc(p.nick)}</span>${mod ? `<span class="tag">modo</span>` : ""}${away ? `<span class="tag off">absent</span>` : ""}${extra}</span>`;
}
function header(big, badge = "") {
  return `<header class="top ${big ? "big" : ""}"><h1 class="logo">Fourchette<span class="tine" aria-hidden="true">↔</span></h1>${badge ? `<span class="badge">${esc(badge)}</span>` : ""}</header>`;
}
function errBox() {
  return (M.err ? `<div class="err" role="alert">${esc(M.err)}</div>` : "") + (M.flash ? `<div class="note" role="status">${esc(M.flash)}</div>` : "");
}
function dots(l) { return `<span class="heat" aria-hidden="true">${[1, 2, 3, 4].map(i => `<i class="${i <= l ? "f" + l : ""}"></i>`).join("")}</span>`; }
function levelPicker(levels, act) {
  return `<div class="levels">${LEVELS.map(L =>
    `<button class="lvl ${levels.includes(L.id) ? "cur" : ""}" data-act="${act}" data-id="${L.id}" aria-pressed="${levels.includes(L.id)}">
      ${dots(L.id)}<b>${L.name}</b><small>${L.desc}</small></button>`).join("")}</div>
    <p class="hint left">Choisis un ou plusieurs niveaux : les questions faciles passent en premier.</p>`;
}
function themePicker(levels, themes, act) {
  const counts = themeCounts(levels);
  return `<div class="label">Thèmes</div>
    <div class="chips">
      <button class="pill" data-act="${act}" data-id="" aria-pressed="${!themes.length}">Tous</button>
      ${THEMES.map(th => `<button class="pill" data-act="${act}" data-id="${th.id}" aria-pressed="${themes.includes(th.id)}">${th.name} <small>${counts[th.id] || 0}</small></button>`).join("")}
    </div>`;
}
const sliderLabel = (v, size) => v >= size ? `Toutes · ${size}` : plural(v, "question");
function countSlider(count, size, id) {
  if (!size) return `<p class="hint left">Aucune question avec ces thèmes à ce niveau.</p>`;
  const min = Math.min(3, size), v = count && count < size ? Math.max(count, min) : size;
  const pct = size > min ? Math.round((v - min) / (size - min) * 100) : 100;
  return `<div class="slider">
    <div class="sl-top"><span class="label">Nombre de questions</span><output id="${id}-out" class="sl-val">${sliderLabel(v, size)}</output></div>
    <input type="range" id="${id}" data-count="${id}" min="${min}" max="${size}" step="1" value="${v}" style="--p:${pct}%" aria-label="Nombre de questions">
    <div class="sl-scale"><span>${min}</span><span>Toutes</span></div>
  </div>`;
}
function sw(on, act, title, sub) {
  return `<button class="switch" data-act="${act}" aria-pressed="${!!on}"><span class="knob"></span><span><b>${title}</b><br><small>${sub}</small></span></button>`;
}
function settingsPanel(o) {
  const size = poolSize(o.levels, o.themes, o.maison, o.customs);
  const a = o.acts;
  return `<section class="panel">
    <div class="label">Niveaux</div>
    ${levelPicker(o.levels, a.level)}
    ${themePicker(o.levels, o.themes, a.theme)}
    ${countSlider(o.count, size, a.count)}
  </section>
  <section class="panel">
    <div class="label">Options</div>
    ${sw(o.maison, a.maison, "Questions maison", o.customs.length ? `${plural(o.customs.length, "question maison")} : toutes seront posées.` : "Ajoutez vos propres questions ci-dessous (sur vous, votre groupe…).")}
    ${sw(o.apero, a.apero, "Mode apéro", "Ceux dont la fourchette rate la réponse boivent une gorgée.")}
    ${a.timer ? `<div class="label">Chrono</div>
      <div class="toggles">${TIMERS.map(t => `<button class="tog" data-act="${a.timer}" data-id="${t}" aria-pressed="${(o.timer || 0) === t}">${t ? t + " s" : "Aucun"}</button>`).join("")}</div>
      <p class="hint left">La réponse tombe dès que tout le monde a donné sa fourchette, ou à la fin du chrono.</p>` : ""}
  </section>`;
}
function settingsSummary(r, customsCount) {
  const levels = cleanLevels(r.levels), themes = r.themes || [];
  const n = dealSize(levels, themes, r.maison, Array(customsCount).fill({}), r.count ?? 10);
  const tags = [levels.map(l => LEVELS[l - 1].name).join(" + "), plural(n, "question"),
    ...themes.map(themeName).filter(Boolean), ...(r.maison && customsCount ? ["+ maison"] : []),
    ...(r.timer ? [`Chrono ${r.timer} s`] : []), ...(r.apero ? ["Mode apéro"] : [])];
  return `<div class="summary">${tags.map(t => `<span>${esc(t)}</span>`).join("")}</div>`;
}
function rulesPanel() {
  return `<details class="panel rules"><summary class="label">Comment on gagne des points ?</summary>
    <p>Chacun donne en secret une fourchette : « entre 1 500 et 2 000 ».</p>
    <p>Ceux dont la fourchette contient la bonne réponse se partagent <b>${POT} points</b>. Plus la fourchette est serrée, plus la part est grosse : deux fois plus étroite, deux fois plus de points.</p>
    <p>Seul dans le bon ? Les ${POT} points sont pour toi. Personne ? Personne ne marque.</p>
  </details>`;
}
function customBlock(list, form, o) {
  return `<section class="panel">
    <div class="label">Questions maison</div>
    <form class="stack" data-form="${form}">
      <input id="${form}-t" data-draft="${form}-t" type="text" maxlength="150" autocomplete="off" placeholder="Combien de bières Paul a bues à son mariage ?" aria-label="Nouvelle question">
      <div class="row"><input id="${form}-a" data-draft="${form}-a" type="text" inputmode="numeric" maxlength="20" autocomplete="off" placeholder="Réponse" aria-label="Réponse (un nombre)">
        <input id="${form}-u" data-draft="${form}-u" type="text" maxlength="24" autocomplete="off" placeholder="Unité (bières…)" aria-label="Unité"></div>
      <button class="btn" type="submit">Ajouter</button>
    </form>
    ${list.length ? `<ul class="customs">${list.map(q => `<li><span>${nice(q.t)}${o.showAnswer(q) ? `<small class="tagline">Réponse : ${esc(withUnit(q.a, q.u))}</small>` : `<small class="tagline">Réponse cachée</small>`}</span>
        ${o.canDel(q) ? `<span class="acts"><button class="link" data-act="${o.delAct}" data-id="${esc(q.id)}" aria-label="Retirer cette question">Retirer</button></span>` : ""}</li>`).join("")}</ul>`
      : `<p class="hint left">Une question dont tu connais la réponse, sur vous ou sur ce que tu veux. ${o.online ? "Quand elle tombe, son auteur regarde les autres chercher." : ""}</p>`}
  </section>`;
}
function qcard(item, round, total) {
  const lv = item.l === "m" ? "Maison" : LEVELS[(item.l || 1) - 1].name;
  return `<article class="qcard" data-key="${esc(round + "|" + item.t)}">
    <div class="meta"><span>Question ${round} sur ${total}</span><span class="lv">${item.l === "m" ? "" : dots(item.l)}${lv}${item.th ? " · " + esc(themeName(item.th)) : ""}</span></div>
    <p class="q">${nice(item.t)}</p>
    ${item.u ? `<div class="unit">Réponse en ${esc(item.u)}</div>` : ""}
  </article>`;
}
function timerBar(left, total) {
  if (left == null) return "";
  const pct = total ? Math.max(0, Math.min(100, left / total * 100)) : 0;
  return `<div class="timer ${left <= 5 ? "hurry" : ""}"><div class="tl"><span>Temps pour répondre</span><b>${left} s</b></div><div class="bar"><i style="width:${pct}%"></i></div></div>`;
}
function rangeForm(form, item, mine, submitLabel) {
  const lo = parseNum(M.drafts.lo), hi = parseNum(M.drafts.hi);
  return `<form class="panel range" data-form="${form}">
    <div class="label">${mine ? "Ta fourchette (modifiable)" : "Ta fourchette, en secret"}</div>
    <div class="pair">
      <label class="end"><span>Entre</span><input id="lo" data-draft="lo" type="text" inputmode="decimal" autocomplete="off" enterkeyhint="next" placeholder="min" aria-label="Au moins"><small id="lo-val" class="val">${lo != null ? esc(withUnit(lo, item.u)) : ""}</small></label>
      <label class="end"><span>et</span><input id="hi" data-draft="hi" type="text" inputmode="decimal" autocomplete="off" enterkeyhint="go" placeholder="max" aria-label="Au plus"><small id="hi-val" class="val">${hi != null ? esc(withUnit(hi, item.u)) : ""}</small></label>
    </div>
    <button class="btn primary big" type="submit">${submitLabel}</button>
    <p class="hint left">Plus elle est serrée, plus tu prends de points… si la réponse est dedans. Tu peux écrire 2,5 M ou 10 k.</p>
  </form>`;
}
/* The answer and every range on one line: each player's range as a bar in their colour, the answer as a red line.
   When the numbers span a wide scale, the line is logarithmic so a tiny range stays visible next to a huge one. */
function rangeChart(item, rows) {
  if (!rows.length) return "";
  const xs = [item.a, ...rows.flatMap(r => [r.lo, r.hi])];
  const min = Math.min(...xs), max = Math.max(...xs);
  const log = (max + 1) / (min + 1) > 20;
  const tf = x => log ? Math.log10(x + 1) : x;
  const a = tf(min), b = tf(max), span = b - a || 1, pad = span * .06;
  const pos = x => b === a ? 50 : ((tf(x) - a + pad) / (span + 2 * pad)) * 100;
  const ans = pos(item.a);
  return `<div class="chart ${log ? "log" : ""}" role="img" aria-label="Les fourchettes de chacun et la bonne réponse">
    ${rows.map(r => {
      const l = pos(r.lo), w = Math.max(0, pos(r.hi) - l);
      return `<div class="lane ${r.hit ? "hit" : "miss"}"><span class="ln">${esc(r.p.nick)}</span>
        <span class="track"><i style="left:${l.toFixed(2)}%;width:${w.toFixed(2)}%;--c:${safeColor(r.p.color)}"></i></span></div>`;
    }).join("")}
    <span class="ans" style="left:calc(var(--lane-name) + (100% - var(--lane-name)) * ${(ans / 100).toFixed(4)})"></span>
    ${log ? `<small class="scale">échelle logarithmique</small>` : ""}
  </div>`;
}
function answerPanel(item, rows, apero) {
  const winners = rows.filter(r => r.hit), misses = rows.filter(r => !r.hit);
  const exact = rows.filter(r => r.exact);
  const lead = !rows.length ? "Personne n'a répondu."
    : !winners.length ? "Personne n'avait la bonne fourchette ! Aucun point."
    : winners.length === 1 ? `${esc(winners[0].p.nick)} rafle les ${POT} points !`
    : `${winners.length} fourchettes justes se partagent les ${POT} points.`;
  return `<section class="panel verdict" aria-live="polite">
    <div class="label">La réponse</div>
    <div class="name">${esc(fmt(item.a, item.u))}${item.u ? `<small> ${esc(item.u)}</small>` : ""}</div>
    ${item.n ? `<p class="sub">${nice(item.n)}</p>` : ""}
    <p class="lead">${lead}</p>
    ${exact.length ? `<div class="sips">🎯 Dans le mille : ${esc(names(exact.map(r => r.p)))}</div>` : ""}
    ${apero && misses.length ? `<div class="sips">${esc(names(misses.map(r => r.p)))} ${misses.length > 1 ? "boivent" : "boit"} une gorgée</div>` : ""}
  </section>`;
}
function resultsList(item, rows) {
  if (!rows.length) return "";
  return `<section class="panel">
    ${rangeChart(item, rows)}
    <ul class="res">${rows.map(r => `<li class="${r.hit ? "win" : ""}">${av(r.p)}<div class="main">
      <div class="line"><span class="nm">${esc(r.p.nick)}</span><span class="n">${r.hit ? "+" + r.pts : "0"}</span></div>
      <small>entre ${esc(fmt(r.lo, item.u))} et ${esc(withUnit(r.hi, item.u))}${r.hit ? (r.exact ? " · pile !" : "") : ` · à côté de ${esc(withUnit(r.off, item.u === "" ? "ans" : item.u))}`}</small>
    </div></li>`).join("")}</ul>
  </section>`;
}
function scoreStrip(players, rounds) {
  if (!rounds.length) return "";
  const T = totals(players, rounds);
  return `<section class="panel"><div class="label">Scores · après ${plural(rounds.length, "question")}</div>
    <ol class="board">${T.map(s => `<li>${av(s.p)}<span class="nm">${esc(s.p.nick)}</span><b>${s.pts}</b></li>`).join("")}</ol></section>`;
}
function palmares(players, rounds, titles) {
  if (!rounds.length) return `<section class="panel"><p class="lead">Aucune question jouée pour l'instant.</p></section>`;
  const T = totals(players, rounds);
  return `<section class="panel">
    <div class="label">Classement · ${plural(rounds.length, "question")}</div>
    <ol class="rank">${T.map((s, i) => {
      const t = titles[s.p.id];
      return `<li><details>
      <summary><span class="pos">${i + 1}</span>${av(s.p)}<span class="who"><b>${esc(s.p.nick)}</b>
        ${t ? `<span class="title">${esc(t.title)}</span>` : ""}
        <small>${s.pts} pts · ${s.hits}/${s.answered} ${s.hits > 1 ? "bonnes fourchettes" : "bonne fourchette"}${t ? " · " + esc(t.why) : ""}</small></span></summary>
      <ul>${rounds.map(({ item, gm }) => {
        const r = scoreRound(item, gm, players).find(x => x.p.id === s.p.id);
        return `<li>${nice(item.t)} <b>${esc(withUnit(item.a, item.u))}</b> — ${r ? `${esc(fmt(r.lo, item.u))} à ${esc(fmt(r.hi, item.u))} : ${r.hit ? "+" + r.pts : "raté"}` : item.by === s.p.id ? "sa question" : "pas de réponse"}</li>`;
      }).join("")}</ul>
    </details></li>`;
    }).join("")}</ol>
  </section>`;
}
function waitMod(text) {
  return `<section class="panel center wait"><div class="label">En attente du modo</div><div class="big dots">${text}</div></section>`;
}
function pauseScreen() {
  return `<section class="panel center pause"><div class="label">Pause</div><div class="big">La partie est en pause</div><p class="hint">Le modo la relance dès que tout le monde est revenu.</p></section>`;
}

/* ---------- screens: home ---------- */
function renderSetup() {
  return header(true) + `<section class="panel">
    <p class="lead"><b>Le jeu en ligne n'est pas encore branché.</b></p>
    <p class="note">Colle la configuration de ton projet Firebase dans le fichier <b>config.js</b>, puis remets le site en ligne.</p>
  </section>
  <button class="btn primary big" data-act="go-local">Jouer sur un seul téléphone</button>`;
}
function renderFatal() {
  return header(true) + `<section class="panel"><p class="lead">${esc(M.fatal)}</p>
    <button class="btn primary big" data-act="reload">Réessayer</button></section>
  <p class="foot"><button class="link" data-act="go-local">Jouer sur un seul téléphone</button></p>`;
}
function profilePanel() {
  const p = profile(), title = topOf(p.titles);
  return `<section class="panel">
    <div class="label">Mon profil</div>
    ${p.games ? `<ul class="stats">
        <li><b>${p.games}</b> ${p.games > 1 ? "parties" : "partie"}</li>
        <li><b>${p.wins}</b> ${p.wins > 1 ? "victoires" : "victoire"}</li>
        <li><b>${p.hits}</b> ${p.hits > 1 ? "bonnes fourchettes" : "bonne fourchette"}</li>
      </ul>
      <p class="hint left">Justes ${p.rounds ? Math.round(100 * p.hits / p.rounds) : 0} % du temps · meilleure partie : <b>${p.best} pts</b>${p.exact ? ` · dans le mille : <b>${p.exact}</b> fois` : ""}.</p>
      ${title ? `<p class="hint left">Ton titre fétiche : <b>${esc(title[0])}</b>.</p>` : ""}`
      : `<p class="hint left">Tes stats apparaîtront ici après ta première partie en ligne.</p>`}
  </section>`;
}
function installPanel() {
  const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone;
  if (standalone) return "";
  if (M.installEvt) return `<button class="btn big" data-act="install">Installer l'appli sur ce téléphone</button>`;
  if (/iphone|ipad|ipod/i.test(navigator.userAgent)) return `<p class="hint">Pour l'installer : bouton Partager de Safari, puis « Sur l'écran d'accueil ».</p>`;
  return "";
}
function renderHome() {
  const invited = M.drafts.code && M.drafts.code.length === 4 && hashCode() === M.drafts.code;
  const nickField = `<input id="nick" data-draft="nick" type="text" maxlength="18" autocomplete="nickname" enterkeyhint="next" placeholder="Ton prénom ou surnom" aria-label="Ton prénom">`;
  const joinForm = `<form class="stack" data-form="join-code">
      <input id="code" class="codein" data-draft="code" type="text" maxlength="4" autocomplete="off" autocapitalize="characters" enterkeyhint="go" placeholder="CODE" aria-label="Code de la partie">
      <button class="btn ${invited ? "primary big" : ""}" type="submit">Rejoindre la partie</button>
    </form>`;
  return header(true) + errBox() + `<p class="pitch">Combien de marches pour monter en haut de la tour Eiffel ? Donne ta fourchette : la plus serrée qui tombe juste rafle les points.</p>
  <section class="panel">
    <div class="label">Ton prénom</div>${nickField}
  </section>
  ${invited
    ? `<section class="panel"><div class="label">Tu es invité à la partie</div><div class="code">${esc(M.drafts.code)}</div>${joinForm}</section>
       <div class="or">ou</div>
       <button class="btn big" data-act="create">Créer ma propre partie</button>`
    : `<button class="btn primary big" data-act="create">Créer une partie</button>
       <p class="hint">Tu seras le modo : tu choisis les niveaux et les thèmes, et tu fais avancer la partie.</p>
       <div class="or">ou</div>
       <section class="panel"><div class="label">Rejoindre avec un code</div>${joinForm}</section>`}
  ${rulesPanel()}
  ${profilePanel()}
  ${installPanel()}
  <p class="foot"><button class="link" data-act="go-local">Jouer à plusieurs sur un seul téléphone</button></p>`;
}

/* ---------- screens: room ---------- */
const baseUrl = () => location.origin + location.pathname;
const inviteLink = () => baseUrl() + "#" + M.code;
const tvLink = () => baseUrl() + "#" + M.code + "-tv";
function invitePanel() {
  return `<section class="panel center">
    <div class="label">Code de la partie</div>
    <div class="code">${esc(M.code)}</div>
    ${M.showQR ? `<div class="qr" data-qr="${esc(inviteLink())}" aria-label="QR code pour rejoindre la partie"></div>` : ""}
    <div class="btns" style="width:100%">
      ${navigator.share ? `<button class="btn primary" data-act="share">Inviter</button>` : ""}
      <button class="btn" data-act="copy">Copier le lien</button>
      <button class="btn" data-act="toggle-qr">${M.showQR ? "Cacher le QR code" : "QR code"}</button>
    </div>
    <p class="hint">Les autres scannent le QR code, ouvrent le lien, ou tapent le code sur le site.</p>
    ${isMod() ? `<details class="tvbox"><summary>Afficher la partie sur une TV ou un ordi</summary>
      <p class="hint left">Ouvre ce lien sur le grand écran : il montre les questions, qui a répondu et les fourchettes de chacun.</p>
      <div class="row"><input type="text" readonly value="${esc(tvLink())}" aria-label="Lien grand écran" onclick="this.select()"><button class="btn" data-act="copy-tv">Copier</button></div>
    </details>` : ""}
  </section>`;
}
function playersPanel(players, editable) {
  return `<section class="panel">
    <div class="label">Joueurs · ${players.length}</div>
    ${players.length ? `<div class="chips">${players.map(p => chip(p,
      editable && p.id !== M.me ? `<button class="x" data-act="kick" data-id="${esc(p.id)}" aria-label="Retirer ${esc(p.nick)}">×</button>` : "",
      p.id === M.me ? "me" : "")).join("")}</div>`
      : `<p class="hint left">Personne pour l'instant.</p>`}
    ${editable && isMod() && players.length > 1 ? (M.handover
      ? `<div class="label">Donner le rôle de modo à</div>
         <div class="chips">${players.filter(p => p.id !== M.me).map(p => `<button class="btn" data-act="handover" data-id="${esc(p.id)}">${esc(p.nick)}</button>`).join("")}</div>
         <button class="link" data-act="handover-cancel" style="align-self:flex-start">Annuler</button>`
      : `<button class="link" data-act="handover-open" style="align-self:flex-start">Passer le rôle de modo à quelqu'un d'autre</button>`) : ""}
    ${inRoom() ? (M.renaming
      ? `<form class="row" data-form="rename"><input id="rename" data-draft="rename" type="text" maxlength="18" autocomplete="off" enterkeyhint="done" placeholder="Nouveau pseudo" aria-label="Nouveau pseudo"><button class="btn primary" type="submit">OK</button></form>
         <button class="link" data-act="rename-cancel" style="align-self:flex-start">Annuler</button>`
      : `<button class="link" data-act="rename-open" style="align-self:flex-start">Changer de pseudo</button>`) : ""}
  </section>`;
}
function alerts() {
  let h = "";
  if ((M.offline && Date.now() - M.offlineSince > 4000) || navigator.onLine === false) {
    h += `<div class="note" role="status"><b>Connexion perdue.</b> Le jeu se reconnecte tout seul : ne ferme pas la page.</div>`;
  }
  if (!isMod() && inRoom() && M.room) {
    const away = awayFor(hostPlayer());
    if (away >= HOST_AWAY_MS) {
      const mins = Number.isFinite(away) ? Math.floor(away / 60000) : 0;
      h += `<section class="panel alert">
        <p class="lead"><b>Le modo ne répond plus${mins ? ` depuis ${plural(mins, "minute")}` : ""}.</b></p>
        <p class="hint left">Son téléphone s'est peut-être mis en veille. Quelqu'un peut reprendre la partie là où elle en est.</p>
        <button class="btn primary" data-act="takeover">Devenir modo</button>
      </section>`;
    }
  }
  return h;
}
function renderRoom() {
  if (!M.roomReady || !M.playersReady) return header(true, "Partie " + M.code) + `<section class="panel center loading">Connexion à la partie…</section>`;
  if (M.tv) return renderTv();
  const r = M.room, players = M.players, mod = isMod();
  const badge = (mod ? "Modo · " : "Partie ") + M.code;
  if (!inRoom()) {
    return header(true, badge) + errBox() + `<section class="panel">
      <p class="lead">${r.phase === "play" ? "Une partie est en cours. Entre ton prénom pour la rejoindre." : "Entre ton prénom pour rejoindre la partie."}</p>
      <form class="row" data-form="join-room"><input id="nick" data-draft="nick" type="text" maxlength="18" autocomplete="nickname" enterkeyhint="go" placeholder="Ton prénom ou surnom" aria-label="Ton prénom"><button class="btn primary" type="submit">Rejoindre</button></form>
    </section>${playersPanel(players, false)}
    <p class="foot"><button class="link" data-act="exit">Retour à l'accueil</button></p>`;
  }
  const top = errBox() + alerts();
  if (r.phase === "play") return header(false, badge) + top + playScreen(r, players, mod);
  if (r.phase === "end") return header(true, badge) + top + endScreen(r, players, mod);
  return header(true, badge) + top + lobbyScreen(r, players, mod);
}
function lobbyScreen(r, players, mod) {
  const levels = cleanLevels(r.levels), themes = r.themes || [], count = r.count ?? 10, maison = !!r.maison;
  const n = dealSize(levels, themes, maison, M.customs, count);
  const custom = customBlock(M.customs, "custom", { delAct: "del-custom", canDel: q => mod || q.by === M.me, showAnswer: q => q.by === M.me, online: true });
  if (!mod) {
    return `${invitePanel()}${playersPanel(players, false)}
    <section class="panel"><div class="label">Réglages de la partie</div>${settingsSummary(r, M.customs.length)}</section>
    ${waitMod("Le modo prépare la partie")}
    ${rulesPanel()}
    ${custom}
    <p class="foot"><button class="link" data-act="leave">Quitter la partie</button></p>`;
  }
  const can = players.length >= 2 && n > 0;
  return `${invitePanel()}${playersPanel(players, true)}
  ${settingsPanel({ levels, themes, count, maison, apero: r.apero, timer: r.timer, customs: M.customs,
    acts: { level: "level", theme: "theme", count: "count", maison: "maison", apero: "apero", timer: "timer" } })}
  ${custom}
  ${rulesPanel()}
  <button class="btn primary big" data-act="start" ${can ? "" : "disabled"}>Lancer la partie · ${plural(n, "question")}</button>
  ${players.length < 2 ? `<p class="hint">Il faut au moins deux joueurs.</p>` : ""}
  <p class="foot"><button class="link" data-act="exit">Retour à l'accueil</button></p>`;
}
function roundView(r, players) {
  const round = r.round || 1, deck = r.deck || [], item = currentItem(r);
  const gm = guessMap(round);
  const revealed = r.revealed === round || (!r.paused && everyoneAnswered(round));
  return { round, deck, item, gm, revealed, rows: revealed ? scoreRound(item, gm, players) : [] };
}
function playScreen(r, players, mod) {
  const v = roundView(r, players);
  const mine = v.gm[M.me], author = v.item.by === M.me;
  const need = answerers(v.item);
  const done = need.filter(p => v.gm[p.id]), waiting = need.filter(p => !v.gm[p.id] && isOnline(p)), absent = need.filter(p => !v.gm[p.id] && !isOnline(p));
  let h = qcard(v.item, v.round, v.deck.length);
  if (r.paused && !mod) return h + pauseScreen();
  if (!v.revealed) {
    h += timerBar(timeLeft(r), r.timer);
    if (author) h += `<section class="panel center"><div class="label">C'est ta question</div><p class="lead">Tu connais la réponse : <b>${esc(withUnit(v.item.a, v.item.u))}</b>. Regarde les autres chercher.</p></section>`;
    else {
      if (mine) h += `<section class="panel mine"><p class="lead">Ta fourchette : entre <b>${esc(fmt(mine.lo, v.item.u))}</b> et <b>${esc(withUnit(mine.hi, v.item.u))}</b>.</p><p class="hint left">Tu peux la changer jusqu'à la réponse.</p></section>`;
      h += rangeForm("guess", v.item, !!mine, mine ? "Changer ma fourchette" : "Valider ma fourchette");
    }
    h += `<section class="panel">
      <div class="label">${waiting.length ? `On attend · ${waiting.length}` : absent.length ? "Tous les présents ont répondu" : "Tout le monde a répondu"}</div>
      ${waiting.length ? `<div class="chips">${waiting.map(p => chip(p)).join("")}</div>` : ""}
      ${done.length ? `<div class="label">Ont répondu · ${done.length}</div><div class="chips">${done.map(p => chip(p, " ✓", "dim")).join("")}</div>` : ""}
      ${absent.length ? `<div class="label">Absents · ${absent.length}</div><div class="chips">${absent.map(p => chip(p)).join("")}</div>` : ""}
      ${mod ? `<div class="btns">
        <button class="btn" data-act="reveal" ${done.length ? "" : "disabled"}>Révéler maintenant</button>
        <button class="btn" data-act="skip">Passer la question</button></div>` : ""}
    </section>`;
  } else {
    h += answerPanel(v.item, v.rows, r.apero);
    h += resultsList(v.item, v.rows);
    h += scoreStrip(players, playedRounds(r));
    h += mod
      ? `<button class="btn primary big" data-act="next" data-r="${v.round}">${v.round >= v.deck.length ? "Voir le classement" : "Question suivante"}</button>`
      : waitMod(v.round >= v.deck.length ? "Le classement arrive" : "Question suivante bientôt");
  }
  if (mod) h += `<p class="foot"><button class="link" data-act="pause">${r.paused ? "Reprendre la partie" : "Mettre en pause"}</button> · <button class="link" data-act="end">Terminer la partie</button></p>`;
  if (mod && r.paused) h = `<div class="note"><b>Partie en pause.</b> Les joueurs voient un écran de pause. <button class="link" data-act="pause">Reprendre</button></div>` + h;
  return h;
}
function playedRounds(r) {
  const deck = r.deck || [], last = Math.min(r.round || 0, deck.length), skipped = new Set(r.skipped || []);
  const rounds = [];
  for (let i = 1; i <= last; i++) {
    if (skipped.has(i)) continue;
    if (i === r.round && r.revealed !== i && !everyoneAnswered(i)) continue;
    const gm = guessMap(i); if (Object.keys(gm).length) rounds.push({ item: deck[i - 1], gm, n: i });
  }
  return rounds;
}
function endScreen(r, players, mod) {
  const rounds = playedRounds(r), titles = computeTitles(players, rounds);
  recordGame(r.gameId, players, rounds, titles);
  if (!mod) return palmares(players, rounds, titles) + playersPanel(players, false) + waitMod("Le modo peut lancer une nouvelle partie");
  return `${palmares(players, rounds, titles)}${playersPanel(players, true)}
  <button class="btn primary big" data-act="newgame">Nouvelle partie</button>
  <p class="hint">Les joueurs restent dans la partie. Tu pourras changer les réglages avant de relancer.</p>`;
}

/* ---------- big screen ---------- */
function renderTv() {
  const r = M.room, players = M.players;
  let h = header(true, "Partie " + M.code) + alerts();
  if (r.phase === "lobby") {
    h += `<section class="panel center tvjoin">
      <div class="label">Pour jouer, scanne ou tape le code</div>
      <div class="tvrow"><div class="qr big" data-qr="${esc(inviteLink())}"></div><div><div class="code">${esc(M.code)}</div><p class="lead">${esc(location.host + location.pathname)}</p></div></div>
    </section>
    <section class="panel"><div class="label">Joueurs · ${players.length}</div><div class="chips">${players.map(p => chip(p)).join("")}</div></section>
    <section class="panel">${settingsSummary(r, M.customs.length)}</section>`;
  } else if (r.phase === "play") {
    const v = roundView(r, players);
    h += qcard(v.item, v.round, v.deck.length);
    if (r.paused) return h + pauseScreen();
    if (!v.revealed) {
      const need = answerers(v.item);
      h += timerBar(timeLeft(r), r.timer);
      h += `<section class="panel"><div class="label">Ont répondu · ${need.filter(p => v.gm[p.id]).length} sur ${need.length}</div>
        <div class="chips">${need.map(p => chip(p, v.gm[p.id] ? " ✓" : "", v.gm[p.id] ? "" : "dim")).join("")}</div></section>`;
    } else {
      h += answerPanel(v.item, v.rows, r.apero) + resultsList(v.item, v.rows) + scoreStrip(players, playedRounds(r));
    }
  } else {
    const rounds = playedRounds(r);
    h += palmares(players, rounds, computeTitles(players, rounds));
  }
  return h;
}

/* ---------- one phone passed around ---------- */
function newLocal(prev) {
  const saved = store.json("local-names", []);
  return {
    phase: "setup", players: prev?.players || (Array.isArray(saved) ? saved : []),
    levels: cleanLevels(prev?.levels), themes: prev?.themes || [], count: prev?.count ?? 10, maison: prev ? !!prev.maison : true,
    apero: !!prev?.apero, customs: prev?.customs || [],
    gid: rid(), deck: [], round: 0, gm: {}, turn: 0, handoff: true, history: []
  };
}
function saveLocal() {
  store.set("local", JSON.stringify(M.local));
  if (M.local) store.set("local-names", JSON.stringify(M.local.players));
}
function renderLocal() {
  const L = M.local, n = L.players.length;
  const back = `<button class="link" data-act="go-online">Jouer chacun sur son téléphone</button>`;
  if (L.phase === "setup") {
    const q = dealSize(L.levels, L.themes, L.maison, L.customs, L.count);
    return header(true, "1 téléphone") + errBox() + `<section class="panel">
      <p class="lead">Un seul téléphone qui passe de main en main. Chacun donne sa fourchette en secret, à son tour.</p>
      <form class="row" data-form="l-name"><input id="l-name" data-draft="l-name" type="text" maxlength="18" autocomplete="off" enterkeyhint="done" placeholder="Prénom d'un joueur" aria-label="Prénom d'un joueur"><button class="btn" type="submit">Ajouter</button></form>
      ${n ? `<div class="chips">${L.players.map(p => chip(p, `<button class="x" data-act="l-del" data-id="${esc(p.id)}" aria-label="Retirer ${esc(p.nick)}">×</button>`)).join("")}</div>` : ""}
    </section>
    ${settingsPanel({ levels: L.levels, themes: L.themes, count: L.count, maison: L.maison, apero: L.apero, customs: L.customs,
      acts: { level: "l-level", theme: "l-theme", count: "l-count", maison: "l-maison", apero: "l-apero" } })}
    ${customBlock(L.customs, "l-custom", { delAct: "l-del-custom", canDel: () => true, showAnswer: () => false, online: false })}
    ${rulesPanel()}
    <button class="btn primary big" data-act="l-start" ${n >= 2 && q ? "" : "disabled"}>Lancer la partie · ${plural(q, "question")}</button>
    ${n < 2 ? `<p class="hint">Ajoute au moins deux joueurs.</p>` : ""}
    <p class="foot">${back}</p>`;
  }
  if (L.phase === "end") {
    return header(true, "1 téléphone") + palmares(L.players, L.history, computeTitles(L.players, L.history)) +
      `<button class="btn primary big" data-act="l-reset">Nouvelle partie</button><p class="foot">${back}</p>`;
  }
  const item = L.deck[L.round - 1];
  let h = header(false, "1 téléphone") + qcard(item, L.round, L.deck.length);
  if (L.turn < n) {
    const p = L.players[L.turn];
    h += L.handoff
      ? `<section class="panel center hand">
          <div class="label">Joueur ${L.turn + 1} sur ${n} · passe le téléphone à</div>
          ${av(p)}<div class="who">${esc(p.nick)}</div>
          <button class="btn primary big" data-act="l-me">C'est moi</button>
          <p class="hint">Les autres, regardez ailleurs.</p>
          <button class="link" data-act="l-pass">Passer son tour (c'est sa question)</button>
        </section>`
      : `<div class="label">${esc(p.nick)}, à toi</div>${rangeForm("l-guess", item, false, "Valider et passer le téléphone")}`;
  } else {
    const rows = scoreRound(item, L.gm, L.players);
    h += answerPanel(item, rows, L.apero) + resultsList(item, rows) + scoreStrip(L.players, [...L.history, { item, gm: L.gm }]);
    h += `<button class="btn primary big" data-act="l-next">${L.round >= L.deck.length ? "Voir le classement" : "Question suivante"}</button>`;
  }
  h += `<p class="foot"><button class="link" data-act="l-end">Terminer la partie</button> · ${back}</p>`;
  return h;
}

/* ---------- QR codes ---------- */
let qrLoading = null;
function fillQR() {
  const boxes = app.querySelectorAll("[data-qr]:empty");
  if (!boxes.length) return;
  if (!window.qrcode) {
    qrLoading = qrLoading || new Promise((ok, ko) => { const s = document.createElement("script"); s.src = QR_LIB; s.onload = ok; s.onerror = ko; document.head.appendChild(s); });
    qrLoading.then(fillQR, () => boxes.forEach(b => { b.textContent = "QR code indisponible"; }));
    return;
  }
  boxes.forEach(b => {
    const qr = window.qrcode(0, "M"); qr.addData(b.dataset.qr); qr.make();
    b.innerHTML = qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true });
  });
}

/* ---------- render ---------- */
let lastHtml = "", lastCardKey = "", dragging = false;
document.addEventListener("pointerdown", e => { if (e.target.dataset && e.target.dataset.count) dragging = true; });
["pointerup", "pointercancel"].forEach(t => document.addEventListener(t, () => { if (dragging) { dragging = false; setTimeout(render, 0); } }));
function render() {
  if (dragging) return;
  document.body.classList.toggle("tv", M.mode === "room" && M.tv);
  let html;
  if (M.mode === "local" && M.local) html = renderLocal();
  else if (M.mode === "room") html = renderRoom();
  else if (M.mode === "home") html = renderHome();
  else if (M.mode === "setup") html = renderSetup();
  else if (M.mode === "fatal") html = renderFatal();
  else html = header(true) + `<section class="panel center loading">Ouverture du jeu…</section>`;
  if (html !== lastHtml) {
    const a = document.activeElement, fid = a && a.id, ss = a && a.selectionStart, se = a && a.selectionEnd;
    const openDetails = [...app.querySelectorAll("details[open] summary")].map(s => s.textContent);
    app.innerHTML = html;
    lastHtml = html;
    app.querySelectorAll("details summary").forEach(s => { if (openDetails.includes(s.textContent)) s.parentElement.open = true; });
    app.querySelectorAll("[data-draft]").forEach(i => { i.value = M.drafts[i.dataset.draft] || ""; });
    if (fid) { const el = document.getElementById(fid); if (el) { el.focus({ preventScroll: true }); try { el.setSelectionRange(ss, se); } catch {} } }
    const card = app.querySelector(".qcard");
    const key = card ? card.dataset.key : "";
    if (card && key !== lastCardKey) { card.classList.add("enter"); window.scrollTo({ top: 0, behavior: "smooth" }); }
    lastCardKey = key;
    fillQR();
  }
  const playing = (M.mode === "room" && M.room?.phase === "play" && (inRoom() || M.tv)) || (M.mode === "local" && M.local?.phase === "play");
  keepAwake(playing);
}
let wake = null, wakePending = false;
async function keepAwake(on) {
  try {
    if (on && !wake && !wakePending && document.visibilityState === "visible" && navigator.wakeLock) {
      wakePending = true;
      wake = await navigator.wakeLock.request("screen");
      wake.addEventListener("release", () => { wake = null; });
    } else if (!on && wake) { const w = wake; wake = null; await w.release(); }
  } catch { wake = null; } finally { wakePending = false; }
}
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") heartbeat(); render(); });
window.addEventListener("online", () => { heartbeat(); render(); });
window.addEventListener("offline", () => { M.offline = true; M.offlineSince = Date.now() - 5000; render(); });
let flashT = null;
function flash(msg) { M.flash = msg; render(); clearTimeout(flashT); flashT = setTimeout(() => { M.flash = ""; render(); }, 2500); }

/* ---------- actions ---------- */
async function write(fn, denied = "Action refusée : seul le modo peut faire ça.") {
  if (M.busy) return;
  M.busy = true; M.err = "";
  try { await fn(); }
  catch (e) {
    const c = e && e.code;
    M.err = c === "permission-denied" ? denied
      : c === "unavailable" ? "Pas de connexion. Vérifie ton réseau et réessaie."
      : "Ça n'a pas marché (" + (c || e?.message || "erreur") + "). Réessaie.";
  }
  M.busy = false; render();
}
const needNick = () => {
  const nick = (Soiree.pseudo() || M.drafts.nick || "").trim().slice(0, 18);
  if (!nick) { M.err = "Entre d'abord ton prénom."; render(); document.getElementById("nick")?.focus(); return ""; }
  store.set("nick", nick);
  return nick;
};
/* The two ends of the range typed in the form, checked. Returns null (with a message) when something is off. */
function readRange() {
  const lo = parseNum(M.drafts.lo), hi = parseNum(M.drafts.hi);
  if (lo == null || hi == null) { M.err = "Écris deux nombres : le minimum et le maximum."; render(); return null; }
  M.err = "";
  return lo <= hi ? { lo, hi } : { lo: hi, hi: lo };
}
const modOnly = fn => d => { if (isMod()) fn(d); };
const toggleIn = (list, id) => id ? (list.includes(id) ? list.filter(x => x !== id) : [...list, id]) : [];
const toggleLevel = (list, id) => { const l = cleanLevels(list), n = +id; const out = l.includes(n) ? l.filter(x => x !== n) : [...l, n]; return out.length ? out.sort() : l; };
const copy = (text, msg) => navigator.clipboard?.writeText(text).then(() => flash(msg), () => flash(text)) ?? flash(text);
const ACT = {
  "create": () => {
    const nick = needNick(); if (!nick) return;
    write(async () => {
      let code = genCode();
      for (let i = 0; i < 6 && (await F.getDoc(rRoom(code))).exists(); i++) code = genCode();
      await F.setDoc(rRoom(code), { ...freshRoom(), hostUid: M.me, createdAt: Date.now(), touchedAt: F.serverTimestamp() });
      lastHb = Date.now();
      await F.setDoc(rPlayer(code, M.me), { nick, color: Soiree.color() || COLORS[0], joinedAt: Date.now(), seen: F.serverTimestamp() });
      rememberHosted(code);
      enterRoom(code);
    });
  },
  "exit": () => exitRoom(),
  "leave": () => { const code = M.code; write(async () => { await F.deleteDoc(rPlayer(code, M.me)); exitRoom(); }); },
  "share": () => { navigator.share({ title: "Fourchette", text: `Rejoins la partie ${M.code} !`, url: inviteLink() }).catch(() => {}); },
  "copy": () => copy(inviteLink(), "Lien d'invitation copié."),
  "copy-tv": () => copy(tvLink(), "Lien grand écran copié."),
  "toggle-qr": () => { M.showQR = !M.showQR; render(); },
  "reveal": modOnly(() => write(() => reveal())),
  "skip": modOnly(() => {
    const r = M.room, item = currentItem(r);
    if (item && item.l !== "m") markSeen([qkey(item.t)]);
    M.pending = null;
    write(() => patchRoom({ skipped: F.arrayUnion(r.round), ...(r.round >= (r.deck || []).length
      ? { phase: "end" } : { round: r.round + 1, revealed: 0, roundAt: F.serverTimestamp(), revealedAt: null }) }));
  }),
  "next": modOnly(d => {
    const r = M.room, round = +d.r; if (!r || r.round !== round) return;
    M.pending = null;
    write(() => patchRoom(round >= (r.deck || []).length ? { phase: "end" }
      : { round: round + 1, revealed: 0, roundAt: F.serverTimestamp(), revealedAt: null }));
  }),
  "pause": modOnly(() => {
    const r = M.room;
    if (!r.paused) { write(() => patchRoom({ paused: true, pausedAt: F.serverTimestamp() })); return; }
    const gap = Math.max(0, serverNow() - tsMs(r.pausedAt));
    const shift = ts => ts ? F.Timestamp.fromMillis(tsMs(ts) + gap) : null;
    write(() => patchRoom({ paused: false, pausedAt: null, ...(r.roundAt ? { roundAt: shift(r.roundAt) } : {}) }));
  }),
  "end": modOnly(() => write(() => patchRoom({ phase: "end", paused: false }))),
  "newgame": modOnly(() => {
    const old = M.room?.gameId, code = M.code;
    M.pending = null;
    write(async () => {
      await patchRoom(freshGame());
      if (!old) return;
      try { for (const d of (await F.getDocs(F.query(cGuesses(code), F.where("gameId", "==", old)))).docs) await F.deleteDoc(d.ref); } catch {}
    });
  }),
  "level": modOnly(d => write(() => patchRoom({ levels: toggleLevel(M.room?.levels, d.id) }))),
  "theme": modOnly(d => write(() => patchRoom({ themes: toggleIn(M.room?.themes || [], d.id) }))),
  "maison": modOnly(() => write(() => patchRoom({ maison: !M.room?.maison }))),
  "apero": modOnly(() => write(() => patchRoom({ apero: !M.room?.apero }))),
  "timer": modOnly(d => write(() => patchRoom({ timer: TIMERS.includes(+d.id) ? +d.id : 0 }))),
  "start": modOnly(() => {
    const r = M.room || {};
    const seen = new Set([...seenLocal(), ...(r.played || [])]);
    const deck = buildDeck(cleanLevels(r.levels), r.themes || [], !!r.maison, roomCustoms(), r.count ?? 10, seen);
    if (!deck.length || M.players.length < 2) return;
    M.pending = null; M.drafts.lo = ""; M.drafts.hi = "";
    write(() => patchRoom({ phase: "play", round: 1, deck, revealed: 0, skipped: [], paused: false, roundAt: F.serverTimestamp(), revealedAt: null }));
  }),
  "kick": modOnly(d => write(() => F.deleteDoc(rPlayer(M.code, d.id)))),
  "del-custom": d => write(() => F.deleteDoc(rCustom(M.code, d.id))),
  "takeover": () => write(() => F.updateDoc(rRoom(M.code), { hostUid: M.me }),
    "Le modo est revenu entre-temps, ou quelqu'un a déjà repris la partie."),
  "handover-open": () => { M.handover = true; render(); },
  "handover-cancel": () => { M.handover = false; render(); },
  "handover": modOnly(d => { M.handover = false; write(() => patchRoom({ hostUid: d.id })); }),
  "rename-open": () => {
    M.renaming = true; M.drafts.rename = M.players.find(p => p.id === M.me)?.nick || "";
    render();
    const i = document.getElementById("rename"); if (i) { i.focus(); i.select(); }
  },
  "rename-cancel": () => { M.renaming = false; render(); },
  "install": async () => { const e = M.installEvt; M.installEvt = null; render(); if (e) { e.prompt(); try { await e.userChoice; } catch {} } },
  "go-local": () => { M.mode = "local"; if (!M.local || M.local.phase === "end") M.local = newLocal(M.local); M.err = ""; saveLocal(); render(); },
  "go-online": () => { M.err = ""; if (M.code) M.mode = "room"; else M.mode = F && M.me ? "home" : (isPlaceholder() ? "setup" : "fatal"); render(); },
  "reload": () => location.reload(),

  /* one phone */
  "l-del": d => { M.local.players = M.local.players.filter(p => p.id !== d.id); saveLocal(); render(); },
  "l-level": d => { M.local.levels = toggleLevel(M.local.levels, d.id); saveLocal(); render(); },
  "l-theme": d => { M.local.themes = toggleIn(M.local.themes || [], d.id); saveLocal(); render(); },
  "l-maison": () => { M.local.maison = !M.local.maison; saveLocal(); render(); },
  "l-apero": () => { M.local.apero = !M.local.apero; saveLocal(); render(); },
  "l-del-custom": d => { M.local.customs = M.local.customs.filter(q => q.id !== d.id); saveLocal(); render(); },
  "l-start": () => {
    const L = M.local, deck = buildDeck(L.levels, L.themes || [], L.maison, L.customs, L.count, seenLocal());
    if (L.players.length < 2 || !deck.length) return;
    Object.assign(L, { phase: "play", gid: rid(), deck, round: 1, gm: {}, turn: 0, handoff: true, history: [] });
    M.drafts.lo = ""; M.drafts.hi = "";
    saveLocal(); render();
  },
  "l-me": () => { M.local.handoff = false; M.drafts.lo = ""; M.drafts.hi = ""; saveLocal(); render(); },
  "l-pass": () => { const L = M.local; L.turn++; L.handoff = true; saveLocal(); render(); },
  "l-next": () => {
    const L = M.local, item = L.deck[L.round - 1];
    if (Object.keys(L.gm).length) L.history.push({ item, gm: L.gm });
    if (item && item.l !== "m") markSeen([qkey(item.t)]);
    if (L.round >= L.deck.length) L.phase = "end";
    else Object.assign(L, { round: L.round + 1, gm: {}, turn: 0, handoff: true });
    saveLocal(); render();
  },
  "l-end": () => {
    const L = M.local;
    if (L.phase === "play" && L.turn >= L.players.length && Object.keys(L.gm).length) L.history.push({ item: L.deck[L.round - 1], gm: L.gm });
    L.phase = "end"; saveLocal(); render();
  },
  "l-reset": () => { M.local = newLocal(M.local); saveLocal(); render(); }
};
/* A house question from a form: its text, its answer (a whole number) and its unit. */
function readCustom(prefix) {
  const t = String(M.drafts[prefix + "-t"] || "").trim().replace(/\s*\?*$/, "");
  const a = parseNum(M.drafts[prefix + "-a"]), u = String(M.drafts[prefix + "-u"] || "").trim().slice(0, 24);
  if (t.length < 3) { M.err = "Écris la question."; render(); return null; }
  if (a == null) { M.err = "La réponse doit être un nombre (entier, positif)."; render(); return null; }
  M.err = "";
  M.drafts[prefix + "-t"] = ""; M.drafts[prefix + "-a"] = ""; M.drafts[prefix + "-u"] = "";
  return { t: t.slice(0, 158) + " ?", a, u };
}
const FORM = {
  "join-code": () => {
    const nick = needNick(); if (!nick) return;
    const code = normCode(M.drafts.code);
    if (code.length !== 4) { M.err = "Le code fait 4 caractères."; render(); return; }
    write(async () => {
      const s = await F.getDoc(rRoom(code));
      if (!s.exists()) { M.err = `Aucune partie avec le code ${code}.`; return; }
      await joinRoom(code, nick);
      enterRoom(code);
    });
  },
  "join-room": () => {
    const nick = needNick(); if (!nick) return;
    write(() => joinRoom(M.code, nick));
  },
  "rename": () => {
    const nick = (M.drafts.rename || "").trim().slice(0, 18);
    if (!nick) return;
    M.renaming = false; store.set("nick", nick); M.drafts.nick = nick;
    write(() => F.updateDoc(rPlayer(M.code, M.me), { nick }));
  },
  "guess": () => {
    const r = M.room; if (!r || r.revealed === r.round || r.phase !== "play" || r.paused) return;
    const g = readRange(); if (!g) return;
    const gid = r.gameId, round = r.round;
    M.pending = { g: gid, r: round, ...g }; render();
    document.activeElement?.blur?.();
    write(() => F.setDoc(rGuess(M.code, `${gid}_${round}_${M.me}`), { gameId: gid, round, uid: M.me, lo: g.lo, hi: g.hi, at: Date.now() }),
      "Trop tard, la réponse est déjà tombée.");
  },
  "custom": () => {
    const c = readCustom("custom"); if (!c) return;
    write(async () => {
      await F.addDoc(cCustom(M.code), { text: c.t, a: c.a, u: c.u, by: M.me, at: Date.now() });
      if (isMod() && !M.room?.maison) await patchRoom({ maison: true });
    });
  },
  "l-name": () => {
    const nick = (M.drafts["l-name"] || "").trim().slice(0, 18);
    if (!nick) return;
    const L = M.local, used = new Set(L.players.map(p => p.color));
    L.players.push({ id: rid(), nick, color: COLORS.find(c => !used.has(c)) || COLORS[L.players.length % COLORS.length] });
    M.drafts["l-name"] = ""; saveLocal(); render();
  },
  "l-custom": () => {
    const c = readCustom("l-custom"); if (!c) return;
    M.local.customs.push({ id: rid(), ...c });
    M.local.maison = true; saveLocal(); render();
  },
  "l-guess": () => {
    const L = M.local, p = L.players[L.turn]; if (!p) return;
    const g = readRange(); if (!g) return;
    L.gm[p.id] = g; L.turn++; L.handoff = true;
    M.drafts.lo = ""; M.drafts.hi = "";
    saveLocal(); render();
  }
};
document.addEventListener("click", e => {
  const b = e.target.closest("[data-act]");
  if (!b || b.disabled || !app.contains(b)) return;
  const fn = ACT[b.dataset.act];
  if (fn) { e.preventDefault(); fn(b.dataset); }
});
document.addEventListener("submit", e => {
  const f = e.target.closest("form[data-form]");
  if (!f) return;
  e.preventDefault();
  FORM[f.dataset.form]?.();
});
document.addEventListener("input", e => {
  const ds = e.target.dataset || {};
  if (ds.draft) M.drafts[ds.draft] = ds.draft === "code" ? (e.target.value = normCode(e.target.value)) : e.target.value;
  // Under each end of the range, the number as the game understood it ("2,5 M" → 2 500 000).
  if (ds.draft === "lo" || ds.draft === "hi") {
    const out = document.getElementById(ds.draft + "-val"), v = parseNum(e.target.value);
    const item = M.mode === "local" ? M.local?.deck?.[M.local.round - 1] : currentItem();
    if (out) out.textContent = v != null ? withUnit(v, item?.u || "") : e.target.value.trim() ? "?" : "";
  }
  if (ds.count) {
    const r = e.target, min = +r.min, max = +r.max, v = +r.value;
    r.style.setProperty("--p", (max > min ? Math.round((v - min) / (max - min) * 100) : 100) + "%");
    const out = document.getElementById(r.id + "-out");
    if (out) out.textContent = sliderLabel(v, max);
  }
});
document.addEventListener("change", e => {
  const ds = e.target.dataset || {};
  if (!ds.count) return;
  const r = e.target, v = +r.value, count = v >= +r.max ? 0 : v;
  if (ds.count === "l-count") { M.local.count = count; saveLocal(); render(); }
  else if (isMod()) { M.room = { ...M.room, count }; write(() => patchRoom({ count })); }
});
window.addEventListener("hashchange", () => {
  const c = hashCode();
  if (!c || M.mode === "local") return;
  if (hashIsTv() && F && M.me) { if (!(M.code === c && M.tv)) enterRoom(c, true); return; }
  if (c !== M.code) { M.drafts.code = c; if (M.code) exitRoom(); else render(); }
});
window.addEventListener("beforeinstallprompt", e => { e.preventDefault(); M.installEvt = e; render(); });
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});

/* ---------- boot ---------- */
const isPlaceholder = () => !firebaseConfig.apiKey || /COLLE/.test(firebaseConfig.apiKey);
async function boot() {
  if (await Soiree.replayBoot(M, render)) return;
  M.local = store.json("local", null);
  if (isPlaceholder()) { M.mode = "setup"; render(); return; }
  render();
  try { await loadFirebase(); }
  catch { M.mode = "fatal"; M.fatal = "Impossible de charger le jeu en ligne. Vérifie ta connexion internet."; render(); return; }
  try {
    await AUTH.authStateReady();
    const u = AUTH.currentUser || (await F.signInAnonymously(AUTH)).user;
    M.me = u.uid;
    await Soiree.start().catch(() => null);
    if (Soiree.pseudo()) M.drafts.nick = Soiree.pseudo();
    await Soiree.syncStats(store).catch(() => {});
  }
  catch (e) {
    M.mode = "fatal";
    M.fatal = e && (e.code === "auth/operation-not-allowed" || e.code === "auth/admin-restricted-operation")
      ? "La connexion anonyme n'est pas activée dans Firebase (Authentication › Sign-in method › Anonyme)."
      : "Connexion impossible (" + (e?.code || "réseau") + ").";
    render(); return;
  }
  const auto = Soiree.autoJoinCode();
  if (auto && auto === hashCode()) {
    try {
      const r = await F.getDoc(rRoom(auto));
      if (r.exists()) { await joinRoom(auto, Soiree.pseudo()); enterRoom(auto); return; }
    } catch {}
  }
  const target = hashCode() || store.get("room");
  if (target && hashIsTv()) { enterRoom(target, true); return; }
  if (target) {
    try {
      const [r, p] = await Promise.all([F.getDoc(rRoom(target)), F.getDoc(rPlayer(target, M.me))]);
      if (r.exists() && p.exists()) { enterRoom(target); setTimeout(cleanupOldRooms, 8000); return; }
      if (!r.exists()) { store.set("room", null); if (hashCode()) M.err = `Aucune partie avec le code ${target}.`; }
    } catch {}
  }
  M.mode = "home"; render();
  setTimeout(cleanupOldRooms, 8000);
}

/* ---------- replay journal ----------
   Each question, everyone's range (shown to all once the answer fell), the answer and the points. */
Soiree.setJournal(() => {
  const r = M.room;
  if (!r?.gameId || !(r.deck || []).length) return null;
  const players = Object.fromEntries(M.players.map(p => [p.id, { nick: p.nick, color: p.color }]));
  const pts = Object.fromEntries(M.players.map(p => [p.id, 0]));
  const board = () => Object.fromEntries(Object.entries(pts).map(([id, n]) => [id, n + " pts"]));
  const events = [{ text: `${plural(M.players.length, "joueur")} · ${POT} points en jeu par question.`, board: board() }];
  const deck = r.deck, last = Math.min(r.round || 0, deck.length), skipped = new Set(r.skipped || []);
  for (let i = 1; i <= last; i++) {
    const item = deck[i - 1];
    if (i === r.round && r.revealed !== i && !skipped.has(i) && !everyoneAnswered(i)) break;
    events.push({ head: `Question ${i}`, text: `« ${item.t} »` });
    if (skipped.has(i)) { events.push({ text: "Question passée." }); continue; }
    const rows = scoreRound(item, guessMap(i), M.players);
    if (item.by && players[item.by]) events.push({ text: `Question maison de @${item.by}, qui ne joue pas.` });
    for (const x of rows.slice().sort((a, b) => a.lo - b.lo)) events.push({ text: `@${x.p.id} : entre ${fmt(x.lo, item.u)} et ${withUnit(x.hi, item.u)}.` });
    events.push({ text: `Réponse : ${withUnit(item.a, item.u)}.`, tone: "win" });
    const won = rows.filter(x => x.hit);
    won.forEach(x => { pts[x.p.id] += x.pts; });
    events.push({ text: won.length ? won.map(x => `@${x.p.id} +${x.pts}${x.exact ? " (dans le mille !)" : ""}`).join(", ") + "." : "Personne n'avait la bonne fourchette.", board: board() });
  }
  const sorted = Object.keys(pts).sort((a, b) => pts[b] - pts[a]);
  return { players, events, final: { title: "Classement", rows: sorted.map(id => ({ who: id, text: pts[id] + " pts" })) } };
});

{ const draw = render; render = () => { draw(); Soiree.frame(M, render); }; }
boot();
