import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";

const root = new URL("../", import.meta.url);
const read = (p) => readFileSync(new URL(p, root), "utf8");

test("PWA wiring: manifest, icons, service worker, versioned assets", () => {
  const manifest = JSON.parse(read("manifest.webmanifest"));
  assert.equal(manifest.display, "standalone");
  assert.equal(manifest.start_url, ".");
  assert.deepEqual(manifest.icons.map((i) => i.sizes), ["192x192", "512x512", "512x512"]);
  assert.equal(manifest.icons[2].purpose, "maskable");
  for (const icon of ["favicon.ico", "favicon-32.png", "apple-touch-icon.png", "icon-192.png", "icon-512.png", "maskable-512.png", ".nojekyll", "SPEC.md"]) {
    assert.ok(existsSync(new URL(icon, root)), icon);
  }
  const html = read("index.html");
  assert.match(html, /manifest\.webmanifest/);
  assert.match(html, /apple-mobile-web-app-capable/);
  const versions = [...html.matchAll(/\?v=([\w-]+)/g)].map((m) => m[1]);
  assert.ok(versions.length >= 4 && new Set(versions).size === 1, "one shared asset version");
  const sw = read("sw.js");
  assert.ok(sw.includes(versions[0]), "sw cache tied to asset version");
  assert.match(sw, /caches\.open/);
});

test("install instructions permanent in rules dialog", () => {
  const html = read("index.html");
  assert.match(html, /Install on your phone/);
  assert.match(html, /Add to Home Screen/);
  assert.match(html, /works offline/);
});

test("unified pointer input; hover gated to fine pointers", () => {
  const app = read("src/app.js");
  assert.match(app, /pointerdown/);
  assert.doesNotMatch(app, /touchstart|mousedown/);
  const css = read("src/styles/app.css");
  assert.match(css, /@media \(hover: hover\) and \(pointer: fine\)/);
  assert.match(css, /overflow-x: hidden/);
});
