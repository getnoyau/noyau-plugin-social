// The Audit and Trends pages in a real Noyau, with made-up figures, public pages and AI. INSIGHTS_RECORDED shows real pages instead.
import { expect, test } from "@playwright/test";
import { auditUi, LOOKS, startSocial, wholeShot } from "./harness.mjs";

const RECORDED = Boolean(process.env.INSIGHTS_RECORDED);
const TOPICS = process.env.INSIGHTS_TOPICS || "piano, sheet music";
const FOLLOW = process.env.INSIGHTS_FOLLOW || "t.me/pianonews";
test.describe.configure({ mode: "serial" });
let social;
test.beforeAll(async ({ browser }) => {
  test.setTimeout(120_000);
  social = await startSocial(browser, { files: { "README.md": "# Atlas" } });
});
test.afterAll(async () => { await social?.stop(); });
const part = (frame, name) => frame.getByRole("region", { name, exact: true });

test("audit: asks for accounts, then ranks the last posts and gives at least 3 precise recommendations", async () => {
  const context = await social.open();
  const empty = await social.openTab(context, "Audit");
  await expect(empty.frame.getByRole("button", { name: "Add accounts" })).toBeVisible();
  await empty.page.close();
  await social.link();

  const { page, frame, errors } = await social.openTab(context, "Audit");
  const ranking = part(frame, "Last posts");
  await expect(ranking.getByRole("heading", { name: "Last 20 posts" })).toBeVisible({ timeout: 30_000 });
  const places = ranking.getByRole("listitem");
  await expect(places).toHaveCount(20);
  await expect(places.first()).toContainText("Video");
  await expect(ranking).not.toContainText("Promoted");
  const rates = async () => (await places.locator("dd:nth-of-type(1)").allInnerTexts()).filter((text) => text.endsWith("%")).map(Number.parseFloat);
  const best = await rates();
  expect(best).toEqual([...best].sort((a, b) => b - a));
  await ranking.getByRole("button", { name: "Highest first" }).click();
  expect(await rates()).toEqual([...best].sort((a, b) => a - b));
  await ranking.getByRole("group", { name: "Sort by" }).getByRole("button", { name: "Reach" }).click();
  await expect(ranking.getByRole("button", { name: "Highest first" })).toBeVisible();

  const advice = part(frame, "What to do next");
  await expect(advice.getByRole("heading", { level: 3 })).toHaveCount(3);
  await expect(advice).toContainText("Post two videos a week");
  await expect(advice).toContainText("Format: video");
  await expect(advice).not.toContainText("Made up");
  expect(social.ai.state.calls).toBe(1);
  await advice.getByRole("button", { name: "Write again" }).click();
  await expect.poll(() => social.ai.state.calls).toBe(2);

  await expect(part(frame, "Best times")).toContainText(/No time stands out yet|works best so far/);
  await expect(part(frame, "Formats").getByRole("listitem").first()).toContainText("Video");
  await expect(part(frame, "Hashtags")).toContainText("#atlas");
  await frame.getByRole("group", { name: "Network" }).getByRole("button", { name: "X" }).click();
  await expect(ranking.getByRole("heading", { name: "4 posts" })).toBeVisible();
  expect(errors).toEqual([]);
  await page.close();
  await context.close();
});

test("trends: topics and a followed account give at least 10 dated and sourced trends", async () => {
  const context = await social.open();
  const { frame, errors } = await social.openTab(context, "Trends");
  await part(frame, "Topics to follow").getByRole("button", { name: "Add topics" }).click();
  const niche = frame.getByRole("form", { name: "Topics of this project" });
  await niche.getByRole("button", { name: "Save and read" }).click();
  await expect(niche).toContainText("Enter at least one topic.");
  await expect(niche.getByRole("button", { name: "atlas", exact: true })).toBeVisible();

  const follows = part(frame, "Accounts you follow");
  await follows.getByLabel("Add an account").fill("https://www.instagram.com/rival");
  await follows.getByRole("button", { name: "Follow", exact: true }).click();
  await expect(follows).toContainText("Instagram does not let its public pages be read.");
  await follows.getByLabel("Add an account").fill(FOLLOW);
  await follows.getByRole("button", { name: "Follow", exact: true }).click();
  await expect(follows.getByRole("button", { name: /Stop following/ })).toBeVisible();

  await niche.getByLabel("Topics").fill(TOPICS);
  await niche.getByRole("button", { name: "Save and read" }).click();
  const list = part(frame, "Trends");
  await expect(list).toBeVisible({ timeout: 30_000 });
  const trends = list.locator(".trend");
  const tags = part(frame, "Hashtags").getByRole("listitem");
  const sounds = part(frame, "Sounds").getByRole("listitem");
  expect(await trends.count() + await tags.count() + await sounds.count()).toBeGreaterThanOrEqual(10);
  for (const trend of await trends.all()) {
    await expect(trend).toContainText(/latest post \d+ [A-Z][a-z]{2}|latest post [A-Z][a-z]{2} \d+/i);
    expect(await trend.getByRole("list", { name: "Sources" }).getByRole("link").count()).toBeGreaterThan(0);
  }
  await expect(sounds.first()).toContainText("through Zernio");
  if (!RECORDED) await expect(part(frame, "Sources")).toContainText("It answered 503.");
  await list.getByRole("radio", { name: "Formats" }).click();
  await expect(trends.first()).toContainText("Format");

  // Without the AI, the last trends stay with their date, and the reason is given.
  social.ai.state.refuse = true;
  await part(frame, "Topics to follow").getByRole("button", { name: "Read now" }).click();
  await expect(frame.getByRole("alert")).toContainText("These trends are from", { timeout: 30_000 });
  social.ai.state.refuse = false;
  await frame.getByRole("button", { name: "Try again" }).click();
  await expect(frame.getByRole("alert")).toHaveCount(0, { timeout: 30_000 });
  expect(errors).toEqual([]);
  await context.close();
});

for (const look of LOOKS) {
  test(`audit and trends: nothing clipped or misaligned, ${look.name}`, async () => {
    const context = await social.open(look);
    for (const [tab, ready] of [["Audit", "Last posts"], ["Trends", "Trends"]]) {
      const view = await social.openTab(context, tab);
      await expect(part(view.frame, ready)).toBeVisible();
      expect(await auditUi(view.document, {}), tab).toEqual([]);
      if (tab === "Trends") {
        await view.frame.getByRole("button", { name: "Edit topics" }).click();
        expect(await auditUi(view.document, {}), "Edit topics").toEqual([]);
        await view.frame.getByRole("button", { name: "Cancel" }).click();
      }
      await wholeShot(view, `${tab.toLowerCase()}${RECORDED ? "-real" : ""}-${look.name}`);
      await view.page.close();
    }
    await context.close();
  });
}
