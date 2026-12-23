import {
  newMatch, playTile, drawTile, passTurn, revealHand, nextRound,
  legalMoves, playableEnds, ends, canDraw, canPass, handPips,
  serialize, deserialize,
} from "./engine.js";

const $ = (id) => document.getElementById(id);
const SAVE_KEY = "dominoes-save-v1";
const STATS_KEY = "dominoes-stats-v1";
const PREF_KEY = "dominoes-prefs-v1";

let prefs = { theme: "dark", sound: true };
try { Object.assign(prefs, JSON.parse(localStorage.getItem(PREF_KEY) || "{}")); } catch {}
let stats = { matches: 0, rounds: 0, wins: {}, biggestRound: 0 };
try { Object.assign(stats, JSON.parse(localStorage.getItem(STATS_KEY) || "{}")); } catch {}

let state = null;
let selected = null; // hand index
let undoSnapshot = null; // one undo, only before next hand is revealed
let countedRound = -1;
let countedMatch = false;

// ---------- sound ----------
let audioCtx = null;
function beep(freq, dur = 0.09, type = "sine", gain = 0.06) {
  if (!prefs.sound) return;
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(gain, audioCtx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + dur);
    o.connect(g).connect(audioCtx.destination);
    o.start(); o.stop(audioCtx.currentTime + dur);
  } catch {}
}
const snd = {
  place: () => { beep(220, 0.07, "triangle", 0.09); setTimeout(() => beep(160, 0.06, "triangle", 0.07), 45); },
  draw: () => beep(440, 0.07, "sine", 0.05),
  pass: () => beep(300, 0.1, "sine", 0.04),
  select: () => beep(660, 0.05, "sine", 0.04),
  win: () => [523, 659, 784].forEach((f, i) => setTimeout(() => beep(f, 0.14, "triangle", 0.07), i * 110)),
};

// ---------- tile rendering ----------
const PIP_POS = {
  0: [], 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8],
};
function halfEl(value) {
  const half = document.createElement("span");
  half.className = "half";
  for (let i = 0; i < 9; i++) {
    const cell = document.createElement("span");
    if (PIP_POS[value].includes(i)) {
      cell.className = "pip" + (value === 1 ? " red" : "");
    }
    half.appendChild(cell);
  }
  return half;
}
function tileEl(a, b, orientation) {
  const el = document.createElement("span");
  el.className = `dom ${orientation}` + (a === b ? " double" : "");
  el.setAttribute("role", "img");
  el.setAttribute("aria-label", `${a} ${b}`);
  el.append(halfEl(a), halfEl(b));
  return el;
}

// ---------- persistence ----------
function save() {
  try { localStorage.setItem(SAVE_KEY, serialize(state)); } catch {}
}
function savePrefs() { try { localStorage.setItem(PREF_KEY, JSON.stringify(prefs)); } catch {} }
function saveStats() { try { localStorage.setItem(STATS_KEY, JSON.stringify(stats)); } catch {} }

// ---------- rendering ----------
function render() {
  document.documentElement.dataset.theme = prefs.theme;
  $("sound-btn").textContent = prefs.sound ? "♪" : "∅";
  if (!state) return;

  // scoreboard
  const sb = $("scoreboard");
  sb.innerHTML = "";
  state.names.forEach((name, i) => {
    const card = document.createElement("div");
    card.className = "player-card" + (i === state.current && state.phase !== "matchEnd" ? " active" : "");
    card.innerHTML = `<span class="pname"></span><span class="ptiles">${state.hands[i].length} tiles</span><span class="pscore">${state.scores[i]}</span>`;
    card.querySelector(".pname").textContent = name;
    sb.appendChild(card);
  });

  const e = ends(state);
  $("turn-label").textContent =
    state.phase === "matchEnd" ? `${state.names[state.matchWinner]} wins the match!` :
    state.phase === "roundEnd" ? `Round ${state.round} over` :
    `Round ${state.round} · first to ${state.target} · ${state.names[state.current]} to play`;
  $("boneyard-label").textContent = state.names.length === 2 ? `Boneyard ${state.boneyard.length}` : "No boneyard";

  // chain
  const chain = $("chain");
  chain.innerHTML = "";
  if (!state.chain.length) {
    chain.innerHTML = `<div class="empty">No tiles yet — ${escapeHtml(state.names[state.current])} leads any tile.</div>`;
  } else {
    for (const t of state.chain) chain.appendChild(tileEl(t.a, t.b, t.a === t.b ? "v" : "h"));
  }

  // end buttons
  const selTile = selected !== null ? state.hands[state.current][selected] : null;
  const selEnds = selTile ? playableEnds(state, selTile) : [];
  const leftBtn = $("play-left"), rightBtn = $("play-right");
  leftBtn.textContent = e ? `◀ Play left (${e.left})` : "◀ Play tile";
  rightBtn.textContent = e ? `Play right (${e.right}) ▶` : "Play tile ▶";
  leftBtn.disabled = !(selEnds.includes("left") || selEnds.includes("any"));
  rightBtn.disabled = !(selEnds.includes("right") || selEnds.includes("any"));

  // hand (only in play phase; pass overlay covers otherwise)
  const hand = $("hand");
  hand.innerHTML = "";
  $("hand-title").textContent = state.phase === "play" ? `${state.names[state.current]}'s hand` : "Hand hidden";
  $("hand-pips").textContent = state.phase === "play" ? `${handPips(state.hands[state.current])} pips` : "";
  if (state.phase === "play") {
    const moves = legalMoves(state);
    const playableIdx = new Set(moves.map((m) => m.index));
    state.hands[state.current].forEach((tile, i) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "dom v" + (tile[0] === tile[1] ? " double" : "")
        + (playableIdx.has(i) ? " playable" : " dim")
        + (selected === i ? " selected" : "");
      btn.setAttribute("aria-label", `Tile ${tile[0]} ${tile[1]}${playableIdx.has(i) ? ", playable" : ""}`);
      btn.append(halfEl(tile[0]), halfEl(tile[1]));
      btn.addEventListener("pointerdown", (ev) => { ev.preventDefault(); onTileTap(i); });
      hand.appendChild(btn);
    });
  }

  // hint + actions
  const hint = $("hint");
  if (state.phase === "play") {
    if (canDraw(state)) hint.textContent = "Nothing matches — draw from the boneyard.";
    else if (canPass(state)) hint.textContent = "Nothing matches and no boneyard — pass.";
    else if (selected === null) hint.textContent = "Tap a glowing tile.";
    else if (selEnds.length > 1) hint.textContent = "That tile fits both ends — choose one.";
    else hint.textContent = "Tap the highlighted end to place it.";
  } else hint.textContent = "";

  $("draw-btn").hidden = !canDraw(state);
  $("pass-btn").hidden = !canPass(state);
  $("undo-btn").hidden = true; // undo lives on the pass screen (before reveal)

  // log
  const log = $("log");
  log.innerHTML = "";
  [...state.log].reverse().slice(0, 40).forEach((line) => {
    const li = document.createElement("li");
    li.textContent = line;
    log.appendChild(li);
  });

  // overlays
  const pass = $("pass-overlay");
  if (state.phase === "pass") {
    $("pass-title").textContent = `Pass to ${state.names[state.current]}`;
    $("pass-text").textContent = state.chain.length
      ? `Ends are ${e.left} and ${e.right}. Hands stay hidden until ${state.names[state.current]} is ready.`
      : `${state.names[state.current]} leads round ${state.round}.`;
    $("pass-undo-btn").hidden = !undoSnapshot;
    pass.hidden = false;
  } else pass.hidden = true;

  const round = $("round-overlay");
  if (state.phase === "roundEnd" || state.phase === "matchEnd") {
    const r = state.lastRound;
    $("round-title").textContent = state.phase === "matchEnd"
      ? `🏆 ${state.names[state.matchWinner]} wins the match`
      : r.winner === null ? "Blocked — tie, no points"
      : `${state.names[r.winner]} takes round ${state.round} (+${r.points})`;
    const rows = state.names.map((n, i) =>
      `<tr><td>${escapeHtml(n)}</td><td>${r.handPips[i]} pips left</td><td>${state.scores[i]} pts</td></tr>`).join("");
    $("round-body").innerHTML = `<p>${r.reason === "domino" ? "Domino! Last tile played." : r.reason === "blocked tie" ? "The chain blocked with a tie for lowest pips." : "Chain blocked — lowest pips wins the difference."}</p>
      <table class="round-table"><tr><th>Player</th><th>Hand</th><th>Match</th></tr>${rows}</table>`;
    $("next-round-btn").hidden = state.phase === "matchEnd";
    $("rematch-btn").hidden = state.phase !== "matchEnd";
    round.hidden = false;
  } else round.hidden = true;

  save();
}

function escapeHtml(s) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// ---------- actions ----------
function snapshot() { undoSnapshot = serialize(state); }

function afterRoundCheck() {
  if ((state.phase === "roundEnd" || state.phase === "matchEnd") && countedRound !== state.round) {
    countedRound = state.round;
    stats.rounds += 1;
    if (state.lastRound?.winner !== null && state.lastRound) {
      stats.biggestRound = Math.max(stats.biggestRound, state.lastRound.points);
    }
    snd.win();
  }
  if (state.phase === "matchEnd" && !countedMatch) {
    countedMatch = true;
    stats.matches += 1;
    const w = state.names[state.matchWinner];
    stats.wins[w] = (stats.wins[w] || 0) + 1;
  }
  saveStats();
}

function onTileTap(i) {
  if (state.phase !== "play") return;
  const tile = state.hands[state.current][i];
  const options = playableEnds(state, tile);
  if (!options.length) { beep(180, 0.08, "sine", 0.04); return; }
  if (selected === i && options.length === 1) { place(options[0]); return; }
  selected = selected === i ? null : i;
  snd.select();
  render();
}

function place(end) {
  if (selected === null) return;
  snapshot();
  state = playTile(state, selected, end);
  selected = null;
  snd.place();
  afterRoundCheck();
  render();
}

$("play-left").addEventListener("click", () => place(ends(state) ? "left" : "any"));
$("play-right").addEventListener("click", () => place(ends(state) ? "right" : "any"));
$("draw-btn").addEventListener("click", () => {
  snapshot();
  state = drawTile(state);
  selected = null;
  snd.draw();
  render();
});
$("pass-btn").addEventListener("click", () => {
  snapshot();
  state = passTurn(state);
  selected = null;
  snd.pass();
  afterRoundCheck();
  render();
});
$("ready-btn").addEventListener("click", () => {
  undoSnapshot = null; // revealed: no take-backs
  state = revealHand(state);
  selected = null;
  render();
});
$("pass-undo-btn").addEventListener("click", () => {
  if (!undoSnapshot) return;
  state = deserialize(undoSnapshot);
  state.phase = "play"; // back to the player who just moved
  undoSnapshot = null;
  selected = null;
  render();
});

// ---------- setup ----------
let setupCount = 2, setupTarget = 100;
function renderNameFields() {
  const wrap = $("name-fields");
  wrap.innerHTML = "";
  const defaults = state?.names || ["Player 1", "Player 2", "Player 3", "Player 4"];
  for (let i = 0; i < setupCount; i++) {
    const label = document.createElement("label");
    label.className = "field";
    label.textContent = `Player ${i + 1} name`;
    const input = document.createElement("input");
    input.maxLength = 16;
    input.value = defaults[i] || `Player ${i + 1}`;
    input.id = `setup-name-${i}`;
    label.appendChild(input);
    wrap.appendChild(label);
  }
}
$("player-count").addEventListener("click", (ev) => {
  const btn = ev.target.closest("[data-count]");
  if (!btn) return;
  setupCount = Number(btn.dataset.count);
  document.querySelectorAll("#player-count .seg").forEach((b) => b.classList.toggle("active", b === btn));
  renderNameFields();
});
$("target-select").addEventListener("click", (ev) => {
  const btn = ev.target.closest("[data-target]");
  if (!btn) return;
  setupTarget = Number(btn.dataset.target);
  document.querySelectorAll("#target-select .seg").forEach((b) => b.classList.toggle("active", b === btn));
});
function openSetup() { renderNameFields(); $("setup-overlay").hidden = false; }
$("new-btn").addEventListener("click", openSetup);
$("setup-cancel").addEventListener("click", () => { $("setup-overlay").hidden = true; });
$("start-btn").addEventListener("click", () => {
  const names = Array.from({ length: setupCount }, (_, i) =>
    ($(`setup-name-${i}`).value.trim() || `Player ${i + 1}`));
  state = newMatch({ names, target: setupTarget });
  selected = null; undoSnapshot = null; countedRound = -1; countedMatch = false;
  $("setup-overlay").hidden = true;
  snd.draw();
  render();
});
$("next-round-btn").addEventListener("click", () => {
  state = nextRound(state);
  selected = null; undoSnapshot = null;
  render();
});
$("rematch-btn").addEventListener("click", () => {
  state = newMatch({ names: state.names, target: state.target });
  selected = null; undoSnapshot = null; countedRound = -1; countedMatch = false;
  render();
});

// ---------- chrome ----------
$("theme-btn").addEventListener("click", () => {
  prefs.theme = prefs.theme === "dark" ? "felt" : prefs.theme === "felt" ? "light" : "dark";
  savePrefs(); render();
});
$("sound-btn").addEventListener("click", () => { prefs.sound = !prefs.sound; savePrefs(); render(); });
$("rules-btn").addEventListener("click", () => $("rules-dialog").showModal());
$("stats-btn").addEventListener("click", () => {
  const wins = Object.entries(stats.wins).sort((a, b) => b[1] - a[1])
    .map(([n, w]) => `<tr><td>${escapeHtml(n)}</td><td>${w} match wins</td></tr>`).join("");
  $("stats-body").innerHTML = `<table class="round-table">
    <tr><td>Matches finished</td><td>${stats.matches}</td></tr>
    <tr><td>Rounds played</td><td>${stats.rounds}</td></tr>
    <tr><td>Biggest round</td><td>${stats.biggestRound} pts</td></tr>${wins}</table>
    <p>Stats live on this device only.</p>`;
  $("stats-dialog").showModal();
});
$("clear-stats").addEventListener("click", () => {
  stats = { matches: 0, rounds: 0, wins: {}, biggestRound: 0 };
  saveStats();
  $("stats-dialog").close();
});
document.querySelectorAll("[data-close]").forEach((b) =>
  b.addEventListener("click", () => b.closest("dialog").close()));

// ---------- boot: resume or fresh ----------
try {
  const saved = localStorage.getItem(SAVE_KEY);
  if (saved) state = deserialize(saved);
} catch { state = null; }
if (!state) state = newMatch({ names: ["Player 1", "Player 2"], target: 100 });
if (state.phase === "roundEnd" || state.phase === "matchEnd") countedRound = state.round;
if (state.phase === "matchEnd") countedMatch = true;
render();
