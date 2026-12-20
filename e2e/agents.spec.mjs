// A project whose agents already collect figures: shown without any service, then next to one. Needs a Noyau with projects:data.
import fs from "node:fs/promises";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { agentsFile } from "../test/fake-agents.js";
import { KEY } from "../test/fake-zernio.js";
import { auditUi, LOOKS, startSocial, wholeShot } from "./harness.mjs";

// The file bears the id of the plugin, and the copy under test has its own.
const FILE = ".noyau/plugins/social-copy.json";
const DAY = 86_400_000;
test.describe.configure({ mode: "serial" });
let social;
let file;
test.beforeAll(async ({ browser }) => {
  test.setTimeout(120_000);
  social = await startSocial(browser, { files: { "README.md": "# Atlas", [FILE]: JSON.stringify(agentsFile()) } });
  file = path.join(social.noyau.directory, "atlas", FILE);
  const admin = await social.open();
  await social.noyau.api(admin, "POST", "/api/plugins/social-copy/routes/accounts", { project: social.project.id, items: [["instagram", "atlas.app"], ["telegram", "atlas_news"], ["x", "atlas_hq"], ["threads", "atlas"], ["facebook", "atlas"]].map(([network, handle]) => ({ network, handle })) });
  await admin.close();
});
test.afterAll(async () => { await social?.stop(); });

const row = (frame, text) => frame.getByRole("region", { name: "Followed accounts" }).getByRole("listitem").filter({ hasText: text });
const overflow = (document) => document.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

for (const look of LOOKS) {
  test(`without a service: figures of the agents, one notice for the other accounts, ${look.name}`, async () => {
    const context = await social.open(look);
    const overview = await social.openTab(context, "Overview");
    const totals = overview.frame.getByRole("region", { name: "All networks, totals" });
    await expect(totals).toContainText("6,580", { timeout: 20_000 });
    await expect(totals).toContainText("+77");
    await expect(overview.frame.locator('article[data-network="instagram"]')).toContainText("From your agents");
    await expect(overview.frame.locator('article[data-network="x"]')).toContainText("Needs a connected service");
    await expect(overview.frame.locator(".strip-error")).toHaveCount(0);
    expect(await auditUi(overview.document, {})).toEqual([]);
    expect(await overflow(overview.document)).toBeLessThanOrEqual(0);
    await wholeShot(overview, `agents-overview-${look.name}`);
    await overview.page.close();

    const accounts = await social.openTab(context, "Accounts");
    const { frame, document } = accounts;
    await expect(row(frame, "@atlas.app")).toContainText("Instagram · From your agents (Atlas metrics)");
    for (const name of ["X", "Threads", "Facebook"]) await expect(row(frame, `${name} · Needs a connected service`)).toHaveCount(1);
    await expect(frame.locator(".row-error")).toHaveCount(0);
    await expect(frame.getByRole("alert")).toHaveCount(0);
    const notice = frame.getByRole("status").filter({ hasText: "X, Threads, and Facebook give follower counts only through a connected service." });
    await expect(notice).toHaveCount(1);
    expect(await auditUi(document, {})).toEqual([]);
    expect(await overflow(document)).toBeLessThanOrEqual(0);
    await notice.getByRole("button", { name: "Open Connections" }).click();
    await expect(frame.getByRole("tab", { name: "Connections" })).toHaveAttribute("aria-selected", "true");
    await frame.getByRole("tab", { name: "Accounts" }).click();
    await expect(notice).toBeVisible();
    await wholeShot(accounts, `agents-accounts-${look.name}`);
    expect([...overview.errors, ...accounts.errors]).toEqual([]);
    await context.close();
  });
}

test("posts of the file are ranked in the audit", async () => {
  const context = await social.open();
  const { frame, errors } = await social.openTab(context, "Audit");
  const ranking = frame.getByRole("region", { name: "Last posts" });
  await expect(ranking.getByRole("heading", { name: "Last 20 posts" })).toBeVisible({ timeout: 30_000 });
  await expect(ranking.getByRole("listitem").first()).toContainText("Video");
  await expect(frame.getByRole("region", { name: "Formats" }).getByRole("listitem").first()).toContainText("Video");
  expect(errors).toEqual([]);
  await context.close();
});

test("a file left for 5 days, or broken, is said once", async () => {
  const old = new Date(Date.now() - 5 * DAY);
  await fs.utimes(file, old, old);
  for (const look of LOOKS) {
    const context = await social.open(look);
    const view = await social.openTab(context, "Overview");
    await view.frame.getByRole("button", { name: "Refresh" }).click();
    const notice = view.frame.getByRole("status").filter({ hasText: "The figures from your agents (Atlas metrics) are 5 days old." });
    await expect(notice).toHaveCount(1, { timeout: 20_000 });
    expect(await auditUi(view.document, {})).toEqual([]);
    await view.frame.getByRole("tab", { name: "Accounts" }).click();
    await expect(notice).toHaveCount(1);
    expect(await auditUi(view.document, {})).toEqual([]);
    await wholeShot(view, `agents-old-${look.name}`);
    await context.close();
  }
  await fs.writeFile(file, "{");
  const context = await social.open();
  const { frame } = await social.openTab(context, "Overview");
  await frame.getByRole("button", { name: "Refresh" }).click();
  await expect(frame.getByText(".noyau/plugins/social-copy.json is not valid JSON.")).toBeVisible({ timeout: 20_000 });
  await expect(frame.getByRole("region", { name: "All networks, totals" })).toContainText("6,580");
  await fs.writeFile(file, JSON.stringify(agentsFile()));
  await context.close();
});

test("once Zernio is connected, the accounts already followed are linked by themselves", async () => {
  const context = await social.open();
  const { frame, document } = await social.openTab(context, "Connections");
  await frame.getByRole("region", { name: "Zernio" }).getByRole("button", { name: "Connect" }).click();
  await frame.getByLabel("API key").fill(KEY);
  await frame.getByRole("button", { name: "Connect Zernio" }).click();
  const held = frame.getByRole("list", { name: "Accounts in Zernio" }).getByRole("listitem");
  await expect(held.filter({ hasText: "In this project" })).toHaveCount(2);
  expect(await auditUi(document, {})).toEqual([]);
  await frame.getByRole("tab", { name: "Accounts" }).click();
  await expect(row(frame, "Instagram · Zernio")).toHaveCount(1, { timeout: 20_000 });
  await expect(row(frame, "X · Zernio")).toHaveCount(1);
  await expect(row(frame, "Telegram · From your agents")).toHaveCount(1);
  await expect(row(frame, "Zernio does not have this account")).toHaveCount(2, { timeout: 20_000 });
  await expect(frame.getByText("only through a connected service")).toHaveCount(0);
  await context.close();
  for (const look of LOOKS) {
    const other = await social.open(look);
    const view = await social.openTab(other, "Accounts");
    await expect(row(view.frame, "Zernio does not have this account")).toHaveCount(2);
    expect(await auditUi(view.document, {})).toEqual([]);
    await wholeShot(view, `agents-linked-${look.name}`);
    await other.close();
  }
});

test("a link removed by hand stays removed after an update", async () => {
  const context = await social.open();
  const { frame } = await social.openTab(context, "Accounts");
  await frame.getByRole("button", { name: "Edit @atlas_hq on X" }).click();
  await frame.getByLabel("Zernio account").selectOption({ label: "Not linked" });
  await frame.getByRole("button", { name: "Save changes" }).click();
  await expect(row(frame, "X · Not linked to Zernio")).toHaveCount(1, { timeout: 20_000 });
  const refresh = frame.getByRole("button", { name: "Refresh" });
  await expect(refresh).toBeEnabled({ timeout: 20_000 });
  await refresh.click();
  await expect(refresh).toBeEnabled({ timeout: 20_000 });
  await expect(row(frame, "X · Not linked to Zernio")).toHaveCount(1);
  await context.close();
});
