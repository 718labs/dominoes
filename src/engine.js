// Dominoes engine — pure, DOM-free. Double-six draw/block rules.
// Tiles are [a,b] with a<=b in hands/boneyard; chain entries are oriented
// {a,b} left-to-right as placed.

export function fullSet() {
  const tiles = [];
  for (let a = 0; a <= 6; a++) for (let b = a; b <= 6; b++) tiles.push([a, b]);
  return tiles;
}

export function pips(tile) { return tile[0] + tile[1]; }
export function handPips(hand) { return hand.reduce((s, t) => s + pips(t), 0); }

export function shuffle(arr, rng = Math.random) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const clone = (s) => JSON.parse(JSON.stringify(s));

export function newMatch({ names = ["Player 1", "Player 2"], target = 100, rng = Math.random } = {}) {
  const players = names.length;
  if (players !== 2 && players !== 4) throw new Error("Dominoes supports 2 or 4 players");
  const state = {
    names: names.slice(),
    target,
    scores: Array(players).fill(0),
    round: 0,
    starter: 0,
    phase: "pass", // pass | play | roundEnd | matchEnd
    hands: [], boneyard: [], chain: [],
    current: 0, passes: 0,
    log: [],
    lastRound: null, // {winner|null, points, reason, handPips[]}
    matchWinner: null,
  };
  return dealRound(state, rng);
}

export function dealRound(state, rng = Math.random) {
  const s = clone(state);
  const players = s.names.length;
  const deck = shuffle(fullSet(), rng);
  s.hands = [];
  for (let p = 0; p < players; p++) s.hands.push(deck.slice(p * 7, p * 7 + 7));
  s.boneyard = deck.slice(players * 7); // 14 for 2P, 0 for 4P
  s.chain = [];
  s.round += 1;
  s.current = s.starter;
  s.passes = 0;
  s.phase = "pass";
  s.lastRound = null;
  s.log.push(`Round ${s.round}: ${s.names[s.current]} leads.`);
  return s;
}

export function ends(state) {
  if (!state.chain.length) return null;
  return { left: state.chain[0].a, right: state.chain[state.chain.length - 1].b };
}

// Which ends can this tile play on? [] | ['left'] | ['right'] | ['left','right'] | ['any'] (empty chain)
export function playableEnds(state, tile) {
  const e = ends(state);
  if (!e) return ["any"];
  const out = [];
  if (tile[0] === e.left || tile[1] === e.left) out.push("left");
  if (tile[0] === e.right || tile[1] === e.right) out.push("right");
  return out;
}

export function legalMoves(state, player = state.current) {
  const moves = [];
  state.hands[player].forEach((tile, index) => {
    for (const end of playableEnds(state, tile)) moves.push({ index, tile, end });
  });
  return moves;
}

export function canDraw(state) {
  return state.phase === "play" && state.boneyard.length > 0 && legalMoves(state).length === 0;
}
export function canPass(state) {
  return state.phase === "play" && state.boneyard.length === 0 && legalMoves(state).length === 0;
}

function endRound(s, winner, points, reason) {
  s.phase = "roundEnd";
  s.lastRound = { winner, points, reason, handPips: s.hands.map(handPips) };
  if (winner !== null) {
    s.scores[winner] += points;
    s.starter = winner;
    s.log.push(`${s.names[winner]} wins the round (${reason}) +${points}.`);
  } else {
    s.log.push(`Round blocked with a tie — no points.`);
  }
  const top = Math.max(...s.scores);
  if (top >= s.target && s.scores.filter((x) => x === top).length === 1) {
    s.phase = "matchEnd";
    s.matchWinner = s.scores.indexOf(top);
    s.log.push(`${s.names[s.matchWinner]} wins the match ${top} points.`);
  }
  return s;
}

function advance(s) {
  s.current = (s.current + 1) % s.names.length;
  s.phase = "pass";
  return s;
}

export function playTile(state, index, end) {
  if (state.phase !== "play") throw new Error("Not in play phase");
  const s = clone(state);
  const hand = s.hands[s.current];
  const tile = hand[index];
  if (!tile) throw new Error("No such tile");
  const options = playableEnds(s, tile);
  if (!options.length) throw new Error("Tile does not match either end");
  const chosen = options.includes(end) ? end : options[0];
  hand.splice(index, 1);
  const e = ends(s);
  if (!e) {
    s.chain.push({ a: tile[0], b: tile[1] });
  } else if (chosen === "left") {
    // matching value must touch chain: placed tile's b === left end
    s.chain.unshift(tile[1] === e.left ? { a: tile[0], b: tile[1] } : { a: tile[1], b: tile[0] });
  } else {
    s.chain.push(tile[0] === e.right ? { a: tile[0], b: tile[1] } : { a: tile[1], b: tile[0] });
  }
  s.passes = 0;
  s.log.push(`${s.names[s.current]} plays [${tile[0]}|${tile[1]}]${e ? " " + chosen : ""}.`);
  if (hand.length === 0) {
    const points = s.hands.reduce((sum, h, p) => (p === s.current ? sum : sum + handPips(h)), 0);
    return endRound(s, s.current, points, "domino");
  }
  return advance(s);
}

export function drawTile(state) {
  if (!canDraw(state)) throw new Error("Cannot draw: a play exists or boneyard is empty");
  const s = clone(state);
  const tile = s.boneyard.pop();
  s.hands[s.current].push(tile);
  s.log.push(`${s.names[s.current]} draws from the boneyard (${s.boneyard.length} left).`);
  return s; // same player, still play phase
}

export function passTurn(state) {
  if (!canPass(state)) throw new Error("Cannot pass: a play or draw exists");
  const s = clone(state);
  s.passes += 1;
  s.log.push(`${s.names[s.current]} passes.`);
  if (s.passes >= s.names.length) {
    const totals = s.hands.map(handPips);
    const low = Math.min(...totals);
    const winners = totals.map((t, i) => (t === low ? i : -1)).filter((i) => i >= 0);
    if (winners.length !== 1) return endRound(s, null, 0, "blocked tie");
    const w = winners[0];
    const points = totals.reduce((sum, t, p) => (p === w ? sum : sum + t), 0) - low;
    return endRound(s, w, Math.max(points, 0), "blocked, lowest pips");
  }
  return advance(s);
}

export function revealHand(state) {
  const s = clone(state);
  if (s.phase === "pass") s.phase = "play";
  return s;
}

export function nextRound(state, rng = Math.random) {
  if (state.phase !== "roundEnd") throw new Error("Round is not over");
  return dealRound(state, rng);
}

export function serialize(state) { return JSON.stringify(state); }
export function deserialize(json) {
  const s = JSON.parse(json);
  if (!s || !Array.isArray(s.hands) || !Array.isArray(s.names) || !Array.isArray(s.scores)) {
    throw new Error("Corrupt save");
  }
  // Never resume with a hand exposed.
  if (s.phase === "play") s.phase = "pass";
  return s;
}
