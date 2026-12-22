// Links and queries of Noyau's voice assistant. The host's reply to noyau:item is played by the test until Noyau sends it.
import { expect, test } from "@playwright/test";
import { auditUi, LOOKS, startSocial, wholeShot } from "./harness.mjs";

test.describe.configure({ mode: "serial" });
let social;
test.beforeAll(async ({ browser }) => {
  test.setTimeout(120_000);
  social = await startSocial(browser, { files: { "README.md": "# Atlas" } });
  await social.link();
});
test.afterAll(async () => { await social?.stop(); });

const day = (offset) => { const date = new Date(Date.now() + offset * 86_400_000); return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`; };

// Plays Noyau's part: the next noyau:item of the page gets this link. Registered before Noyau's own listener, so its answer is the only one.
const HOST = () => {
  if (window.top !== window) return;
  window.addEventListener("message", (event) => {
    if (event.data?.type === "noyau:opened") (window.voiceOpened ||= []).push([event.data.link, event.data.showing]);
    if (event.data?.type !== "noyau:item" || !window.voiceLink) return;
    event.stopImmediatePropagation();
    event.source.postMessage({ type: "noyau:result", id: event.data.id, result: window.voiceLink }, "*");
    window.voiceLink = null;
  });
};
async function follow({ page }, params, link) {
  await page.evaluate((link) => { window.voiceLink = link; document.querySelector("iframe.nyplug-frame").contentWindow.postMessage({ type: "noyau:item" }, "*"); }, { ...(link ? { link } : {}), params });
}
const open = async (look) => { const context = await social.open(look); await context.addInitScript(HOST); return context; };

test("a link opens the tab it names, with its project, metric, period and date", async () => {
  const context = await open();
  const view = await social.openTab(context, "Accounts");
  const { frame } = view;
  await follow(view, { tab: "calendar" });
  await expect(frame.getByRole("tab", { name: "Calendar" })).toHaveAttribute("aria-selected", "true");

  await follow(view, { project: social.project.id, metric: "impressions", from: day(-7), to: day(0), days: 7 });
  await expect(frame.getByRole("tab", { name: "Overview" })).toHaveAttribute("aria-selected", "true");
  await expect(frame.getByRole("group", { name: "Metric" }).getByRole("button", { name: "Views (impressions)" })).toHaveAttribute("aria-pressed", "true", { timeout: 30_000 });
  await expect(frame.getByRole("radio", { name: "vs 7 days" })).toBeChecked();
  await expect(frame.getByRole("radio", { name: "7 days", exact: true })).toBeChecked();
  await expect(frame.getByText("Views (impressions) per day, last 7 days")).toBeVisible();
  const table = frame.getByRole("region", { name: "Accounts", exact: true });
  await expect(table.locator("th[aria-sort=descending]")).toHaveText("Views (impressions)");

  await follow(view, { metric: "followers", network: "Instagram", from: day(-30), to: day(0), days: 30 });
  await expect(frame.getByRole("group", { name: "Metric" }).getByRole("button", { name: "Followers" })).toHaveAttribute("aria-pressed", "true");
  await expect(frame.getByRole("region", { name: "Instagram, totals" })).toBeVisible();
  await expect(frame.getByRole("radio", { name: "vs 30 days" })).toBeChecked();

  const later = day(45);
  await follow(view, { tab: "calendar", date: later });
  const title = new Intl.DateTimeFormat("en", { month: "long", year: "numeric" }).format(new Date(`${later}T00:00`));
  await expect(frame.getByRole("region", { name: "Calendar", exact: true }).getByRole("heading", { level: 2 })).toHaveText(title);

  // "Open the calendar" names the link and nothing else; the page then says what it shows.
  await frame.getByRole("tab", { name: "Accounts" }).click();
  await follow(view, {}, "calendar");
  await expect(frame.getByRole("tab", { name: "Calendar" })).toHaveAttribute("aria-selected", "true");
  await expect.poll(() => view.page.evaluate(() => window.voiceOpened)).toEqual([["calendar", "Calendar"]]);
  expect(view.errors).toEqual([]);
  await context.close();
});

test("the queries answer small JSON with numbers and dates only", async () => {
  const context = await social.open();
  const route = (path) => `/api/plugins/social-copy/routes/voice/${path}`;
  const figures = await social.noyau.api(context, "GET", route(`figures?project=${social.project.id}&metric=impressions&from=${day(-7)}&to=${day(0)}&days=7`));
  expect(figures).toMatchObject({ metric: "views", label: "Views (impressions)", from: day(-7), to: day(0) });
  expect(figures.accounts.map(({ network }) => network).sort()).toEqual(["Instagram", "X"]);
  const accounts = await social.noyau.api(context, "GET", route(`accounts?project=${social.project.id}`));
  expect(accounts.accounts.map(({ handle }) => handle).sort()).toEqual(["@atlas.app", "@atlas_hq"]);
  const planned = await social.noyau.api(context, "GET", route(`planned?from=${day(0)}&to=${day(30)}&days=30`));
  expect(planned).toMatchObject({ from: day(0), to: day(30) });
  expect(JSON.stringify([figures, accounts, planned])).not.toMatch(/acc-|key/i);
  await context.close();
});

for (const look of LOOKS) {
  test(`a linked Overview: nothing clipped or misaligned, ${look.name}`, async () => {
    const context = await open(look);
    const view = await social.openTab(context, "Calendar");
    await follow(view, { metric: "likes", from: day(-7), to: day(0), days: 7 });
    await expect(view.frame.getByRole("group", { name: "Metric" }).getByRole("button", { name: "Likes" })).toHaveAttribute("aria-pressed", "true", { timeout: 30_000 });
    expect(await auditUi(view.document, {})).toEqual([]);
    await wholeShot(view, `voice-overview-${look.name}`);
    await context.close();
  });
}
