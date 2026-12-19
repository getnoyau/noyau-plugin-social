// The plugin in a real isolated Noyau, with a fake Zernio. Run from a built Noyau checkout (see README, Tests).
import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { expect, test } from "@playwright/test";
import { KEY } from "../test/fake-zernio.js";
import { startFakeZernio } from "./zernio-server.mjs";

const noyauDir = process.env.NOYAU_DIR || process.cwd();
const load = (file) => import(pathToFileURL(path.join(noyauDir, "e2e", file)).href);
const { startIsolatedNoyau } = await load("isolated-noyau.mjs");
const { auditUi } = await load("ui-audit.mjs");
const SHOTS = process.env.SOCIAL_SHOTS;
// The local copy under test cannot use the reserved noyau- prefix; the Git test installs the real id.
const viewOf = (id) => `/?view=${encodeURIComponent(`plugin:${id}/social`)}`;
const LOOKS = [1280, 390].flatMap((width) => ["noyau", "light"].map((theme) => ({ width, theme })));
const { permissions: PERMISSIONS } = JSON.parse(await fs.readFile(new URL("../noyau-plugin.json", import.meta.url)));

test.describe.configure({ mode: "serial" });
let noyau;
let zernio;
let atlas;

async function openContext(browser, { width = 1280, theme = "noyau", ...options } = {}) {
  const context = await browser.newContext({ viewport: { width, height: width < 600 ? 844 : 900 }, hasTouch: width < 600, ...options });
  await noyau.login(context);
  await context.addInitScript((value) => { localStorage.setItem("noyau:lang", "en"); localStorage.setItem("noyau:theme", value); }, theme);
  // The account's own theme wins over the one of the browser.
  const { activeProfileId } = await noyau.api(context, "GET", "/api/profiles");
  await noyau.api(context, "PATCH", `/api/profiles/${activeProfileId}`, { theme });
  return context;
}

async function openPlugin(context, id = "social-copy") {
  const page = await context.newPage();
  await page.goto(`${noyau.url}${viewOf(id)}`);
  await expect(page.locator("iframe.nyplug-frame")).toBeVisible();
  const frame = page.frameLocator("iframe.nyplug-frame");
  await expect(frame.getByRole("tab", { name: "Overview" })).toBeVisible();
  // The document of the frame itself: the audit runs inside it.
  const document = await (await page.locator("iframe.nyplug-frame").elementHandle()).contentFrame();
  return { page, frame, document };
}

const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}.png`) }); };
// The whole page of the plugin, beyond the visible part of its frame.
async function wholeShot(page, document, name) {
  if (!SHOTS) return;
  const height = await document.evaluate(() => document.documentElement.scrollHeight);
  const size = page.viewportSize();
  const element = page.locator("iframe.nyplug-frame");
  await page.setViewportSize({ width: size.width, height: height + 2 });
  await element.evaluate((node) => { node.style.cssText = `position: fixed; inset: 0; z-index: 99999; width: 100vw; height: 100vh; min-height: 100vh; max-height: none;`; });
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
}

test.beforeAll(async ({ browser }) => {
  test.setTimeout(120_000);
  zernio = await startFakeZernio();
  noyau = await startIsolatedNoyau({ claudeScript: "#!/bin/sh\nexit 0\n", env: { NODE_EXTRA_CA_CERTS: zernio.cert } });
  const folder = path.join(noyau.directory, "atlas");
  const files = {
    "README.md": "# Atlas\nFollow us on [Instagram](https://www.instagram.com/atlas.app/) and https://x.com/atlas_hq. Seen in https://x.com/someone/status/12.",
    "src/footer.jsx": `<a href="https://x.com/atlas_hq">X</a>`,
    "node_modules/kit/README.md": "https://x.com/kit_author https://t.me/kit_channel",
    "vendor/lib/README.md": "https://www.youtube.com/@vendor-lib",
  };
  for (const [name, text] of Object.entries(files)) { await fs.mkdir(path.dirname(path.join(folder, name)), { recursive: true }); await fs.writeFile(path.join(folder, name), text); }
  const context = await openContext(browser);
  atlas = (await noyau.api(context, "POST", "/api/projects", { name: "Atlas", rootPath: folder })).project;
  await noyau.api(context, "POST", "/api/projects", { name: "Orbit" });
  const { preview } = await noyau.api(context, "POST", "/api/plugins/install/preview", { kind: "folder", path: zernio.plugin });
  const accepted = PERMISSIONS.map((permission) => (permission.startsWith("network:") ? "network:127.0.0.1" : permission));
  await noyau.api(context, "POST", "/api/plugins/install/confirm", { token: preview.token, acceptedPermissions: accepted });
  await noyau.api(context, "PATCH", "/api/plugins/social-copy", { enabled: true, availability: "members" });
  await context.close();
});
test.afterAll(async () => { await noyau?.stop(); await zernio?.stop(); });

test("from nothing to figures: sidebar, projects, accounts found in the folder, Zernio key", async ({ browser }) => {
  const context = await openContext(browser, SHOTS ? { recordVideo: { dir: path.join(SHOTS, "video"), size: { width: 1280, height: 900 } } } : {});
  const { page, frame, document } = await openPlugin(context);
  await expect(page.getByRole("navigation", { name: "Views" }).getByRole("button", { name: "Social" })).toBeVisible();
  const select = frame.getByRole("combobox", { name: "Project" });
  await expect(select.locator("option")).toHaveText(["Atlas", "Orbit"]);
  await select.selectOption({ label: "Atlas" });
  await expect(frame.getByRole("heading", { name: "No data yet" })).toBeVisible();
  expect(await auditUi(document, {})).toEqual([]);
  await shot(page, "empty-1280-dark");

  await frame.getByRole("button", { name: "Add accounts" }).click();
  const found = frame.getByRole("region", { name: "Accounts found" });
  await expect(found.getByRole("checkbox")).toHaveCount(2);
  await expect(found).toContainText("@atlas.app");
  await expect(found).toContainText("@atlas_hq");
  await expect(found).not.toContainText(/kit_author|kit_channel|vendor-lib|someone/);
  expect(await auditUi(document, {})).toEqual([]);
  await shot(page, "found-1280-dark");

  await frame.getByRole("tab", { name: "Zernio" }).click();
  await frame.getByLabel("API key").fill("wrong-key-value");
  await frame.getByRole("button", { name: "Connect Zernio" }).click();
  await expect(frame.getByText("Zernio refused the API key.")).toBeVisible();
  expect(await auditUi(document, {})).toEqual([]);
  await frame.getByLabel("API key").fill(KEY);
  await frame.getByRole("button", { name: "Connect Zernio" }).click();
  await expect(frame.getByText("2 accounts found in Zernio")).toBeVisible();
  expect(await document.evaluate(() => document.documentElement.outerHTML)).not.toContain(KEY);
  expect(await auditUi(document, {})).toEqual([]);
  await shot(page, "zernio-1280-dark");

  await frame.getByRole("tab", { name: "Accounts" }).click();
  await frame.getByRole("button", { name: "Add 2 accounts" }).click();
  await expect(frame.getByRole("region", { name: "Followed accounts" }).getByRole("listitem")).toHaveCount(2);
  await frame.getByRole("tab", { name: "Overview" }).click();
  await expect(frame.getByRole("region", { name: "All networks, totals" })).toContainText("1,800", { timeout: 20_000 });
  await expect(frame.locator("article.card")).toHaveCount(2);
  await frame.getByRole("button", { name: "X", exact: true }).click();
  await expect(frame.locator("article.card")).toHaveCount(1);
  await frame.getByRole("button", { name: "All", exact: true }).click();
  await frame.getByRole("radio", { name: "vs 30 days" }).click();
  await expect(frame.getByText("+150 (+9.1%)")).toBeVisible();
  await page.waitForTimeout(SHOTS ? 1200 : 0);
  expect(zernio.state.requests.every((line) => line.startsWith("GET "))).toBe(true);
  await context.close();
});

for (const { width, theme } of LOOKS) {
  test(`dashboard at ${width} px, ${theme}: totals, deltas, filter, chart, history, audit`, async ({ browser }) => {
    const context = await openContext(browser, { width, theme });
    const { page, frame, document } = await openPlugin(context);
    const name = `${width}-${theme === "light" ? "light" : "dark"}`;
    const totals = frame.getByRole("region", { name: "All networks, totals" });
    await expect(totals).toContainText("1,800");
    await expect(totals).toContainText("+35 (+2.0%)");
    await expect(totals).toContainText("6.3%");
    expect(await document.evaluate(() => document.documentElement.dataset.theme)).toBe(theme === "light" ? "light" : "dark");
    const instagram = frame.locator('article[data-network="instagram"]');
    await expect(instagram).toContainText("1,300");
    await expect(instagram.locator(".delta--up").first()).toContainText("+70 (+5.7%)");
    await expect(frame.locator('article[data-network="x"] .delta--down').first()).toContainText("−35 (−6.5%)");
    // Names what sticks out of the page, apart from what scrolls inside its own box.
    expect(await document.evaluate(() => (document.documentElement.scrollWidth <= window.innerWidth ? [] : [...document.querySelectorAll("body *")]
      .filter((node) => node.getBoundingClientRect().right > window.innerWidth + 1)
      .map((node) => `${node.tagName}.${node.getAttribute("class")} ${Math.round(node.getBoundingClientRect().right)}`)))).toEqual([]);
    expect(await auditUi(document, {})).toEqual([]);
    await shot(page, `overview-${name}`);

    const chart = frame.getByRole("img", { name: /^Followers: from/ });
    await chart.focus();
    await page.keyboard.press("ArrowRight");
    await expect(frame.locator(".chart-tip")).toContainText("1,800 followers");
    await page.keyboard.press("ArrowLeft");
    await expect(frame.locator(".chart-tip")).toContainText("1,795 followers");
    expect(await auditUi(document, {})).toEqual([]);
    await page.keyboard.press("Escape");

    await expect(frame.getByRole("heading", { name: "Engagement rate, last 30 days" })).toBeVisible();
    await frame.getByRole("radio", { name: "90 days", exact: true }).click();
    await expect(frame.getByRole("heading", { name: "Engagement rate, last 90 days" })).toBeVisible();
    await frame.getByRole("button", { name: "Show all 31 days" }).click();
    await expect(frame.locator("tbody tr")).toHaveCount(31);
    await frame.getByRole("button", { name: "Show less" }).click();
    await frame.getByRole("radio", { name: "30 days", exact: true }).click();
    await frame.getByRole("radio", { name: "vs 30 days" }).click();
    await expect(totals).toContainText("+150 (+9.1%)");
    await frame.getByRole("button", { name: "Instagram", exact: true }).click();
    await expect(frame.locator("article.card")).toHaveCount(1);
    await expect(frame.locator("article.card")).toContainText("+300 (+30.0%)");
    expect(await auditUi(document, {})).toEqual([]);
    await frame.getByRole("button", { name: "All", exact: true }).click();
    await expect(frame.locator("article.card")).toHaveCount(2);
    await frame.getByRole("radio", { name: "vs 7 days" }).click();
    await expect(totals).toContainText("+35 (+2.0%)");
    await wholeShot(page, document, `whole-${name}`);
    await context.close();
  });

  test(`accounts and Zernio at ${width} px, ${theme}: add, edit, remove, audit`, async ({ browser }) => {
    const context = await openContext(browser, { width, theme });
    const { page, frame, document } = await openPlugin(context);
    const name = `${width}-${theme === "light" ? "light" : "dark"}`;
    await frame.getByRole("tab", { name: "Accounts" }).click();
    const list = frame.getByRole("region", { name: "Followed accounts" });
    await expect(list.getByRole("listitem")).toHaveCount(2);
    expect(await auditUi(document, {})).toEqual([]);
    await frame.getByRole("button", { name: "Edit @atlas_hq on X" }).click();
    await expect(frame.getByLabel("Zernio account")).toHaveValue("acc-x");
    expect(await auditUi(document, {})).toEqual([]);
    await frame.getByLabel("Handle or profile link").fill("not a handle");
    await frame.getByRole("button", { name: "Save changes" }).click();
    await expect(frame.getByText("Enter a valid X handle or profile link.")).toBeVisible();
    expect(await auditUi(document, {})).toEqual([]);
    await shot(page, `account-edit-${name}`);
    await frame.getByRole("button", { name: "Cancel" }).click();
    await frame.getByRole("button", { name: "Remove @atlas_hq on X" }).click();
    expect(await auditUi(document, {})).toEqual([]);
    await frame.getByRole("button", { name: "Keep" }).click();
    await expect(list.getByRole("listitem")).toHaveCount(2);
    await shot(page, `accounts-${name}`);
    await frame.getByRole("tab", { name: "Zernio" }).click();
    await expect(frame.getByText("2 accounts found in Zernio")).toBeVisible();
    expect(await auditUi(document, {})).toEqual([]);
    await shot(page, `zernio-${name}`);
    await context.close();
  });
}

const inDays = (days) => { const date = new Date(); date.setDate(date.getDate() + days); return date; };
const localDay = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
const overflow = (document) => document.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

for (const { width, theme } of LOOKS) {
  test(`calendar at ${width} px, ${theme}: draft, schedule, filter, move, cancel, audit`, async ({ browser }) => {
    const context = await openContext(browser, { width, theme });
    const { page, frame, document } = await openPlugin(context);
    const name = `${width}-${theme === "light" ? "light" : "dark"}`;
    const audit = async () => { expect(await auditUi(document, {})).toEqual([]); expect(await overflow(document)).toBeLessThanOrEqual(0); };
    const { state } = zernio;
    state.posts = [];
    await frame.getByRole("tab", { name: "Calendar" }).click();
    const board = frame.getByRole("region", { name: "Calendar", exact: true });
    await expect(board.getByText("Up to date with Zernio")).toBeVisible();
    await audit();

    // A draft without Instagram's image: the reason is shown and nothing is planned.
    const day = inDays(1);
    const text = `Launch ${name}`;
    await frame.getByRole("button", { name: "New post", exact: true }).click();
    const editor = frame.getByRole("dialog");
    await editor.getByRole("button", { name: "@atlas_hq on X" }).click();
    await editor.getByRole("button", { name: "@atlas.app on Instagram" }).click();
    await editor.getByLabel("Text").fill(`${text} https://example.com/a/long/address/to/the/announcement`);
    await expect(editor.getByText(/^X \d+ \/ 280$/)).toBeVisible();
    await editor.getByLabel("Date").fill(localDay(day));
    await editor.getByLabel("Time").fill("10:30");
    await audit();
    await editor.getByRole("button", { name: "Schedule", exact: true }).click();
    await expect(editor.getByRole("alert")).toContainText("Instagram posts require media");
    expect(state.posts).toEqual([]);
    await audit();
    await editor.getByRole("button", { name: "Add a file by link" }).click();
    await editor.getByLabel("Link to the file").fill("https://cdn.example.com/launch.jpg");
    await audit();
    await shot(page, `calendar-editor-${name}`);
    await editor.getByRole("button", { name: "Schedule", exact: true }).click();
    await expect(editor).toBeHidden();
    expect(state.posts).toHaveLength(1);
    const planned = new Date(day); planned.setHours(10, 30, 0, 0);
    expect(state.posts[0]).toMatchObject({ status: "scheduled", scheduledFor: planned.toISOString() });
    expect(state.posts[0].platforms.map(({ accountId }) => accountId)).toEqual(["acc-x", "acc-instagram"]);

    // More posts, in every state.
    const item = (id, days, hour, status, platform, content, more = {}) => { const at = inDays(days); at.setHours(hour, 0, 0, 0); return { id, status, content, scheduledFor: at.toISOString(), mediaItems: [], platforms: [{ platform, accountId: platform === "twitter" ? "acc-x" : "acc-instagram", status: status === "scheduled" ? "pending" : status, platformPostUrl: null, error: null, ...more }] }; };
    state.posts.push(
      item("seen-1", -2, 9, "published", "twitter", "What changed this week", { platformPostUrl: "https://x.com/atlas_hq/status/1" }),
      item("seen-2", -1, 14, "failed", "instagram", "Behind the scenes", { error: "The image could not be read" }),
      item("seen-3", 1, 9, "scheduled", "twitter", "A question for our readers"), item("seen-4", 1, 12, "scheduled", "instagram", "New colours"), item("seen-5", 1, 18, "scheduled", "twitter", "Evening recap"),
    );
    await frame.getByRole("button", { name: "Refresh" }).click();
    const mine = frame.getByRole("button", { name: new RegExp(`10:30, ${text} .*X and Instagram, Scheduled`) });
    if (width < 600) await expect(frame.getByRole("region", { name: new Intl.DateTimeFormat("en", { weekday: "long", day: "numeric", month: "long" }).format(day) })).toContainText("New colours");
    else await expect(frame.getByRole("button", { name: "2 more" })).toBeVisible();
    await audit();
    await shot(page, `calendar-month-${name}`);
    await wholeShot(page, document, `calendar-month-whole-${name}`);
    await page.setViewportSize({ width, height: width < 600 ? 844 : 900 });

    await frame.getByRole("radio", { name: "Week" }).click();
    await expect(mine).toBeVisible();
    await audit();
    await shot(page, `calendar-week-${name}`);
    const question = frame.getByRole("button", { name: /A question for our readers/ });
    const colours = frame.getByRole("button", { name: /New colours/ });
    await board.locator("..").getByRole("button", { name: "Instagram", exact: true }).click();
    await expect(question).toBeHidden();
    await expect(colours).toBeVisible();
    await expect(mine).toBeVisible();
    await audit();
    await frame.getByRole("button", { name: "X", exact: true }).click();
    await expect(colours).toBeHidden();
    await expect(question).toBeVisible();
    await frame.getByRole("button", { name: "All", exact: true }).click();

    await shot(page, `calendar-filter-${name}`);

    // A post made in Zernio is read only here.
    await question.click();
    await expect(editor).toContainText("Created in Zernio");
    await expect(editor.getByRole("button", { name: "Cancel post" })).toHaveCount(0);
    await audit();
    await editor.getByRole("button", { name: "Close" }).click();

    // Move it, then cancel it: it leaves Zernio.
    await mine.click();
    await editor.getByLabel("Time").fill("16:45");
    await editor.getByRole("button", { name: "Save changes" }).click();
    await expect(editor).toBeHidden();
    await expect(frame.getByRole("button", { name: new RegExp(`16:45, ${text}`) })).toBeVisible();
    await shot(page, `calendar-moved-${name}`);
    planned.setHours(16, 45);
    expect(state.posts[0].scheduledFor).toBe(planned.toISOString());
    await frame.getByRole("button", { name: new RegExp(`16:45, ${text}`) }).click();
    await editor.getByRole("button", { name: "Cancel post" }).click();
    await expect(editor.getByText("Cancel this post? It will not be published.")).toBeVisible();
    await audit();
    await shot(page, `calendar-cancel-${name}`);
    await editor.getByRole("button", { name: "Cancel the post" }).click();
    await expect(editor).toBeHidden();
    const cancelled = frame.getByRole("button", { name: new RegExp(`${text} .*Cancelled`) });
    await expect(cancelled).toBeVisible();
    expect(state.posts.some(({ content }) => content.startsWith(text))).toBe(false);
    await audit();
    await cancelled.click();
    await audit();
    await editor.getByRole("button", { name: "Delete from the calendar" }).click();
    await editor.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(cancelled).toHaveCount(0);

    // A draft without a date, kept through a reload, then deleted. A changed form is not lost by mistake.
    await frame.getByRole("button", { name: "New post", exact: true }).click();
    await editor.getByLabel("Text").fill("An idea for later");
    await page.keyboard.press("Escape");
    await expect(editor.getByText("Discard your changes?")).toBeVisible();
    await editor.getByRole("button", { name: "Keep editing" }).click();
    await editor.getByLabel("Date").fill("");
    await editor.getByRole("button", { name: "Save draft" }).click();
    const drafts = frame.getByRole("region", { name: "Drafts without a date" });
    await expect(drafts).toContainText("An idea for later");
    await audit();
    await drafts.getByRole("button", { name: /An idea for later/ }).click();
    await editor.getByRole("button", { name: "Delete draft" }).click();
    await editor.getByRole("button", { name: "Delete draft" }).click();
    await expect(drafts).toHaveCount(0);
    expect(state.published).toEqual([]);
    state.posts = [];
    await context.close();
  });
}

test("another project starts empty; a Zernio failure keeps the figures and says so", async ({ browser }) => {
  const context = await openContext(browser, { width: 390 });
  const { page, frame, document } = await openPlugin(context);
  const select = frame.getByRole("combobox", { name: "Project" });
  await select.selectOption({ label: "Orbit" });
  await expect(frame.getByRole("heading", { name: "No data yet" })).toBeVisible();
  expect(await auditUi(document, {})).toEqual([]);
  await select.selectOption({ label: "Atlas" });
  await expect(frame.getByRole("region", { name: "All networks, totals" })).toContainText("1,800");
  zernio.state.status = 500;
  await frame.getByRole("button", { name: "Refresh" }).click();
  await expect(frame.getByRole("alert")).toContainText("Zernio did not answer correctly (500)", { timeout: 20_000 });
  await expect(frame.getByRole("region", { name: "All networks, totals" })).toContainText("1,800");
  expect(await auditUi(document, {})).toEqual([]);
  await shot(page, "error-390-dark");
  zernio.state.status = null;
  await frame.getByRole("button", { name: "Refresh" }).click();
  await expect(frame.getByRole("alert")).toHaveCount(0, { timeout: 20_000 });
  const saved = await noyau.api(context, "GET", `/api/plugins/social-copy/routes/accounts?project=${atlas.id}`);
  expect(saved.accounts).toHaveLength(2);
  await context.close();
});

test("removes an account and the Zernio key for good", async ({ browser }) => {
  const context = await openContext(browser);
  const { frame, page } = await openPlugin(context);
  await frame.getByRole("tab", { name: "Accounts" }).click();
  await frame.getByRole("button", { name: "Remove @atlas_hq on X" }).click();
  await frame.getByRole("button", { name: "Remove and delete history" }).click();
  await expect(frame.getByRole("region", { name: "Followed accounts" }).getByRole("listitem")).toHaveCount(1);
  await frame.getByRole("tab", { name: "Zernio" }).click();
  await frame.getByRole("button", { name: "Disconnect" }).click();
  await frame.getByRole("button", { name: "Delete the key" }).click();
  await expect(frame.getByLabel("API key")).toBeVisible();
  await page.reload();
  await frame.getByRole("tab", { name: "Zernio" }).click();
  await expect(frame.getByLabel("API key")).toBeVisible();
  await context.close();
});

test("a member has their own accounts and key", async ({ browser }) => {
  const admin = await openContext(browser);
  const { profile } = await noyau.api(admin, "POST", "/api/profiles", { name: "Sam", role: "user", password: "orbit-atlas-2026" });
  await admin.close();
  const member = await browser.newContext();
  const page = await member.newPage();
  await page.goto(`${noyau.url}/version.json`);
  expect(await page.evaluate(async (id) => (await fetch("/api/auth", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ identifier: id, password: "orbit-atlas-2026" }) })).ok, profile.id)).toBe(true);
  const [accounts, key] = await page.evaluate(async (id) => Promise.all([`accounts?project=${id}`, "zernio"].map(async (route) => (await fetch(`/api/plugins/social-copy/routes/${route}`)).json())), atlas.id);
  expect(accounts.accounts).toEqual([]);
  expect(key.connected).toBe(false);
  // The folder of a project this member cannot see stays out of reach.
  expect(await page.evaluate(async (id) => (await fetch(`/api/plugins/social-copy/routes/proposals?project=${id}`)).status, atlas.id)).not.toBe(200);
  await member.close();
});

// SOCIAL_GIT_URL: installs the published repository itself.
test("installs from its Git address and appears in the sidebar", async ({ browser }) => {
  test.skip(!process.env.SOCIAL_GIT_URL, "SOCIAL_GIT_URL is not set");
  const context = await openContext(browser);
  await noyau.api(context, "PATCH", "/api/plugins/social-copy", { enabled: false });
  const { preview } = await noyau.api(context, "POST", "/api/plugins/install/preview", { kind: "git", url: process.env.SOCIAL_GIT_URL });
  expect(preview).toMatchObject({ id: "noyau-social" });
  await noyau.api(context, "POST", "/api/plugins/install/confirm", { token: preview.token, acceptedPermissions: PERMISSIONS });
  await noyau.api(context, "PATCH", "/api/plugins/noyau-social", { enabled: true, availability: "members" });
  const { page, frame } = await openPlugin(context, "noyau-social");
  await expect(page.getByRole("navigation", { name: "Views" }).getByRole("button", { name: "Social" })).toBeVisible();
  await expect(frame.getByRole("combobox", { name: "Project" }).locator("option")).toHaveCount(2);
  await context.close();
});
