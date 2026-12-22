// The design bible of a project: docs/design-bible.md, turned into what the page shows. Written by an agent, never changed here.
import { namesIn, text, titleOf } from "./brand-documents.js";
import { fail } from "./errors.js";

const HEX = /(?<![\w&#])#([0-9a-f]{6}|[0-9a-f]{3})(?!\w)/gi;
const CELL_MAX = 240;
const TEXT_MAX = 2000;
// The patterns below read a line again from each mark in it: past this length, a line made of marks would hold the plugin.
const LINE_MAX = 2000;
const plainWord = (value) => value.normalize("NFD").replace(/\p{M}/gu, "").replace(/[’]/g, "'").toLowerCase().trim();

// What a heading announces, in English or French.
const KINDS = [
  ["avoid", /^(?:don'?t'?s?|do not|avoid|never|a eviter|a ne pas faire|interdits?|jamais)$/],
  ["do", /^(?:do'?s?|a faire|bonnes pratiques)$/],
  ["palette", /^(?:colou?rs?|(?:colou?r )?palettes?|couleurs?|palette de couleurs)$/],
  ["fonts", /^(?:typography|typefaces?|fonts?|typographies?|polices?)$/],
  ["characters", /^(?:characters?|mascots?|personnages?|mascottes?)$/],
  ["logo", /^logos?$/],
];
const kindOf = (title) => KINDS.find(([, pattern]) => pattern.test(plainWord(title)))?.[0] || null;

// "Logo" under "Palette" is a group of colours, not the logo itself.
function kindIn(title, parent) {
  const kind = kindOf(title);
  return parent === "palette" && !["do", "avoid"].includes(kind) ? "palette" : kind;
}

const COLUMNS = {
  value: /^(?:hex|code|valeur|value|hex(?:adecimal)? code)$/, name: /^(?:colou?r|couleur|name|nom|font|police|family|famille)$/, weights: /^(?:weights?|graisses?|styles?)$/,
  role: /^(?:role|use|usage|used for|utilisation)$/, note: /^(?:notes?|remarques?|comments?)$/,
};
// A cell or a line without its Markdown marks.
const plain = (value, max = CELL_MAX) => text(value.replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/(\*\*|__|`)(.+?)\1/g, "$2").replace(/(^|\s)[*_](\S(?:.*?\S)?)[*_](?=\s|[.,;:!?)]|$)/g, "$1$2").replace(/\\([\\`*_{}[\]()#+.!|-])/g, "$1"), max);
const longHex = (value) => value.toLowerCase().replace(/^#(.)(.)(.)$/, "#$1$1$2$2$3$3");
const IMAGE = /!\[([^\]\n]*)\]\(\s*(?:<([^>\n]+)>|([^\s)]+))(?:\s+["'][^\n]*?["'])?\s*\)/g;

const cellsOf = (line) => line.trim().replace(/^\||(?<!\\)\|$/g, "").split(/(?<!\\)\|/).map((cell) => cell.trim());
const isRule = (line) => /^\s*\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line);

function table(rows) {
  const [head = [], ...body] = rows.filter((line) => !isRule(line)).map(cellsOf);
  const at = Object.fromEntries(Object.entries(COLUMNS).map(([name, pattern]) => [name, head.findIndex((cell) => pattern.test(plainWord(plain(cell))))]));
  const cell = (row, name) => (at[name] < 0 ? "" : plain(row[at[name]] || ""));
  const hex = (row) => (at.value < 0 ? row.join(" ") : row[at.value] || "").match(HEX)?.[0];
  if (body.length && body.some(hex)) {
    return { type: "colors", colors: body.filter(hex).map((row) => { const value = longHex(hex(row)); return { value, name: cell(row, "name") || value, role: cell(row, "role"), note: cell(row, "note") }; }) };
  }
  if (at.name >= 0 && (at.weights >= 0 || /^(?:font|police|family|famille)$/.test(plainWord(plain(head[at.name]))))) {
    return { type: "fonts", fonts: body.filter((row) => cell(row, "name")).map((row) => ({ family: cell(row, "name"), weights: cell(row, "weights"), role: cell(row, "role"), note: cell(row, "note") })) };
  }
  return { type: "table", head: head.map((value) => plain(value)), rows: body.map((row) => head.map((_, index) => plain(row[index] || ""))) };
}

// The lines under one heading, as blocks in their order. Images of a line, then its words.
function blocksOf(lines, kind) {
  const blocks = [];
  const last = (type) => (blocks.at(-1)?.type === type ? blocks.at(-1) : null);
  let open = false;
  let rows = [];
  const flush = () => { if (rows.some((row) => !isRule(row))) blocks.push(table(rows)); rows = []; };
  const add = (type, list, items) => { if (!items.length) return; if (last(type)) last(type)[list].push(...items); else blocks.push({ type, [list]: items }); };
  for (const line of lines) {
    if (/^\s*\|/.test(line)) { rows.push(line); continue; }
    flush();
    const images = [...line.matchAll(IMAGE)].map(([, caption, angled, source]) => ({ source: angled ?? source, caption: plain(caption) }));
    const rest = line.replace(IMAGE, "").replace(/<!--.*?-->/g, "");
    add("images", "images", images);
    if (!rest.trim() || /^\s*(?:[-*_]\s*){3,}$/.test(rest)) { open = false; continue; }
    // A sentence that cites a code is not a list of colours.
    const codes = kind === "palette" && /^\s*(?:[-*+]\s|\d+[.)]\s|[*`\s]*#)/.test(rest) ? [...rest.matchAll(HEX)].map(([code]) => code) : [];
    if (codes.length) {
      const names = namesIn(rest, codes);
      add("colors", "colors", codes.map((code, index) => ({ value: longHex(code), name: names[index] || longHex(code), role: "", note: "" })));
      continue;
    }
    const bullet = /^\s*(?:[-*+]|\d+[.)])\s+(.+)$/.exec(rest);
    if (bullet) { add("list", "items", [plain(bullet[1], TEXT_MAX)].filter(Boolean)); open = true; continue; }
    const words = plain(rest.replace(/^\s*>\s?/, ""), TEXT_MAX);
    // A line that goes on belongs to the bullet or the paragraph above it.
    if (open && last("list")) last("list").items.push(`${last("list").items.pop()} ${words}`);
    else if (open && last("text")) last("text").text += ` ${words}`;
    else blocks.push({ type: "text", text: words });
    open = true;
  }
  flush();
  return blocks;
}

// { title, intro, sections }: each section and the ones under it are { title, kind, blocks, sections }.
export function designBible(source) {
  const top = { level: 0, title: "", kind: null, lines: [], sections: [] };
  const above = [top];
  let fence = null;
  for (const whole of String(source ?? "").split(/\r?\n/)) {
    const line = whole.slice(0, LINE_MAX);
    const mark = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    if (mark && (!fence || (mark[0] === fence[0] && mark.length >= fence.length))) { fence = fence ? null : mark; continue; }
    if (fence) continue;
    if (!/^#{1,6}\s/.test(line)) { above.at(-1).lines.push(line); continue; }
    const level = /^#+/.exec(line)[0].length;
    // The first main title names the document.
    if (level === 1 && !top.title && !top.sections.length) { top.title = text(titleOf(line), CELL_MAX); continue; }
    while (above.length > 1 && above.at(-1).level >= level) above.pop();
    const title = text(titleOf(line), CELL_MAX);
    const parent = above.at(-1);
    const section = { level, title, kind: kindIn(title, parent.kind), lines: [], sections: [] };
    parent.sections.push(section);
    above.push(section);
  }
  const shown = ({ title, kind, lines, sections }) => ({ title, kind, blocks: blocksOf(lines, kind), sections: sections.map(shown).filter(({ blocks, sections: under }) => blocks.length || under.length) });
  const { title, blocks, sections } = shown(top);
  return { title, intro: blocks, sections };
}

export async function readDesignBible(ctx, project) {
  const { file, text: source, truncated, updatedAt, images } = await ctx.noyau.projects.designBible({ projectId: project });
  if (source === null) return { file, found: false };
  return { file, found: true, truncated, updatedAt, ...designBible(source), images: Object.fromEntries(images.map(({ source: name, ...image }) => [name, image])) };
}

export async function designBibleImage(ctx, { project, source, width }) {
  if (!source) throw fail("Say which image.");
  return ctx.noyau.projects.designBibleImage({ projectId: project, source, width: Number(width) || 480 });
}
