// A project whose folder says everything: its niche in a brand document, the figures and the planned posts in the agents' file. Two accounts of one network. No service.
import { expect, test } from "@playwright/test";
import { agentsFile } from "../test/fake-agents.js";
import { auditUi, LOOKS, startSocial, wholeShot } from "./harness.mjs";

const DAY = 86_400_000;
const date = (back) => new Date(Date.now() - back * DAY).toISOString().slice(0, 10);
const tonight = () => { const time = new Date(); time.setHours(23, 58, 0, 0); return time.toISOString(); };
// Five weeks ahead, past the 30 days the calendar used to stop at.
const launch = () => { const time = new Date(Date.now() + 36 * DAY); time.setHours(10, 0, 0, 0); return time.toISOString(); };
const BRAND = "# Atlas brand guide\n\n## Tone of voice\nCalm and direct.\n\n## Niche\n- Piano\n- Sheet music\n\nLanguage: English\nFollow: t.me/pianonews, @rival.bsky.social";
const base = agentsFile();
const FILE = {
  ...base,
  accounts: [...base.accounts, { network: "telegram", handle: "atlas_studio", days: Object.fromEntries([2, 1, 0].map((back) => [date(back), { followers: 10_000 + (2 - back) * 5 }])) }],
  planned: [
    { network: "telegram", handle: "atlas_news", at: tonight(), title: "Evening summary of the day", media: "image", automation: "Daily summary", url: "https://atlas.example/summary" },
    { network: "telegram", handle: "atlas_studio", at: tonight(), title: "Studio notes" },
    { network: "telegram", handle: "atlas_news", at: "soon", title: "Never shown" },
    { network: "telegram", handle: "atlas_news", at: launch(), title: "Launch day announcement", automation: "Launch plan" },
  ],
};
test.describe.configure({ mode: "serial" });
let social;
test.beforeAll(async ({ browser }) => {
  test.setTimeout(120_000);
  social = await startSocial(browser, { files: { "docs/brand.md": BRAND, ".noyau/plugins/social-copy.json": JSON.stringify(FILE) } });
  const admin = await social.open();
  await social.noyau.api(admin, "POST", "/api/plugins/social-copy/routes/accounts", { project: social.project.id, items: [["telegram", "atlas_news"], ["instagram", "atlas.app"], ["telegram", "atlas_studio"], ["telegram", "atlas_fr"]].map(([network, handle]) => ({ network, handle })) });
  await admin.close();
});
test.afterAll(async () => { await social?.stop(); });

const part = (frame, name) => frame.getByRole("region", { name, exact: true });
const audit = async ({ document }, what) => {
  expect(await auditUi(document, {}), what).toEqual([]);
  expect(await document.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), what).toBeLessThanOrEqual(0);
};

test("trends: filled from the brand document on the first opening, without a click", async () => {
  const context = await social.open();
  const { frame, errors } = await social.openTab(context, "Trends");
  await expect(part(frame, "Trends")).toBeVisible({ timeout: 30_000 });
  await expect(part(frame, "Topics to follow")).toContainText("Piano");
  await expect(part(frame, "Topics to follow")).toContainText("Sheet music");
  await expect(frame.getByText("Topics from docs/brand.md. Your changes are kept.")).toBeVisible();
  await expect(part(frame, "Accounts you follow").getByRole("listitem").filter({ hasText: "from docs/brand.md" })).toHaveCount(2);
  expect(social.ai.state.calls).toBe(1);

  // A topic taken away stays away, also once the document is read again.
  await frame.getByRole("button", { name: "Edit topics" }).click();
  await frame.getByRole("textbox", { name: "Topics" }).fill("Piano");
  await frame.getByRole("button", { name: "Save and read" }).click();
  await expect(part(frame, "Topics to follow")).not.toContainText("Sheet music");
  await frame.getByRole("tab", { name: "Brand" }).click();
  await frame.getByRole("button", { name: "Read again" }).click();
  await expect(frame.getByText("Nothing new in the project.")).toBeVisible();
  await frame.getByRole("tab", { name: "Trends" }).click();
  await expect(part(frame, "Topics to follow")).toContainText("Piano");
  await expect(part(frame, "Topics to follow")).not.toContainText("Sheet music");
  expect(errors).toEqual([]);
  await context.close();
});

for (const look of LOOKS) {
  test(`two accounts of a network, coverage and automatic posts, ${look.name}`, async () => {
    const context = await social.open(look);
    const errors = [];
    const visit = async (tab, work) => {
      const view = await social.openTab(context, tab);
      await work(view.frame, view);
      await audit(view, tab);
      await wholeShot(view, `niche-${tab.toLowerCase()}-${look.name}`);
      errors.push(...view.errors);
      await view.page.close();
    };
    await visit("Trends", async (frame) => { await expect(part(frame, "Trends")).toBeVisible({ timeout: 30_000 }); });
    await visit("Overview", async (frame, view) => {
      // 5690 + 890 + 10,010 + 1,204. Over 7 days only the first two have both dates: 70 + 7.
      await expect(part(frame, "All networks, totals")).toContainText("17,794", { timeout: 30_000 });
      await expect(part(frame, "All networks, totals")).toContainText("+77");
      const telegram = frame.locator('article[data-network="telegram"]').getByRole("listitem");
      await expect(telegram).toHaveText([/@atlas_news.*890/i, /@atlas_studio.*10,010/, /@atlas_fr.*1,204/]);
      await expect(frame.getByText(/^Measured since .*@atlas_studio \(Telegram\).*@atlas_fr \(Telegram\)/)).toBeVisible();
      await expect(frame.getByRole("region", { name: "Daily history" })).not.toContainText("+10,");
      const filter = frame.getByRole("group", { name: "Network" });
      await filter.getByRole("button", { name: "@atlas_studio on Telegram" }).click();
      await expect(part(frame, "@atlas_studio on Telegram, totals")).toContainText("10,010");
      await audit(view, "one account");
      await filter.getByRole("button", { name: "All", exact: true }).click();
      await expect(part(frame, "All networks, totals")).toContainText("17,794");
    });
    await visit("Accounts", async (frame) => { for (const handle of ["@atlas_news", "@atlas_studio", "@atlas_fr"]) await expect(part(frame, "Followed accounts").getByRole("listitem").filter({ hasText: new RegExp(handle, "i") })).toHaveCount(1); });
    await visit("Connections", async (frame) => {
      const covered = part(frame, "Read by your agents").getByRole("listitem");
      await expect(covered).toHaveCount(4);
      await expect(covered.filter({ hasText: "@atlas_fr" })).toContainText("Telegram · Public page");
      await expect(covered.filter({ hasText: "@atlas_studio" })).toContainText(/Last figures/);
      await expect(part(frame, "Zernio")).toContainText(/Instagram.*already have figures without it: connecting is optional/);
    });
    await visit("Calendar", async (frame, view) => {
      const board = part(frame, "Calendar");
      const summary = board.getByRole("button", { name: /Evening summary of the day, Telegram, @atlas_news, Automatic/i });
      await expect(summary).toBeVisible({ timeout: 30_000 });
      await expect(board).not.toContainText("Never shown");
      await frame.getByRole("group", { name: "Network" }).getByRole("button", { name: "@atlas_studio on Telegram" }).click();
      await expect(summary).toHaveCount(0);
      await expect(board.getByRole("button", { name: /Studio notes/ })).toBeVisible();
      await frame.getByRole("group", { name: "Network" }).getByRole("button", { name: "All", exact: true }).click();
      await frame.getByRole("radio", { name: "Week" }).click();
      await expect(summary).toBeVisible();
      await audit(view, "week");
      await summary.click();
      const detail = frame.getByRole("dialog");
      await expect(detail).toContainText("Published by “Daily summary”, an automation of this project.");
      await expect(detail.getByRole("button", { name: /move|cancel|delete|schedule/i })).toHaveCount(0);
      await audit(view, "detail");
      if (process.env.SOCIAL_SHOTS) await view.page.screenshot({ path: `${process.env.SOCIAL_SHOTS}/niche-detail-${look.name}.png` });
      await detail.getByRole("button", { name: "Close" }).first().click();
      await frame.getByRole("radio", { name: "Month" }).click();
      await expect(summary).toBeVisible();

      // The list pages by month, and a plan weeks away is there.
      await frame.getByRole("radio", { name: "List" }).click();
      await expect(summary).toBeVisible();
      const far = board.getByRole("button", { name: /Launch day announcement, Telegram, @atlas_news, Automatic/i });
      await expect(far).toHaveCount(0);
      const months = (new Date(Date.now() + 36 * DAY).getFullYear() - new Date().getFullYear()) * 12 + new Date(Date.now() + 36 * DAY).getMonth() - new Date().getMonth();
      for (let step = 0; step < months; step += 1) await board.getByRole("button", { name: "Next month" }).click();
      await expect(far).toBeVisible();
      await expect(board.getByRole("heading", { level: 3 })).toHaveCount(1);
      await audit(view, "list");
      if (process.env.SOCIAL_SHOTS) await view.page.screenshot({ path: `${process.env.SOCIAL_SHOTS}/niche-list-${look.name}.png` });
      if (look.width > 600) { await frame.getByRole("radio", { name: "Month" }).click(); await expect(far).toBeVisible(); }
      await board.getByRole("button", { name: "Next month" }).click();
      await frame.getByRole("radio", { name: "List" }).click();
      await expect(board).toContainText("Nothing planned in");
    });
    expect(errors).toEqual([]);
    await context.close();
  });
}
