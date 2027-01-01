// LinkedIn: connected by an agent or with a token, linked to a profile and a Page, and a post kept by Social until its time.
import { expect, test } from "@playwright/test";
import { KEYS, PAGE, PERSON } from "../test/fake-services.js";
import { png } from "../test/png.js";
import { auditUi, LOOKS, startSocial, wholeShot } from "./harness.mjs";

test.describe.configure({ mode: "serial" });
const route = (name) => `/api/plugins/social-copy/routes/${name}`;
let social;
let state;
test.beforeAll(async ({ browser }) => {
  test.setTimeout(120_000);
  social = await startSocial(browser, { files: { "README.md": "# Atlas" } });
  state = social.zernio.state;
  const admin = await social.open();
  await social.noyau.api(admin, "POST", route("accounts"), { project: social.project.id, items: [{ network: "linkedin", handle: "in/zoe-atlas" }, { network: "linkedin", handle: "company/atlas" }] });
  await admin.close();
});
test.afterAll(async () => { await social?.stop(); });

const part = (frame, name) => frame.getByRole("region", { name, exact: true });
const button = (scope, name) => scope.getByRole("button", { name, exact: true });
const longDay = (date) => new Intl.DateTimeFormat("en", { weekday: "long", day: "numeric", month: "long" }).format(date);
async function clean({ document }, what) {
  expect(await auditUi(document, {}), what).toEqual([]);
  expect(await document.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), what).toBeLessThanOrEqual(0);
}
// Noyau's side of "create the key for me", for LinkedIn.
const played = (context) => context.addInitScript(() => {
  if (window.top !== window) return;
  window.setup = null;
  window.addEventListener("message", (event) => {
    if (event.data?.type !== "noyau:connect") return;
    event.stopImmediatePropagation();
    event.source.postMessage({ type: "noyau:result", id: event.data.id, result: event.data.service === "linkedin" ? { available: true, setup: window.setup } : { available: false, setup: null } }, "*");
  });
});

test("from nothing, on a Noyau without agents for keys: a form, a refused token, then the profile alone", async () => {
  const context = await social.open();
  const view = await social.openTab(context, "Connections");
  const linkedin = part(view.frame, "LinkedIn");
  await button(linkedin, "Connect").click();
  await linkedin.getByLabel("Access token").fill("AQwrong-token");
  await button(linkedin, "Connect LinkedIn").click();
  await expect(linkedin.getByText("LinkedIn refused the access token")).toBeVisible();
  await linkedin.getByLabel("Access token").fill(KEYS.linkedin);
  await button(linkedin, "Connect LinkedIn").click();
  const accounts = linkedin.getByRole("list", { name: "Accounts in LinkedIn" }).getByRole("listitem");
  await expect(accounts).toHaveCount(1);
  await expect(accounts).toContainText("Zoé Atlas");
  expect(await view.document.evaluate(() => document.documentElement.outerHTML)).not.toContain(KEYS.linkedin);
  await button(linkedin, "Disconnect").click();
  await button(linkedin, "Delete the key").click();
  await expect(button(linkedin, "Connect")).toBeVisible();
  expect(view.errors).toEqual([]);
  await context.close();
});

for (const look of LOOKS) {
  test(`connect, link, plan and disconnect, ${look.name}`, async () => {
    state.linkedinPages = true;
    const size = { width: look.width, height: look.width < 600 ? 844 : 900 };
    const context = await social.open({ ...look, agentKeys: true });
    await played(context);
    const view = await social.openTab(context, "Connections");
    const { page } = view;
    const linkedin = part(view.frame, "LinkedIn");
    await expect(button(linkedin, "I already have a key")).toBeVisible();
    await page.evaluate(() => { window.setup = { status: "working" }; });
    await button(linkedin, "Connect LinkedIn").click();
    await expect(linkedin.getByRole("status")).toContainText("An agent is creating your LinkedIn key");
    await clean(view, "working");
    await wholeShot(view, `linkedin-working-${look.name}`);
    await page.setViewportSize(size);
    await social.noyau.api(context, "PUT", route("connections/linkedin"), { key: KEYS.linkedin, project: social.project.id });
    await page.evaluate(() => { window.setup = { status: "connected" }; });
    await expect(linkedin.getByText("Connected", { exact: true })).toBeVisible({ timeout: 12_000 });
    await expect(linkedin.getByRole("list", { name: "Accounts in LinkedIn" }).getByRole("listitem")).toHaveText([/Zoé Atlas.*Profile/, /company\/atlas.*Page/]);
    await expect(linkedin).toContainText("no figures without a review");
    await clean(view, "connected");
    await wholeShot(view, `linkedin-connected-${look.name}`);

    // The Page is linked by its address. LinkedIn does not give the one of the profile: the user chooses it once.
    const accounts = await social.openTab(context, "Accounts");
    const row = (text) => part(accounts.frame, "Followed accounts").getByRole("listitem").filter({ hasText: text });
    await expect(row("company/atlas")).toContainText("LinkedIn · Official API, publishes only", { timeout: 20_000 });
    await accounts.frame.getByRole("button", { name: "Edit in/zoe-atlas on LinkedIn" }).click();
    await accounts.frame.getByLabel("LinkedIn account").selectOption({ label: "Zoé Atlas · Profile" });
    await clean(accounts, "account form");
    await wholeShot(accounts, `linkedin-account-${look.name}`);
    await accounts.page.setViewportSize(size);
    await button(accounts.frame, "Save changes").click();
    await expect(row("in/zoe-atlas")).toContainText("publishes only");

    const calendar = await social.openTab(context, "Calendar");
    const { frame } = calendar;
    await button(frame, "New post").click();
    const editor = frame.getByRole("dialog");
    await button(editor, "in/zoe-atlas on LinkedIn").click();
    await editor.getByLabel("Text").fill(`LinkedIn ${look.name}`);
    const files = (state.linkedinFiles || []).length;
    await editor.locator('input[type="file"]').setInputFiles({ name: "beach.png", mimeType: "image/png", buffer: png(7, 900, 1200) });
    await expect(editor.getByRole("group", { name: "File 1" }).locator("img")).toBeVisible();
    await expect.poll(() => (state.linkedinFiles || []).length).toBe(files + 1);
    await editor.getByRole("button", { name: /^Date/ }).click();
    const picker = editor.getByRole("group", { name: "Choose a date" });
    const day = new Date(Date.now() + 86_400_000);
    if (!(await picker.getByRole("button", { name: longDay(day), exact: true }).count())) await picker.getByRole("button", { name: "Next month" }).click();
    await picker.getByRole("button", { name: longDay(day), exact: true }).click();
    const note = editor.getByText("up to 15 minutes after this time");
    await expect(note).toBeVisible();
    await note.scrollIntoViewIfNeeded();
    await clean(calendar, "editor");
    if (process.env.SOCIAL_SHOTS) await calendar.page.screenshot({ path: `${process.env.SOCIAL_SHOTS}/linkedin-editor-${look.name}.png` });
    await button(editor, "Schedule").click();
    await expect(editor).toBeHidden();
    await expect(frame.getByRole("button", { name: new RegExp(`LinkedIn ${look.name}.*Scheduled`) })).toHaveCount(1);
    await button(frame, "Refresh").click();
    await expect(part(frame, "Calendar").getByText("Up to date")).toBeVisible();
    await clean(calendar, "calendar");
    expect(state.linkedinPosts || [], "nothing leaves before its time").toEqual([]);

    // Without the key nobody sends it, and the page says so before and after.
    const again = await social.openTab(context, "Connections");
    const service = part(again.frame, "LinkedIn");
    await button(service, "Disconnect").click();
    await expect(service.getByText("will not be published: Social sends them itself")).toBeVisible();
    await clean(again, "leaving");
    await button(service, "Delete the key").click();
    await expect(service.getByText("of this project will not be published: the key was deleted")).toBeVisible();
    await clean(again, "left");
    await wholeShot(again, `linkedin-left-${look.name}`);
    const { accounts: all } = await social.noyau.api(context, "GET", route(`accounts?project=${social.project.id}`));
    expect(all.map(({ links }) => Object.values(links)).flat()).toEqual(expect.arrayContaining([PERSON, PAGE]));
    expect([...view.errors, ...accounts.errors, ...calendar.errors, ...again.errors]).toEqual([]);
    await context.close();
  });
}
