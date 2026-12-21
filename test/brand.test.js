import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { testPlugin } from "@getnoyau/plugin-sdk";
import plugin from "../server.js";
import { addLogo, logoFile, readBrand, saveBrand, scanBrand } from "../lib/brand.js";
import { colorsFrom, fontsFrom, writingFrom } from "../lib/brand-documents.js";
import { contrast, grade, inkOn, ratioText } from "../ui-src/contrast.js";

const { permissions } = JSON.parse(readFileSync(new URL("../noyau-plugin.json", import.meta.url)));
const project = "project-abc-0a1b2c";
const IMAGE = "data:image/webp;base64,UklGRg==";
const GUIDE = "# Atlas brand\n\n## Tone of voice\nCalm and direct.\n\n## Writing rules\n- Short sentences\n- No `jargon`\n\n## Do\n1. Show the product\n\n## Don't\n- Shout\n\n## History\nFounded on a boat.";
const FOUND = {
  colors: [{ value: "#e2be70", name: "gold", uses: 9, file: "app.css", neutral: false }, { value: "#111111", name: "ink", uses: 4, file: "app.css", neutral: true }],
  fonts: [{ family: "Space Grotesk", weights: [400, 700], source: "file", uses: 3, file: "app.css" }],
  logos: [{ file: "public/logo.svg", width: 64, height: 64, data: IMAGE }],
  documents: [{ file: "docs/brand.md", title: "Atlas brand", text: GUIDE }],
  truncated: false,
};

function bench() {
  const state = { found: structuredClone(FOUND), asked: [] };
  const app = testPlugin(plugin, { permissions, accountSchedules: ["snapshots"], noyau: { projects: { brand: (input) => { state.asked.push(input); return state.found; } } } });
  const call = async (method, path, options) => { const { status, body } = await app.route(method, path, options); return status === 200 ? body : { status, ...body }; };
  const read = () => call("POST", "/brand/read", { body: { project } });
  const save = (changes) => call("PATCH", "/brand", { body: { project, ...changes } });
  return { app, state, call, read, save };
}

test("brand: the first reading fills the page from the project", async () => {
  const { state, call, read } = bench();
  assert.equal((await call("GET", "/brand", { query: { project } })).brand, null);
  const { brand, added } = await read();
  assert.deepEqual(state.asked, [{ projectId: project }]);
  assert.equal(added, 4);
  assert.deepEqual(brand.colors.map(({ value, kind }) => [value, kind]), [["#e2be70", "main"], ["#111111", "neutral"]]);
  assert.deepEqual([brand.fonts[0].family, brand.logos[0].name, brand.tone], ["Space Grotesk", "logo.svg", "Calm and direct."]);
  assert.deepEqual([brand.rules, brand.examples], [["Short sentences", "No jargon"], { do: ["Show the product"], avoid: ["Shout"] }]);
  assert.equal(brand.removed, undefined);
  assert.deepEqual((await call("GET", "/brand", { query: { project } })).brand, { ...brand, due: false });
  assert.equal((await call("GET", "/brand", { query: { project: "project-other-0a1b2c" } })).brand, null, "one page per project");
});

test("brand: reading again adds what is new, keeps edits and never brings back what was removed", async () => {
  const { state, read, save } = bench();
  const { brand } = await read();
  await save({ colors: [{ ...brand.colors[0], name: "Coin gold" }], logos: [], tone: "" });
  state.found.colors.push({ value: "#7c3aed", name: "violet", uses: 1, file: "app.css", neutral: false });
  const again = await read();
  assert.equal(again.added, 1);
  assert.deepEqual(again.brand.colors.map(({ value, name }) => [value, name]), [["#e2be70", "Coin gold"], ["#7c3aed", "violet"]]);
  assert.deepEqual([again.brand.logos, again.brand.tone], [[], ""]);
  await save({ colors: [...again.brand.colors, { value: "#111", name: "Ink", kind: "neutral" }] });
  assert.deepEqual((await read()).brand.colors.map(({ value }) => value), ["#e2be70", "#7c3aed", "#111111"]);
});

test("brand: two changes at the same time are both kept", async () => {
  const { call, read, save } = bench();
  await read();
  await Promise.all([save({ tone: "Warm" }), save({ rules: ["One idea per post"] })]);
  const { brand } = await call("GET", "/brand", { query: { project } });
  assert.deepEqual([brand.tone, brand.rules], ["Warm", ["One idea per post"]]);
});

test("brand: refuses bad colours, duplicates, unnamed fonts and unknown images", async () => {
  const { call, read, save } = bench();
  await read();
  assert.equal((await save({ colors: [{ value: "gold" }] })).status, 400);
  assert.equal((await save({ colors: [{ value: "#fff" }, { value: "#FFFFFF" }] })).status, 400);
  assert.equal((await save({ fonts: [{ family: " " }] })).status, 400);
  assert.deepEqual((await save({ logos: [{ id: "unknown", name: "x" }] })).brand.logos, []);
  const add = (data) => call("POST", "/brand/logos", { body: { project, name: "Mark", data, width: 10, height: 10 } });
  for (const data of ["https://example.com/a.png", "data:image/svg+xml;base64,PHN2Zz4=", `data:image/png;base64,${"A".repeat(300_000)}`]) assert.equal((await add(data)).status, 400);
  assert.equal((await add("data:image/png;base64,iVBORw0KGgo=")).brand.logos.at(-1).name, "Mark");
});

test("brand: writing is only taken from headings that say so", () => {
  assert.deepEqual(writingFrom([{ text: "# Notes\nWe ship on Friday.\n## Doors\n- open" }]), { tone: "", rules: [], examples: { do: [], avoid: [] } });
});

const CHARTE = `# Charte Atlas

## Ton de voix
Calme et direct.

## Règles
- Une idée par visuel

## À faire
- Montrer le produit

## À éviter
- Crier

## Écriture
1. Phrases courtes

## Polices
- **Space Grotesk** (500, 700) : titres
- **Caveat**

## Couleurs

Violet \`#7C3AED\`

### Logo
\`#E2BE70\` \`#0EA5E9\`

### Thème sombre
- **Encre** : \`#111111\`
- Or \`#e2be70\`

### À éviter
- \`#ff0000\`

## Histoire
Ticket #123456.
`;

test("brand documents: French headings, accents at the start of a word included", () => {
  assert.deepEqual(writingFrom([{ text: CHARTE }]), { tone: "Calme et direct.", rules: ["Une idée par visuel", "Phrases courtes"], examples: { do: ["Montrer le produit"], avoid: ["Crier", "#ff0000"] } });
  assert.deepEqual(writingFrom([{ text: CHARTE.normalize("NFD") }]).examples.do.length, 1, "accents written apart");
  assert.equal(writingFrom([{ text: "## Colours\n### Skin tone\n`#fecfae`" }]).tone, "");
});

test("brand documents: colours by group, once, with the words of their line", () => {
  assert.deepEqual(colorsFrom([{ file: "docs/charte.md", text: CHARTE }]).map(({ value, name, group }) => [value, name, group]), [
    ["#7c3aed", "Violet", ""], ["#e2be70", "", "Logo"], ["#0ea5e9", "", "Logo"], ["#111111", "Encre", "Thème sombre"],
  ]);
  const named = (line) => colorsFrom([{ text: `# Palette\n${line}` }]).map(({ value, name }) => [value, name]);
  assert.deepEqual(named("- **Violet** (`#70499A`): main colour"), [["#70499a", "Violet: main colour"]]);
  assert.deepEqual(named("`#E2BE70` gold, `#123456` deep blue"), [["#e2be70", "gold"], ["#123456", "deep blue"]]);
  assert.deepEqual(named("| Night | `#010203` | background |"), [["#010203", "Night"]]);
  assert.deepEqual(named("Logo: #a1a1a1 #b1b1b1"), [["#a1a1a1", "Logo"], ["#b1b1b1", "Logo"]]);
  assert.deepEqual(named("```css\n# not a heading\n--gold: #e2be70;\n```"), [["#e2be70", "gold"]]);
  assert.deepEqual(named("#fff #12345 #1234567 #11223344 page#abcdef"), []);
});

test("brand documents: fonts with their weights and use", () => {
  assert.deepEqual(fontsFrom([{ file: "a.md", text: CHARTE }]), [{ family: "Space Grotesk", weights: [500, 700], use: "titres", file: "a.md" }, { family: "Caveat", weights: [], use: "", file: "a.md" }]);
  assert.deepEqual(fontsFrom([{ text: "## Voice\n- **Short** (2): words" }]), []);
});

// The library on its own, to choose the day, the version and what was saved before.
function shelf(saved = null) {
  const stored = new Map(saved ? [[`brand.${project}`, saved]] : []);
  const found = { ...structuredClone(FOUND), documents: [] };
  const ctx = { plugin: { version: "1.0.0" }, storage: { get: async (key) => structuredClone(stored.get(key) ?? null), set: async (key, value) => { stored.set(key, structuredClone(value)); } }, noyau: { projects: { brand: async () => structuredClone(found) } } };
  return { ctx, found, scan: () => scanBrand(ctx, project), save: (changes) => saveBrand(ctx, project, changes), guide: (text) => { found.documents = [{ file: "docs/charte.md", title: "Charte", text }]; } };
}
const values = (brand) => brand.colors.map(({ value, group = "" }) => [value, group]);

test("brand: a guide that arrives later fills the page, its colours and fonts before those of the code", async () => {
  const { found, scan, guide } = shelf();
  found.colors.push({ value: "#222222", name: "coal", uses: 1, file: "app.css", neutral: true });
  const first = await scan();
  assert.deepEqual([first.brand.tone, values(first.brand)], ["", [["#e2be70", ""], ["#111111", ""], ["#222222", ""]]]);
  guide(CHARTE);
  const { brand, added, updated } = await scan();
  assert.deepEqual([brand.tone, brand.rules.length, brand.examples.do, added, updated], ["Calme et direct.", 2, ["Montrer le produit"], 3, true]);
  assert.deepEqual(values(brand), [["#7c3aed", ""], ["#e2be70", "Logo"], ["#0ea5e9", "Logo"], ["#111111", "Thème sombre"], ["#222222", ""]]);
  assert.deepEqual(brand.colors.map(({ name }) => name), ["Violet", "gold", "#0ea5e9", "ink", "coal"]);
  assert.deepEqual(brand.fonts.map(({ family, weights, use }) => [family, weights, use]), [["Space Grotesk", [400, 700], "titres"], ["Caveat", [], ""]]);
  const again = await scan();
  assert.deepEqual([again.added, again.updated], [0, false]);
  guide(CHARTE.replace("Calme et direct.", "Vif."));
  assert.equal((await scan()).brand.tone, "Vif.", "still follows the document");
  found.documents = [];
  assert.equal((await scan()).brand.tone, "Vif.", "a document taken away takes nothing back");
});

test("brand: in a first reading, a colour and a font said twice are one, complete", async () => {
  const { scan, guide } = shelf();
  guide(CHARTE);
  const { brand } = await scan();
  assert.deepEqual(brand.colors.find(({ value }) => value === "#e2be70"), { value: "#e2be70", name: "gold", kind: "main", file: "docs/charte.md", group: "Logo" });
  assert.deepEqual(brand.fonts[0], { family: "Space Grotesk", weights: [500, 700], source: "file", use: "titres", file: "docs/charte.md" });
});

test("brand: a field edited or emptied never changes again, the other ones still follow", async () => {
  const { scan, save, guide } = shelf();
  guide(CHARTE);
  const { brand } = await scan();
  await save({ tone: "", examples: { do: ["Le mien"], avoid: brand.examples.avoid } });
  await save({ fonts: [{ ...brand.fonts[0], use: "" }, brand.fonts[1]] });
  await save({ colors: brand.colors.filter(({ value }) => value !== "#7c3aed").map((color) => (color.value === "#0ea5e9" ? { ...color, group: "" } : color)) });
  guide(CHARTE.replace("Calme et direct.", "Vif.").replace("- Crier", "- Hurler").replace("- Montrer le produit", "- Autre"));
  const after = (await scan()).brand;
  assert.deepEqual([after.tone, after.examples, after.rules.length], ["", { do: ["Le mien"], avoid: ["Hurler", "#ff0000"] }, 2]);
  assert.equal(after.fonts[0].use, "");
  assert.deepEqual(values(after), [["#e2be70", "Logo"], ["#0ea5e9", ""], ["#111111", "Thème sombre"]]);
});

test("brand: a page saved by 0.3.3 keeps its texts, and its empty ones are filled", async () => {
  const { scan, guide, save, ctx } = shelf({ readAt: Date.now(), truncated: false, colors: [], fonts: [], logos: [], tone: "Mine", rules: [], examples: { do: [], avoid: ["Mine too"] }, documents: [], removed: ["color:#0ea5e9"] });
  assert.equal((await readBrand(ctx, project)).due, true, "made by another version");
  await save({ fonts: [] });
  guide(CHARTE);
  const { brand } = await scan();
  assert.deepEqual([brand.tone, brand.rules.length, brand.examples], ["Mine", 2, { do: ["Montrer le produit"], avoid: ["Mine too"] }]);
  assert.ok(!brand.colors.some(({ value }) => value === "#0ea5e9"));
});

test("brand: what a reading added while the user was editing is kept", async () => {
  const { scan, save, guide } = shelf();
  const { brand } = await scan();
  guide(CHARTE);
  await scan();
  const after = (await save({ colors: brand.colors.slice(1), seen: brand.colors.map(({ value }) => value) })).brand;
  assert.deepEqual(after.colors.map(({ value }) => value), ["#111111", "#7c3aed", "#0ea5e9"]);
  assert.deepEqual((await scan()).brand.colors.map(({ value }) => value), ["#111111", "#7c3aed", "#0ea5e9"], "the one removed stays removed");
});

test("brand: the folder is read again after a day, or after an update of the plugin", async () => {
  const { ctx, scan } = shelf();
  const { brand } = await scan();
  const due = async (now) => (await readBrand(ctx, project, now)).due;
  assert.deepEqual([await due(brand.readAt + 60_000), await due(brand.readAt + 86_400_001)], [false, true]);
  ctx.plugin.version = "1.1.0";
  assert.equal(await due(brand.readAt), true);
  await scan();
  assert.equal(await due(), false);
});

test("brand: 100 colours at most, those of the document first", async () => {
  const { scan, save, guide } = shelf();
  guide(`## Colours\n${Array.from({ length: 120 }, (_, index) => `#aa${String(index).padStart(4, "0")}`).join("\n")}`);
  const { brand } = await scan();
  assert.deepEqual([brand.colors.length, brand.colors.every(({ file }) => file === "docs/charte.md")], [100, true]);
  assert.equal((await save({ colors: brand.colors })).brand.colors.length, 100);
});

test("contrast: WCAG ratios, rounded down", () => {
  assert.equal(contrast("#000000", "#ffffff"), 21);
  assert.equal(ratioText(contrast("#777777", "#ffffff")), "4.4");
  assert.deepEqual([21, 4.5, 3, 2.9].map(grade), ["AAA", "AA", "Large", "Low"]);
  assert.deepEqual([inkOn("#e2be70"), inkOn("#111111")], ["#000000", "#ffffff"]);
});

test("brand: a logo downloads as its original from the project, one added here as its kept copy", async () => {
  const { ctx, scan } = shelf();
  const asked = [];
  const ORIGINAL = "data:image/svg+xml;base64,PHN2Zy8+";
  ctx.noyau.projects.brandFile = async (input) => { asked.push(input); if (input.file !== "public/logo.svg") throw new Error("This image is not one of the project's brand images."); return { file: input.file, name: "logo.svg", type: "image/svg+xml", size: 6, data: ORIGINAL }; };
  const { brand } = await scan();
  assert.deepEqual(await logoFile(ctx, project, brand.logos[0].id), { name: "logo.svg", type: "image/svg+xml", data: ORIGINAL, original: true });
  assert.deepEqual(asked, [{ projectId: project, file: "public/logo.svg" }]);
  const added = await addLogo(ctx, project, { name: "Avatar round.jpeg", data: "data:image/png;base64,iVBORw0K", width: 400, height: 400 });
  const own = added.brand.logos.at(-1);
  assert.deepEqual(await logoFile(ctx, project, own.id), { name: "Avatar round.png", type: "image/png", data: "data:image/png;base64,iVBORw0K", original: false });
  assert.equal(asked.length, 1, "a logo added here never asks the project");
  ctx.noyau.projects.brandFile = async () => { throw new Error("moved"); };
  await assert.rejects(logoFile(ctx, project, brand.logos[0].id), { statusCode: 404, message: /Read the project again/ });
  await assert.rejects(logoFile(ctx, project, "nope"), { statusCode: 404, message: "This logo is no longer on the page." });
});
