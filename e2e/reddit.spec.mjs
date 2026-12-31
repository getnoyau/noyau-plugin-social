// Reddit: an account nobody reads, whose figures are typed.
import { expect, test } from "@playwright/test";
import { auditUi, LOOKS, startSocial, wholeShot } from "./harness.mjs";

test.describe.configure({ mode: "serial" });
let social;
test.beforeAll(async ({ browser }) => { test.setTimeout(120_000); social = await startSocial(browser, { files: { "README.md": "# Atlas\nhttps://www.reddit.com/user/atlas_dev and https://www.reddit.com/r/selfhosted" } }); });
test.afterAll(async () => { await social?.stop(); });

const part = (frame, name) => frame.getByRole("region", { name, exact: true });
async function clean(view, name) {
  expect(await auditUi(view.document, {})).toEqual([]);
  expect(await view.document.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  const size = view.page.viewportSize();
  await wholeShot(view, name);
  // The page is used again after the picture.
  await view.page.locator("iframe.nyplug-frame").evaluate((node) => { node.style.cssText = ""; });
  await view.page.setViewportSize(size);
}

for (const look of LOOKS) {
  test(`found in the folder, followed, filled by hand, then corrected, ${look.name}`, async () => {
    const context = await social.open(look);
    const view = await social.openTab(context, "Accounts");
    const { frame, errors } = view;
    await frame.getByRole("button", { name: "Find accounts" }).first().click();
    const found = part(frame, "Accounts found");
    await expect(found.getByText("u/atlas_dev", { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(found).not.toContainText("selfhosted");
    await found.getByRole("checkbox", { name: /u\/atlas_dev/ }).check();
    await found.getByRole("button", { name: /^Add \d+ account/ }).click();
    const row = part(frame, "Followed accounts").getByRole("listitem").filter({ hasText: "u/atlas_dev" });
    await expect(row).toContainText("Reddit · Reddit does not allow automatic reading", { timeout: 20_000 });
    await clean(view, `reddit-followed-${look.name}`);

    const open = () => row.getByRole("button", { name: "Enter figures of u/atlas_dev on Reddit" }).click();
    const form = frame.getByRole("form", { name: "Enter figures" });
    await open();
    await expect(form).toContainText("Reddit does not allow automatic reading. Copy what you see on your own profile");
    await expect(form.getByRole("button", { name: "Save figures" })).toBeDisabled();
    await form.getByLabel("Followers").fill("1 200");
    await form.getByRole("button", { name: "Save figures" }).click();
    await expect(form.getByRole("alert")).toContainText("Enter whole numbers only");
    await clean(view, `reddit-refused-${look.name}`);
    await form.getByLabel("Followers").fill("128");
    await form.getByLabel("Upvotes that day").fill("14");
    await form.getByRole("button", { name: "Save figures" }).click();
    await expect(row).toContainText("Reddit · Entered by hand", { timeout: 20_000 });
    await open();
    await expect(form.getByLabel("Followers")).toHaveValue("128");
    await expect(form).toContainText("Already entered: saving replaces it");
    await clean(view, `reddit-form-${look.name}`);
    await expect(form.getByLabel("Day", { exact: true }).locator("option:checked")).toHaveText(/^Today, .* \(entered\)$/);
    await form.getByLabel("Day", { exact: true }).selectOption({ index: 1 });
    await expect(form.getByLabel("Followers")).toHaveValue("");
    await form.getByRole("button", { name: "Cancel" }).click();
    await frame.getByRole("tab", { name: "Overview" }).click();
    await expect(frame.locator('article[data-network="reddit"]')).toContainText("128", { timeout: 20_000 });
    await expect(frame.locator('article[data-network="reddit"]')).toContainText("Entered by hand");
    await clean(view, `reddit-overview-${look.name}`);

    await frame.getByRole("tab", { name: "Accounts" }).click();
    await open();
    await form.getByLabel("Followers").fill("");
    await form.getByLabel("Upvotes that day").fill("");
    await form.getByRole("button", { name: "Delete this day" }).click();
    await expect(row).toContainText("Reddit does not allow automatic reading", { timeout: 20_000 });
    await row.getByRole("button", { name: "Remove u/atlas_dev on Reddit" }).click();
    await row.getByRole("button", { name: "Remove and delete history" }).click();
    await expect(row).toHaveCount(0);
    expect(errors).toEqual([]);
    await context.close();
  });
}
