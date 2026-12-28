// "A YouTube key is in this project's vault": suggested on the Accounts and Connections tabs. Noyau's side of the messages is played here;
// the key goes through the plugin's real route, and the made-up YouTube accepts it.
import { expect, test } from "@playwright/test";
import { KEYS } from "../test/fake-services.js";
import { auditUi, LOOKS, startSocial, wholeShot } from "./harness.mjs";

test.describe.configure({ mode: "serial" });
const route = (name) => `/api/plugins/social-copy/routes/${name}`;
const LINE = "A YouTube key is in this project's vault";
let social;
let admin;
test.beforeAll(async ({ browser }) => {
  test.setTimeout(120_000);
  social = await startSocial(browser, { files: { "README.md": "# Atlas" } });
  admin = await social.open();
  await social.noyau.api(admin, "POST", route("accounts"), { project: social.project.id, items: [{ network: "tiktok", handle: "atlas" }] });
  // The channel the person set for the comments of this project, with the playbook.
  const playbooks = `/api/projects/${social.project.id}/playbooks`;
  const { run } = await social.noyau.api(admin, "POST", playbooks, { playbookId: "useful-comments" });
  await social.noyau.api(admin, "POST", `${playbooks}/${run.id}/launch`, { founderLanguage: "en" });
  await social.noyau.api(admin, "PUT", `/api/projects/${social.project.id}/comments/networks/youtube`, { isOn: false, handle: "atlas.tv" });
});
test.afterAll(async () => { await admin?.close(); await social?.stop(); });

const part = (frame, name) => frame.getByRole("region", { name, exact: true });
const button = (scope, name) => scope.getByRole("button", { name, exact: true });
async function clean({ document }, what) {
  expect(await auditUi(document, {}), what).toEqual([]);
  expect(await document.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), what).toBeLessThanOrEqual(0);
}
// stored: the services whose key the vault holds; null: a Noyau that does not say.
const played = (context, stored) => context.addInitScript((held) => {
  if (window.top !== window) return;
  window.connect = { asked: [], setup: {} };
  window.addEventListener("message", (event) => {
    if (event.data?.type !== "noyau:connect") return;
    event.stopImmediatePropagation();
    const { id, op, service, project } = event.data;
    window.connect.asked.push({ op, service, project });
    event.source.postMessage({ type: "noyau:result", id, result: { available: true, setup: window.connect.setup[service] || null, ...(held ? { stored: held.includes(service), locked: Boolean(window.connect.locked) } : {}) } }, "*");
  });
}, stored);
const say = (page, setup) => page.evaluate((value) => { window.connect.setup.youtube = value; }, setup);
const starts = (page) => page.evaluate(() => window.connect.asked.filter(({ op }) => op === "start"));
const services = async () => (await social.noyau.api(admin, "GET", route(`connections?project=${social.project.id}`))).services;
const accounts = async () => (await social.noyau.api(admin, "GET", route(`accounts?project=${social.project.id}`))).accounts;
async function reset() {
  const youtube = (await services()).find(({ id }) => id === "youtube");
  if (youtube.connection) await social.noyau.api(admin, "DELETE", route(`connections/${youtube.connection.id}?project=${social.project.id}`));
  for (const { id, network } of await accounts()) if (network === "youtube") await social.noyau.api(admin, "DELETE", route(`accounts/${id}?project=${social.project.id}`));
}

for (const tab of ["Accounts", "Connections"]) {
  test(`${tab}: nothing is said by a Noyau that does not tell, nor when the vault has no such key`, async () => {
    for (const stored of [null, []]) {
      const context = await social.open({ agentKeys: true });
      await played(context, stored);
      const { page, frame, errors } = await social.openTab(context, tab);
      await expect.poll(() => page.evaluate(() => window.connect.asked.length)).toBeGreaterThanOrEqual(5);
      await expect(frame.getByRole("heading", { name: tab, exact: true })).toBeVisible();
      await page.waitForTimeout(500);
      await expect(frame.getByText("key is in this project's vault")).toHaveCount(0);
      expect(errors).toEqual([]);
      await context.close();
    }
  });

  for (const look of LOOKS) test(`${tab}: the key of the vault, then the account, each in one tap, ${look.name}`, async () => {
    await reset();
    const context = await social.open({ ...look, agentKeys: true });
    await played(context, ["youtube"]);
    const view = await social.openTab(context, tab);
    const { page, frame } = view;
    const size = page.viewportSize();
    const line = part(frame, LINE);
    await expect(line).toBeVisible({ timeout: 20_000 });
    await expect(frame.getByText("key is in this project's vault")).toHaveCount(1);
    await clean(view, "key");
    await wholeShot(view, `vault-key-${tab.toLowerCase()}-${look.name}`);
    await page.setViewportSize(size);
    expect(await starts(page), "nothing is connected before the tap").toEqual([]);

    // Refused by YouTube, then a locked vault: both said here.
    await say(page, { status: "failed", error: "YouTube refused this key. Create a new one." });
    await button(line, "Connect YouTube").click();
    expect(await starts(page)).toEqual([{ op: "start", service: "youtube", project: social.project.id }]);
    const state = part(frame, "YouTube key");
    await expect(state.getByRole("alert")).toContainText("YouTube refused this key.");
    await clean(view, "refused");
    await expect(line).toContainText("You confirm in Noyau");
    await page.evaluate(() => { window.connect.locked = true; });
    await say(page, { status: "vault-locked" });
    await button(line, "Connect YouTube").click();
    await expect(state.getByRole("status")).toContainText("Unlock your vault");
    await expect(line).toContainText("The vault is locked: Noyau asks you to unlock it first.");
    await clean(view, "locked");
    await wholeShot(view, `vault-locked-${tab.toLowerCase()}-${look.name}`);
    await page.setViewportSize(size);

    await page.evaluate(() => { window.connect.locked = false; });
    // What Noyau does with the key, then what it says.
    await social.noyau.api(admin, "PUT", route("connections/youtube"), { key: KEYS.youtube, project: social.project.id });
    await say(page, { status: "connected" });
    await expect(line).toHaveCount(0, { timeout: 12_000 });
    const follow = part(frame, "Follow @atlas.tv on YouTube?");
    await expect(follow).toContainText("YouTube is connected. This account is used for this project's comments.");
    expect((await accounts()).map(({ network }) => network), "nobody is followed before the tap").toEqual(["tiktok"]);
    await clean(view, "account");
    await wholeShot(view, `vault-follow-${tab.toLowerCase()}-${look.name}`);
    await page.setViewportSize(size);
    await button(follow, "Follow").click();
    await expect(follow).toHaveCount(0);
    const { id } = (await services()).find((service) => service.id === "youtube").connection;
    expect((await accounts()).find(({ network }) => network === "youtube")).toMatchObject({ handle: "atlas.tv", links: { [id]: "handle" } });
    await expect(frame.getByText("@atlas.tv").first()).toBeVisible();
    await clean(view, "followed");
    expect(await page.content(), "the key is never in the page").not.toContain(KEYS.youtube);
    expect(await view.document.content()).not.toContain(KEYS.youtube);
    expect(view.errors).toEqual([]);
    await context.close();
  });
}

test("put aside, a suggestion does not come back in this project, on either tab", async () => {
  await reset();
  const context = await social.open({ agentKeys: true });
  await played(context, ["youtube", "instagram"]);
  const { page, frame } = await social.openTab(context, "Accounts");
  await button(part(frame, LINE), "Do not suggest the YouTube key again").click();
  await expect(part(frame, LINE)).toHaveCount(0);
  await frame.getByRole("tab", { name: "Connections" }).click();
  await expect(part(frame, "An Instagram key is in this project's vault")).toBeVisible();
  await expect(part(frame, LINE)).toHaveCount(0);
  await expect.poll(async () => (await social.noyau.api(admin, "GET", route(`vault-hints?project=${social.project.id}`))).dismissed).toEqual(["youtube"]);
  await page.close();
  const again = await social.openTab(context, "Accounts");
  await expect(part(again.frame, "An Instagram key is in this project's vault")).toBeVisible();
  await expect(part(again.frame, LINE)).toHaveCount(0);
  await context.close();
});
