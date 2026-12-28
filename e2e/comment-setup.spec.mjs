// The Comments tab when a project has to be set up: states, checks in a made-up Chrome, accounts, the round. Nothing real is opened.
import path from "node:path";
import { pathToFileURL } from "node:url";
import { expect, test } from "@playwright/test";
import { auditUi, LOOKS, startSocial, wholeShot } from "./harness.mjs";

const { startFakeChrome } = await import(pathToFileURL(path.join(process.env.NOYAU_DIR || process.cwd(), "e2e/helpers/fake-chrome.mjs")).href);
const SHOTS = process.env.SOCIAL_SHOTS;
const PROFILES = { instagram: (name) => `https://www.instagram.com/${name}/`, facebook: (name) => `https://www.facebook.com/${name}`, reddit: (name) => `https://www.reddit.com/user/${name}/`, youtube: (name) => `https://www.youtube.com/@${name}` };
const LOGIN = { instagram: "https://www.instagram.com/accounts/login/", facebook: "https://www.facebook.com/login/", reddit: "https://www.reddit.com/login/", youtube: "https://accounts.google.com/signin" };

function show(url, chrome) {
  const network = Object.keys(PROFILES).find((id) => url.includes(id));
  const name = chrome.signedIn[network];
  if (!name) return { url: LOGIN[network] || url };
  if (network === "instagram") return { url: "https://www.instagram.com/accounts/edit/", controls: [{ label: "Profile", href: PROFILES.instagram(name) }] };
  return { url: PROFILES[network](name) };
}

test.describe.configure({ mode: "serial" });
let social;
let chrome;
let admin;
const base = () => `/api/projects/${social.project.id}/comments`;
const read = async (id) => (await social.noyau.api(admin, "GET", base())).networks.find((network) => network.id === id);

test.beforeAll(async ({ browser }) => {
  test.setTimeout(120_000);
  social = await startSocial(browser, { name: "Acmevote", files: { "README.md": "# Acmevote\nPolls for communities." } });
  admin = await social.open();
  await social.noyau.api(admin, "POST", "/api/plugins/social-copy/routes/accounts", { project: social.project.id, items: [{ network: "tiktok", handle: "acmevote.community.polls" }] });
  const playbooks = `/api/projects/${social.project.id}/playbooks`;
  const { run } = await social.noyau.api(admin, "POST", playbooks, { playbookId: "useful-comments" });
  await social.noyau.api(admin, "POST", `${playbooks}/${run.id}/launch`, { founderLanguage: "en" });
  const put = (network, body) => social.noyau.api(admin, "PUT", `${base()}/networks/${network}`, body);
  await put("youtube", { isOn: true, handle: "acmevote", mode: "auto", confirmConsent: true });
  await put("instagram", { isOn: true, handle: "acmevote.cc", mode: "browserAuto", confirmRisk: true, ownAnswersOn: true, ownMode: "auto", confirmOwnConsent: true });
  await put("facebook", { isOn: true, handle: "Acmevote", mode: "browserAuto", confirmRisk: true, ownAnswersOn: true, ownMode: "auto", confirmOwnConsent: true });
  await put("x", { isOn: true, handle: "acmevote", mode: "copy" });
  chrome = await startFakeChrome({ noyau: social.noyau, context: admin, show });
  Object.assign(chrome.signedIn, { instagram: "acmevote.cc", reddit: "acme_dev", youtube: "acmevote" });
});
test.afterAll(async () => { chrome?.stop(); await admin?.close(); await social?.stop(); });

const row = (frame, id) => frame.getByTestId(`cmt-net-${id}`);

test("first look: sorted, all closed, one state and one step each, at 1280 and 390 px, dark and light", async () => {
  test.setTimeout(240_000);
  for (const look of LOOKS) {
    const context = await social.open(look);
    const view = await social.openTab(context, "Comments", "Acmevote");
    const { page, frame, document } = view;
    await expect(frame.getByTestId("cmt-networks")).toBeVisible({ timeout: 20_000 });
    const names = await frame.locator("[data-testid=cmt-networks] .cmt-net-name").allTextContents();
    expect(names, look.name).toEqual(["YouTube", "Instagram", "Facebook", "X", "TikTok"]);
    await expect(frame.locator("[data-testid=cmt-networks] [aria-expanded=true]")).toHaveCount(0);
    await expect(row(frame, "youtube")).toContainText("To do");
    await expect(row(frame, "youtube").getByRole("button", { name: "Use my computer instead" })).toBeVisible();
    await expect(row(frame, "instagram").getByRole("button", { name: "Check setup" })).toBeVisible();
    await expect(row(frame, "x")).toContainText("By hand");
    await expect(row(frame, "x")).not.toContainText("Ready");
    await expect(row(frame, "x").getByRole("button", { name: "Use my computer instead" }), "by hand, the computer is offered").toBeVisible();
    await expect(row(frame, "tiktok").getByRole("button", { name: /^Use @acmevote\.community/ })).toBeVisible();
    await expect(frame.getByTestId("cmt-round")).toContainText(/Next round: (today|tomorrow) at/);
    expect(await auditUi(document, {}), look.name).toEqual([]);
    const tabs = frame.getByRole("tablist");
    expect((await tabs.boundingBox()).height, "the tabs take one line").toBeLessThan(50);
    await expect(frame.getByRole("tab", { name: "Comments" })).toBeInViewport({ ratio: 1 });
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `setup-first-${look.name}.png`) });
    if (look.width === 1280) {
      const bottom = await frame.getByTestId("cmt-networks").evaluate((node) => node.getBoundingClientRect().bottom);
      const top = await page.locator("iframe.nyplug-frame").evaluate((node) => node.getBoundingClientRect().top);
      expect(top + bottom, "the whole list fits a 1280x800 screen").toBeLessThanOrEqual(800);
    }
    // Every row opens and closes with the keyboard, and stays readable open.
    await frame.getByRole("button", { name: /^No account yet/ }).press("Enter");
    for (const id of ["youtube", "instagram", "reddit"]) await row(frame, id).locator(".cmt-net-toggle").press("Enter");
    await expect(row(frame, "youtube")).toContainText("Set to the official YouTube API, which is not connected");
    await expect(row(frame, "reddit")).toContainText("Sign in yourself in your browser");
    expect(await auditUi(document, {}), `open ${look.name}`).toEqual([]);
    await wholeShot(view, `setup-open-${look.name}`);
    expect(view.errors).toEqual([]);
    await context.close();
  }
});

test("each button does its step: check, sign in then check again, connect, my computer instead", async () => {
  test.setTimeout(180_000);
  const context = await social.open({ width: 1280 });
  const view = await social.openTab(context, "Comments", "Acmevote");
  const { page, frame } = view;
  const dialog = page.getByRole("dialog");
  const shot = async (name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `setup-window-${name}.png`) }); expect(await auditUi(page, { scope: ".ny-modal" }), name).toEqual([]); };

  await row(frame, "instagram").getByRole("button", { name: "Check setup" }).click();
  await expect(dialog).toContainText("Your browser is signed in as @acmevote.cc: the account of this project.", { timeout: 20_000 });
  await shot("match");
  await dialog.getByRole("button", { name: "Done" }).click();
  // The founder's own settings: comments on the computer, answers on an API that was never connected.
  await expect(row(frame, "instagram")).toContainText("Ready");
  await expect(row(frame, "instagram")).toContainText("Answers: official API not connected");
  await expect(row(frame, "instagram")).not.toContainText("Connect API");
  expect(chrome.log.filter(([kind]) => kind === "close").length, "a checked page is closed").toBe(1);

  // Signed out: the page is left open for the person, who signs in there; then the same button reads it again.
  await row(frame, "facebook").getByRole("button", { name: "Check setup" }).click();
  await expect(dialog).toContainText("Nobody is signed in to Facebook.", { timeout: 20_000 });
  await shot("signed-out");
  chrome.signedIn.facebook = "other.brand";
  await dialog.getByRole("button", { name: "Check again" }).click();
  await expect(dialog).toContainText("Your browser is signed in as @other.brand, and this project uses @Acmevote.", { timeout: 40_000 });
  await shot("other-account");
  await dialog.getByRole("button", { name: "Close" }).last().click();
  await expect(row(frame, "facebook")).toContainText("Another account is signed in");

  // No account: read in Chrome, and kept only after a yes.
  await frame.getByRole("button", { name: /^No account yet/ }).click();
  await row(frame, "reddit").getByRole("button", { name: "Connect Reddit" }).click();
  await expect(dialog).toContainText("Use u/acme_dev for this project?", { timeout: 20_000 });
  expect((await read("reddit")).handle).toBe("");
  await shot("use-account");
  await dialog.getByRole("button", { name: "Use u/acme_dev" }).click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(async () => (await read("reddit")).handle).toBe("acme_dev");

  await row(frame, "instagram").locator(".cmt-net-toggle").click();
  // Answers under our own posts: the computer needs no API either, and Noyau's window asks for them alone.
  await row(frame, "instagram").getByRole("button", { name: "Use my computer instead" }).click();
  await expect(dialog).toContainText("Automatic, on your computer", { timeout: 20_000 });
  await shot("own-computer");
  expect((await read("instagram")).ownMode).toBe("auto");
  await dialog.getByRole("checkbox").check();
  await dialog.getByRole("button", { name: "Allow" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(row(frame, "instagram")).not.toContainText("official API not connected");
  expect((await read("instagram")).ownMode).toBe("browserAuto");

  // The official API was never connected: the computer instead, allowed in Noyau's window, then checked.
  await row(frame, "youtube").getByRole("button", { name: "Use my computer instead" }).click();
  await expect(dialog).toContainText("Automatic, on your computer", { timeout: 20_000 });
  await shot("computer");
  expect((await read("youtube")).mode).toBe("auto");
  await dialog.getByRole("checkbox").check();
  await dialog.getByRole("button", { name: "Allow" }).click();
  await expect(dialog).toHaveCount(0);
  expect((await read("youtube")).mode).toBe("browserAuto");
  await expect(row(frame, "youtube").getByRole("button", { name: "Check setup" })).toBeVisible();

  expect(chrome.log.filter(([kind]) => ["type", "press", "fill", "upload"].includes(kind)), "nothing was typed").toEqual([]);
  expect(view.errors).toEqual([]);
  await context.close();
});

test("without the extension, the window says the mouse will move, waits for the click, and Stop ends the reading", async () => {
  const context = await social.open({ width: 1280 });
  const checks = [];
  await context.route("**/api/projects/*/comments", async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const response = await route.fetch();
    return route.fulfill({ response, json: JSON.parse((await response.text()).replaceAll('"chromeWay":"extension"', '"chromeWay":"screen"')) });
  });
  const answer = { check: { outcome: "match", seen: "acmevote", inSwitcher: false } };
  await context.route("**/comments/networks/*/check", (route) => { checks.push(route.request()); return checks.length > 1 ? route.fulfill({ json: answer }) : undefined; });
  const view = await social.openTab(context, "Comments", "Acmevote");
  const dialog = view.page.getByRole("dialog");
  await row(view.frame, "x").locator(".cmt-net-toggle").click();
  await row(view.frame, "x").getByRole("button", { name: "Read the account in my browser" }).click();
  await expect(dialog).toContainText("The mouse will move by itself for a few seconds.", { timeout: 20_000 });
  expect(checks, "nothing starts before the click").toHaveLength(0);
  expect(await auditUi(view.page, { scope: ".ny-modal" })).toEqual([]);
  if (SHOTS) await view.page.screenshot({ path: path.join(SHOTS, "setup-window-moves.png") });
  await dialog.getByRole("button", { name: "Start" }).click();
  await expect.poll(() => checks.length).toBe(1);
  await dialog.getByRole("button", { name: "Stop" }).click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(() => checks[0].failure()?.errorText || "", { message: "the reading is cut" }).toContain("ERR_ABORTED");
  await row(view.frame, "x").getByRole("button", { name: "Read the account in my browser" }).click();
  await dialog.getByRole("button", { name: "Start" }).click();
  await expect(dialog).toContainText("The page stays open in your browser: close it when you want.");
  expect(await auditUi(view.page, { scope: ".ny-modal" })).toEqual([]);
  if (SHOTS) await view.page.screenshot({ path: path.join(SHOTS, "setup-window-stays-open.png") });
  await context.close();
});

const MISSING = {
  screenHelper: { action: "computer", text: "Helper app not installed", sentence: "Computer control needs its helper app on this Mac.", message: "Screen control needs its helper app on this Mac: install it in Settings > Agents, or run noyau screen-helper install." },
  screenPermission: { action: "computer", text: "Computer permission missing", message: "The screen helper has no permission yet for Screen Recording: allow it in System Settings." },
  screenOff: { action: "computer", text: "Computer control is off", message: "Computer control is turned off: turn it on first." },
  screenUnavailable: { action: null, text: "This computer cannot be used", message: "This computer has no screen session Noyau can control." },
};

test("the computer first: each missing piece is named, leads to its setting, and never asks for Chrome", async () => {
  test.setTimeout(180_000);
  const { networks, ...rest } = await social.noyau.api(admin, "GET", base());
  test.skip(!("computerMissing" in rest), "This Noyau is older than these codes and never sends them");
  const ids = networks.filter(({ mode, isOn }) => isOn && mode === "browserAuto").map(({ id }) => id);
  expect(ids).toEqual(expect.arrayContaining(["instagram", "facebook"]));
  for (const look of LOOKS) {
    const context = await social.open(look);
    let code = "screenHelper";
    // Which piece is missing depends on the computer: only that answer is made up.
    await context.route("**/api/plugins/*/routes/comments?*", async (route) => {
      const response = await route.fetch();
      const view = await response.json();
      const { action, message } = MISSING[code];
      const setup = { state: "todo", code, action: "check", step: action, alsoAction: "chrome", message, kind: "others", kinds: { others: { state: "todo", code, action: "check", step: action, alsoAction: "chrome", message } } };
      return route.fulfill({ response, json: { ...view, chromeWay: null, networks: view.networks?.map((network) => (ids.includes(network.id) ? { ...network, setup } : network)) } });
    });
    for (code of look === LOOKS[0] ? Object.keys(MISSING) : ["screenHelper", "screenUnavailable"]) {
      const view = await social.openTab(context, "Comments", "Acmevote");
      const { page, frame, document } = view;
      const instagram = row(frame, "instagram");
      await expect(instagram).toContainText(MISSING[code].text, { timeout: 20_000 });
      await expect(instagram).not.toContainText("Chrome");
      await expect(instagram.getByRole("button", { name: "Set up computer control" })).toHaveCount(MISSING[code].action ? 1 : 0);
      expect(await auditUi(document, {}), `${code} ${look.name}`).toEqual([]);
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `missing-${code}-${look.name}.png`) });
      await instagram.locator(".cmt-net-toggle").click();
      await expect(frame.getByTestId("cmt-step-instagram")).toContainText(MISSING[code].sentence || MISSING[code].message);
      await expect(instagram).not.toContainText("noyau screen-helper install");
      await expect(frame.getByTestId("cmt-step-instagram").getByRole("button", { name: "Use Noyau for Chrome" })).toBeVisible();
      await expect(instagram.getByRole("button", { name: "Read the account in my browser" }), "nothing can be read yet").toHaveCount(0);
      expect(await auditUi(document, {}), `${code} open ${look.name}`).toEqual([]);
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `missing-${code}-open-${look.name}.png`) });
      if (MISSING[code].action && look === LOOKS[0]) {
        await instagram.getByRole("button", { name: "Set up computer control" }).click();
        await expect.poll(() => page.url()).toContain("section=agents&setup=computer");
      }
      expect(view.errors).toEqual([]);
      await page.close();
    }
    await context.close();
  }
});

test("X by hand: the computer is offered, Noyau's window shows its risk, and nothing switches before the yes", async () => {
  const context = await social.open({ width: 1280 });
  const view = await social.openTab(context, "Comments", "Acmevote");
  const { page, frame } = view;
  const dialog = page.getByRole("dialog");
  await row(frame, "x").getByRole("button", { name: "Use my computer instead" }).click();
  await expect(dialog).toContainText("Automatic, on your computer", { timeout: 20_000 });
  expect(await auditUi(page, { scope: ".ny-modal" })).toEqual([]);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "x-window.png") });
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
  expect((await read("x")).mode).toBe("copy");
  await page.waitForTimeout(5_200);
  await row(frame, "x").getByRole("button", { name: "Use my computer instead" }).click();
  await dialog.getByRole("checkbox").first().check();
  await dialog.getByRole("button", { name: "Allow" }).click();
  await expect(dialog).toHaveCount(0);
  expect((await read("x")).mode).toBe("browserAuto");
  await social.noyau.api(admin, "PUT", `${base()}/networks/x`, { mode: "copy" });
  expect(view.errors).toEqual([]);
  await context.close();
});

test("a round now: says what leaves alone, starts once, and the time is changed in Noyau", async () => {
  test.setTimeout(120_000);
  const context = await social.open({ width: 1280 });
  const view = await social.openTab(context, "Comments", "Acmevote");
  const { page, frame } = view;
  const dialog = page.getByRole("dialog");
  await frame.getByTestId("cmt-pause-btn").click();
  await expect(frame.getByTestId("cmt-round-now")).toBeDisabled();
  await expect(frame.getByTestId("cmt-round")).toContainText("resume them first");
  await frame.getByTestId("cmt-pause-btn").click();
  await frame.getByTestId("cmt-round-now").click();
  await expect(dialog).toContainText("Leaves by itself: Instagram, Instagram answers.");
  await expect(dialog).toContainText("Only prepared, you send it: X.");
  expect(await auditUi(page, { scope: ".ny-modal" })).toEqual([]);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "setup-window-round.png") });
  await page.waitForTimeout(700);
  await dialog.getByRole("button", { name: "Start the round" }).dblclick();
  await expect(dialog).toHaveCount(0, { timeout: 30_000 });
  await expect(frame.getByTestId("cmt-round")).toContainText(/starting|in progress/);
  await expect(frame.getByTestId("cmt-round-now")).toBeDisabled();
  const { tasks } = await social.noyau.api(admin, "GET", "/api/automations");
  expect(tasks.filter((task) => task.lastRun).length).toBe(1);
  await page.waitForTimeout(5_200);
  await frame.getByRole("button", { name: "Change the time" }).click();
  await expect.poll(() => page.url()).toContain("section=automations");
  expect(view.errors).toEqual([]);
  await context.close();
});
