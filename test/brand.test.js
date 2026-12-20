import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { testPlugin } from "@getnoyau/plugin-sdk";
import plugin from "../server.js";
import { writingFrom } from "../lib/brand.js";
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
  assert.deepEqual((await call("GET", "/brand", { query: { project } })).brand, brand);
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

test("contrast: WCAG ratios, rounded down", () => {
  assert.equal(contrast("#000000", "#ffffff"), 21);
  assert.equal(ratioText(contrast("#777777", "#ffffff")), "4.4");
  assert.deepEqual([21, 4.5, 3, 2.9].map(grade), ["AAA", "AA", "Large", "Low"]);
  assert.deepEqual([inkOn("#e2be70"), inkOn("#111111")], ["#000000", "#ffffff"]);
});
