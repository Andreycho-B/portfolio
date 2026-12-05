import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const MARKUP_URL = new URL("./ProjectsLensDrum.astro", import.meta.url);
const STYLES_URL = new URL("./studio-stage.css", import.meta.url);
const GUIDANCE_TEXT = "Siéntate para comenzar · o explora libremente";
const NOTE_TEXT = "Animaciones reducidas por tu sistema";

const readRuleBody = (styles, selector, searchFrom = 0) => {
  const start = styles.indexOf(selector, searchFrom);
  assert.notEqual(start, -1, `Regla no encontrada: ${selector}`);
  const open = styles.indexOf("{", start);
  const close = styles.indexOf("}", open);
  return { start, body: styles.slice(open + 1, close) };
};

test("markup: la pista de entrada contiene la guía original y la nota de movimiento reducido", async () => {
  const markup = await readFile(MARKUP_URL, "utf8");
  assert.ok(
    markup.includes('<p class="studio-entry-hint" data-studio-entry-hint data-nosnippet>'),
    "la pista debe conservar su clase y atributos",
  );
  assert.ok(markup.includes(GUIDANCE_TEXT), "la guía original no debe alterarse");
  assert.ok(
    markup.includes(`<span class="studio-entry-hint-note">${NOTE_TEXT}</span>`),
    "la nota de movimiento reducido debe existir dentro de la pista",
  );
});

test("css: la nota está oculta por defecto (movimiento normal intacto)", async () => {
  const styles = await readFile(STYLES_URL, "utf8");
  const base = readRuleBody(styles, ".studio-entry-hint-note");
  assert.match(base.body, /display:\s*none/, "la nota debe estar oculta fuera del media query");
});

test("css: bajo prefers-reduced-motion la nota se muestra y hereda la cascada correcta", async () => {
  const styles = await readFile(STYLES_URL, "utf8");
  const mediaStart = styles.indexOf("@media (prefers-reduced-motion: reduce)");
  assert.notEqual(mediaStart, -1, "debe existir el media query de movimiento reducido");
  const mediaBlock = styles.slice(mediaStart, styles.indexOf("\n}", mediaStart));
  const reduced = readRuleBody(mediaBlock, ".studio-entry-hint-note");
  assert.match(reduced.body, /display:\s*block/, "la nota debe mostrarse en movimiento reducido");
  assert.match(reduced.body, /font-size:\s*9\.5px/, "la nota debe ser tipográficamente secundaria");
  assert.match(reduced.body, /margin-top:\s*5px/);
  assert.match(reduced.body, /color:\s*rgba\(255,\s*255,\s*255,\s*0\.62\)/);
  const base = readRuleBody(styles, ".studio-entry-hint-note");
  assert.ok(
    base.start < mediaStart + reduced.start,
    "la regla base debe preceder a la del media query para ganar la cascada",
  );
});

test("css: la pista mantiene nowrap para que ambas líneas no se reflowen", async () => {
  const styles = await readFile(STYLES_URL, "utf8");
  const hint = readRuleBody(
    styles,
    '.projects-lens-section[data-stage-mode="studio"] .studio-entry-hint',
  );
  assert.match(hint.body, /white-space:\s*nowrap/);
});

test("css: el anulado de transition va tras la regla posicionada para ganar orden y especificidad", async () => {
  const styles = await readFile(STYLES_URL, "utf8");
  const hintBase = styles.indexOf(
    '.projects-lens-section[data-stage-mode="studio"] .studio-entry-hint',
  );
  const mediaStart = styles.indexOf("@media (prefers-reduced-motion: reduce)", hintBase);
  assert.ok(
    mediaStart > hintBase,
    "el media query de movimiento reducido debe ir después de la regla posicionada de la pista",
  );
  const mediaBlock = styles.slice(mediaStart, styles.indexOf("\n}", mediaStart));
  assert.match(
    mediaBlock,
    /\.projects-lens-section\[data-stage-mode="studio"\] \.studio-entry-hint \{[^}]*transition:\s*none/s,
    "el anulado debe usar el selector posicionado (0,3,0) para vencer a la regla base",
  );
});
