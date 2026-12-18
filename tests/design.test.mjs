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
  assert.match(css, /\[hidden\]\{display:none!important\}/);
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /:focus-visible/);
});
