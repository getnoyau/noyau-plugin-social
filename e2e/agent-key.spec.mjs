// "Connect Zernio" lets an agent create the key. Noyau's side of the messages is played here; the saved key goes through the plugin's real route.
import { expect, test } from "@playwright/test";
import { KEY } from "../test/fake-zernio.js";
import { auditUi, LOOKS, startSocial, wholeShot } from "./harness.mjs";

test.describe.configure({ mode: "serial" });
const route = (name) => `/api/plugins/social-copy/routes/${name}`;
let social;
test.beforeAll(async ({ browser }) => { test.setTimeout(120_000); social = await startSocial(browser, { files: { "README.md": "# Atlas" } }); });
test.afterAll(async () => { await social?.stop(); });

const part = (frame) => frame.getByRole("region", { name: "Zernio", exact: true });
const button = (scope, name) => scope.getByRole("button", { name, exact: true });
async function clean({ document }, what) {
  expect(await auditUi(document, {}), what).toEqual([]);
  expect(await document.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), what).toBeLessThanOrEqual(0);
}
// Answers noyau:connect before Noyau's own page does. `connect.reply` is what it says now.
const played = (context, error = "") => context.addInitScript((refused) => {
  if (window.top !== window) return;
  window.connect = { asked: [], reply: { available: true, setup: null }, error: refused };
  window.addEventListener("message", (event) => {
    if (event.data?.type !== "noyau:connect") return;
    event.stopImmediatePropagation();
    const { id, op, service, project } = event.data;
    window.connect.asked.push({ op, service, project });
    event.source.postMessage({ type: "noyau:result", id, ...(window.connect.error ? { error: window.connect.error } : { result: window.connect.reply }) }, "*");
  });
}, error);
const say = (page, setup) => page.evaluate((value) => { window.connect.reply = { available: true, setup: value }; }, setup);
const asked = (page, op) => page.evaluate((name) => window.connect.asked.filter((item) => item.op === name), op);

test("from nothing: a Noyau that does not know this flow shows the form only", async () => {
  const context = await social.open({ agentKeys: true });
  await played(context, "Unknown message.");
  const view = await social.openTab(context, "Connections");
  await button(part(view.frame), "Connect").click();
  await expect(part(view.frame).getByLabel("API key")).toBeVisible();
  await expect(button(view.frame, "I already have a key")).toHaveCount(0);
  expect((await asked(view.page, "status")).map(({ service }) => service).sort()).toEqual(["facebook", "instagram", "linkedin", "threads", "x", "youtube", "zernio"]);
  expect(view.errors).toEqual([]);
  await context.close();
});

for (const look of LOOKS) {
  test(`an agent creates the key, ${look.name}`, async () => {
    const context = await social.open({ ...look, agentKeys: true });
    await social.noyau.api(context, "PUT", route("connections/zernio"), { key: KEY, project: social.project.id });
    await social.noyau.api(context, "DELETE", route(`connections/${(await social.noyau.api(context, "GET", route(`connections?project=${social.project.id}`))).services.find(({ id }) => id === "zernio").connection.id}?project=${social.project.id}`));
    await played(context);
    const view = await social.openTab(context, "Connections");
    const { frame, page } = view;
    const zernio = part(frame);
    await expect(button(zernio, "Connect Zernio")).toBeVisible();
    await expect(button(frame, "I already have a key")).toHaveCount(7);
    await expect(button(frame.getByRole("region", { name: "Threads", exact: true }), "Connect Threads")).toBeVisible();
    await expect(button(frame.getByRole("region", { name: "YouTube", exact: true }), "Connect YouTube")).toBeVisible();
    await expect(button(frame.getByRole("region", { name: "Buffer", exact: true }), "Connect")).toBeVisible();
    await clean(view, "offered");
    await wholeShot(view, `agent-key-offered-${look.name}`);
    await page.setViewportSize({ width: look.width, height: look.width < 600 ? 844 : 900 });

    // The form is still one click away.
    await button(zernio, "I already have a key").click();
    await expect(zernio.getByLabel("API key")).toBeVisible();
    await button(zernio, "Cancel").click();

    // Cancelled in Noyau's dialog: back to the buttons, without an error.
    await button(zernio, "Connect Zernio").click();
    await expect.poll(async () => (await asked(page, "start")).length).toBe(1);
    expect((await asked(page, "start"))[0]).toEqual({ op: "start", service: "zernio", project: social.project.id });
    await expect(button(zernio, "Connect Zernio")).toBeEnabled();
    await expect(zernio.getByRole("alert")).toHaveCount(0);

    await say(page, { status: "failed", error: "Zernio asked for a payment method. Add one, then try again." });
    await button(zernio, "Connect Zernio").click();
    await expect(zernio.getByRole("alert")).toContainText("Zernio asked for a payment method.");
    await clean(view, "failed");

    await say(page, { status: "working" });
    await button(zernio, "Try again").click();
    await expect(zernio.getByRole("status")).toContainText("An agent is creating your Zernio key in your browser.");
    await expect(button(zernio, "Connect Zernio")).toHaveCount(0);
    await clean(view, "working");
    await wholeShot(view, `agent-key-working-${look.name}`);
    await page.setViewportSize({ width: look.width, height: look.width < 600 ? 844 : 900 });
    const before = (await asked(page, "start")).length;
    await button(zernio, "Show progress").click();
    await expect.poll(async () => (await asked(page, "start")).length).toBe(before + 1);

    await say(page, { status: "vault-locked" });
    await expect(zernio.getByRole("status")).toContainText("Unlock your vault", { timeout: 12_000 });
    await clean(view, "locked");

    // What Noyau does with the key, then what it says.
    await social.noyau.api(context, "PUT", route("connections/zernio"), { key: KEY, project: social.project.id });
    await say(page, { status: "connected" });
    await expect(zernio.getByText("Connected", { exact: true })).toBeVisible({ timeout: 12_000 });
    await expect(zernio).toContainText("Only this project uses it");
    await expect(zernio.getByRole("list", { name: "Accounts in Zernio" }).getByRole("listitem")).toHaveCount(2);
    await clean(view, "connected");
    // Disconnected later: an old "connected" neither hides the button nor reads in a loop.
    await button(zernio, "Disconnect").click();
    await button(zernio, "Delete the key").click();
    await expect(button(zernio, "Connect Zernio")).toBeVisible();
    const statuses = (await asked(page, "status")).length;
    await page.waitForTimeout(5500);
    expect((await asked(page, "status")).length).toBe(statuses);
    expect(view.errors).toEqual([]);
    await context.close();
  });
}
