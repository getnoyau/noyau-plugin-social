// Connections per project: a key of its own, the one of another project in one click, or none.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { ACCOUNTS, KEY } from "../test/fake-zernio.js";
import { auditUi, LOOKS, pickProject, startSocial, wholeShot } from "./harness.mjs";

test.describe.configure({ mode: "serial" });
const OTHER_KEY = "other-key-not-a-secret";
const route = (name) => `/api/plugins/social-copy/routes/${name}`;
const inDays = (days) => new Date(Date.now() + days * 86_400_000).toISOString();
let social;
let beacon;
let other;
test.beforeAll(async ({ browser }) => {
  test.setTimeout(120_000);
  social = await startSocial(browser, { files: { "README.md": "# Atlas" } });
  other = { requests: [], accounts: [{ ...ACCOUNTS[0], id: "beacon-instagram", username: "beacon.app", displayName: "Beacon", followersCount: 70 }] };
  social.zernio.state.others = { [OTHER_KEY]: other };
  await social.link();
  const context = await social.open();
  ({ project: beacon } = await social.noyau.api(context, "POST", "/api/projects", { name: "Beacon", rootPath: social.noyau.directory }));
  await social.noyau.api(context, "POST", route("accounts"), { project: beacon.id, items: [{ network: "instagram", handle: "beacon.app" }] });
  await context.close();
});
test.afterAll(async () => { await social?.stop(); });

const part = (frame, name = "Zernio") => frame.getByRole("region", { name, exact: true });
const pick = pickProject;
async function clean({ document }, what) {
  expect(await auditUi(document, {}), what).toEqual([]);
  expect(await document.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), what).toBeLessThanOrEqual(0);
}

test("a project gets its own key, then uses the one of another project in one click", async () => {
  const context = await social.open();
  const view = await social.openTab(context, "Connections");
  const { frame, document, errors } = view;
  await expect(frame.getByText("Services that read the figures of Atlas.")).toBeVisible();
  await expect(part(frame)).toContainText("Shared with Beacon");
  await pick(frame, "Beacon");
  await expect(part(frame)).toContainText("Shared with Atlas");
  await part(frame).getByRole("button", { name: "Add a separate key" }).click();
  await part(frame).getByLabel("API key").fill(OTHER_KEY);
  await part(frame).getByRole("button", { name: "Connect Zernio" }).click();
  await expect(frame.getByRole("list", { name: "Accounts in Zernio" }).getByRole("listitem")).toHaveText([/@beacon\.app.*70 followers.*In this project/]);
  await expect(part(frame)).toContainText("Only this project uses it");
  await expect(frame.getByRole("list", { name: "Other Zernio connections" })).toContainText("Used by Atlas");
  expect(await document.evaluate(() => document.documentElement.outerHTML)).not.toContain(OTHER_KEY);
  expect(JSON.stringify(await social.noyau.api(context, "GET", route(`connections?project=${beacon.id}`)))).not.toMatch(new RegExp(`${KEY}|${OTHER_KEY}`));

  // Atlas did not move, and can take the key of Beacon, then its own again.
  await pick(frame, "Atlas");
  await expect(frame.getByRole("list", { name: "Accounts in Zernio" }).getByRole("listitem")).toHaveCount(2);
  await part(frame).getByRole("button", { name: "Use for this project: @beacon.app" }).click();
  await expect(frame.getByRole("list", { name: "Accounts in Zernio" })).toContainText("@beacon.app");
  await expect(part(frame)).toContainText("Shared with Beacon");
  await part(frame).getByRole("button", { name: "Stop using" }).click();
  await expect(frame.getByRole("list", { name: "Accounts in Zernio" })).toHaveCount(0);
  await expect(frame.getByRole("list", { name: "Other Zernio connections" }).getByRole("listitem")).toHaveCount(2);
  await part(frame).getByRole("button", { name: "Use for this project: @atlas.app" }).click();
  await expect(frame.getByRole("list", { name: "Accounts in Zernio" }).getByRole("listitem")).toHaveCount(2);

  await part(frame).getByRole("button", { name: "Rename @atlas.app" }).click();
  await part(frame).getByLabel("Name of the connection").fill("@beacon.app");
  await part(frame).getByRole("button", { name: "Save name" }).click();
  await expect(part(frame).getByText("Another Zernio connection has this name.")).toBeVisible();
  await part(frame).getByLabel("Name of the connection").fill("Atlas team");
  await part(frame).getByRole("button", { name: "Save name" }).click();
  await expect(frame.getByRole("list", { name: "Zernio connection of this project" })).toContainText("Atlas team");
  // Noyau shows the browser of this project, and before 0.404 its Projects page.
  const opensTab = (await readFile(path.join(process.env.NOYAU_DIR || process.cwd(), "apps/web/src/plugins/bridge.js"), "utf8")).includes("projectTabNavigation");
  await frame.getByRole("button", { name: "Project browser" }).click();
  if (opensTab) await expect(view.page.getByRole("button", { name: "Project browser", pressed: true })).toBeVisible();
  else await expect(view.page.getByRole("heading", { name: "Projects" }).first()).toBeVisible();
  expect(errors).toEqual([]);
  await context.close();
});

test("Accounts links and figures follow the connection of the project", async () => {
  const context = await social.open();
  const { frame, errors } = await social.openTab(context, "Accounts");
  await pick(frame, "Beacon");
  await frame.getByRole("tab", { name: "Accounts" }).click();
  await expect(part(frame, "Followed accounts").getByRole("listitem")).toHaveText([/@beacon\.app.*Instagram · Zernio/], { timeout: 20_000 });
  await frame.getByRole("button", { name: "Edit @beacon.app on Instagram" }).click();
  await expect(frame.getByLabel("Zernio account")).toHaveValue("beacon-instagram");
  await frame.getByRole("button", { name: "Save changes" }).click();
  await expect(frame.getByRole("button", { name: "Save changes" })).toHaveCount(0);
  await frame.getByRole("tab", { name: "Overview" }).click();
  await expect(part(frame, "All networks, totals")).toContainText("70", { timeout: 20_000 });
  expect(errors).toEqual([]);
  await context.close();
});

for (const look of LOOKS) {
  test(`connections of a project, ${look.name}`, async () => {
    const context = await social.open(look);
    const own = (await social.noyau.api(context, "GET", route(`connections?project=${beacon.id}`))).services[0];
    const connection = own.connection.id;
    // A post waits in the connection of Beacon.
    const { accounts } = await social.noyau.api(context, "GET", route(`accounts?project=${beacon.id}`));
    const { post } = await social.noyau.api(context, "POST", route("posts"), { project: beacon.id, text: "Hello", accounts: [accounts[0].id], media: [{ type: "image", url: "https://example.com/a.png" }], at: inDays(3), timezone: "UTC" });
    const planned = await social.noyau.api(context, "POST", route(`posts/${post.id}/schedule`), { project: beacon.id });
    expect(planned.post.status).toBe("scheduled");

    const view = await social.openTab(context, "Connections");
    const { frame } = view;
    await pick(frame, "Beacon");
    await expect(part(frame)).toContainText("Only this project uses it");
    await clean(view, "own");
    await part(frame).getByRole("button", { name: "Use for this project: Atlas team" }).click();
    await expect(part(frame)).toContainText(/1 scheduled post of this project stays with @beacon\.app/);
    await expect(part(frame)).toContainText("Shared with Atlas");
    await clean(view, "shared");
    await part(frame).getByRole("button", { name: "Disconnect" }).click();
    await expect(part(frame)).toContainText("Atlas uses this connection too and will lose it.");
    await clean(view, "leaving");
    await part(frame).getByRole("button", { name: "Keep" }).click();
    await part(frame, "Buffer").getByRole("button", { name: "Connect", exact: true }).click();
    await expect(part(frame, "Buffer").getByLabel("Use this key for this project only")).toBeVisible();
    await part(frame).getByRole("button", { name: "Rename Atlas team" }).click();
    await clean(view, "forms");
    await part(frame).getByRole("button", { name: "Cancel" }).click();
    await wholeShot(view, `connections-shared-${look.name}`);
    await social.noyau.api(context, "PUT", route("connections/zernio/use"), { project: beacon.id, connection: null });
    const without = await social.openTab(context, "Connections");
    await pick(without.frame, "Beacon");
    await expect(without.frame.getByRole("list", { name: "Other Zernio connections" }).getByRole("listitem")).toHaveCount(2);
    await clean(without, "none");
    await wholeShot(without, `connections-none-${look.name}`);
    await social.noyau.api(context, "PUT", route("connections/zernio/use"), { project: beacon.id, connection });
    await social.noyau.api(context, "POST", route(`posts/${post.id}/cancel`), { project: beacon.id });
    expect([...view.errors, ...without.errors]).toEqual([]);
    await context.close();
  });
}
