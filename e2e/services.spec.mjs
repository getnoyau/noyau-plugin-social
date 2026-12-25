// The read-only services next to Zernio, and the instructions for an agent when nothing has the figures of an account.
import { expect, test } from "@playwright/test";
import { KEYS } from "../test/fake-services.js";
import { auditUi, LOOKS, startSocial, wholeShot } from "./harness.mjs";

const ACCOUNTS = [["instagram", "atlas.app"], ["facebook", "atlas.page"], ["youtube", "atlas.tv"], ["x", "atlas_hq"], ["linkedin", "company/atlas"]];
const SERVICES = [["Instagram", "Access token", KEYS.instagram], ["Facebook", "Access token", KEYS["facebook-person"]], ["YouTube", "API key", KEYS.youtube], ["TwitterAPIs", "API key", KEYS.twitterapis]];
test.describe.configure({ mode: "serial" });
let social;
test.beforeAll(async ({ browser }) => {
  test.setTimeout(120_000);
  social = await startSocial(browser, { files: { "README.md": "# Atlas" } });
  const admin = await social.open();
  await social.noyau.api(admin, "POST", "/api/plugins/social-copy/routes/accounts", { project: social.project.id, items: ACCOUNTS.map(([network, handle]) => ({ network, handle })) });
  await admin.close();
});
test.afterAll(async () => { await social?.stop(); });

const part = (frame, name) => frame.getByRole("region", { name, exact: true });
const row = (frame, text) => part(frame, "Followed accounts").getByRole("listitem").filter({ hasText: text });
async function clean(view, name) {
  expect(await auditUi(view.document, {})).toEqual([]);
  expect(await view.document.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await wholeShot(view, name);
}

for (const look of LOOKS) {
  test(`nothing has the figures: instructions for an agent, shown then copied, ${look.name}`, async () => {
    const context = await social.open(look);
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const view = await social.openTab(context, "Accounts");
    const { frame, page, errors } = view;
    await frame.getByRole("button", { name: "Have an agent collect them" }).click({ timeout: 20_000 });
    const panel = part(frame, "Have an agent collect them");
    await expect(panel).toContainText("- linkedin: company/atlas");
    await panel.getByRole("button", { name: "Copy instructions" }).click();
    await expect(panel.getByRole("status")).toHaveText("Copied");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(await panel.locator("pre").textContent());
    await clean(view, `services-instructions-${look.name}`);
    expect(errors).toEqual([]);
    await context.close();
  });

  test(`eight services to choose from, one form open, ${look.name}`, async () => {
    const context = await social.open(look);
    const view = await social.openTab(context, "Connections");
    await expect(view.frame.getByRole("button", { name: "Connect", exact: true })).toHaveCount(8);
    await part(view.frame, "YouTube").getByRole("button", { name: "Connect" }).click();
    await expect(view.frame.getByLabel("API key")).toBeVisible();
    await clean(view, `services-choice-${look.name}`);
    await context.close();
  });
}

test("a refused key is said; good ones link the accounts and give their figures", async () => {
  const context = await social.open();
  const { frame, document, errors } = await social.openTab(context, "Connections");
  for (const [name, label, key] of SERVICES) {
    const service = part(frame, name);
    await service.getByRole("button", { name: "Connect", exact: true }).click();
    await service.getByLabel(label).fill("wrong-key-value");
    await service.getByRole("button", { name: `Connect ${name}` }).click();
    await expect(service.getByText(`${name} refused the`)).toBeVisible();
    await service.getByLabel(label).fill(key);
    await service.getByRole("button", { name: `Connect ${name}` }).click();
    await expect(service.getByText("Connected", { exact: true })).toBeVisible();
    expect(await document.evaluate(() => document.documentElement.outerHTML)).not.toContain(key);
  }
  expect(errors).toEqual([]);
  await context.close();
});

for (const look of LOOKS) {
  test(`connected services in Connections, Accounts and Overview, ${look.name}`, async () => {
    const context = await social.open(look);
    const connections = await social.openTab(context, "Connections");
    await expect(connections.frame.getByText("Connected", { exact: true })).toHaveCount(4);
    await clean(connections, `services-connected-${look.name}`);
    const accounts = await social.openTab(context, "Accounts");
    for (const text of ["Instagram · Official API", "Facebook · Official API", "YouTube · Official API", "X · TwitterAPIs, billed per read", "LinkedIn · Needs a connected service"]) await expect(row(accounts.frame, text)).toHaveCount(1, { timeout: 20_000 });
    await accounts.frame.getByRole("button", { name: "Edit @atlas_hq on X" }).click();
    await expect(accounts.frame.getByLabel("TwitterAPIs account")).toHaveValue("handle");
    await clean(accounts, `services-accounts-${look.name}`);
    const overview = await social.openTab(context, "Overview");
    // 5200 + 900 + 3100 + 2400
    await expect(part(overview.frame, "All networks, totals")).toContainText("11,600", { timeout: 20_000 });
    await expect(overview.frame.locator('article[data-network="x"]')).toContainText("TwitterAPIs, billed per read");
    await expect(overview.frame.locator(".strip-error")).toHaveCount(0);
    await clean(overview, `services-overview-${look.name}`);
    expect([...connections.errors, ...accounts.errors, ...overview.errors]).toEqual([]);
    await context.close();
  });
}
