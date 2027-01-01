// Buffer connected next to Zernio: each service keeps its accounts, and one post goes out through the one that serves all of them.
import { expect, test } from "@playwright/test";
import { BUFFER_KEY, CHANNELS, sentPosts } from "../test/fake-buffer.js";
import { png } from "../test/png.js";
import { auditUi, LOOKS, startSocial, wholeShot } from "./harness.mjs";

test.describe.configure({ mode: "serial" });
let social;
let buffer;
const route = (name) => `/api/plugins/social-copy/routes/${name}`;
test.beforeAll(async ({ browser }) => {
  test.setTimeout(120_000);
  social = await startSocial(browser, { files: { "README.md": "# Atlas" } });
  buffer = social.zernio.state.buffer;
  buffer.posts = sentPosts(Date.now(), CHANNELS[2].id);
  await social.link();
});
test.afterAll(async () => { await social?.stop(); });

const part = (frame, name) => frame.getByRole("region", { name, exact: true });
const longDay = (date) => new Intl.DateTimeFormat("en", { weekday: "long", day: "numeric", month: "long" }).format(date);
async function clean(view) {
  expect(await auditUi(view.document, {})).toEqual([]);
  expect(await view.document.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
}

test("a refused key is said, then Buffer connects and lists its channels", async () => {
  const context = await social.open();
  const { frame, document, errors } = await social.openTab(context, "Connections");
  const service = part(frame, "Buffer");
  await service.getByRole("button", { name: "Connect", exact: true }).click();
  await service.getByLabel("API key").fill("wrong-key-value");
  await service.getByRole("button", { name: "Connect Buffer" }).click();
  await expect(service.getByText("Buffer refused the API key")).toBeVisible();
  await service.getByLabel("API key").fill(BUFFER_KEY);
  await service.getByRole("button", { name: "Connect Buffer" }).click();
  await expect(frame.getByRole("list", { name: "Accounts in Buffer" }).getByRole("listitem")).toHaveCount(3);
  expect(await document.evaluate(() => document.documentElement.outerHTML)).not.toContain(BUFFER_KEY);
  await social.noyau.api(context, "POST", route("accounts"), { project: social.project.id, items: [{ network: "linkedin", handle: "company/atlas", links: { buffer: CHANNELS[2].id } }] });
  expect(errors).toEqual([]);
  await context.close();
});

for (const look of LOOKS) {
  test(`Zernio and Buffer together, ${look.name}`, async () => {
    const context = await social.open(look);
    const connections = await social.openTab(context, "Connections");
    await expect(connections.frame.getByText("Connected", { exact: true })).toHaveCount(2);
    await expect(part(connections.frame, "Buffer")).toContainText("does not give the number of followers");
    await clean(connections);
    await wholeShot(connections, `buffer-connections-${look.name}`);

    const accounts = await social.openTab(context, "Accounts");
    const row = (text) => part(accounts.frame, "Followed accounts").getByRole("listitem").filter({ hasText: text });
    await expect(row("LinkedIn · Buffer, no follower count")).toHaveCount(1, { timeout: 20_000 });
    await expect(row("X · Zernio and Buffer")).toHaveCount(1);
    await expect(accounts.frame.getByText("Buffer does not give the number of followers. Connect another service for it")).toBeVisible();
    await clean(accounts);
    await wholeShot(accounts, `buffer-accounts-${look.name}`);

    const overview = await social.openTab(context, "Overview");
    await expect(part(overview.frame, "All networks, totals")).toContainText("1,800", { timeout: 20_000 });
    const card = overview.frame.locator('article[data-network="linkedin"]');
    await expect(card).toBeVisible();
    await expect(card).not.toContainText(/\b0 followers|Followers\s*0\b/);
    await clean(overview);
    await wholeShot(overview, `buffer-overview-${look.name}`);

    // A post for LinkedIn and X: only Buffer serves both.
    buffer.posts = buffer.posts.filter(({ status }) => status === "sent");
    buffer.queue = 0;
    const calendar = await social.openTab(context, "Calendar");
    const { frame, page } = calendar;
    await frame.getByRole("button", { name: "New post", exact: true }).click();
    const editor = frame.getByRole("dialog");
    await editor.getByRole("button", { name: "company/atlas on LinkedIn", exact: true }).click();
    await editor.getByRole("button", { name: "@atlas_hq on X" }).click();
    await editor.getByLabel("Text").fill(`Buffer ${look.name}`);
    await editor.locator('input[type="file"]').setInputFiles({ name: "beach.png", mimeType: "image/png", buffer: png(7, 900, 1200) });
    await expect(editor.getByRole("group", { name: "File 1" }).locator("img")).toBeVisible();
    await editor.getByRole("button", { name: /^Date/ }).click();
    const picker = editor.getByRole("group", { name: "Choose a date" });
    const day = new Date(Date.now() + 86_400_000);
    if (!(await picker.getByRole("button", { name: longDay(day), exact: true }).count())) await picker.getByRole("button", { name: "Next month" }).click();
    await picker.getByRole("button", { name: longDay(day), exact: true }).click();
    await editor.getByRole("button", { name: "Schedule", exact: true }).click();
    await expect(editor.getByRole("alert")).toContainText("The queue of this account is full in Buffer");
    await clean(calendar);
    await editor.getByRole("alert").scrollIntoViewIfNeeded();
    if (process.env.SOCIAL_SHOTS) await page.screenshot({ path: `${process.env.SOCIAL_SHOTS}/buffer-queue-${look.name}.png` });
    buffer.queue = 10;
    await editor.getByRole("button", { name: "Schedule", exact: true }).click();
    await expect(editor).toBeHidden();
    const planned = buffer.posts.filter(({ status }) => status === "scheduled");
    expect(planned.map(({ channelId }) => channelId).sort()).toEqual([CHANNELS[1].id, CHANNELS[2].id]);
    expect(planned.every(({ assets }) => assets.length === 1)).toBe(true);
    const mine = frame.getByRole("button", { name: new RegExp(`Buffer ${look.name}.*Scheduled`) });
    await expect(mine).toHaveCount(1);
    await frame.getByRole("button", { name: "Refresh" }).click();
    await expect(part(frame, "Calendar").getByText("Up to date")).toBeVisible();
    await expect(mine).toHaveCount(1);
    await clean(calendar);
    await wholeShot(calendar, `buffer-calendar-${look.name}`);
    expect([...connections.errors, ...accounts.errors, ...overview.errors, ...calendar.errors]).toEqual([]);
    await context.close();
  });
}

test("a channel Buffer gives without its address: named, never taken for the account of the same name, chosen by the person", async () => {
  test.setTimeout(120_000);
  const nameless = { id: "65b000000000000000000009", service: "tiktok", type: "business", name: "atlas.app", displayName: "Atlas, les nouveautés de la saison et les coulisses", externalLink: null };
  buffer.channels = [...CHANNELS, nameless];
  const admin = await social.open();
  await social.noyau.api(admin, "PUT", route("connections/buffer"), { key: BUFFER_KEY });
  await admin.close();
  for (const look of LOOKS) {
    const context = await social.open(look);
    const connections = await social.openTab(context, "Connections");
    const line = connections.frame.getByRole("list", { name: "Accounts in Buffer" }).getByRole("listitem").filter({ hasText: nameless.displayName });
    await expect(line).toHaveCount(1);
    await expect(line).not.toContainText(nameless.id);
    const view = await social.openTab(context, "Accounts");
    await view.frame.getByRole("button", { name: "Find accounts" }).click();
    const found = part(view.frame, "Accounts found");
    await expect(found).toContainText(`Buffer does not give the handle of “${nameless.displayName}” (TikTok).`, { timeout: 20_000 });
    await expect(found).not.toContainText(nameless.id);
    await expect(found.getByRole("checkbox")).toHaveCount(0);
    await expect(found.getByText("No new account found")).toHaveCount(0);
    await clean(view);
    await wholeShot(view, `buffer-no-handle-found-${look.name}`);
    await found.getByRole("button", { name: "Close" }).click();
    await view.frame.getByRole("button", { name: "Add account", exact: true }).click();
    const form = view.frame.getByRole("form", { name: "Add account" });
    await form.getByLabel("Network").selectOption("tiktok");
    await form.getByLabel("Buffer account").selectOption({ label: `${nameless.displayName} (no handle given)` });
    await expect(form.getByLabel("Handle or profile link")).toHaveValue("");
    await clean(view);
    await wholeShot(view, `buffer-no-handle-form-${look.name}`);
    expect([...connections.errors, ...view.errors]).toEqual([]);
    await context.close();
  }
});

test("an old link the address does not confirm: asked on the Accounts page, kept, and the answer is remembered", async () => {
  test.setTimeout(150_000);
  const long = "Atlas, les nouveautés de la saison et les coulisses de l'atelier";
  const tiktok = { id: "65b00000000000000000000a", service: "tiktok", type: "business", name: "atlas.shop", externalLink: "https://www.tiktok.com/@atlas.shop" };
  const threads = { id: "65b00000000000000000000b", service: "threads", type: "business", name: "atlas.shop", externalLink: "https://www.threads.com/@atlas.shop" };
  const admin = await social.open();
  const post = (name, body) => social.noyau.api(admin, "POST", route(name), body);
  const enter = () => social.noyau.api(admin, "PUT", route("connections/buffer"), { key: BUFFER_KEY });
  // Linked by themselves while the address is right, then Buffer says something else: what a link made by its name looks like.
  await post("accounts", { project: social.project.id, items: [{ network: "tiktok", handle: "atlas.shop" }, { network: "threads", handle: "atlas.shop" }] });
  buffer.channels = [...CHANNELS, tiktok, threads];
  await enter();
  buffer.channels = [...CHANNELS, { ...tiktok, displayName: long, externalLink: null }, { ...threads, externalLink: "https://www.threads.com/@someone.else" }];
  await enter();
  for (const look of LOOKS) {
    const context = await social.open(look);
    const view = await social.openTab(context, "Accounts");
    const panel = part(view.frame, "Links to check");
    await expect(panel.getByRole("listitem")).toHaveCount(2, { timeout: 20_000 });
    await expect(panel).toContainText(`Buffer gives this channel without its handle, only under the name “${long}”.`);
    await expect(panel).toContainText("In Buffer, this channel is @someone.else.");
    await clean(view);
    await wholeShot(view, `buffer-check-link-${look.name}`);
    expect(view.errors).toEqual([]);
    await context.close();
  }
  const context = await social.open();
  const view = await social.openTab(context, "Accounts");
  const panel = part(view.frame, "Links to check");
  const row = (name) => panel.getByRole("listitem").filter({ hasText: name });
  await row("on TikTok").getByRole("button", { name: /^Yes/ }).click();
  await expect(panel.getByRole("listitem")).toHaveCount(1);
  await row("on Threads").getByRole("button", { name: /^Change/ }).click();
  const form = view.frame.getByRole("form", { name: "Edit account" });
  await expect(form.getByLabel("Buffer account")).toHaveValue(threads.id);
  await form.getByRole("button", { name: "Cancel" }).click();
  await expect(panel.getByRole("listitem")).toHaveCount(1);
  await row("on Threads").getByRole("button", { name: /^Change/ }).click();
  await form.getByLabel("Buffer account").selectOption("");
  await form.getByRole("button", { name: "Save changes" }).click();
  await expect(panel).toHaveCount(0);
  // Read again from the start: the confirmed link is still there, and nothing is asked.
  const again = await social.openTab(context, "Accounts");
  await expect(part(again.frame, "Followed accounts").getByRole("listitem").filter({ hasText: "TikTok · Buffer" })).toHaveCount(1, { timeout: 20_000 });
  await expect(part(again.frame, "Links to check")).toHaveCount(0);
  expect([...view.errors, ...again.errors]).toEqual([]);
  await context.close();
  await admin.close();
});
