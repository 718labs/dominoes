# Dominoes — SPEC

718labs client-only game. Zero-build vanilla HTML/CSS/ES modules, no server components.

## Game
- Double-six set (28 tiles). 2 players (7 tiles each, 14-tile boneyard, draw rules)
  or 4 players (7 each, no boneyard, block rules).
- Pass-and-play on one device with a hide-hand pass screen between turns; a hand is
  only revealed when its owner taps ready. Resumed saves always start covered.
- Play left/right chain ends; doubles crosswise. Stuck players draw until playable
  (2P) or pass when no boneyard remains.
- Round scoring: domino (last tile) scores all pips left in other hands; blocked
  round goes to lowest hand pips for the difference; tie for lowest scores nobody.
- Match to 50/100/150 (default 100); round winner leads next round.
- Undo: once, only before the next player reveals their hand.
- Save/resume match, lifetime stats, Web Audio sounds with mute, dark/felt/light themes.
- Rules dialog teaches play and carries the permanent "Install on your phone" section.

## Standard
- Mobile-first responsive, no horizontal scroll, 44px+ targets, controls 52px.
- Unified Pointer Events for tiles (mouse/trackpad/touch/pen one path); buttons native
  click; hover styles gated behind `@media (hover:hover) and (pointer:fine)`, never required.
- PWA from day one: manifest (standalone, 192/512/maskable), service worker offline
  precache, install button / iOS Add to Home Screen hint, Apple meta tags.
- Favicons PNG/ICO/Apple-touch. `.nojekyll`.
- Asset versioning: CSS/JS URLs carry `?v=YYYYMMDD-<short>` (currently
  `?v=20261223-dom001`); bump on every CSS/JS change and bump the service-worker
  cache name to match.
- Engine (`src/engine.js`) pure and DOM-free; UI in `src/app.js`.

## Tests
`npm test` — set/deal, matching ends, orientation, draw/pass legality, domino and
blocked scoring, match win, serialize/resume privacy, PWA wiring, pointer/hover rules.
