// The Brand page: filled from a real folder, edited, read again. BRAND_PROJECT shows any folder of yours instead.
import fs from "node:fs/promises";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { png } from "../test/png.js";
import { auditUi, LOOKS, pickProject, startSocial, wholeShot } from "./harness.mjs";

const mark = (fill) => `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="120"><rect width="240" height="120" rx="24" fill="${fill}"/><circle cx="60" cy="60" r="28" fill="#fff"/></svg>`;
const FILES = {
  "src/theme.css": `:root { --gold: #e2be70; --violet: #7c3aed; --ink: #111315; --paper: #f7f5f0; }
h1 { color: var(--gold); font-family: "Space Grotesk", sans-serif; } a { color: var(--violet); } a:hover { color: var(--gold); } body { color: var(--ink); background: var(--paper); font-family: Inter, sans-serif; }
@font-face { font-family: "Space Grotesk"; src: url("./space-grotesk.woff2"); font-weight: 700; }`,
  "index.html": `<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600&display=swap" rel="stylesheet">`,
  "public/logo.svg": mark("#7c3aed"),
  "public/logo-dark.svg": mark("#e2be70"),
  "docs/brand.md": "# Atlas brand guide\n\n## Tone of voice\nCalm and direct. We speak to people who ship.\n\n## Writing rules\n- One idea per post\n- No jargon\n\n## Do\n- Show the product in the first second\n\n## Don't\n- Promise what is not released",
};

test.describe.configure({ mode: "serial" });
let social;
test.beforeAll(async ({ browser }) => {
  test.setTimeout(120_000);
  social = await startSocial(browser, process.env.BRAND_PROJECT ? { rootPath: process.env.BRAND_PROJECT } : { files: FILES });
});
test.afterAll(async () => { await social?.stop(); });

test("brand: filled from the folder, then edited, and edits outlive a new reading", async () => {
  test.skip(Boolean(process.env.BRAND_PROJECT), "needs the sample folder");
  const context = await social.open();
  const { page, frame, errors } = await social.openTab(context, "Brand");
  const part = (name) => frame.getByRole("region", { name, exact: true });
  const colours = part("Colours");
  await expect(colours.getByRole("button", { name: /Copy #e2be70/ })).toBeVisible();
  await expect(part("Fonts")).toContainText("Space Grotesk");
  await expect(part("Fonts")).toContainText("Inter");
  await expect(part("Logos and avatars").getByRole("img")).toHaveCount(2);
  await expect(part("Tone and writing rules")).toContainText("We speak to people who ship.");
  await expect(part("Post examples")).toContainText("Promise what is not released");

  await colours.getByRole("button", { name: /Copy #e2be70/ }).click();
  await expect(colours.getByRole("status")).toHaveText("#e2be70 copied");
  await page.evaluate(() => { const field = document.createElement("textarea"); field.id = "paste-here"; document.body.append(field); field.focus(); });
  await page.keyboard.press("Control+v");
  expect(await page.locator("#paste-here").inputValue()).toBe("#e2be70");
  await page.locator("#paste-here").evaluate((node) => node.remove());

  await frame.getByRole("button", { name: "Edit colours" }).click();
  const form = frame.getByRole("form", { name: "Edit colours" });
  await form.getByLabel("Name of colour 1").fill("Coin gold");
  await form.getByRole("button", { name: /Remove violet/ }).click();
  await form.getByRole("button", { name: "Add a colour" }).click();
  await form.getByLabel(/Code of colour/).last().fill("mauve");
  await form.getByRole("button", { name: "Save changes" }).click();
  await expect(form.getByRole("alert")).toContainText("#RRGGBB");
  await form.getByLabel(/Code of colour/).last().fill("#0ea5e9");
  await form.getByRole("button", { name: "Save changes" }).click();
  await expect(colours.getByRole("button", { name: /Copy #0ea5e9/ })).toBeVisible();

  await part("Logos and avatars").getByLabel("Logo file").setInputFiles({ name: "avatar.png", mimeType: "image/png", buffer: png(640, 640) });
  await expect(part("Logos and avatars").getByRole("img", { name: "avatar.png" })).toBeVisible();
  await part("Logos and avatars").getByLabel("Logo file").setInputFiles({ name: "notes.png", mimeType: "image/png", buffer: Buffer.from("not an image") });
  await expect(part("Logos and avatars").getByRole("alert")).toContainText("cannot be read");

  await frame.getByRole("button", { name: "Edit examples" }).click();
  await frame.getByLabel("Avoid").fill("Promise what is not released\nThree emojis in a row");
  await frame.getByRole("button", { name: "Save changes" }).click();
  await expect(part("Post examples")).toContainText("Three emojis in a row");

  await frame.getByRole("button", { name: "Read again" }).click();
  await expect(frame.getByText("Nothing new in the project.")).toBeVisible();
  await page.reload();
  await pickProject(frame, "Atlas");
  await frame.getByRole("tab", { name: "Brand" }).click();
  await expect(colours).toContainText("Coin gold");
  await expect(colours.getByRole("button", { name: /Copy #7c3aed/ })).toHaveCount(0);
  await expect(part("Post examples")).toContainText("Three emojis in a row");
  expect(errors).toEqual([]);
  await context.close();
});

const GROUPS = ["Logo", "Mascot", "Dark theme"];
const GUIDE = `${FILES["docs/brand.md"].replace("Calm and direct.", "Warm and direct.")}

## Fonts
- **Space Grotesk** (700): titles
- **Caveat** (700): handwritten notes

## Colours

### Logo
- Violet \`#7c3aed\`
- Sky \`#38bdf8\`

### Mascot
\`#f472b6\` \`#fb923c\` \`#fde68a\`

### Dark theme
\`#111315\` \`#1f2937\` \`#38bdf8\``;

test("brand: a guide changed since yesterday is read behind the page, without undoing an edit", async () => {
  test.skip(Boolean(process.env.BRAND_PROJECT), "needs the sample folder");
  await fs.writeFile(path.join(social.noyau.directory, "atlas/docs/brand.md"), GUIDE);
  const context = await social.open();
  // The saved page says that it is a day old.
  let aged = false;
  await context.route(/\/routes\/brand\?/, async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    if (!aged && body.brand) { aged = true; body.brand.due = true; }
    await route.fulfill({ response, json: body });
  });
  const { frame, errors } = await social.openTab(context, "Brand");
  const colours = frame.getByRole("region", { name: "Colours", exact: true });
  for (const name of GROUPS) await expect(colours.getByRole("heading", { name, exact: true })).toBeVisible({ timeout: 20_000 });
  await expect(frame.getByText(/items added from the project/)).toBeVisible();
  await expect(colours.getByRole("button", { name: /Copy #38bdf8/ })).toHaveCount(1);
  await expect(colours).toContainText("Coin gold");
  await expect(colours.getByRole("button", { name: /Copy #7c3aed/ })).toHaveCount(0);
  await expect(frame.getByRole("region", { name: "Fonts", exact: true })).toContainText("handwritten notes");
  await expect(frame.getByRole("region", { name: "Tone and writing rules" })).toContainText("Warm and direct.");
  await expect(frame.getByRole("region", { name: "Post examples" })).toContainText("Three emojis in a row");
  await frame.getByRole("button", { name: "Edit colours" }).click();
  await expect(frame.getByRole("form", { name: "Edit colours" }).getByLabel("Group of colour 1", { exact: true }).locator("option")).toHaveText([...GROUPS, "Main", "Neutral"]);
  expect(errors).toEqual([]);
  await context.close();
});

test("brand: each logo downloads as its original file, one added here as its copy", async () => {
  test.skip(Boolean(process.env.BRAND_PROJECT), "needs the sample folder");
  const context = await social.open();
  const { page, frame, errors } = await social.openTab(context, "Brand");
  const logos = frame.getByRole("region", { name: "Logos and avatars" });
  const save = async (name) => {
    const [file] = await Promise.all([page.waitForEvent("download"), logos.getByRole("button", { name: `Download ${name}` }).click()]);
    return { name: file.suggestedFilename(), bytes: await fs.readFile(await file.path()) };
  };
  const original = await save("logo.svg");
  expect([original.name, original.bytes.toString()]).toEqual(["logo.svg", FILES["public/logo.svg"]]);
  const own = await save("avatar.png");
  expect([own.name, own.bytes.subarray(1, 4).toString()]).toEqual(["avatar.png", "PNG"]);
  await fs.rm(path.join(social.noyau.directory, "atlas/public/logo-dark.svg"));
  await logos.getByRole("button", { name: "Download logo-dark.svg" }).click();
  await expect(logos.getByRole("alert")).toContainText("Read the project again");
  expect(errors).toEqual([]);
  await context.close();
});

for (const look of LOOKS) {
  test(`brand: nothing clipped or misaligned, ${look.name}`, async () => {
    const context = await social.open(look);
    const view = await social.openTab(context, "Brand");
    await expect(view.frame.getByRole("region", { name: "Colours", exact: true }).getByRole("listitem").first()).toBeVisible();
    expect(await auditUi(view.document, {})).toEqual([]);
    if (!process.env.BRAND_PROJECT) for (const name of ["Edit colours", "Edit fonts", "Edit logos", "Edit tone and rules", "Edit examples"]) {
      await view.frame.getByRole("button", { name }).click();
      expect(await auditUi(view.document, {}), name).toEqual([]);
      if (name === "Edit colours") { await wholeShot(view, `brand-edit-${look.name}`); await view.page.reload(); Object.assign(view, await social.openTab(context, "Brand")); continue; }
      await view.frame.getByRole("button", { name: "Cancel" }).click();
    }
    await wholeShot(view, `${process.env.BRAND_PROJECT ? "brand-real" : "brand"}-${look.name}`);
    await context.close();
  });
}
