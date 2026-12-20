import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { testPlugin } from "@getnoyau/plugin-sdk";
import plugin from "../server.js";
import { nicheFrom } from "../lib/brand-documents.js";
import { languageOf } from "../lib/niche.js";
import { aiAnswer, publicPage } from "./fake-insights.js";

const { permissions } = JSON.parse(readFileSync(new URL("../noyau-plugin.json", import.meta.url)));
const project = "project-abc-0a1b2c";
const GUIDE = "# Atlas\n\n## Niche\n- Piano\n- Sheet music\n- piano\n\nLanguage: French\nFollow: t.me/pianonews, https://closed.example, @rival.bsky.social\n\n## Colours\n- Violet `#7c3aed`";
const read = (text) => nicheFrom([{ file: "brand.md", text }]);

async function bench(text = GUIDE, { open = true } = {}) {
  const state = { text, scans: 0, asked: 0, read: [] };
  const app = testPlugin(plugin, {
    permissions, accountSchedules: ["snapshots", "insights"],
    web: (url) => { state.read.push(url); if (url.startsWith("https://closed.example") && !state.open) throw new Error("robots"); return url.startsWith("https://closed.example") ? { status: 200, text: publicPage("https://magazine.example/feed?a=1&b=2").text } : publicPage(url); },
    ai: (input) => { state.asked += 1; return JSON.stringify(aiAnswer(input)); },
    noyau: { projects: { data: () => ({ data: null, updatedAt: null }), brand: () => { state.scans += 1; if (state.broken) throw new Error("no folder"); return { colors: [], fonts: [], logos: [], truncated: false, documents: state.text === null ? [] : [{ file: "docs/brand.md", title: "Atlas", text: state.text }] }; } } },
  });
  const call = async (method, path, options) => { const { status, body } = await app.route(method, path, options); return status === 200 ? body : { status, ...body }; };
  const page = () => call("GET", "/trends", { query: { project } });
  const fill = async () => { await call("POST", "/trends/document", { body: { project } }); return page(); };
  const brand = () => call("POST", "/brand/read", { body: { project } });
  const save = (topics, more) => call("PUT", "/trends", { body: { project, topics, language: "fr", ...more } });
  if (open) await fill();
  return { app, state, call, page, fill, brand, save };
}

test("niche section: lists, comma lines and French headings, in any case and at any level", () => {
  assert.deepEqual(read("#### THEMATIQUES :\nPiano, partitions, apprendre le piano\n\nLangue : anglais\n**À suivre :**\n- [Rival](https://rival.example), a competitor\n- t.me/pianonews").topics, ["Piano", "partitions", "apprendre le piano"]);
  const french = read("## 2. Thématiques\n1. **Piano** : pour débuter\n2. #partitions (gratuites)\n\nLangue : anglais\n**À suivre :**\n- [Rival](https://rival.example)\n- `t.me/pianonews`\n\n## Histoire\n- a boat");
  assert.deepEqual([french.topics, french.language, french.follows, french.files], [["Piano", "partitions"], "anglais", ["https://rival.example", "t.me/pianonews"], ["brand.md"]]);
  for (const title of ["Niche", "Topics", "Trend topics", "Sujets", "Our niche and topics"]) assert.deepEqual(read(`# ${title}\npiano`).topics, ["piano"], title);
  assert.deepEqual(read("## Niche\n### Topics\n- piano\n### Follow\n- t.me/pianonews\n### Language\nEnglish"), { found: true, files: ["brand.md"], topics: ["piano"], refused: [], language: "English", follows: ["t.me/pianonews"] });
  assert.deepEqual(read("## Niche\n- **Follow:**\n  - t.me/pianonews\n- piano").topics, ["piano"]);
});

test("niche section: sentences, long items and topics to avoid are not topics", () => {
  assert.deepEqual(read("## Niche\nWe help people who learn the piano, at any age.\n- piano\n- everything about playing the piano well").topics, ["piano"]);
  assert.deepEqual(read("## Topics\n- everything about playing the piano well").refused, ["everything about playing the piano well"]);
  for (const text of ["## Avoid\n### Topics\n- politics", "## Topics to avoid\n- politics", "## Tone\n- Calm", "```\n## Niche\n- piano\n```", ""]) assert.equal(read(text).found, false, text);
  assert.deepEqual(["English", "anglais", "FR", "pt-BR", "Português", "any", "Klingon", ""].map(languageOf), ["en", "en", "fr", "pt", "pt", "", null, null]);
});

test("trends: the first opening fills the niche from the documents and reads it, without a click", async () => {
  const { state, page } = await bench();
  const data = await page();
  assert.deepEqual([data.topics, data.language, data.due], [["Piano", "Sheet music"], "fr", false]);
  assert.deepEqual(data.follows.map(({ name, written }) => [name, written]), [["@pianonews", true], ["@rival.bsky.social", true]]);
  assert.deepEqual([data.document.found, data.document.files, data.document.topics], [true, ["docs/brand.md"], 2]);
  assert.deepEqual(data.document.notes, ["closed.example does not allow its page to be read, or does not answer."], "said, and the rest goes on");
  assert.ok(data.trends.length > 3 && data.readAt);
  assert.deepEqual([state.scans, state.asked], [1, 1]);
});

test("trends: the page asks for the documents when they were never read, or a day ago", async () => {
  const { app, state, page, fill, call } = await bench(GUIDE, { open: false });
  assert.equal((await page()).due, true);
  await call("POST", "/brand/read", { body: { project } });
  assert.deepEqual([(await page()).topics, state.asked], [[], 0], "opening Brand starts nothing in a project whose trends were never opened");
  await fill();
  assert.equal(state.scans, 1, "read just now by Brand: not read again");
  assert.equal((await page()).due, false);
  app.storage()[`brand.${project}`].readAt -= 2 * 86_400_000;
  assert.equal((await page()).due, true);
});

test("trends: what the user edited wins, a removed topic or account does not come back", async () => {
  const { state, page, brand, save, call } = await bench();
  const { follows } = await page();
  await call("DELETE", `/trends/follows/${follows[0].id}`, { query: { project } });
  await save(["Piano", "Nocturnes"], { language: "en", seen: ["Piano", "Sheet music"] });
  state.text = GUIDE.replace("- Piano\n", "- Etudes\n").replace("- piano\n", "");
  await brand();
  const data = await page();
  assert.deepEqual([data.topics, data.language], [["Nocturnes", "Etudes"], "en"], "the document took Piano out, the user took Sheet music out and wrote Nocturnes");
  assert.deepEqual(data.follows.map(({ name }) => name), ["@rival.bsky.social"]);
  assert.equal(data.document.topics, 1);
  state.text = "# Atlas";
  await brand();
  assert.deepEqual((await page()).topics, ["Nocturnes", "Etudes"], "documents that name no topic any more change nothing");
});

test("trends: a topic the documents added while the user was editing is kept", async () => {
  const { state, page, brand, save } = await bench();
  state.text = GUIDE.replace("- Piano\n", "- Piano\n- Etudes\n");
  await brand();
  await save(["Piano"], { seen: ["Piano", "Sheet music"] });
  assert.deepEqual((await page()).topics, ["Piano", "Etudes"]);
});

test("trends: six topics at most, and what is left out is said", async () => {
  const { page } = await bench("## Niche\n- a1\n- b2\n- c3\n- d4\n- e5\n- f6\n- g7\n- one two three four\n\nLanguage: Klingon\nFollow: instagram.com/rival");
  const { topics, document } = await page();
  assert.equal(topics.length, 6);
  for (const said of [/“one two three four” is left out/, /“g7” is left out: 6 topics at most/, /“Klingon”/, /Instagram does not let its public pages be read/]) assert.ok(document.notes.some((note) => said.test(note)), String(said));
});

test("trends: nothing new in the documents reads nothing again; a site that answers later is then followed", async () => {
  const { state, brand, page, call } = await bench();
  await brand();
  assert.equal(state.asked, 1);
  state.open = true;
  await call("POST", "/trends/read", { body: { project } });
  const data = await page();
  assert.deepEqual(data.follows.map(({ name }) => name), ["@pianonews", "@rival.bsky.social", "closed.example"]);
  assert.deepEqual(data.document.notes, []);
});

test("trends: without a niche section, the page is as before and names the document to complete", async () => {
  const { page, state } = await bench("# Atlas\n\n## Colours\n- `#7c3aed`");
  const data = await page();
  assert.deepEqual([data.topics, data.readAt, data.due, data.document.found, data.document.file, state.asked], [[], null, false, false, "docs/brand.md", 0]);
  const empty = await bench(null);
  assert.deepEqual([(await empty.page()).document.file, (await empty.save(["piano"])).topics], [null, ["piano"]]);
});

test("trends: topics and language saved by 0.3.4 are the user's", async () => {
  const { app, save, fill, page } = await bench(GUIDE, { open: false });
  await save(["Piano lessons"], { language: "de" });
  const saved = app.storage()[`trends.${project}`];
  for (const name of ["languageEdited", "placed", "removed"]) delete saved[name];
  await fill();
  const data = await page();
  assert.deepEqual([data.topics, data.language, data.document.topics], [["Piano lessons", "Piano", "Sheet music"], "de", 2]);
});
