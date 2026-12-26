// Every figure per account, the accounts the audit leaves out with what to do, and the profile the preview opens on.
import { expect, test } from "@playwright/test";
import { auditUi, LOOKS, startSocial, wholeShot } from "./harness.mjs";

test.describe.configure({ mode: "serial" });
let social;
test.beforeAll(async ({ browser }) => {
  test.setTimeout(120_000);
  social = await startSocial(browser, { files: { "README.md": "# Atlas" } });
  // An account no service has, added before the linked ones: the preview must not open on it.
  const admin = await social.open();
  await social.noyau.api(admin, "POST", "/api/plugins/social-copy/routes/accounts", { project: social.project.id, items: [{ network: "tiktok", handle: "atlas.nowhere" }] });
  await admin.close();
  await social.link();
});
test.afterAll(async () => { await social?.stop(); });
const part = (frame, name) => frame.getByRole("region", { name, exact: true });

test("overview: every figure of each account, sorted by any of them, empty where the service gives nothing", async () => {
  const context = await social.open();
  const { page, frame, errors } = await social.openTab(context, "Overview");
  const table = part(frame, "Accounts");
  await expect(table.getByRole("heading", { name: "Accounts, last 30 days" })).toBeVisible({ timeout: 30_000 });
  const rows = table.locator("tbody tr");
  await expect(rows).toHaveCount(3);
  for (const name of ["Followers", "Views (impressions)", "Likes", "Comments", "Shares", "Saves", "Engagement"]) await expect(table.getByRole("button", { name, exact: true })).toBeVisible();
  const handles = () => rows.locator("th strong").allInnerTexts();
  await expect.poll(handles).toEqual(["@atlas.app", "@atlas_hq", "@atlas.nowhere"]);
  await table.getByRole("button", { name: "Followers", exact: true }).click();
  await expect(table.locator("th[aria-sort=ascending]")).toHaveText("Followers");
  await expect.poll(handles).toEqual(["@atlas_hq", "@atlas.app", "@atlas.nowhere"]);
  // X gives no reach and no saves: the cells stay empty and the row says so.
  const x = rows.filter({ hasText: "@atlas_hq" });
  await expect(x).toContainText("not given: reach and saves");
  await expect(x.locator("td .none").first()).toHaveAttribute("title", "Not given by Zernio");
  await expect(table.locator("tfoot")).toContainText("Total");

  // The metric picker leads the page: tiles, table order and chart follow it.
  const metric = frame.getByRole("group", { name: "Metric" });
  await expect(metric.getByRole("button")).toHaveText(["Followers", "Views (impressions)", "Reach", "Likes", "Comments", "Shares", "Saves", "Engagement"]);
  await expect(metric.getByRole("button", { name: "Followers" })).toHaveAttribute("aria-pressed", "true");
  await metric.getByRole("button", { name: "Views (impressions)" }).click();
  await expect(table.locator("th[aria-sort=descending]")).toHaveText("Views (impressions)");
  const column = (await table.locator("thead th").allInnerTexts()).findIndex((text) => text.trim() === "Views (impressions)") + 1;
  const views = async () => (await rows.locator(`td:nth-child(${column})`).allInnerTexts()).map((text) => Number(text.replace(/\D/g, "")) || -1);
  const shown = await views();
  expect(shown).toEqual([...shown].sort((a, b) => b - a));
  const totals = frame.getByRole("region", { name: "All networks, totals" });
  await expect(totals.locator(".figure .caption").first()).toHaveText("Views (impressions), last 7 days");
  await expect(totals.locator(".figure-value").first()).toHaveText(/^[\d,]+$/);
  await expect(totals.locator(".figure .delta").first()).not.toHaveText("No earlier figure");
  await expect(frame.getByText("Views (impressions) per day, last 30 days")).toBeVisible();
  await expect(frame.locator(".card .caption").first()).toHaveText("Views (impressions), 7 days");
  const top = async (locator) => (await locator.boundingBox()).y;
  expect(await top(table)).toBeLessThan(await top(frame.getByRole("heading", { name: "Trend" })));
  expect(errors).toEqual([]);
  await page.close();
  await context.close();
});

test("audit: an account without figures per post says what to do, and the posts sort by any figure", async () => {
  const context = await social.open();
  const { page, frame, errors } = await social.openTab(context, "Audit");
  const left = part(frame, "Accounts without figures per post");
  await expect(left).toContainText("TikTok @atlas.nowhere is not linked to Zernio. Link it in Accounts, after adding it in Zernio if it is not there yet.", { timeout: 30_000 });
  await expect(left).not.toContainText("Not linked to a connected service");
  const ranking = part(frame, "Last posts");
  const sorts = ranking.getByRole("group", { name: "Sort by" });
  await expect(sorts.getByRole("button", { name: "Views (impressions)" })).toBeVisible();
  await sorts.getByRole("button", { name: "Likes" }).click();
  await expect(sorts.getByRole("button", { name: "Likes" })).toHaveAttribute("aria-pressed", "true");
  const likes = async () => (await ranking.locator(".ranking-figures > div:first-child dd").allInnerTexts()).map(Number);
  await expect.poll(async () => (await ranking.locator(".ranking-figures > div:first-child dt").first().innerText())).toBe("Likes");
  const most = await likes();
  expect(most).toEqual([...most].sort((a, b) => b - a));
  await ranking.getByRole("button", { name: "Highest first" }).click();
  expect(await likes()).toEqual([...most].sort((a, b) => a - b));
  await expect(ranking.locator(".ranking-counts").first()).toContainText("likes");
  await left.getByRole("button", { name: "Open Accounts" }).click();
  await expect(frame.getByRole("tab", { name: "Accounts" })).toHaveAttribute("aria-selected", "true");
  expect(errors).toEqual([]);
  await page.close();
  await context.close();
});

test("preview: opens on a profile a service reads, and an unread one says what to do", async () => {
  const context = await social.open();
  const { page, frame, errors } = await social.openTab(context, "Preview");
  const chips = frame.getByRole("group", { name: "Account" });
  await expect(chips.getByRole("button", { name: "@atlas.app on Instagram" })).toHaveAttribute("aria-pressed", "true");
  await chips.getByRole("button", { name: "@atlas.nowhere on TikTok" }).click();
  const current = part(frame, "Current profile");
  await expect(current).toContainText("TikTok @atlas.nowhere is not linked to Zernio.");
  await current.getByRole("button", { name: "Open Accounts" }).click();
  await expect(frame.getByRole("tab", { name: "Accounts" })).toHaveAttribute("aria-selected", "true");
  expect(errors).toEqual([]);
  await page.close();
  await context.close();
});

test("a row of chips that cuts a name is caught by the audit", async () => {
  const context = await social.open({ width: 390 });
  const view = await social.openTab(context, "Overview");
  await expect(view.frame.getByRole("group", { name: "Metric" })).toBeVisible({ timeout: 30_000 });
  expect(await auditUi(view.document, {})).toEqual([]);
  // The row as it was before 0.3.12: one line that scrolls with its scrollbar hidden.
  await view.document.addStyleTag({ content: ".chips { flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; }" });
  expect((await auditUi(view.document, {})).join("\n")).toContain("row cut: chips");
  // The tabs may scroll on one line only while their edge fades.
  expect((await auditUi(view.document, {})).join("\n")).not.toContain("row cut: tabs");
  await view.document.addStyleTag({ content: ".tabs { mask-image: none !important; }" });
  expect((await auditUi(view.document, {})).join("\n")).toContain("row cut: tabs");
  await context.close();
});

for (const look of LOOKS) {
  test(`figures, audit and preview: nothing clipped or misaligned, ${look.name}`, async () => {
    const context = await social.open(look);
    for (const [tab, region] of [["Overview", "Accounts"], ["Audit", "Accounts without figures per post"], ["Preview", "Draft profile"]]) {
      const view = await social.openTab(context, tab);
      await expect(part(view.frame, region)).toBeVisible({ timeout: 30_000 });
      if (tab === "Preview") await view.frame.getByRole("button", { name: "@atlas.nowhere on TikTok" }).click();
      if (look.width < 600 && tab === "Preview") await view.frame.getByRole("radio", { name: "Current" }).click();
      expect(await auditUi(view.document, {}), tab).toEqual([]);
      await wholeShot(view, `figures-${tab.toLowerCase()}-${look.name}`);
      expect(view.errors).toEqual([]);
      await view.page.close();
    }
    await context.close();
  });
}
