// The plugin in a real isolated Noyau: what the specs of the Brand, Audit and Trends pages share.
import fs from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { expect } from "@playwright/test";
import { aiAnswer, scoutAnswer } from "../test/fake-insights.js";
import { KEY } from "../test/fake-zernio.js";
import { startFakeZernio } from "./zernio-server.mjs";

const load = (file) => import(pathToFileURL(path.join(process.env.NOYAU_DIR || process.cwd(), "e2e", file)).href);
const { startIsolatedNoyau } = await load("isolated-noyau.mjs");
const { auditUi: coreAudit } = await load("ui-audit.mjs");
// Noyau's audit trusts any row that scrolls; a row whose scrollbar is hidden still cuts what it holds, unless its edge fades to say there is more.
export async function auditUi(document, options) {
  const cut = await document.evaluate(() => [...document.querySelectorAll("*")].filter((node) => {
    const style = getComputedStyle(node);
    return ["auto", "scroll"].includes(style.overflowX) && style.scrollbarWidth === "none" && style.maskImage === "none" && node.scrollWidth > node.clientWidth + 1;
  }).map((node) => `row cut: ${node.className || node.tagName} (${node.scrollWidth} px in ${node.clientWidth} px)`));
  return [...cut, ...(await coreAudit(document, options))];
}
const SHOTS = process.env.SOCIAL_SHOTS;
const { permissions: PERMISSIONS } = JSON.parse(await fs.readFile(new URL("../noyau-plugin.json", import.meta.url)));
export const LOOKS = [1280, 390].flatMap((width) => ["noyau", "light"].map((theme) => ({ width, theme, name: `${width === 1280 ? "desktop" : "phone"}-${theme === "light" ? "light" : "dark"}` })));

// INSIGHTS_RECORDED: a file of real public pages and the AI's real answer, { pages: { address: page }, trends: [{ …, texts }] }, to look at the page with them.
const RECORDED = process.env.INSIGHTS_RECORDED ? JSON.parse(await fs.readFile(process.env.INSIGHTS_RECORDED, "utf8")) : null;
export const withoutDate = (address) => { const url = new URL(address); url.searchParams.delete("since"); return url.href; };

// The plugin reads made-up public pages: nothing leaves this machine.
async function fakeWeb(plugin) {
  const file = path.join(plugin, "lib/web.js");
  const text = await fs.readFile(file, "utf8");
  const line = /export const readPage = .*;/;
  if (!line.test(text)) throw new Error("readPage not found");
  if (RECORDED) {
    await fs.writeFile(path.join(plugin, "lib/pages.js"), `export default ${JSON.stringify(RECORDED.pages)};`);
    await fs.writeFile(file, text.replace(line, () => `import pages from "./pages.js";\nconst withoutDate = ${withoutDate};\nexport const readPage = async (_ctx, url) => pages[withoutDate(url)] || { status: 404, text: "" };`));
  } else {
    await fs.copyFile(new URL("../test/fake-insights.js", import.meta.url), path.join(plugin, "lib/fake-insights.js"));
    await fs.writeFile(file, text.replace(line, 'import { publicPage } from "./fake-insights.js";\nexport const readPage = async (_ctx, url) => publicPage(url);'));
  }
}

// The AI of the server, made up too. `state.refuse` makes it fail.
async function startFakeAi() {
  const state = { calls: 0, refuse: false, scout: [], scoutHold: null, engines: null, noQuota: null };
  const server = http.createServer(async (request, response) => {
    if (request.url === "/health" && state.engines) { response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ backends: state.engines.map((id) => ({ id, web: true })) })); return; }
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const { messages = [] } = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
    const system = messages.find(({ role }) => role === "system")?.content || "";
    const prompt = messages.findLast(({ role }) => role === "user")?.content || "";
    if (state.refuse) { response.writeHead(503).end("{}"); return; }
    if (/research what works right now|say what a project is about/.test(system)) {
      state.scout.push({ web: request.headers["x-llm-tools"] === "web", only: request.headers["x-llm-only"] || null, engine: request.headers["x-llm-backend"] || null, system: system.slice(0, 60) });
      const answer = state.scoutHold && system.includes("research what works right now") ? await state.scoutHold : null;
      response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ backend: (request.headers["x-llm-only"] || "claude").split(",").find((id) => id !== state.noQuota), choices: [{ message: { role: "assistant", content: JSON.stringify(answer || scoutAnswer({ system, prompt })) } }] }));
      return;
    }
    if (!/"recommendations"|"trends"/.test(`${system}${prompt}`)) { response.writeHead(503).end("{}"); return; }
    state.calls += 1;
    let answer;
    if (RECORDED && `${system}${prompt}`.includes('"trends"')) {
      const { posts } = JSON.parse(prompt.slice(prompt.indexOf('{"niche"')));
      answer = { trends: RECORDED.trends.map(({ texts, ...trend }) => ({ ...trend, items: posts.filter(({ text }) => texts.includes(text)).map(({ id }) => id) })) };
    } else answer = aiAnswer({ system: `${system}${prompt}`.includes('"recommendations"') ? "recommendations" : "", prompt: prompt.slice(Math.max(prompt.indexOf('{"niche"'), prompt.indexOf('{"timezone"'))) });
    response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ choices: [{ message: { role: "assistant", content: JSON.stringify(answer) } }] }));
  });
  await new Promise((resolve) => { server.listen(0, "127.0.0.1", resolve); });
  return { state, url: `http://127.0.0.1:${server.address().port}/v1/chat/completions`, stop: () => { server.closeAllConnections(); return new Promise((resolve) => { server.close(resolve); }); } };
}

// The same buttons whatever this Noyau can do: no agent creates a key here. agent-key.spec.mjs is about the ones that do.
export const keyFormOnly = (context) => context.addInitScript(() => {
  if (window.top !== window) return;
  window.addEventListener("message", (event) => {
    if (event.data?.type !== "noyau:connect") return;
    event.stopImmediatePropagation();
    event.source.postMessage({ type: "noyau:result", id: event.data.id, result: { available: false, setup: null } }, "*");
  });
});

// The project picker shows logos, so it is not a native select.
export async function pickProject(frame, name) {
  await frame.getByRole("combobox", { name: "Project" }).click();
  // The first of the projects with this name, as a select would.
  await frame.getByRole("option", { name, exact: true }).first().click();
  await expect(frame.getByRole("listbox", { name: "Projects" })).toHaveCount(0);
}

// One server with the plugin on and a project whose folder holds `files`.
// SOCIAL_REAL_WEB=1 reads real public pages and SOCIAL_AI_URL names a real model proxy: for a real run, never in the suites.
export async function startSocial(browser, { files, rootPath, name = "Atlas", claudeScript = "#!/bin/sh\nexit 0\n", engines = null }) {
  const [zernio, ai] = await Promise.all([startFakeZernio(), startFakeAi()]);
  ai.state.engines = engines;
  if (!process.env.SOCIAL_REAL_WEB) await fakeWeb(zernio.plugin);
  const noyau = await startIsolatedNoyau({ claudeScript, env: { NODE_EXTRA_CA_CERTS: zernio.cert, NOYAU_LLM_PROXY_URL: process.env.SOCIAL_AI_URL || ai.url } });
  // Made-up sign-ins: Noyau only looks whether they exist.
  for (const file of engines ? [".codex/auth.json", ".claude/.credentials.json"] : []) { await fs.mkdir(path.dirname(path.join(noyau.directory, file)), { recursive: true }); await fs.writeFile(path.join(noyau.directory, file), "{}"); }
  const stop = async () => { await noyau.stop(); await Promise.all([zernio.stop(), ai.stop()]); };
  const open = async ({ width = 1280, theme = "noyau", agentKeys = false } = {}) => {
    const context = await browser.newContext({ viewport: { width, height: width < 600 ? 844 : 900 }, hasTouch: width < 600 });
    await noyau.login(context);
    if (!agentKeys) await keyFormOnly(context);
    await context.addInitScript((value) => { localStorage.setItem("noyau:lang", "en"); localStorage.setItem("noyau:theme", value); }, theme);
    const { activeProfileId } = await noyau.api(context, "GET", "/api/profiles");
    await noyau.api(context, "PATCH", `/api/profiles/${activeProfileId}`, { theme });
    return context;
  };
  // Opens one tab of the plugin on the project.
  const openTab = async (context, tab) => {
    const page = await context.newPage();
    // Noyau shows a claimed comment over every page: put it aside, as a person would.
    await page.addLocatorHandler(page.getByTestId("comment-action-hide"), (button) => button.click());
    const errors = [];
    // The scripts above also run in the frame, which has no localStorage. The plugin itself never uses it.
    page.on("pageerror", (error) => { if (!error.message.includes("localStorage")) errors.push(error.message); });
    await page.goto(`${noyau.url}/?view=${encodeURIComponent("plugin:social-copy/social")}`);
    const element = page.locator("iframe.nyplug-frame");
    await expect(element).toBeVisible();
    const frame = page.frameLocator("iframe.nyplug-frame");
    await pickProject(frame, name);
    await frame.getByRole("tab", { name: tab }).click();
    return { page, frame, errors, document: await (await element.elementHandle()).contentFrame() };
  };
  const folder = rootPath || path.join(noyau.directory, name.toLowerCase());
  for (const [name, text] of Object.entries(files || {})) { await fs.mkdir(path.dirname(path.join(folder, name)), { recursive: true }); await fs.writeFile(path.join(folder, name), text); }
  const context = await open();
  const { project } = await noyau.api(context, "POST", "/api/projects", { name, rootPath: folder });
  const { preview } = await noyau.api(context, "POST", "/api/plugins/install/preview", { kind: "folder", path: zernio.plugin });
  await noyau.api(context, "POST", "/api/plugins/install/confirm", { token: preview.token, acceptedPermissions: PERMISSIONS.map((permission) => (permission === "network:api.zernio.com" ? "network:127.0.0.1" : permission)) });
  await noyau.api(context, "PATCH", "/api/plugins/social-copy", { enabled: true, availability: "members" });
  await context.close();
  // Connects the fake service and links its two accounts to the project.
  const link = async () => {
    const admin = await open();
    const route = (name) => `/api/plugins/social-copy/routes/${name}`;
    await noyau.api(admin, "PUT", route("connections/zernio"), { key: KEY });
    await noyau.api(admin, "POST", route("accounts"), { project: project.id, items: [{ network: "instagram", handle: "atlas.app", links: { zernio: "acc-instagram" } }, { network: "x", handle: "atlas_hq", links: { zernio: "acc-x" } }] });
    await admin.close();
  };
  return { noyau, zernio, ai, project, open, openTab, link, stop };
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
