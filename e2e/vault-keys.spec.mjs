// "A YouTube key is in this project's vault": suggested on the Accounts and Connections tabs. Noyau's side of the messages is played here;
// the key goes through the plugin's real route, and the made-up YouTube accepts it.
import fs from "node:fs/promises";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { KEYS } from "../test/fake-services.js";
import { auditUi, LOOKS, startSocial, wholeShot } from "./harness.mjs";

test.describe.configure({ mode: "serial" });
const route = (name) => `/api/plugins/social-copy/routes/${name}`;
const LINE = "A YouTube key is in this project's vault";
const CONNECTED = "YouTube is connected";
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
    await expect.poll(() => starts(page)).toEqual([{ op: "start", service: "youtube", project: social.project.id }]);
    await expect(line.getByRole("alert")).toContainText("YouTube refused this key.");
    await clean(view, "refused");
    await expect(line).toContainText("You confirm in Noyau");
    await page.evaluate(() => { window.connect.locked = true; });
    await say(page, { status: "vault-locked" });
    await button(line, "Connect YouTube").click();
    await expect(line.getByRole("status")).toContainText("Unlock your vault");
    await expect(button(line, "Connect YouTube")).toHaveCount(0);
    await expect(button(line, "Unlock")).toBeVisible();
    await expect(line).toContainText("The vault is locked: Noyau asks you to unlock it first.");
    await clean(view, "locked");
    await wholeShot(view, `vault-locked-${tab.toLowerCase()}-${look.name}`);
    await page.setViewportSize(size);

    await page.evaluate(() => { window.connect.locked = false; });
    // What Noyau does with the key, then what it says.
    await social.noyau.api(admin, "PUT", route("connections/youtube"), { key: KEYS.youtube, project: social.project.id });
    await say(page, { status: "connected" });
    await expect(line).toHaveCount(0, { timeout: 12_000 });
    const follow = part(frame, CONNECTED);
    await expect(follow).toContainText("@atlas.tv · used for this project's comments");
    expect((await accounts()).map(({ network }) => network), "nobody is followed before the tap").toEqual(["tiktok"]);
    await clean(view, "account");
    await wholeShot(view, `vault-follow-${tab.toLowerCase()}-${look.name}`);
    await page.setViewportSize(size);
    await button(follow, "Add @atlas.tv").click();
    await expect(follow).toHaveCount(0);
    const { id } = (await services()).find((service) => service.id === "youtube").connection;
    expect((await accounts()).find(({ network }) => network === "youtube")).toMatchObject({ handle: "atlas.tv", links: { [id]: "handle" } });
    if (tab === "Accounts") await expect(part(frame, "Followed accounts")).toContainText("@atlas.tv");
    await clean(view, "followed");
    expect(await page.content(), "the key is never in the page").not.toContain(KEYS.youtube);
    expect(await view.document.content()).not.toContain(KEYS.youtube);
    expect(view.errors).toEqual([]);
    await context.close();
  });
}

test("Find accounts: invented profiles are listed and none is ticked; with a YouTube key the project's channel is first", async () => {
  await reset();
  // A project of its own, whose code is full of made-up profiles.
  const folder = path.join(social.noyau.directory, "invented");
  await fs.mkdir(path.join(folder, "src"), { recursive: true });
  await fs.writeFile(path.join(folder, "README.md"), "# Invented\nWatch https://www.youtube.com/@atlas.tv");
  await fs.writeFile(path.join(folder, "src/samples.js"), ["acme", "brand", "creator"].flatMap((name) => [`https://x.com/${name}`, `https://www.instagram.com/${name}/`]).join("\n"));
  const { project } = await social.noyau.api(admin, "POST", "/api/projects", { name: "Invented", rootPath: folder });
  for (const look of LOOKS) {
    const context = await social.open({ ...look, agentKeys: true });
    await played(context, []);
    const view = await social.openTab(context, "Accounts", "Invented");
    const found = part(view.frame, "Accounts found");
    await expect(found.locator(".row--choice")).toHaveCount(7, { timeout: 20_000 });
    await expect(found.getByRole("checkbox", { checked: true })).toHaveCount(1);
    await expect(button(found, "Add 1 account")).toBeEnabled();
    if (look === LOOKS[0]) await social.noyau.api(admin, "PUT", route("connections/youtube"), { key: KEYS.youtube, project: project.id });
    else {
      const first = found.locator(".row--choice").first();
      await expect(first).toContainText("@atlas.tv");
      await expect(first).toContainText("YouTube is connected · found in README.md");
      await expect(first.getByRole("checkbox")).toBeChecked();
    }
    await clean(view, look.name);
    await wholeShot(view, `find-accounts-${look.name}`);
    await context.close();
  }
});

// A project with an empty folder, whose YouTube playbook made its channel. The steps are written as Noyau keeps them: no real page is asked.
async function projectOf(name, { channel = null } = {}) {
  const folder = path.join(social.noyau.directory, name.toLowerCase());
  await fs.mkdir(folder, { recursive: true });
  const { project } = await social.noyau.api(admin, "POST", "/api/projects", { name, rootPath: folder });
  await social.noyau.api(admin, "POST", route("accounts"), { project: project.id, items: [{ network: "tiktok", handle: "atlas" }] });
  if (channel) {
    const { run } = await social.noyau.api(admin, "POST", `/api/projects/${project.id}/playbooks`, { playbookId: "youtube-channel", inputs: { brand: "Atlas", email: "hi@example.com", handles: "atlascom", account: "existing" } });
    await social.noyau.halt();
    const file = path.join(social.noyau.directory, "playbooks.json");
    const all = JSON.parse(await fs.readFile(file, "utf8"));
    for (const id of ["signup", "profile", "report"]) all[run.id].steps[id] = { state: "done", by: "agent", at: Date.now(), note: "", proof: { kind: "url", value: channel } };
    await fs.writeFile(file, JSON.stringify(all));
    await social.noyau.start();
  }
  return project;
}
const youtubeOf = async (project) => (await social.noyau.api(admin, "GET", route(`accounts?project=${project.id}`))).accounts.filter(({ network }) => network === "youtube").map(({ handle, links }) => [handle, Object.values(links)]);
const connectKey = (project) => social.noyau.api(admin, "PUT", route("connections/youtube"), { key: KEYS.youtube, project: project.id });

test("a channel made by the playbook: a key that Noyau saves shows its line at once, and Find accounts has it first and ticked", async () => {
  test.setTimeout(180_000);
  const project = await projectOf("Made", { channel: "https://www.youtube.com/@atlascom" });
  for (const look of LOOKS) {
    const context = await social.open({ ...look, agentKeys: true });
    await played(context, []);
    const view = await social.openTab(context, "Accounts", "Made");
    const { page, frame } = view;
    const size = page.viewportSize();
    await expect(part(frame, "Followed accounts")).toContainText("@atlas");
    if (look === LOOKS[0]) {
      await expect(part(frame, CONNECTED)).toHaveCount(0);
      // Saved elsewhere, as when the person allows an agent's request: this page is not touched.
      await connectKey(project);
    }
    const line = part(frame, CONNECTED);
    await expect(line).toContainText("@atlascom · made by this project's playbook", { timeout: 20_000 });
    await expect(button(line, "Add @atlascom")).toBeEnabled();
    await clean(view, `line ${look.name}`);
    await wholeShot(view, `channel-line-${look.name}`);
    await page.setViewportSize(size);
    await context.close();

    const again = await social.open({ ...look, agentKeys: true });
    await played(again, []);
    const search = await social.openTab(again, "Accounts", "Made");
    await button(search.frame, "Find accounts").click();
    const found = part(search.frame, "Accounts found");
    const first = found.locator(".row--choice").first();
    await expect(first).toContainText("@atlascom");
    await expect(first).toContainText("YouTube is connected · made by this project's playbook");
    await expect(first.getByRole("checkbox")).toBeChecked();
    await expect(found.getByLabel("Handle or profile link")).toHaveCount(0);
    expect(await youtubeOf(project), "nothing is added before the tap").toEqual([]);
    await clean(search, `find ${look.name}`);
    await wholeShot(search, `channel-find-${look.name}`);
    if (look !== LOOKS.at(-1)) { await again.close(); continue; }
    await again.close();
    const last = await social.open({ ...look, agentKeys: true });
    await played(last, []);
    const adding = await social.openTab(last, "Accounts", "Made");
    await button(adding.frame, "Find accounts").click();
    await button(part(adding.frame, "Accounts found"), "Add 1 account").click();
    await expect(part(adding.frame, "Followed accounts")).toContainText("@atlascom");
    await expect(part(adding.frame, CONNECTED)).toHaveCount(0);
    expect(await youtubeOf(project)).toEqual([["atlascom", ["handle"]]]);
    expect(adding.errors).toEqual([]);
    await last.close();
  }
});

test("no channel known: the handle is asked on the line and at the top of Find accounts", async () => {
  test.setTimeout(180_000);
  const project = await projectOf("Unknown");
  await connectKey(project);
  for (const look of LOOKS) {
    const context = await social.open({ ...look, agentKeys: true });
    await played(context, []);
    const view = await social.openTab(context, "Accounts", "Unknown");
    const { page, frame } = view;
    const size = page.viewportSize();
    const line = part(frame, CONNECTED);
    await expect(line).toContainText("Which channel belongs to this project?", { timeout: 20_000 });
    await line.getByLabel("Handle or profile link").fill("not a channel!");
    await button(line, "Add channel").click();
    await expect(line).toContainText("Enter a valid YouTube handle or profile link.");
    const [cross, field] = await Promise.all([button(line, "Do not suggest a YouTube channel again").boundingBox(), line.getByLabel("Handle or profile link").boundingBox()]);
    if (look.width < 600) expect(Math.abs(cross.x + cross.width - field.x - field.width), "the cross ends where the field ends").toBeLessThanOrEqual(4);
    await clean(view, `line ${look.name}`);
    await wholeShot(view, `ask-line-${look.name}`);
    await page.setViewportSize(size);
    await context.close();

    const again = await social.open({ ...look, agentKeys: true });
    await played(again, []);
    const search = await social.openTab(again, "Accounts", "Unknown");
    await button(search.frame, "Find accounts").click();
    const found = part(search.frame, "Accounts found");
    await expect(found.getByLabel("Handle or profile link")).toHaveCount(1, { timeout: 20_000 });
    await expect(found).toContainText("Nothing else was found.");
    await expect(search.frame.getByLabel("Handle or profile link"), "asked in one place at a time").toHaveCount(1);
    await clean(search, `find ${look.name}`);
    if (look === LOOKS.at(-1)) {
      await found.getByLabel("Handle or profile link").fill("https://www.youtube.com/@atlas.tv");
      await button(found, "Add channel").click();
      await expect(part(search.frame, "Followed accounts")).toContainText("@atlas.tv");
      expect(await youtubeOf(project)).toEqual([["atlas.tv", ["handle"]]]);
      expect(search.errors).toEqual([]);
    } else await wholeShot(search, `ask-find-${look.name}`);
    await again.close();
  }
});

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
