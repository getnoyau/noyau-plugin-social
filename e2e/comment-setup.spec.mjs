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
    await expect(row(frame, "reddit")).toContainText("Sign in yourself in Chrome");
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
  await expect(dialog).toContainText("Chrome is signed in as @acmevote.cc: the account of this project.", { timeout: 20_000 });
  await shot("match");
  await dialog.getByRole("button", { name: "Done" }).click();
  // The founder's own settings: comments on the computer, answers on an API that was never connected.
  await expect(row(frame, "instagram")).toContainText("Ready");
  await expect(row(frame, "instagram")).toContainText("Answers: not available yet");
  await expect(row(frame, "instagram")).not.toContainText("Connect API");
  expect(chrome.log.filter(([kind]) => kind === "close").length, "a checked page is closed").toBe(1);

  // Signed out: the page is left open for the person, who signs in there; then the same button reads it again.
  await row(frame, "facebook").getByRole("button", { name: "Check setup" }).click();
  await expect(dialog).toContainText("Nobody is signed in to Facebook.", { timeout: 20_000 });
  await shot("signed-out");
  chrome.signedIn.facebook = "other.brand";
  await dialog.getByRole("button", { name: "Check again" }).click();
  await expect(dialog).toContainText("Chrome is signed in as @other.brand, and this project uses @Acmevote.", { timeout: 40_000 });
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
  // No API needed: the computer answers alone once the person allows it in Noyau's window.
  await row(frame, "instagram").getByRole("button", { name: "Use my computer instead" }).click();
  await expect(dialog).toContainText("under your own posts", { timeout: 20_000 });
  await shot("own-computer");
  expect((await read("instagram")).ownMode).toBe("auto");
  await dialog.getByRole("checkbox", { name: /^(?!I allow rounds)/ }).check();
  await dialog.getByRole("button", { name: "Allow" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(row(frame, "instagram")).not.toContainText("not available yet");
  expect((await read("instagram")).ownMode).toBe("browserAuto");

  // The official API was never connected: the computer instead, allowed in Noyau's window, then checked.
  await row(frame, "youtube").getByRole("button", { name: "Use my computer instead" }).click();
  await expect(dialog).toContainText("Automatic, on your computer", { timeout: 20_000 });
  await shot("computer");
  expect((await read("youtube")).mode).toBe("auto");
  await dialog.getByRole("checkbox", { name: /^(?!I allow rounds)/ }).check();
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
  await row(view.frame, "x").getByRole("button", { name: "Read the account in Chrome" }).click();
  await expect(dialog).toContainText("The mouse will move by itself for a few seconds.", { timeout: 20_000 });
  expect(checks, "nothing starts before the click").toHaveLength(0);
  expect(await auditUi(view.page, { scope: ".ny-modal" })).toEqual([]);
  if (SHOTS) await view.page.screenshot({ path: path.join(SHOTS, "setup-window-moves.png") });
  await dialog.getByRole("button", { name: "Start" }).click();
  await expect.poll(() => checks.length).toBe(1);
  await dialog.getByRole("button", { name: "Stop" }).click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(() => checks[0].failure()?.errorText || "", { message: "the reading is cut" }).toContain("ERR_ABORTED");
  await row(view.frame, "x").getByRole("button", { name: "Read the account in Chrome" }).click();
  await dialog.getByRole("button", { name: "Start" }).click();
  await expect(dialog).toContainText("The page stays open in your Chrome: close it when you want.");
  expect(await auditUi(view.page, { scope: ".ny-modal" })).toEqual([]);
  if (SHOTS) await view.page.screenshot({ path: path.join(SHOTS, "setup-window-stays-open.png") });
  await context.close();
});

test("the way used now is said; undecided, each network leads to Noyau's own question", async () => {
  test.setTimeout(120_000);
  const today = await social.open(LOOKS[0]);
  const answered = today.waitForEvent("response", (response) => /\/routes\/comments\?|\/projects\/[^/]+\/comments$/.test(response.url()) && response.ok());
  const first = await social.openTab(today, "Comments", "Acmevote");
  const isSaid = "screenState" in (await (await answered).json());
  await expect(first.frame.getByTestId("cmt-networks")).toBeVisible({ timeout: 20_000 });
  await expect(first.frame.getByTestId("cmt-way"), "an older Noyau does not say it: no line").toHaveCount(isSaid ? 1 : 0);
  await today.close();
  test.skip(!isSaid, "This Noyau is older than the choice of the way");
  const undecided = { state: "todo", code: "screenUndecided", action: "allowScreen", message: "Nobody has chosen yet for this project.", kind: "others" };
  for (const look of LOOKS) {
    const context = await social.open(look);
    let shown = { chromeWay: null, screenState: "undecided" };
    const asWanted = (view) => ({ ...view, ...shown, networks: view.networks?.map((network) => (network.id === "instagram" && shown.screenState === "undecided" ? { ...network, setup: undecided } : network)) });
    const rewrite = async (route) => { const response = await route.fetch(); return route.fulfill({ response, json: asWanted(await response.json()) }); };
    await context.route("**/api/plugins/*/routes/comments?*", rewrite);
    await context.route("**/api/projects/*/comments", (route) => (route.request().method() === "GET" ? rewrite(route) : route.continue()));
    const { page, frame, document } = await social.openTab(context, "Comments", "Acmevote");
    await expect(frame.getByTestId("cmt-way")).toContainText("Computer control is not decided yet", { timeout: 20_000 });
    await expect(row(frame, "instagram")).toContainText("Computer control not decided yet");
    expect(await auditUi(document, {}), look.name).toEqual([]);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `setup-undecided-${look.name}.png`) });
    if (look === LOOKS[0]) {
      await row(frame, "instagram").getByRole("button", { name: "Allow computer control" }).click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toContainText("Allow computer control for this project?", { timeout: 20_000 });
      await expect(dialog.getByRole("button", { name: "Allow and start the check" })).toBeVisible();
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "setup-window-allow-screen.png") });
      await dialog.getByRole("button", { name: "Cancel" }).click();
    }
    shown = { chromeWay: "screen", screenState: "on" };
    const again = await social.openTab(context, "Comments", "Acmevote");
    await expect(again.frame.getByTestId("cmt-way")).toContainText("Used now: Computer control", { timeout: 20_000 });
    expect(await auditUi(again.document, {}), `screen ${look.name}`).toEqual([]);
    await context.close();
  }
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
