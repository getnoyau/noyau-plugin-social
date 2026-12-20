// Art direction of a project: read once from its folder, then edited by hand. Reading again only adds what is new.
import { randomUUID } from "node:crypto";
import { projectKey } from "./accounts.js";
import { fail } from "./errors.js";
import { exclusive } from "./posts.js";

const COLORS_MAX = 40;
const FONTS_MAX = 20;
const LOGOS_MAX = 30;
const LOGO_MAX_CHARS = 300_000;
const TONE_MAX = 4000;
const LINES_MAX = 30;
const LINE_MAX = 600;
const KINDS = ["main", "neutral"];
const EMPTY = { readAt: null, truncated: false, colors: [], fonts: [], logos: [], tone: "", rules: [], examples: { do: [], avoid: [] }, documents: [], removed: [] };

const brandKey = (project) => projectKey(project).replace(/^project\./, "brand.");
const text = (value, max) => String(value ?? "").trim().slice(0, max);
const lines = (value) => (Array.isArray(value) ? value : []).map((line) => text(line, LINE_MAX)).filter(Boolean).slice(0, LINES_MAX);

const keyOf = {
  colors: ({ value }) => `color:${value}`,
  fonts: ({ family }) => `font:${family.toLowerCase()}`,
  logos: ({ file, id }) => `logo:${file || id}`,
};


// The page without what only the server needs.
const shown = ({ removed: _removed, ...brand }) => brand;

export async function readBrand(ctx, project) {
  const brand = await ctx.storage.get(brandKey(project));
  return brand?.readAt ? shown(brand) : null;
}

const HEADINGS = {
  tone: /\b(?:tone|voice|ton|voix|personality|personnalité)\b/i,
  rules: /\b(?:writing|wording|copy|rules|editorial|rédaction|écriture|règles)\b/i,
  avoid: /\b(?:avoid|don['’]?ts?|never|éviter|jamais)\b/i,
  do: /^(?:do|dos|do['’]s|good examples?|à faire|bons exemples)$/i,
};

// Sections of the brand documents whose heading says what they are. Anything else is left to the reader.
export function writingFrom(documents) {
  const found = { tone: "", rules: [], do: [], avoid: [] };
  for (const { text: source } of documents) {
    for (const part of `\n${source}`.split(/\n(?=#{1,6}\s)/).slice(1)) {
      const [head, ...body] = part.split("\n");
      const title = head.replace(/^#+\s*/, "").trim();
      const kind = ["avoid", "do", "tone", "rules"].find((name) => HEADINGS[name].test(title));
      const content = body.join("\n").trim();
      if (!kind || !content) continue;
      const bullets = [...content.matchAll(/^\s*(?:[-*+]|\d+[.)])\s+(.+)$/gm)].map(([, line]) => line.replace(/[*_`]{1,2}([^*_`]+)[*_`]{1,2}/g, "$1"));
      if (kind === "tone") found.tone ||= text(content, TONE_MAX);
      else found[kind].push(...(bullets.length ? bullets : content.split(/\n{2,}/)));
    }
  }
  return { tone: found.tone, rules: lines(found.rules), examples: { do: lines(found.do), avoid: lines(found.avoid) } };
}

// Reads the project's folder. What the user changed, added or removed stays as it is.
export async function scanBrand(ctx, project, now = Date.now()) {
  const key = brandKey(project);
  const found = await ctx.noyau.projects.brand({ projectId: project });
  return exclusive(key, async () => merge(ctx, key, found, now));
}

async function merge(ctx, key, found, now) {
  const before = (await ctx.storage.get(key)) || EMPTY;
  const fresh = {
    colors: found.colors.map(({ value, name, neutral, file }) => ({ value, name, kind: neutral ? "neutral" : "main", file })),
    fonts: found.fonts.map(({ family, weights, source, file }) => ({ family, weights, source, use: "", file })),
    logos: found.logos.map(({ file, width, height, data }) => ({ id: randomUUID(), name: file.split(/[\\/]/).at(-1), file, width, height, data })),
  };
  const limits = { colors: COLORS_MAX, fonts: FONTS_MAX, logos: LOGOS_MAX };
  const next = { ...before, readAt: now, truncated: found.truncated, documents: found.documents };
  let added = 0;
  for (const [list, items] of Object.entries(fresh)) {
    const known = new Set([...before[list].map(keyOf[list]), ...before.removed]);
    const news = items.filter((item) => !known.has(keyOf[list](item))).slice(0, Math.max(0, limits[list] - before[list].length));
    next[list] = [...before[list], ...news];
    added += news.length;
  }
  // Only the first reading fills the texts: an emptied field stays empty.
  if (!before.readAt) Object.assign(next, writingFrom(found.documents));
  await ctx.storage.set(key, next);
  return { brand: shown(next), added };
}

function readColors(items) {
  const colors = items.map(({ value, name, kind, file }) => {
    const color = String(value || "").trim().toLowerCase().replace(/^#?([0-9a-f])([0-9a-f])([0-9a-f])$/, "#$1$1$2$2$3$3").replace(/^(?=[0-9a-f]{6}$)/, "#");
    if (!/^#[0-9a-f]{6}$/.test(color)) throw fail("Write each colour as #RRGGBB.", 400, "color");
    return { value: color, name: text(name, 60) || color, kind: KINDS.includes(kind) ? kind : "main", file: file ? text(file, 300) : null };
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

// `changes` holds whole lists. Logos are sent by id: their image never travels back from the page.
export const saveBrand = (ctx, project, changes) => exclusive(brandKey(project), async () => {
  const key = brandKey(project);
  const before = (await ctx.storage.get(key)) || EMPTY;
  const next = { ...before };
  const list = (name, max, read) => {
    if (!Array.isArray(changes[name])) return;
    if (changes[name].length > max) throw fail(`Keep at most ${max} ${name}.`);
    next[name] = read(changes[name]);
    const kept = new Set(next[name].map(keyOf[name]));
    next.removed = [...new Set([...next.removed.filter((id) => !kept.has(id)), ...before[name].map(keyOf[name]).filter((id) => !kept.has(id))])];
  };
  list("colors", COLORS_MAX, readColors);
  list("fonts", FONTS_MAX, readFonts);
  list("logos", LOGOS_MAX, (items) => items.flatMap(({ id, name }) => before.logos.filter((logo) => logo.id === id).map((logo) => ({ ...logo, name: text(name, 80) || logo.name }))));
  if (changes.tone !== undefined) next.tone = text(changes.tone, TONE_MAX);
  if (changes.rules) next.rules = lines(changes.rules);
  if (changes.examples) next.examples = { do: lines(changes.examples.do), avoid: lines(changes.examples.avoid) };
  await ctx.storage.set(key, next);
  return { brand: shown(next) };
});

export const addLogo = (ctx, project, { name, data, width, height }) => exclusive(brandKey(project), async () => {
  if (!/^data:image\/(?:webp|png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(String(data || "")) || data.length > LOGO_MAX_CHARS) throw fail("This image cannot be used. Choose a PNG, JPEG, WebP or SVG file.");
  const key = brandKey(project);
  const before = (await ctx.storage.get(key)) || EMPTY;
  if (before.logos.length >= LOGOS_MAX) throw fail(`Keep at most ${LOGOS_MAX} logos.`);
  const next = { ...before, logos: [...before.logos, { id: randomUUID(), name: text(name, 80) || "Logo", file: null, width: Number(width) || 0, height: Number(height) || 0, data }] };
  await ctx.storage.set(key, next);
  return { brand: shown(next) };
});
