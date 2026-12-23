import test from "node:test";
import assert from "node:assert/strict";
import {
  fullSet, newMatch, playTile, drawTile, passTurn, revealHand, nextRound,
  legalMoves, playableEnds, ends, canDraw, canPass, handPips,
  serialize, deserialize,
} from "../src/engine.js";

const seeded = (seed = 42) => () => {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return seed / 2147483648;
};

function rig(overrides = {}) {
  const s = newMatch({ names: ["A", "B"], target: 100, rng: seeded() });
  Object.assign(s, { phase: "play", chain: [], passes: 0, current: 0 }, overrides);
  return s;
}

test("double-six set has 28 unique tiles", () => {
  const set = fullSet();
  assert.equal(set.length, 28);
  assert.equal(new Set(set.map((t) => t.join("-"))).size, 28);
});

test("deal: 2P gets 7 each + 14 boneyard; 4P gets 7 each, no boneyard", () => {
  const two = newMatch({ names: ["A", "B"], rng: seeded(1) });
  assert.deepEqual(two.hands.map((h) => h.length), [7, 7]);
  assert.equal(two.boneyard.length, 14);
  const four = newMatch({ names: ["A", "B", "C", "D"], rng: seeded(2) });
  assert.deepEqual(four.hands.map((h) => h.length), [7, 7, 7, 7]);
  assert.equal(four.boneyard.length, 0);
  const all = [...two.hands.flat(), ...two.boneyard].map((t) => t.join("-"));
  assert.equal(new Set(all).size, 28);
});

test("matching: playable ends computed against both chain ends", () => {
  const s = rig({ chain: [{ a: 6, b: 3 }] });
  assert.deepEqual(playableEnds(s, [6, 6]), ["left"]);
  assert.deepEqual(playableEnds(s, [3, 5]), ["right"]);
  assert.deepEqual(playableEnds(s, [3, 6]), ["left", "right"]);
  assert.deepEqual(playableEnds(s, [1, 2]), []);
  assert.deepEqual(playableEnds(rig(), [1, 2]), ["any"]);
});

test("placement orients tiles so matching values touch", () => {
  let s = rig({ hands: [[[2, 6], [0, 0]], [[1, 1]]], chain: [{ a: 6, b: 3 }] });
  s = playTile(s, 0, "left");
  assert.deepEqual(s.chain[0], { a: 2, b: 6 });
  assert.deepEqual(ends(s), { left: 2, right: 3 });
  assert.equal(s.current, 1);
  assert.equal(s.phase, "pass");

  let s2 = rig({ hands: [[[3, 5], [0, 0]], [[1, 1]]], chain: [{ a: 6, b: 3 }] });
  s2 = playTile(s2, 0, "right");
  assert.deepEqual(s2.chain[1], { a: 3, b: 5 });
});

test("illegal placement throws; engine does not mutate input", () => {
  const s = rig({ hands: [[[1, 2]], [[1, 1]]], chain: [{ a: 6, b: 3 }] });
  assert.throws(() => playTile(s, 0, "left"));
  const s2 = rig({ hands: [[[6, 6], [0, 1]], [[1, 1]]], chain: [{ a: 6, b: 3 }] });
  const before = serialize(s2);
  playTile(s2, 0, "left");
  assert.equal(serialize(s2), before);
});

test("draw only when stuck; drawn tile joins hand, turn stays", () => {
  let s = rig({ hands: [[[1, 2]], [[1, 1]]], boneyard: [[4, 4], [6, 6]], chain: [{ a: 6, b: 3 }] });
  assert.equal(canDraw(s), true);
  assert.equal(canPass(s), false);
  s = drawTile(s);
  assert.equal(s.hands[0].length, 2);
  assert.equal(s.current, 0);
  assert.equal(canDraw(s), false); // now holds [6,6], must play
  const playable = rig({ hands: [[[6, 1]], [[1, 1]]], boneyard: [[4, 4]], chain: [{ a: 6, b: 3 }] });
  assert.throws(() => drawTile(playable));
});

test("pass only when stuck with empty boneyard", () => {
  const s = rig({ hands: [[[1, 2]], [[1, 1]]], boneyard: [], chain: [{ a: 6, b: 3 }] });
  assert.equal(canPass(s), true);
  const s2 = passTurn(s);
  assert.equal(s2.current, 1);
  assert.equal(s2.passes, 1);
  assert.throws(() => passTurn(rig({ hands: [[[6, 1]], [[1, 1]]], boneyard: [], chain: [{ a: 6, b: 3 }] })));
});

test("domino: last tile scores all pips left in other hands", () => {
  let s = rig({ hands: [[[6, 6]], [[5, 5], [3, 4]]], boneyard: [], chain: [{ a: 6, b: 3 }] });
  s = playTile(s, 0, "left");
  assert.equal(s.phase, "roundEnd");
  assert.equal(s.lastRound.winner, 0);
  assert.equal(s.lastRound.points, 17);
  assert.equal(s.scores[0], 17);
  assert.equal(s.starter, 0);
});

test("blocked round: lowest pips wins the difference", () => {
  let s = rig({
    names: ["A", "B"], hands: [[[1, 2]], [[5, 6]]], boneyard: [],
    chain: [{ a: 6, b: 3 }], passes: 1, current: 1,
  });
  // B holds [5,6]: 6 matches left end, so make chain ends 3/4 instead
  s.chain = [{ a: 3, b: 4 }];
  s = passTurn(s);
  assert.equal(s.phase, "roundEnd");
  assert.equal(s.lastRound.winner, 0);
  assert.equal(s.lastRound.points, 11 - 3);
});

test("blocked tie scores nobody", () => {
  let s = rig({ hands: [[[1, 4]], [[2, 3]]], boneyard: [], chain: [{ a: 6, b: 6 }], passes: 1, current: 1 });
  s = passTurn(s);
  assert.equal(s.lastRound.winner, null);
  assert.deepEqual(s.scores, [0, 0]);
});

test("reaching target ends match; next round redeals", () => {
  let s = rig({ hands: [[[6, 6]], [[6, 5]]], boneyard: [], chain: [{ a: 6, b: 3 }], scores: [95, 40] });
  s = playTile(s, 0, "left");
  assert.equal(s.phase, "matchEnd");
  assert.equal(s.matchWinner, 0);

  let r = rig({ hands: [[[6, 6]], [[5, 5]]], boneyard: [], chain: [{ a: 6, b: 3 }] });
  r = playTile(r, 0, "left");
  r = nextRound(r, seeded(7));
  assert.equal(r.round, 2);
  assert.deepEqual(r.hands.map((h) => h.length), [7, 7]);
  assert.equal(r.phase, "pass");
});

test("serialize round-trip; resume never exposes a hand", () => {
  const s = rig({ hands: [[[6, 6]], [[5, 5]]], chain: [{ a: 6, b: 3 }] });
  const back = deserialize(serialize(s));
  assert.equal(back.phase, "pass");
  assert.deepEqual(back.hands, s.hands);
  assert.throws(() => deserialize("{}"));
  assert.equal(handPips([[6, 6], [0, 5]]), 17);
  assert.equal(revealHand(back).phase, "play");
});

test("random playouts conserve tiles and terminate rounds", () => {
  for (let seed = 1; seed <= 30; seed++) {
    const rng = seeded(seed * 977);
    let s = newMatch({ names: ["A", "B"], target: 100000, rng });
    let guard = 0;
    while (s.phase !== "roundEnd" && guard++ < 500) {
      if (s.phase === "pass") { s = revealHand(s); continue; }
      const moves = legalMoves(s);
      if (moves.length) {
        const m = moves[Math.floor(rng() * moves.length)];
        s = playTile(s, m.index, m.end);
      } else if (canDraw(s)) s = drawTile(s);
      else s = passTurn(s);
      const total = s.hands.flat().length + s.boneyard.length + s.chain.length;
      assert.equal(total, 28);
    }
    assert.equal(s.phase, "roundEnd", `seed ${seed} should finish`);
  }
});
