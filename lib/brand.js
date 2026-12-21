// Art direction of a project: read from its folder, then edited by hand. Reading again adds what is new and never undoes an edit.
import { randomUUID } from "node:crypto";
import { projectKey } from "./accounts.js";
import { colorsFrom, fontsFrom, lines, text, writingFrom } from "./brand-documents.js";
import { fail } from "./errors.js";
import { exclusive } from "./queue.js";

const LIMITS = { colors: 100, fonts: 20, logos: 30 };
const READ_EVERY_MS = 86_400_000;
const LOGO_MAX_CHARS = 300_000;
const TONE_MAX = 4000;
const KINDS = ["main", "neutral"];
const EMPTY = { readAt: null, truncated: false, colors: [], fonts: [], logos: [], tone: "", rules: [], examples: { do: [], avoid: [] }, documents: [], removed: [] };

const brandKey = (project) => projectKey(project).replace(/^project\./, "brand.");

const keyOf = {
  colors: ({ value }) => `color:${value}`,
  fonts: ({ family }) => `font:${family.toLowerCase()}`,
  logos: ({ file, id }) => `logo:${file || id}`,
};
// How the page names an item of a list.
const idOf = { colors: ({ value }) => value, fonts: ({ family }) => family, logos: ({ id }) => id };

// The page without what only the server needs.
const shown = ({ removed: _removed, edited: _edited, version: _version, ...brand }) => brand;

// `due`: the folder was last read over a day ago, or by a version of the plugin that may have understood less.
export async function readBrand(ctx, project, now = Date.now()) {
  const brand = await ctx.storage.get(brandKey(project));
  return brand?.readAt ? { ...shown(brand), due: now - brand.readAt > READ_EVERY_MS || brand.version !== ctx.plugin.version } : null;
}

// Reads the project's folder. What the user changed, added or removed stays as it is.
export async function scanBrand(ctx, project, now = Date.now()) {
  const key = brandKey(project);
  const found = await ctx.noyau.projects.brand({ projectId: project });
  return exclusive(key, async () => merge(ctx, key, found, now));
}

// Records made before 0.3.4 do not say what the user edited: a text that is there counts as edited.
const editedOf = ({ edited, readAt, tone, rules, examples }) => edited || (readAt ? { tone: Boolean(tone), rules: rules.length > 0, do: examples.do.length > 0, avoid: examples.avoid.length > 0 } : {});
const textsOf = ({ tone, rules, examples }) => ({ tone, rules, do: examples.do, avoid: examples.avoid });
const withTexts = (brand, { do: good, avoid, ...texts }) => ({ ...brand, ...texts, examples: { do: good, avoid } });
const sameText = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// What a document says of an item comes first, what the code says completes it.
function together(written, loaded, keyOfItem) {
  const items = new Map(written.map((item) => [keyOfItem(item), item]));
  for (const item of loaded) {
    const known = items.get(keyOfItem(item));
    items.set(keyOfItem(item), known ? { ...item, ...Object.fromEntries(Object.entries(known).filter(([, value]) => (Array.isArray(value) ? value.length : value))) } : item);
  }
  return [...items.values()];
}

// An item already on the page takes what a document adds to it, unless the user decided otherwise.
const completed = {
  colors: (color, { group, name }) => (color.edited ? color : { ...color, ...(group && !color.group ? { group } : {}), ...(name && color.name === color.value ? { name } : {}) }),
  fonts: (font, { use }) => (font.edited || font.use || !use ? font : { ...font, use }),
};

async function merge(ctx, key, found, now) {
  const before = (await ctx.storage.get(key)) || EMPTY;
  const written = { colors: colorsFrom(found.documents), fonts: fontsFrom(found.documents) };
  const fresh = {
    colors: together(written.colors, found.colors.map(({ value, name, neutral, file }) => ({ value, name, kind: neutral ? "neutral" : "main", file })), keyOf.colors).map((color) => ({ kind: "main", ...color, name: color.name || color.value })),
    fonts: together(written.fonts, found.fonts.map(({ family, weights, source, file }) => ({ family, weights, source, use: "", file })), keyOf.fonts).map((font) => ({ source: null, ...font })),
    logos: found.logos.map(({ file, width, height, data }) => ({ id: randomUUID(), name: file.split(/[\\/]/).at(-1), file, width, height, data })),
  };
  const next = { ...before, readAt: now, version: ctx.plugin.version, truncated: found.truncated, documents: found.documents };
  const files = new Set(found.documents.map(({ file }) => file));
  let added = 0;
  for (const [list, items] of Object.entries(fresh)) {
    const said = new Map((written[list] || []).map((item) => [keyOf[list](item), item]));
    const all = before[list].map((item) => (said.has(keyOf[list](item)) ? completed[list](item, said.get(keyOf[list](item))) : item));
    const known = new Set([...all.map(keyOf[list]), ...before.removed]);
    const news = items.filter((item) => !known.has(keyOf[list](item))).slice(0, Math.max(0, LIMITS[list] - all.length));
    // A colour that has just got its group takes its place in the order of the document.
    const held = all.filter((item, index) => !item.group || before[list][index].group);
    const order = [...said.keys()];
    const placed = [...news.filter((item) => said.has(keyOf[list](item))), ...all.filter((item) => !held.includes(item))].sort((a, b) => order.indexOf(keyOf[list](a)) - order.indexOf(keyOf[list](b)));
    // Those of the documents go before the first one that only the code has.
    const isWritten = (item) => said.has(keyOf[list](item));
    const code = held.findIndex((item) => item.file && !files.has(item.file) && !item.group && !isWritten(item));
    const place = code < 0 ? held.length : code;
    next[list] = [...held.slice(0, place), ...placed, ...held.slice(place), ...news.filter((item) => !isWritten(item))];
    added += news.length;
  }
  // A text follows the documents until the user edits it. One that no document has any more stays.
  const edited = editedOf(before);
  const texts = textsOf(before);
  for (const [name, value] of Object.entries(textsOf(writingFrom(found.documents)))) if (!edited[name] && value.length) texts[name] = value;
  const saved = withTexts({ ...next, edited }, texts);
  const updated = added > 0 || ["colors", "fonts", "tone", "rules", "examples"].some((name) => !sameText(saved[name], before[name]));
  await ctx.storage.set(key, saved);
  return { brand: shown(saved), added, updated };
}

function readColors(items) {
  const colors = items.map(({ value, name, kind, group, file }) => {
    const color = String(value || "").trim().toLowerCase().replace(/^#?([0-9a-f])([0-9a-f])([0-9a-f])$/, "#$1$1$2$2$3$3").replace(/^(?=[0-9a-f]{6}$)/, "#");
    if (!/^#[0-9a-f]{6}$/.test(color)) throw fail("Write each colour as #RRGGBB.", 400, "color");
    return { value: color, name: text(name, 60) || color, kind: KINDS.includes(kind) ? kind : "main", ...(text(group, 60) ? { group: text(group, 60) } : {}), file: file ? text(file, 300) : null };
  });
  if (new Set(colors.map(({ value }) => value)).size < colors.length) throw fail("The same colour is there twice.", 400, "color");
  return colors;
}

function readFonts(items) {
  return items.map(({ family, weights, source, use, file }) => {
    if (!text(family, 60)) throw fail("Give each font a name.", 400, "font");
    return { family: text(family, 60), weights: (Array.isArray(weights) ? weights : []).map(Number).filter((weight) => weight >= 1 && weight <= 1000).slice(0, 12), source: ["file", "web"].includes(source) ? source : null, use: text(use, 80), file: file ? text(file, 300) : null };
  });
}

// A choice of the user that a document must not undo: the group of a colour, a use left empty.
const decided = {
  colors: (color, before) => !before || before.edited || (before.group || "") !== (color.group || "") || before.kind !== color.kind,
  fonts: (font, before) => before?.edited || Boolean(before?.use && !font.use),
};
const marked = (name, items, before) => items.map((item) => (decided[name]?.(item, before.find((other) => keyOf[name](other) === keyOf[name](item))) ? { ...item, edited: true } : item));

// `changes` holds whole lists. `seen` names the items the page showed when the edit began: those a reading added since then are kept. Logos are sent by id: their image never travels back from the page.
export const saveBrand = (ctx, project, changes) => exclusive(brandKey(project), async () => {
  const key = brandKey(project);
  const before = (await ctx.storage.get(key)) || EMPTY;
  const next = { ...before, edited: { ...editedOf(before) } };
  const list = (name, read) => {
    const max = LIMITS[name];
    if (!Array.isArray(changes[name])) return;
    if (changes[name].length > max) throw fail(`Keep at most ${max} ${name}.`);
    const sent = marked(name, read(changes[name]), before[name]);
    const keys = new Set(sent.map(keyOf[name]));
    const unseen = Array.isArray(changes.seen) ? before[name].filter((item) => !changes.seen.includes(idOf[name](item)) && !keys.has(keyOf[name](item))) : [];
    next[name] = [...sent, ...unseen].slice(0, max);
    const kept = new Set(next[name].map(keyOf[name]));
    next.removed = [...new Set([...next.removed.filter((id) => !kept.has(id)), ...before[name].map(keyOf[name]).filter((id) => !kept.has(id))])];
  };
  list("colors", readColors);
  list("fonts", readFonts);
  list("logos", (items) => items.flatMap(({ id, name }) => before.logos.filter((logo) => logo.id === id).map((logo) => ({ ...logo, name: text(name, 80) || logo.name }))));
  const { do: good, avoid } = changes.examples || {};
  const texts = textsOf(before);
  const given = { ...(changes.tone !== undefined ? { tone: text(changes.tone, TONE_MAX) } : {}), ...(changes.rules ? { rules: lines(changes.rules) } : {}), ...(good ? { do: lines(good) } : {}), ...(avoid ? { avoid: lines(avoid) } : {}) };
  for (const [name, value] of Object.entries(given)) if (!sameText(value, texts[name])) { texts[name] = value; next.edited[name] = true; }
  const saved = withTexts(next, texts);
  await ctx.storage.set(key, saved);
  return { brand: shown(saved) };
});

export const addLogo = (ctx, project, { name, data, width, height }) => exclusive(brandKey(project), async () => {
  if (!/^data:image\/(?:webp|png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(String(data || "")) || data.length > LOGO_MAX_CHARS) throw fail("This image cannot be used. Choose a PNG, JPEG, WebP or SVG file.");
  const key = brandKey(project);
  const before = (await ctx.storage.get(key)) || EMPTY;
  if (before.logos.length >= LIMITS.logos) throw fail(`Keep at most ${LIMITS.logos} logos.`);
  const next = { ...before, logos: [...before.logos, { id: randomUUID(), name: text(name, 80) || "Logo", file: null, width: Number(width) || 0, height: Number(height) || 0, data }] };
  await ctx.storage.set(key, next);
  return { brand: shown(next) };
});

const ORIGINAL_GONE = "The original of this logo cannot be read any more. Read the project again, it may have moved or grown over 8 MB.";
const EXTENSIONS = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };

// The file to save for a logo: its original in the project, or the copy kept here for one added on this page.
export async function logoFile(ctx, project, id) {
  const brand = await ctx.storage.get(brandKey(project));
  const logo = brand?.logos.find((item) => item.id === id);
  if (!logo) throw fail("This logo is no longer on the page.", 404);
  if (!logo.file) {
    const type = /^data:([^;]+);/.exec(logo.data)?.[1] || "image/png";
    const name = logo.name.replace(/\.[a-z0-9]{2,4}$/i, "") || "logo";
    return { name: `${name}.${EXTENSIONS[type] || "png"}`, type, data: logo.data, original: false };
  }
  const found = await ctx.noyau.projects.brandFile({ projectId: project, file: logo.file }).catch(() => null);
  if (!found?.data) throw fail(ORIGINAL_GONE, 404);
  return { name: found.name, type: found.type, data: found.data, original: true };
}

const AI_LINE_MAX = 240;

// The same page, as the AI that gives advice receives it. Long lines are cut: the posts need room too.
export async function brandForAi(ctx, project) {
  const brand = await ctx.storage.get(brandKey(project));
  if (!brand) return {};
  const { tone, rules, examples, colors } = brand;
  const groups = new Map();
  for (const { value, name, kind, group } of colors) {
    const label = group || (kind === "neutral" ? "Neutrals" : "Main colours");
    groups.set(label, [...(groups.get(label) || []), name === value ? value : `${value} ${name}`]);
  }
  const said = { tone: text(tone.replace(/\s+/g, " "), TONE_MAX), writingRules: rules, goodExamples: examples.do, toAvoid: examples.avoid, colours: [...groups].map(([group, values]) => ({ group, values })) };
  return Object.fromEntries(Object.entries(said).filter(([, value]) => value.length).map(([name, value]) => [name, typeof value[0] === "string" && Array.isArray(value) ? value.map((item) => text(item, AI_LINE_MAX)) : value]));
}
