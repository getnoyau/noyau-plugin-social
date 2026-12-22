import assert from "node:assert/strict";
import test from "node:test";
import { designBible, designBibleImage, readDesignBible } from "../lib/design-bible.js";
import { BIBLE_INSTRUCTIONS } from "../ui-src/instructions.js";

const FRENCH = `# Bible Atlas

Deux phrases
sur deux lignes.

## Palette
### Logo
| Couleur | Hex | Rôle | Note |
|:--|---|---|--:|
| **Violet** | \`#613C89\` | Traits | Pas sur \\| noir |
| Clair | #FFF | | |

Le site reprend #D4ABD0 et #A48ABD.
### Interface
\`#7946CE\` \`#9257D2\`
- Or : #FFC83D

## Typographie
| Graisses | Police | Usage |
|---|---|---|
| 700 | Fredoka | Titres |

- Une ou deux polices

## Personnages
### Belli
Rose et *vive*.
#### Références
![De face](../design/a%20b.webp) ![](<x y.png>)
#### À faire
- Une règle
  qui continue
#### À éviter
- Une autre

## Images clés
### Vide
## Tailles
| Usage | Taille |
|---|---|
| Post | 1080 |

\`\`\`
## Pas une partie
\`\`\``;

test("design bible: headings in French, tables read by their columns, sentences left as sentences", () => {
  const { title, intro, sections } = designBible(FRENCH);
  assert.deepEqual([title, intro], ["Bible Atlas", [{ type: "text", text: "Deux phrases sur deux lignes." }]]);
  assert.deepEqual(sections.map((section) => [section.title, section.kind]), [["Palette", "palette"], ["Typographie", "fonts"], ["Personnages", "characters"], ["Tailles", null]]);
  const [palette, fonts, characters, sizes] = sections;
  assert.deepEqual(palette.sections[0].blocks, [
    { type: "colors", colors: [{ value: "#613c89", name: "Violet", role: "Traits", note: "Pas sur | noir" }, { value: "#ffffff", name: "Clair", role: "", note: "" }] },
    { type: "text", text: "Le site reprend #D4ABD0 et #A48ABD." },
  ]);
  assert.equal(palette.sections[0].kind, "palette", "the colours of the logo, not the logo");
  assert.deepEqual(palette.sections[1].blocks[0].colors.map(({ value, name }) => [value, name]), [["#7946ce", "#7946ce"], ["#9257d2", "#9257d2"], ["#ffc83d", "Or"]]);
  assert.deepEqual(fonts.blocks, [{ type: "fonts", fonts: [{ family: "Fredoka", weights: "700", role: "Titres", note: "" }] }, { type: "list", items: ["Une ou deux polices"] }]);
  const [belli] = characters.sections;
  assert.deepEqual(belli.blocks, [{ type: "text", text: "Rose et vive." }]);
  assert.deepEqual(belli.sections.map(({ kind }) => kind), [null, "do", "avoid"]);
  assert.deepEqual(belli.sections[0].blocks, [{ type: "images", images: [{ source: "../design/a%20b.webp", caption: "De face" }, { source: "x y.png", caption: "" }] }]);
  assert.deepEqual(belli.sections[1].blocks, [{ type: "list", items: ["Une règle qui continue"] }]);
  assert.deepEqual(sizes.blocks, [{ type: "table", head: ["Usage", "Taille"], rows: [["Post", "1080"]] }]);
});

test("design bible: the instructions given to an agent describe a document this page understands", () => {
  const sample = BIBLE_INSTRUCTIONS.slice(BIBLE_INSTRUCTIONS.indexOf("# Name of"), BIBLE_INSTRUCTIONS.indexOf("\nRules:\n"));
  const { sections } = designBible(sample);
  assert.deepEqual(sections.map(({ kind, title }) => kind || title), ["palette", "fonts", "characters", "Key images", "logo", "Usage rules"]);
  assert.equal(sections[0].sections[0].blocks[0].colors[0].note, "Not on black");
  assert.deepEqual(designBible(""), { title: "", intro: [], sections: [] });
});

test("design bible: read for one project, with what is wrong with an image; none without a file", async () => {
  const asked = [];
  const reply = { file: "docs/design-bible.md", text: "# Atlas\n## Logo\n![Logo](a.png)\n![Gone](b.png)", truncated: false, updatedAt: "2026-12-22T10:00:00.000Z", images: [{ source: "a.png", type: "png", width: 4, height: 2 }, { source: "b.png", problem: "missing" }] };
  // Not testPlugin: the SDK that knows these calls comes with the Noyau that has them.
  const ctx = { noyau: { projects: {
    designBible: async (args) => { asked.push(args); return args.projectId === "none" ? { ...reply, text: null, images: [] } : reply; },
    designBibleImage: async (args) => { asked.push(args); return { source: args.source, data: "data:image/webp;base64,AA==" }; },
  } } };
  const bible = await readDesignBible(ctx, "atlas");
  assert.deepEqual([bible.found, bible.title, bible.sections.length], [true, "Atlas", 1]);
  assert.deepEqual(bible.images, { "a.png": { type: "png", width: 4, height: 2 }, "b.png": { problem: "missing" } });
  assert.deepEqual(await readDesignBible(ctx, "none"), { file: "docs/design-bible.md", found: false });
  assert.equal((await designBibleImage(ctx, { project: "atlas", source: "a.png", width: "1800" })).data, "data:image/webp;base64,AA==");
  assert.deepEqual(asked.at(-1), { projectId: "atlas", source: "a.png", width: 1800 });
  await assert.rejects(designBibleImage(ctx, { project: "atlas" }), /Say which image/);
});

test("design bible: a document made of marks is read in time, and a table with only its rule shows nothing", () => {
  assert.deepEqual(designBible("# Atlas\n\n|--|--|\n").intro, []);
  for (const mark of ["![", "![](<", "![](a", "![](a \"", "[", "[](", "*a ", "<!--", "|", "| -- "]) {
    for (const start of ["", "## Palette\n- ", "| a | b |\n|--|--|\n| "]) {
      const from = performance.now();
      designBible(start + mark.repeat(59_000 / mark.length));
      designBible(start + `${mark.repeat(1900 / mark.length)}\n`.repeat(30));
      const took = performance.now() - from;
      assert.ok(took < 1000, `${JSON.stringify(start + mark)}: ${Math.round(took)} ms`);
    }
  }
});
