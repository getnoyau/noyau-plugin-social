// The plugin in a real isolated Noyau: what the specs of the Brand, Audit and Trends pages share.
import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { expect } from "@playwright/test";
import { startFakeZernio } from "./zernio-server.mjs";

const load = (file) => import(pathToFileURL(path.join(process.env.NOYAU_DIR || process.cwd(), "e2e", file)).href);
const { startIsolatedNoyau } = await load("isolated-noyau.mjs");
export const { auditUi } = await load("ui-audit.mjs");
const SHOTS = process.env.SOCIAL_SHOTS;
const { permissions: PERMISSIONS } = JSON.parse(await fs.readFile(new URL("../noyau-plugin.json", import.meta.url)));
export const LOOKS = [1280, 390].flatMap((width) => ["noyau", "light"].map((theme) => ({ width, theme, name: `${width === 1280 ? "desktop" : "phone"}-${theme === "light" ? "light" : "dark"}` })));

// One server with the plugin on and a project whose folder holds `files`.
export async function startSocial(browser, { files, rootPath, claudeScript = "#!/bin/sh\nexit 0\n" }) {
  const zernio = await startFakeZernio();
  const noyau = await startIsolatedNoyau({ claudeScript, env: { NODE_EXTRA_CA_CERTS: zernio.cert } });
  const stop = async () => { await noyau.stop(); await zernio.stop(); };
  const open = async ({ width = 1280, theme = "noyau" } = {}) => {
    const context = await browser.newContext({ viewport: { width, height: width < 600 ? 844 : 900 }, hasTouch: width < 600 });
    await noyau.login(context);
    await context.addInitScript((value) => { localStorage.setItem("noyau:lang", "en"); localStorage.setItem("noyau:theme", value); }, theme);
    const { activeProfileId } = await noyau.api(context, "GET", "/api/profiles");
    await noyau.api(context, "PATCH", `/api/profiles/${activeProfileId}`, { theme });
    return context;
  };
  // Opens one tab of the plugin on the project.
  const openTab = async (context, tab) => {
    const page = await context.newPage();
    const errors = [];
    // The scripts above also run in the frame, which has no localStorage. The plugin itself never uses it.
    page.on("pageerror", (error) => { if (!error.message.includes("localStorage")) errors.push(error.message); });
    await page.goto(`${noyau.url}/?view=${encodeURIComponent("plugin:social-copy/social")}`);
    const element = page.locator("iframe.nyplug-frame");
    await expect(element).toBeVisible();
    const frame = page.frameLocator("iframe.nyplug-frame");
    await frame.getByRole("combobox", { name: "Project" }).selectOption({ label: "Atlas" });
    await frame.getByRole("tab", { name: tab }).click();
    return { page, frame, errors, document: await (await element.elementHandle()).contentFrame() };
  };
  const folder = rootPath || path.join(noyau.directory, "atlas");
  for (const [name, text] of Object.entries(files || {})) { await fs.mkdir(path.dirname(path.join(folder, name)), { recursive: true }); await fs.writeFile(path.join(folder, name), text); }
  const context = await open();
  const { project } = await noyau.api(context, "POST", "/api/projects", { name: "Atlas", rootPath: folder });
  const { preview } = await noyau.api(context, "POST", "/api/plugins/install/preview", { kind: "folder", path: zernio.plugin });
  await noyau.api(context, "POST", "/api/plugins/install/confirm", { token: preview.token, acceptedPermissions: PERMISSIONS.map((permission) => (permission === "network:api.zernio.com" ? "network:127.0.0.1" : permission)) });
  await noyau.api(context, "PATCH", "/api/plugins/social-copy", { enabled: true, availability: "members" });
  await context.close();
  return { noyau, zernio, project, open, openTab, stop };
}

// The whole page of the plugin, beyond the visible part of its frame. The page is not usable afterwards.
export async function wholeShot({ page, document }, name) {
  if (!SHOTS) return;
  const height = await document.evaluate(() => document.documentElement.scrollHeight);
  await page.setViewportSize({ width: page.viewportSize().width, height: height + 2 });
  await page.locator("iframe.nyplug-frame").evaluate((node) => { node.style.cssText = "position: fixed; inset: 0; z-index: 99999; width: 100vw; height: 100vh; min-height: 100vh; max-height: none;"; });
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
}
