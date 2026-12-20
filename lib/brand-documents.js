// What the brand documents of a project say: texts, colours and fonts, from the headings that announce them.
const TONE_MAX = 4000;
const LINES_MAX = 30;
const LINE_MAX = 600;
const NAME_MAX = 60;
const USE_MAX = 80;

export const text = (value, max) => String(value ?? "").trim().slice(0, max);
export const lines = (value) => (Array.isArray(value) ? value : []).map((line) => text(line, LINE_MAX)).filter(Boolean).slice(0, LINES_MAX);

// \b only knows unaccented letters: "éviter" would have no beginning.
const word = (choices) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${choices})(?![\\p{L}\\p{N}])`, "iu");
const HEADINGS = {
  tone: word("tone|voice|ton|voix|personality|personnalité"),
  rules: word("writing|wording|copy|rules|editorial|rédaction|écriture|règles"),
  avoid: word("avoid|don['’]?ts?|never|éviter|jamais"),
  do: /^(?:do|dos|do['’]s|good examples?|à faire|bons exemples)$/iu,
  colors: word("colou?rs?|palettes?|couleurs?"),
  fonts: word("fonts?|typography|typefaces?|polices?|typographies?"),
};
// What stops a heading from speaking for the ones under it.
const OTHERS = { colors: ["fonts", "avoid"], fonts: ["colors", "avoid"] };

const titleOf = (head) => head.replace(/^#+\s*/, "").replace(/\s+#+\s*$/, "").replace(/[*`]+/g, "").replace(/^(?:\d+(?:\.\d+)*[.)]\s*|[^\p{L}\p{N}]+)+/u, "").replace(/[\s:]+$/, "").normalize("NFC");

// The headings of a document with the lines right under each one. `within`: "colors" or "fonts" when a heading, or one above it, announces them.
function sectionsOf(source) {
  const sections = [];
  let fence = null;
  for (const line of String(source ?? "").split(/\r?\n/)) {
    const mark = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    if (mark && (!fence || (mark[0] === fence[0] && mark.length >= fence.length))) fence = fence ? null : mark;
    else if (!fence && /^#{1,6}\s/.test(line)) {
      const level = /^#+/.exec(line)[0].length;
      const title = titleOf(line);
      const parent = sections.findLast((section) => section.level < level);
      const own = ["colors", "fonts"].find((kind) => HEADINGS[kind].test(title));
      const inherited = parent?.within && !OTHERS[parent.within].some((kind) => HEADINGS[kind].test(title)) ? parent.within : null;
      sections.push({ level, title, within: inherited || own || null, nested: Boolean(inherited), lines: [] });
      continue;
    }
    sections.at(-1)?.lines.push(line);
  }
  return sections;
}
const allSections = (documents) => documents.flatMap(({ file = null, text: source }) => sectionsOf(source).map((section) => ({ ...section, file })));

// Sections whose heading says what they are. Anything else is left to the reader.
export function writingFrom(documents) {
  const found = { tone: "", rules: [], do: [], avoid: [] };
  for (const { title, within, lines: body } of allSections(documents)) {
    const kind = ["avoid", "do", "tone", "rules"].find((name) => HEADINGS[name].test(title));
    const content = body.join("\n").trim();
    // "Skin tone" in a palette is not the tone of voice.
    if (!kind || !content || (kind === "tone" && within)) continue;
    const bullets = [...content.matchAll(/^\s*(?:[-*+]|\d+[.)])\s+(.+)$/gm)].map(([, line]) => line.replace(/[*_`]{1,2}([^*_`]+)[*_`]{1,2}/g, "$1"));
    if (kind === "tone") found.tone ||= text(content, TONE_MAX);
    else found[kind].push(...(bullets.length ? bullets : content.split(/\n{2,}/)));
  }
  return { tone: found.tone, rules: lines(found.rules), examples: { do: lines(found.do), avoid: lines(found.avoid) } };
}

const HEX = /(?<![\w&#])#([0-9a-f]{6})(?!\w)/gi;

// The words of a line, without its marks: "- **Violet** (): main" → "Violet: main".
function words(value) {
  const plain = value.replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*`|]+/g, " ").replace(/\(\s*\)|\[\s*\]/g, " ").replace(/\s+/g, " ").replace(/\s+([:;,.])/g, "$1").trim()
    .replace(/^(?:\d+[.)]\s|[^\p{L}\p{N}]+)+/u, "").replace(/[\s:;,.=/(–—-]+$/u, "");
  return /\p{L}|\p{N}/u.test(plain) ? text(plain, NAME_MAX) : "";
}

// The name of each colour of a line: its own words when every colour has some, else those of the whole line.
function namesIn(line, codes) {
  if (/^\s*\|/.test(line)) {
    const name = line.split("|").filter((cell) => !cell.match(HEX)).map(words).find(Boolean) || "";
    return codes.map(() => name);
  }
  const between = line.split(new RegExp(HEX.source.replace("([0-9a-f]{6})", "[0-9a-f]{6}"), "gi")).map(words);
  const own = [between.slice(0, -1), between.slice(1)].find((names) => names.every(Boolean));
  if (codes.length > 1 && own) return own;
  const whole = words(line.replace(HEX, ""));
  return codes.map(() => whole);
}

// Every #RRGGBB under a colours heading, once. A sub-heading is the group of its colours.
export function colorsFrom(documents) {
  const found = new Map();
  for (const { title, within, nested, lines: body, file } of allSections(documents)) {
    if (within !== "colors") continue;
    const group = nested ? text(title, NAME_MAX) : "";
    for (const line of body) {
      const codes = [...line.matchAll(HEX)].map(([code]) => code.toLowerCase());
      if (!codes.length) continue;
      const names = namesIn(line, codes);
      codes.forEach((value, index) => { if (!found.has(value)) found.set(value, { value, name: names[index], group, file }); });
    }
  }
  return [...found.values()];
}

// "- **Family** (400, 700): use" under a fonts heading.
export function fontsFrom(documents) {
  const found = new Map();
  for (const { within, lines: body, file } of allSections(documents)) {
    if (within !== "fonts") continue;
    for (const line of body) {
      const [, name, inside = "", use = ""] = /^\s*(?:[-*+]|\d+[.)])\s+\*\*(.+?)\*\*:?\s*(?:\(([^)]*)\))?\s*(?:[:–—-]\s*(.*))?$/u.exec(line) || [];
      const family = text(name?.replace(/[:`]+/g, ""), NAME_MAX);
      const key = family.toLowerCase();
      if (!family || found.has(key)) continue;
      const weights = [...new Set((inside.match(/(?<!\d)\d{1,4}(?!\d)/g) || []).map(Number).filter((weight) => weight >= 1 && weight <= 1000))].slice(0, 12);
      found.set(key, { family, weights, use: text(use.replace(/[*`]+/g, ""), USE_MAX), file });
    }
  }
  return [...found.values()];
}
