// Coming back to a page: what it last showed is there at once, while the server has not answered yet.
import fs from "node:fs/promises";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { auditUi, LOOKS, pickProject, startSocial, wholeShot } from "./harness.mjs";

const PAGES = [["Overview", "All networks, totals"], ["Calendar", "Calendar"], ["Preview", "Draft profile"], ["Brand", "Colours"], ["Audit", "Last posts"], ["Trends", "Trends"], ["Accounts", "Followed accounts"], ["Connections", "Zernio"]];
const ROUTES = "**/api/plugins/social-copy/routes/**";
const AT_ONCE = 700;

test.describe.configure({ mode: "serial" });
let social;
test.beforeAll(async ({ browser }) => {
  test.setTimeout(120_000);
  social = await startSocial(browser, { files: { "theme.css": ":root { --violet: #7c3aed; } h1 { color: var(--violet); font-family: Inter; }", "logo.svg": '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" rx="12" fill="#7c3aed"/></svg>' } });
  await social.link();
  const admin = await social.open();
  const route = (name) => `/api/plugins/social-copy/routes/${name}`;
  await social.noyau.api(admin, "PUT", route("trends"), { project: social.project.id, topics: ["piano", "sheet music"], language: "en" });
  const orbit = path.join(social.noyau.directory, "orbit");
  await fs.mkdir(orbit, { recursive: true });
  const { project } = await social.noyau.api(admin, "POST", "/api/projects", { name: "Orbit", rootPath: orbit });
  await social.noyau.api(admin, "POST", route("accounts"), { project: project.id, items: [{ network: "x", handle: "orbit_hq", links: {} }] });
  await admin.close();
});
test.afterAll(async () => { await social?.stop(); });

// The server answers normally, only when told to, or with an error.
async function control(page) {
  const state = { mode: "open", waiting: [], asked: 0 };
  await page.route(ROUTES, async (route) => {
    state.asked += 1;
    if (state.mode === "held") await new Promise((resolve) => { state.waiting.push(resolve); });
    if (state.mode === "down") return route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "The server is away." }) });
    return route.continue().catch(() => {});
  });
  // Resolves once no request has come for half a second: what the page was already asking is counted before.
  state.settled = async () => { for (let last = -1; last !== state.asked;) { last = state.asked; await new Promise((resolve) => { setTimeout(resolve, 500); }); } };
  state.set = (mode) => { state.mode = mode; if (mode !== "held") for (const go of state.waiting.splice(0)) go(); };
  return state;
}
// Counts every placeholder drawn from now on, even for one frame.
const watch = (document) => document.evaluate(() => {
  window.placeholders = [];
  const look = () => { for (const node of document.querySelectorAll(".skeleton")) window.placeholders.push(node.closest("[aria-label]")?.ariaLabel || node.className); };
  window.watcher?.disconnect();
  window.watcher = new MutationObserver(look);
  window.watcher.observe(document.body, { subtree: true, childList: true });
});
const placeholders = (document) => document.evaluate(() => window.placeholders);
const region = (frame, name) => frame.getByRole("region", { name, exact: true });
const goTo = (frame, tab) => frame.getByRole("tab", { name: tab }).click();
async function visitAll({ frame, errors }) {
  for (const [tab, name] of PAGES) {
    expect(errors).toEqual([]);
    await goTo(frame, tab);
    await expect.poll(async () => errors.length || await region(frame, name).isVisible(), { message: tab, timeout: 40_000 }).not.toBe(false);
    expect(errors, tab).toEqual([]);
    await expect(frame.locator(".skeleton"), tab).toHaveCount(0, { timeout: 20_000 });
  }
}

for (const width of [1280, 390]) {
  test(`a second round of the tabs shows every page at once, ${width}`, async () => {
    const context = await social.open({ width });
    const view = await social.openTab(context, "Overview");
    const { page, frame, document, errors } = view;
    const server = await control(page);
    await visitAll(view);
    await goTo(frame, "Overview");
    await frame.getByRole("radio", { name: "90 days" }).click();
    await expect(frame.getByText("Followers, last 90 days")).toBeVisible();
    await frame.getByRole("radio", { name: "30 days", exact: true }).click();
    await expect(frame.getByText("Followers, last 30 days")).toBeVisible();
    await goTo(frame, "Calendar");
    const title = region(frame, "Calendar").getByRole("heading", { level: 2 });
    const month = await title.innerText();
    await frame.getByRole("button", { name: "Next month" }).click();
    await expect(region(frame, "Calendar")).toContainText("Up to date", { timeout: 20_000 });
    const next = await title.innerText();

    await watch(document);
    server.set("held");
    for (const [tab, name] of PAGES) {
      await goTo(frame, tab);
      await expect.soft(region(frame, name), tab).toBeVisible({ timeout: AT_ONCE });
    }
    expect.soft(await placeholders(document)).toEqual([]);
    await goTo(frame, "Overview");
    await frame.getByRole("radio", { name: "90 days" }).click();
    await expect(frame.getByText("Followers, last 90 days")).toBeVisible({ timeout: AT_ONCE });
    await goTo(frame, "Calendar");
    await expect(title).toHaveText(next, { timeout: AT_ONCE });
    await frame.getByRole("button", { name: "Today" }).click();
    await expect(title).toHaveText(month, { timeout: AT_ONCE });

    // Another project, opened once, then back and forth.
    server.set("open");
    await pickProject(frame, "Orbit");
    await goTo(frame, "Accounts");
    await expect(region(frame, "Followed accounts")).toContainText("orbit_hq");
    await expect(region(frame, "Followed accounts")).not.toContainText("atlas_hq");
    await watch(document);
    server.set("held");
    await pickProject(frame, "Atlas");
    await expect(region(frame, "Followed accounts")).toContainText("atlas_hq", { timeout: AT_ONCE });
    await pickProject(frame, "Orbit");
    await expect(region(frame, "Followed accounts")).toContainText("orbit_hq", { timeout: AT_ONCE });
    await pickProject(frame, "Atlas");
    await goTo(frame, "Overview");
    await expect(region(frame, "All networks, totals")).toBeVisible({ timeout: AT_ONCE });
    expect(await placeholders(document)).toEqual([]);

    // Refresh keeps the page and shows that it works.
    server.set("open");
    const refresh = frame.getByRole("button", { name: "Refresh" });
    await expect(refresh).toBeEnabled({ timeout: 20_000 });
    server.set("held");
    await refresh.click();
    await expect(refresh).toHaveAttribute("aria-busy", "true", { timeout: AT_ONCE });
    await expect(region(frame, "All networks, totals")).toBeVisible();
    server.set("open");
    await expect(refresh).toBeEnabled({ timeout: 30_000 });
    expect(await placeholders(document)).toEqual([]);

    // A reading that fails leaves the page, with the reason.
    server.set("down");
    for (const [tab, name] of PAGES) {
      await goTo(frame, tab);
      await expect(region(frame, name), tab).toBeVisible({ timeout: AT_ONCE });
      await expect(frame.getByRole("alert"), tab).toContainText("The server is away.");
    }
    await refresh.click();
    await expect(frame.locator(".page > .banner")).toContainText("The server is away.");
    await expect(frame.getByRole("alert")).toHaveCount(1);
    server.set("open");
    await frame.getByRole("button", { name: "Try again" }).click();
    await expect(frame.getByRole("alert")).toHaveCount(0, { timeout: 20_000 });
    expect(await placeholders(document)).toEqual([]);
    expect(errors).toEqual([]);
    await context.close();
  });
}

test("Trends unread: one alert for the page, and Try again only reads", async () => {
  const context = await social.open();
  const { page, frame } = await social.openTab(context, "Overview");
  const server = await control(page);
  const sent = [];
  page.on("request", (request) => { if (request.url().includes("/routes/scout") || request.url().includes("/routes/trends")) sent.push(`${request.method()} ${new URL(request.url()).pathname.split("/routes")[1]}`); });
  server.set("down");
  await goTo(frame, "Trends");
  await expect(frame.getByRole("alert")).toContainText("The server is away.");
  await server.settled();
  await expect(frame.getByRole("alert")).toHaveCount(1);
  server.set("open");
  sent.length = 0;
  await frame.getByRole("button", { name: "Try again" }).click();
  await expect(frame.getByRole("alert")).toHaveCount(0, { timeout: 20_000 });
  await expect(region(frame, "Channel trends")).toBeVisible();
  await expect(region(frame, "Topics to follow")).toBeVisible();
  expect(sent).toEqual(expect.arrayContaining(["GET /scout", "GET /trends"]));
  expect(sent).not.toContain("POST /scout/run");
  await context.close();
});

test("leaving Social for another page of Noyau and coming back keeps it open", async () => {
  const context = await social.open();
  const { page, frame, document } = await social.openTab(context, "Overview");
  const server = await control(page);
  await expect(region(frame, "All networks, totals")).toBeVisible();
  // An update still in progress asks for the figures until it ends.
  await expect(frame.getByRole("button", { name: "Refresh" })).toBeEnabled({ timeout: 20_000 });
  await document.evaluate(() => { window.same = true; window.scrollTo(0, 240); });
  await watch(document);
  await server.settled();
  const asked = server.asked;
  const menu = page.locator("aside, nav").filter({ has: page.getByRole("button", { name: "Social", exact: true }) }).first();
  await menu.getByRole("button", { name: "Tasks", exact: true }).click();
  await expect(page.locator("iframe.nyplug-frame")).toBeHidden();
  server.set("held");
  await menu.getByRole("button", { name: "Social", exact: true }).click();
  await expect(region(frame, "All networks, totals")).toBeVisible({ timeout: AT_ONCE });
  expect(await document.evaluate(() => [window.same, window.scrollY, window.placeholders.length])).toEqual([true, 240, 0]);
  expect(server.asked - asked).toBe(0);
  await context.close();
});

for (const look of LOOKS) {
  test(`pages kept after a failed reading: nothing clipped or misaligned, ${look.name}`, async () => {
    const context = await social.open(look);
    for (const [tab, name] of [["Calendar", "Calendar"], ["Accounts", "Followed accounts"], ["Connections", "Zernio"]]) {
      const view = await social.openTab(context, tab);
      const server = await control(view.page);
      await expect(region(view.frame, name)).toBeVisible({ timeout: 20_000 });
      server.set("down");
      await goTo(view.frame, "Overview");
      await goTo(view.frame, tab);
      await expect(view.frame.getByRole("alert")).toBeVisible();
      if (tab === "Accounts") { await view.frame.getByRole("button", { name: "Refresh" }).click(); await expect(view.frame.locator(".page > .banner")).toBeVisible(); await expect(view.frame.getByRole("alert")).toHaveCount(1); }
      expect(await auditUi(view.document, {}), tab).toEqual([]);
      await wholeShot(view, `kept-${tab.toLowerCase()}-${look.name}`);
      await view.page.close();
    }
    await context.close();
  });
}

for (const look of LOOKS) {
  test(`project picker: each project with its mark, by mouse and keyboard, ${look.name}`, async () => {
    const context = await social.open(look);
    const view = await social.openTab(context, "Overview");
    const { frame, errors } = view;
    const picker = frame.getByRole("combobox", { name: "Project" });
    await expect(picker).toHaveText("Atlas");
    const sizes = await view.document.evaluate(() => [".top", ".project", ".project-picker", ".project-picker-button"].map((name) => Math.round(document.querySelector(name).getBoundingClientRect().width)));
    if (look.width === 1280) expect(sizes.slice(2)).toEqual([240, 240]);
    else expect(sizes[3]).toBeGreaterThan(sizes[0] / 2);
    await picker.click();
    const options = frame.getByRole("listbox", { name: "Projects" }).getByRole("option");
    await expect(options).toHaveText(["Atlas", "Orbit"]);
    await expect(options.first()).toHaveAttribute("aria-selected", "true");
    // Atlas has a logo in its folder, Orbit has none: its initial stands in.
    await expect(options.first().locator(".project-mark img")).toHaveAttribute("src", /^data:image\//);
    await expect(options.nth(1).locator(".project-mark--initial")).toHaveAttribute("data-initial", "O");
    await expect(picker.locator(".project-mark img")).toBeVisible();
    expect(await auditUi(view.document, {})).toEqual([]);
    await view.page.screenshot({ path: process.env.SOCIAL_SHOTS ? path.join(process.env.SOCIAL_SHOTS, `picker-open-${look.name}.png`) : undefined });
    await picker.press("Escape");
    await expect(frame.getByRole("listbox")).toHaveCount(0);
    await picker.press("ArrowDown");
    await picker.press("ArrowDown");
    await picker.press("Enter");
    await expect(picker).toHaveText("Orbit");
    await expect(picker).toBeFocused();
    await picker.click();
    await frame.getByRole("option", { name: "Atlas", exact: true }).click();
    await expect(picker).toHaveText("Atlas");
    await expect(frame.getByRole("listbox")).toHaveCount(0);
    expect(errors).toEqual([]);
    await context.close();
  });
}

test("a first request that never answers ends in Try again, which brings the page", async () => {
  test.setTimeout(90_000);
  const context = await social.open();
  const page = await context.newPage();
  let stalled = true;
  await page.route("**/routes/prefs", (route) => (stalled ? undefined : route.continue()));
  await page.goto(`${social.noyau.url}/?view=${encodeURIComponent("plugin:social-copy/social")}`);
  const frame = page.frameLocator("iframe.nyplug-frame");
  await expect(frame.getByRole("alert")).toContainText("Noyau did not answer.", { timeout: 45_000 });
  stalled = false;
  await frame.getByRole("button", { name: "Try again" }).click();
  // The project shown is the last one chosen, by an earlier test or not: the page is back, without its error.
  await expect(frame.getByRole("tablist", { name: "Social" })).toBeVisible({ timeout: 20_000 });
  await expect(frame.getByRole("alert")).toHaveCount(0);
  await context.close();
});
