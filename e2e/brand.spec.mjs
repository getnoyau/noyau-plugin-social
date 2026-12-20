// The Brand page: filled from a real folder, edited, read again. BRAND_PROJECT shows any folder of yours instead.
import { expect, test } from "@playwright/test";
import { png } from "../test/png.js";
import { auditUi, LOOKS, startSocial, wholeShot } from "./harness.mjs";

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
  await frame.getByRole("combobox", { name: "Project" }).selectOption({ label: "Atlas" });
  await frame.getByRole("tab", { name: "Brand" }).click();
  await expect(colours).toContainText("Coin gold");
  await expect(colours.getByRole("button", { name: /Copy #7c3aed/ })).toHaveCount(0);
  await expect(part("Post examples")).toContainText("Three emojis in a row");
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
