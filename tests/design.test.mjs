import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (name) => readFile(new URL(`../${name}`, import.meta.url), "utf8");

test("Dead Lift File keeps its signature interaction and anti-slop constraints", async () => {
  const [html, css, app] = await Promise.all([read("index.html"), read("styles.css"), read("app.js")]);
  assert.match(html, /id="sessionScrub"/);
  assert.match(html, /id="attemptCards"/);
  assert.match(html, /id="sleeve"/);
  assert.match(html, /id="setIncisions"/);
  assert.match(app, /plateLoad/);
  assert.match(app, /20 kg bar/);
  assert.doesNotMatch(css, /linear-gradient|radial-gradient|backdrop-filter|#c9f16f/i);
  assert.match(css, /\[hidden\]\s*\{\s*display:\s*none\s*!important;?\s*\}/);
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /:focus-visible/);
});

test("mobile layout has explicit collision-free responsive gates", async () => {
  const [css, app] = await Promise.all([read("styles.css"), read("app.js")]);
  assert.match(css, /font-size:\s*clamp\(43px,\s*13\.5vw,\s*58px\)/);
  assert.match(css, /grid-template-columns:\s*minmax\(118px,\s*34vw\)\s*minmax\(0,\s*1fr\)/);
  assert.match(css, /\.case-facts\s*\{[^}]*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/s);
  assert.match(css, /@container \(max-width: 460px\)/);
  assert.match(css, /\.specimen-facts div:last-child\s*\{\s*grid-column:\s*1 \/ -1/);
  assert.match(css, /\.incision\s*\{[^}]*grid-template-columns:\s*58px minmax\(0,\s*1fr\) 50px/s);
  assert.match(css, /\.evidence-list li::before\s*\{[^}]*white-space:\s*nowrap/s);
  assert.match(css, /--sleeve-scale:\s*\.64/);
  assert.match(app, /setProperty\("--plate-w"/);
  assert.doesNotMatch(css, /(^|[;{]\s*)width:\s*430px|right:\s*-34%/m);
});

test("motion is meaningful, transform based, and reduced-motion safe", async () => {
  const [css, app] = await Promise.all([read("styles.css"), read("app.js")]);
  assert.match(css, /@keyframes plate-roll-in/);
  assert.match(css, /@keyframes stamp-press/);
  assert.match(css, /@keyframes plate-slide-in/);
  assert.match(css, /@keyframes incision-cut/);
  assert.match(css, /\.reveal-section\.is-visible/);
  assert.match(css, /prefers-reduced-motion: reduce[\s\S]*\.reveal-section/);
  assert.match(app, /IntersectionObserver/);
  assert.match(app, /prefers-reduced-motion: reduce/);
});

test("assets are versioned and critical CSS prevents raw HTML fallback", async () => {
  const [html, privacy, app] = await Promise.all([read("index.html"), read("privacy.html"), read("app.js")]);
  assert.match(html, /data-critical-css/);
  assert.match(privacy, /data-critical-css/);
  assert.match(html, /styles\.css\?v=[a-f0-9]{12}/);
  assert.match(html, /app\.js\?v=[a-f0-9]{12}/);
  assert.match(app, /engine\.js\?v=[a-f0-9]{12}/);
  assert.match(app, /fetchWithTimeout\("\/api\/session"/);
  assert.doesNotMatch(html, /Opening the file|Checking connection/);
});
