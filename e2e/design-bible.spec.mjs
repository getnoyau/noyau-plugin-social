// The design bible view of the Brand page: instructions without a file, then a sheet from docs/design-bible.md. BIBLE_PROJECT shows any folder of yours instead.
import fs from "node:fs/promises";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { png } from "../test/png.js";
import { auditUi, LOOKS, startSocial, wholeShot } from "./harness.mjs";

const REAL = process.env.BIBLE_PROJECT;
const figure = (fill, width = 480, height = 640) => `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect x="40" y="40" width="${width - 80}" height="${height - 80}" rx="80" fill="${fill}" stroke="#2d2631" stroke-width="12"/></svg>`;
const BIBLE = `# Atlas design bible

The visual world of Atlas on one page: colours, fonts, characters and images.

## Palette
### Logo
| Colour | Hex | Role | Note |
|---|---|---|---|
| Deep violet | #613C89 | Outlines and main text | Not on black |
| Sail cream | #FFF7EC | Letters of the name | |
| Star gold | #FFCA45 | Star and sparkles | |

### Interface
| Colour | Hex | Role |
|---|---|---|
| Main violet | #7946CE | Buttons, active tab |
| Success | #22E06B | Right answer |

## Typography
| Font | Weights | Use | Note |
|---|---|---|---|
| Fredoka | 700 | Main word of a title | |
| Manrope | 500 to 800 | Running text of the site and of the app | Loaded on the site only |

## Characters
### Captain
The captain of Atlas, calm and curious.
#### References
![Captain, front view](../design/captain.svg)
![Captain at sea, seen from far away with the whole crew on the deck](../design/sea.png)
#### Palette
| Colour | Hex | Role |
|---|---|---|
| Coat | #2F7A48 | Coat and hat |
#### Proportions
- Head: 46% of the height
#### Do
- Keep the hat straight
#### Don't
- Add a beard

## Key images
![The harbour at night](design-bible/harbour.png)
![Gone](design-bible/gone.png)

## Usage rules
- One readable subject per image
`;
const FILES = { "docs/design-bible.md": BIBLE, "design/captain.svg": figure("#2f7a48"), "design/sea.png": png(900, 500), "docs/design-bible/harbour.png": png(640, 640) };

test.describe.configure({ mode: "serial" });
let social;
test.beforeAll(async ({ browser }) => { test.setTimeout(120_000); social = await startSocial(browser, REAL ? { rootPath: REAL, name: process.env.BIBLE_NAME || "Atlas" } : { files: { "README.md": "# Atlas" } }); });
test.afterAll(async () => { await social?.stop(); });

const write = async (files) => { for (const [name, content] of Object.entries(files)) { const file = path.join(social.noyau.directory, "atlas", name); await fs.mkdir(path.dirname(file), { recursive: true }); await fs.writeFile(file, content); } };
async function openBible(context) {
  const view = await social.openTab(context, "Brand");
  await view.frame.getByRole("radio", { name: "Design bible" }).click();
  return { ...view, part: (name) => view.frame.getByRole("region", { name, exact: true }) };
}
const allDrawn = async ({ frame }) => { await expect(frame.locator(".bible-image").first()).toBeVisible(); await expect(frame.locator(".bible-frame .skeleton")).toHaveCount(0, { timeout: 30_000 }); await expect(frame.locator(".bible-unread")).toHaveCount(0); };

for (const look of LOOKS) {
  test(`design bible without a file: instructions to hand to an agent, ${look.name}`, async () => {
    test.skip(Boolean(REAL), "needs the sample folder");
    const context = await social.open(look);
    const view = await openBible(context);
    await expect(view.frame.getByRole("heading", { name: "No design bible yet" })).toBeVisible();
    await view.part("Have an agent write it").getByRole("button", { name: "Copy instructions" }).click();
    await expect(view.part("Have an agent write it").getByRole("status")).toHaveText("Copied");
    expect(await auditUi(view.document, {})).toEqual([]);
    await wholeShot(view, `bible-empty-${look.name}`);
    await context.close();
  });
}

test("design bible: colours to copy, characters, images enlarged, and a change read again", async () => {
  test.skip(Boolean(REAL), "needs the sample folder");
  const context = await social.open();
  const view = await openBible(context);
  const { frame, page, part, errors } = view;
  await write(FILES);
  await frame.getByRole("button", { name: "Read again" }).click();
  await expect(frame.getByRole("heading", { name: "Atlas design bible" })).toBeVisible();

  await expect(frame.getByText(/^docs\/design-bible\.md, changed (?:just now|less than|\d+ )/)).toBeVisible();

  const violet = part("Palette").getByRole("listitem").filter({ hasText: "Deep violet" });
  await expect(violet).toContainText("Outlines and main text");
  await expect(violet).toContainText("Not on black");
  await expect(violet).toContainText("8.3 AAA");
  await violet.getByRole("button", { name: /Copy #613c89/ }).click();
  await expect(frame.getByRole("status").filter({ hasText: "#613c89 copied" })).toHaveCount(1);
  await expect(part("Typography")).toContainText("500 to 800");
  await expect(part("Captain")).toContainText("Add a beard");
  await expect(part("Captain").getByRole("button", { name: /Copy #2f7a48/ })).toBeVisible();
  await expect(part("Images not shown")).toContainText("design-bible/gone.png");
  await expect(part("Images not shown")).toContainText("No file there.");
  await allDrawn(view);

  await part("Captain").getByRole("button", { name: "Enlarge Captain, front view" }).click();
  const viewer = frame.getByRole("dialog", { name: "Captain, front view" });
  await expect(viewer.getByRole("img")).toBeVisible();
  await expect.poll(() => viewer.getByRole("img").evaluate((node) => node.naturalHeight)).toBe(1800);
  await expect(viewer.getByRole("status")).toHaveText("1 of 3");
  await page.keyboard.press("ArrowLeft");
  await expect(frame.getByRole("dialog", { name: "The harbour at night" })).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await expect(viewer).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(frame.getByRole("dialog")).toHaveCount(0);

  await write({ "docs/design-bible.md": BIBLE.replace("Deep violet", "Night violet").replace("![Gone](design-bible/gone.png)\n", "") });
  await frame.getByRole("button", { name: "Read again" }).click();
  await expect(part("Palette")).toContainText("Night violet");
  await expect(part("Images not shown")).toHaveCount(0);
  await write({ "docs/design-bible.md": BIBLE });
  // The other view is as it was, and the choice outlives the tab.
  await frame.getByRole("tab", { name: "Accounts" }).click();
  await frame.getByRole("tab", { name: "Brand" }).click();
  await expect(frame.getByRole("radio", { name: "Design bible" })).toHaveAttribute("aria-checked", "true");
  await frame.getByRole("radio", { name: "Art direction" }).click();
  await expect(part("Tone and writing rules")).toBeVisible();
  expect(errors).toEqual([]);
  await context.close();
});

for (const look of LOOKS) {
  test(`design bible: nothing clipped or misaligned, ${look.name}`, async () => {
    if (!REAL) await write(FILES);
    const context = await social.open(look);
    const view = await openBible(context);
    await allDrawn(view);
    expect(await auditUi(view.document, {})).toEqual([]);
    // On each row of colours, the names start at the same height.
    expect(await view.document.evaluate(() => [...document.querySelectorAll(".swatches")].flatMap((list) => {
      const rows = Map.groupBy([...list.children].filter((card) => card.querySelector("strong")), (card) => Math.round(card.getBoundingClientRect().top));
      return [...rows.values()].filter((cards) => new Set(cards.map((card) => Math.round(card.querySelector("strong").getBoundingClientRect().top))).size > 1).length || [];
    }))).toEqual([]);
    await view.frame.locator(".bible-image").first().click();
    await expect.poll(async () => view.errors.join() || await view.frame.getByRole("dialog").getByRole("img").count()).toBe(1);
    await expect(view.frame.locator(".bible-view[aria-busy]")).toHaveCount(0);
    expect(await view.document.evaluate(() => { const [box, image] = [".bible-view", ".bible-view img"].map((name) => document.querySelector(name).getBoundingClientRect()); return image.top >= box.top && image.bottom <= box.bottom && image.height > 200; })).toBe(true);
    // Wide drawings get the whole width of the page.
    expect(await view.document.evaluate(() => innerWidth - document.querySelector("dialog").getBoundingClientRect().width)).toBeLessThanOrEqual(33);
    expect(await auditUi(view.document, {}), "viewer").toEqual([]);
    if (process.env.SOCIAL_SHOTS) await view.page.screenshot({ path: path.join(process.env.SOCIAL_SHOTS, `bible-viewer-${REAL ? "real-" : ""}${look.name}.png`) });
    await view.page.keyboard.press("Escape");
    await wholeShot(view, `bible-${REAL ? "real-" : ""}${look.name}`);
    expect(view.errors).toEqual([]);
    await context.close();
  });
}
