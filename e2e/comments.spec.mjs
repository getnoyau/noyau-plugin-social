// Comments tab in Social: queue, history, account list, modes allowed in Noyau's own window, daily numbers, API and start, audited at 1280 and 390 px, dark and light.
import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";
import { expect, test } from "@playwright/test";
import { auditUi, LOOKS, pickProject, startSocial, wholeShot } from "./harness.mjs";

const exec = promisify(execFile);
const NOYAU_DIR = process.env.NOYAU_DIR || process.cwd();
const CLI = path.join(NOYAU_DIR, "scripts/noyau-comments.mjs");
// Before 0.368 Noyau read no account at a claim, and has no made-up Chrome to answer for it.
const { startFakeChrome } = await import(path.join(NOYAU_DIR, "e2e/helpers/fake-chrome.mjs")).catch(() => ({}));

test.describe.configure({ mode: "serial" });
let social;
let commentAgentId;

async function cli(agentId, args) {
  const { stdout } = await exec(process.execPath, [CLI, ...args], {
    cwd: social.noyau.directory,
    env: { ...process.env, NOYAU_DATA_DIR: social.noyau.directory, NOYAU_API_URL: social.noyau.url, NOYAU_SESSION_ID: agentId },
  });
  return stdout;
}

async function seedRefusedHistory(agentId, count) {
  const script = `
    import { client } from ${JSON.stringify(path.join(NOYAU_DIR, "scripts/noyau-playbook.mjs"))};
    const api = await client();
    const recent = new Date(Date.now() - 3600000).toISOString();
    for (let i = 0; i < ${count}; i++) {
      await api("/api/agent/comments/cards", {
        method: "POST",
        body: JSON.stringify({
          network: "youtube",
          url: "https://www.youtube.com/watch?v=bulkHist" + i,
          author: "Channel" + i,
          title: "Bulk video " + i,
          publishedAt: recent,
          score: 40,
          reason: "Below threshold to populate history pagination test.",
          text: "Bulk history entry number " + i + " with enough words to pass length checks.",
        }),
      });
    }
  `;
  await exec(process.execPath, ["--input-type=module", "-e", script], {
    cwd: social.noyau.directory,
    env: { ...process.env, NOYAU_DATA_DIR: social.noyau.directory, NOYAU_API_URL: social.noyau.url, NOYAU_SESSION_ID: agentId },
  });
}

test.beforeAll(async ({ browser }) => {
  test.setTimeout(120_000);
  social = await startSocial(browser, {
    files: {
      "README.md": [
        "# Atlas",
        "Runs on Linux and macOS.",
        "Threads: https://www.threads.net/@atlas_threads",
      ].join("\n"),
    },
  });
  const admin = await social.open();
  // Add 2 X accounts in Social for this project so X demonstrates "several known accounts" in the dropdown.
  await social.noyau.api(admin, "POST", "/api/plugins/social-copy/routes/accounts", {
    project: social.project.id,
    items: [
      { network: "x", handle: "atlas_x_main" },
      { network: "x", handle: "atlas_x_dev" },
    ],
  });
  const base = `/api/projects/${social.project.id}/playbooks`;
  const { run } = await social.noyau.api(admin, "POST", base, { playbookId: "useful-comments" });
  await social.noyau.api(admin, "POST", `${base}/${run.id}/launch`, { founderLanguage: "en" });
  commentAgentId = Object.values((await social.noyau.api(admin, "GET", `${base}/${run.id}`)).agentIds)[0];

  // YouTube: copy on others' posts + copy on own posts.
  await social.noyau.api(admin, "PUT", `/api/projects/${social.project.id}/comments/networks/youtube`, { isOn: true, handle: "@atlas_yt", mode: "copy", dailyMax: 2, ownAnswersOn: true, ownMode: "copy", ownDailyMax: 20 });
  // Instagram: browserAuto (so we can put one real card in "sending" state via claim!).
  await social.noyau.api(admin, "PUT", `/api/projects/${social.project.id}/comments/networks/instagram`, { isOn: true, handle: "@atlas_ig", mode: "browserAuto", confirmRisk: true, dailyMax: 2 });
  // Facebook: ownMode kept in Automatic while off + handle changed while off -> turning on from Social MUST ask for consent in Noyau!
  await social.noyau.api(admin, "PUT", `/api/projects/${social.project.id}/comments/networks/facebook`, { isOn: false, handle: "atlas_fb", ownAnswersOn: true, ownMode: "auto", confirmOwnConsent: true });
  await social.noyau.api(admin, "PUT", `/api/projects/${social.project.id}/comments/networks/facebook`, { ownAnswersOn: false });
  await social.noyau.api(admin, "PUT", `/api/projects/${social.project.id}/comments/networks/facebook`, { handle: "atlas_fb_new" });

  // Seed 2 waiting comments (YouTube + Instagram), then claim the Instagram one so it is in status "sending".
  const recent = new Date(Date.now() - 3_600_000).toISOString();
  await cli(commentAgentId, ["start"]);
  await cli(commentAgentId, [
    "propose", "--network", "youtube", "--url", "https://www.youtube.com/watch?v=socVid1",
    "--author", "DevChannel", "--title", "How to split CI caches across worktrees", "--published", recent,
    "--score", "92", "--reason", "Directly about CI cache isolation.",
    "--text", "Splitting the build cache per worktree stopped our parallel runs from overwriting each other.",
  ]);
  await cli(commentAgentId, [
    "propose", "--network", "instagram", "--url", "https://www.instagram.com/reel/SocReel1/",
    "--author", "IndieBuilder", "--title", "Keeping daily devlogs lightweight", "--published", recent,
    "--score", "85", "--reason", "Practical workflow question.",
    "--text", "Recording a 60-second clip right after each commit kept our updates consistent every week.",
  ]);
  const snapshot = await social.noyau.api(admin, "GET", `/api/projects/${social.project.id}/comments`);
  const igCard = snapshot.queue.find((card) => card.network === "instagram");
  const chrome = await startFakeChrome?.({ noyau: social.noyau, context: admin, show: () => ({ url: "https://www.instagram.com/accounts/edit/", controls: [{ label: "Profile", href: "https://www.instagram.com/atlas_ig/" }] }) });
  await expect(async () => { await cli(commentAgentId, ["claim", igCard.id]); }).toPass({ timeout: 40_000 });
  await chrome?.unpair();
  await cli(commentAgentId, ["end", "--found", "4", "--dropped", "2"]);
  await admin.close();
});

test.afterAll(async () => { await social?.stop(); });

// A comment held by the spacing, as a Noyau that says the reason gives it: older ones only give the time.
async function waitingOnX(context) {
  const sent = [];
  await context.route(/\/routes\/comments\?/, async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    const now = Date.now();
    data.queue = [...data.queue, { id: "cc_0000000000aa", network: "x", account: "atlas_x_main", mode: "copy", status: "ready", author: "devchannel", title: "How do you split CI caches?", url: "https://x.com/devchannel/status/1234567890123456789", reason: "A question about CI caches.", text: "One cache per worktree ended our conflicts.", createdAt: now, wait: { code: "wait", until: now + 20 * 60_000, reason: "spacing", canPostAnyway: true } }];
    await route.fulfill({ response, json: data });
  });
  await context.route(/\/routes\/comments\/cards\/cc_0000000000aa\/open/, async (route) => { sent.push(route.request().postDataJSON()); await route.fulfill({ status: 409, json: { error: "Made-up refusal." } }); });
  return sent;
}

// Every network starts closed; those without an account are inside one closed group.
async function openRow(frame, id) {
  const row = frame.getByTestId(`cmt-net-${id}`);
  if (!(await row.count())) await frame.getByRole("button", { name: /^No account yet/ }).click();
  await row.locator(".cmt-net-toggle").click();
  return row;
}

test("Comments tab: accounts, modes shown, sending card without actions, daily numbers, pause, edit, open and publish, a switch that needs a consent", async () => {
  const context = await social.open({ width: 1280, theme: "noyau" });
  const view = await social.openTab(context, "Comments");
  const { frame, errors } = view;
  // An older Noyau (0.365) says no state and has no window that reads the account in Chrome: there the name is typed on the row.
  const { networks: known } = await social.noyau.api(context, "GET", `/api/projects/${social.project.id}/comments`);
  const isOlder = !known[0].setup;

  await expect(frame.getByTestId("social-comments-tab")).toBeVisible({ timeout: 20_000 });
  await expect(frame.getByTestId("cmt-net-youtube")).not.toContainText("max");

  await expect(frame.locator("[data-testid=cmt-networks] [aria-expanded=true]")).toHaveCount(0);
  for (const id of ["youtube", "instagram", "facebook", "threads", "x"]) await openRow(frame, id);
  // The mode of an open row is visible before ticking or clicking Save (Facebook answers stay on the API while off).
  await expect(frame.getByTestId("cmt-mode-youtube")).toContainText("Copy + open");
  await expect(frame.getByTestId("cmt-own-mode-facebook")).toContainText("Official API, automatic (advanced)");
  await expect(frame.getByTestId("cmt-mode-instagram")).toContainText("Automatic, on your computer");

  // Account picker cases:
  // - One known account (Threads from README): pre-selected already while network stays OFF!
  await expect(frame.getByTestId("cmt-net-threads").getByRole("combobox", { name: "Threads account" })).toContainText("@atlas_threads · Found in project files");
  await expect(frame.getByLabel("Threads comments on others' posts")).not.toBeChecked();
  // - Saved handle no longer in Social/files (Facebook atlas_fb_new): kept shown and selected as Saved!
  await expect(frame.getByTestId("cmt-net-facebook").getByRole("combobox", { name: "Facebook account" })).toContainText("@atlas_fb_new · Saved");
  // - Several known accounts (X: atlas_x_main + atlas_x_dev in Social): dropdown + Another account opens text field!
  const xPicker = frame.getByTestId("cmt-net-x").getByRole("combobox", { name: "X account" });
  await expect(xPicker).toContainText("Choose an account");
  await xPicker.click();
  await expect(frame.getByRole("option", { name: "@atlas_x_main · Social" })).toBeVisible();
  await expect(frame.getByRole("option", { name: "@atlas_x_dev · Social" })).toBeVisible();
  await frame.getByRole("option", { name: "Another account" }).click();
  await expect(frame.getByLabel("X other account")).toBeVisible();
  await xPicker.click();
  await frame.getByRole("option", { name: "@atlas_x_main · Social" }).click();
  await expect(xPicker).toContainText("@atlas_x_main · Social");
  // - None (TikTok): connected in Chrome first, a typed name is the second way.
  const tiktok = await openRow(frame, "tiktok");
  await expect(tiktok.getByRole("button", { name: "Connect TikTok", exact: true })).toHaveCount(isOlder ? 0 : 1);
  await expect(tiktok).toContainText(isOlder ? "No TikTok account found for this project yet." : "Sign in yourself in your browser.");
  if (isOlder) for (const id of ["youtube", "facebook"]) await expect(frame.getByTestId(`cmt-net-${id}`)).not.toContainText(/To do|Ready|Check setup/);

  // - None (Reddit): typed on the row and saved, while the network stays OFF.
  const reddit = await openRow(frame, "reddit");
  if (!isOlder) {
    await expect(reddit.getByRole("textbox")).toHaveCount(0);
    await reddit.getByRole("button", { name: "Type the name instead" }).click();
    await expect(reddit).toContainText("A typed name is not checked");
  }
  await expect(reddit.getByRole("button", { name: "Save" })).toHaveCount(0);
  await reddit.getByRole("textbox", { name: "Reddit account" }).fill("u/atlas_dev");
  await reddit.getByRole("button", { name: "Save" }).click();
  await expect(reddit.getByRole("combobox", { name: "Reddit account" })).toContainText("u/atlas_dev · Saved");
  await expect(frame.getByLabel("Reddit comments on others' posts")).not.toBeChecked();
  const redditSaved = (await social.noyau.api(context, "GET", `/api/projects/${social.project.id}/comments`)).networks.find((network) => network.id === "reddit");
  expect([redditSaved.handle, redditSaved.isOn, redditSaved.ownAnswersOn]).toEqual(["atlas_dev", false, false]);

  // Card in status "sending" shows "Sending…" and NO action buttons (no Send / Edit / Skip / Open and publish).
  const sendingCard = frame.locator(".cmt-card").filter({ hasText: "Keeping daily devlogs" });
  await expect(sendingCard).toContainText("Sending…");
  await expect(sendingCard.locator(".cmt-card-actions")).toHaveCount(0);
  await expect(sendingCard.getByRole("button", { name: /^(Send|Edit|Skip|Open and publish)$/ })).toHaveCount(0);

  // The daily number is the person's: advice above the usual one, never a refusal.
  const ytRow = frame.getByTestId("cmt-net-youtube");
  await frame.getByLabel("YouTube daily comments quota").fill("60");
  await expect(ytRow.getByRole("status")).toContainText("at most 48 can go out in a day");
  await frame.getByLabel("YouTube daily comments quota").fill("12");
  await expect(ytRow.getByRole("status")).toHaveText("Above 3 a day, a new account can look like spam.");
  await frame.getByLabel("YouTube daily own-post answers quota").fill("0");
  await ytRow.getByRole("button", { name: "Save" }).click();
  await expect(ytRow.getByRole("alert")).toHaveText("Enter a whole number, 1 or more.");
  await frame.getByLabel("YouTube daily own-post answers quota").fill("70");
  await ytRow.getByRole("button", { name: "Save" }).click();
  await expect(ytRow).toContainText("0/12 today");
  await expect(ytRow).toContainText("0/70 today");

  // Pause & resume directly from Social Comments tab.
  const pauseBtn = frame.getByTestId("cmt-pause-btn");
  await expect(pauseBtn).toHaveText("Pause comments");
  await pauseBtn.click();
  await expect(pauseBtn).toHaveText("Resume comments");
  await pauseBtn.click();
  await expect(pauseBtn).toHaveText("Pause comments");

  // Inline edit the waiting YouTube comment, then Open and publish -> mark Sent so History populates.
  const ytCard = frame.locator(".cmt-card").filter({ hasText: "How to split CI caches" });
  await expect(ytCard).toBeVisible();
  await ytCard.getByRole("button", { name: "Edit" }).click();
  await ytCard.getByLabel("Edit comment text").fill("Splitting the build cache per worktree stopped our parallel CI runs from fighting over locks.");
  await ytCard.getByRole("button", { name: "Save text" }).click();
  await expect(ytCard).toContainText("fighting over locks");

  // Two comments in all: nothing to filter yet.
  await expect(frame.locator(".cmt-card")).toHaveCount(2);
  await expect(frame.getByRole("group", { name: "Filter by network" })).toHaveCount(0);

  // Open and publish -> Sent -> moves from queue to History!
  await expect(ytCard).toContainText(/Your text is copied when the post opens\. Paste it/);
  // Before 0.403 Noyau opens no address of a commented post: the card says so, is ready again and nothing counts as sent.
  await ytCard.getByRole("button", { name: "Open and publish" }).click();
  const sentButton = ytCard.locator("button:enabled").getByText("Sent", { exact: true });
  const refusal = ytCard.getByRole("alert");
  await expect(sentButton.or(refusal)).toBeVisible();
  if (await refusal.count()) {
    await expect(refusal).toContainText("www.youtube.com is not in the plugin's permissions");
    await expect(ytCard.getByRole("button", { name: "Open and publish" })).toBeEnabled();
    await expect(frame.getByTestId("cmt-net-youtube")).toContainText("0/12 today");
    const { id } = (await social.noyau.api(context, "GET", `/api/projects/${social.project.id}/comments`)).queue.find((card) => card.network === "youtube");
    for (const [step, body] of [["open", {}], ["outcome", { outcome: "sent" }]]) await social.noyau.api(context, "POST", `/api/plugins/social-copy/routes/comments/cards/${id}/${step}`, { project: social.project.id, ...body });
    await frame.getByRole("button", { name: "Refresh" }).click();
  } else {
    await ytCard.getByRole("button", { name: "Sent", exact: true }).click();
  }
  await expect(frame.locator(".cmt-card")).toHaveCount(1);
  await expect(frame.locator(".cmt-history-table")).toContainText("fighting over locks");
  await expect(frame.locator(".cmt-history-table")).toContainText("Sent");

  // A Noyau that lets a person go before the spacing ends: the next comment waits, then opens all the same.
  await cli(commentAgentId, ["start"]);
  await cli(commentAgentId, ["propose", "--network", "youtube", "--url", "https://www.youtube.com/watch?v=socVid2", "--author", "OtherChannel", "--title", "Sharing a cache between runners", "--published", new Date(Date.now() - 3_600_000).toISOString(), "--score", "90", "--reason", "Directly about shared caches.", "--text", "A read-only shared cache with one writer kept our runners fast without any conflict."]);
  await cli(commentAgentId, ["end", "--found", "1", "--dropped", "0"]);
  await frame.getByRole("button", { name: "Refresh" }).click();
  const nextCard = frame.locator(".cmt-card").filter({ hasText: "Sharing a cache between runners" });
  await expect(nextCard.getByRole("button", { name: "Open and publish" })).toBeDisabled();
  const { wait } = (await social.noyau.api(context, "GET", `/api/projects/${social.project.id}/comments`)).queue.find((card) => card.network === "youtube");
  await expect(nextCard.getByRole("button", { name: "Post anyway" })).toHaveCount(wait.canPostAnyway ? 1 : 0);
  if (wait.canPostAnyway) {
    await nextCard.getByRole("button", { name: "Post anyway" }).click();
    await nextCard.getByRole("button", { name: "Not sent" }).click();
    await expect(nextCard.getByRole("button", { name: "Post anyway" })).toBeVisible();
  }
  await nextCard.getByRole("button", { name: "Skip" }).click();
  await expect(frame.locator(".cmt-card")).toHaveCount(1);

  // Facebook answers were left on Automatic for another account: turning them on opens Noyau's window, and Cancel changes nothing.
  await frame.getByLabel("Facebook answers under own posts").check();
  await frame.getByTestId("cmt-net-facebook").getByRole("button", { name: "Save" }).click();
  const dialog = view.page.getByRole("dialog");
  await expect(dialog).toContainText("Answers under your own Facebook posts");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
  const saved = await social.noyau.api(context, "GET", `/api/projects/${social.project.id}/comments`);
  expect(saved.networks.find((network) => network.id === "facebook").ownAnswersOn).toBe(false);
  // Noyau's window shows and saves the answers only; the manual comments ticked with them are saved too, by the plugin.
  await frame.getByLabel("Facebook comments on others' posts").check();
  await frame.getByTestId("cmt-net-facebook").getByRole("button", { name: "Save" }).click();
  await expect(dialog.getByRole("checkbox")).toHaveCount(1, { timeout: 15_000 });
  await expect(dialog.getByLabel("Most comments per day")).toHaveCount(0);
  await dialog.getByRole("checkbox").check();
  await dialog.getByRole("button", { name: "Allow" }).click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(async () => {
    const { networks } = await social.noyau.api(context, "GET", `/api/projects/${social.project.id}/comments`);
    const { isOn, mode, ownAnswersOn, ownMode } = networks.find((network) => network.id === "facebook");
    return [isOn, mode, ownAnswersOn, ownMode];
  }).toEqual([true, "copy", true, "auto"]);

  expect(errors).toEqual([]);
  await context.close();

  // Audit all 4 combinations with the sending card + populated history + mode badges: 1280 dark, 1280 light, 390 dark, 390 light.
  for (const look of LOOKS) {
    const ctx = await social.open(look);
    const sent = await waitingOnX(ctx);
    const v = await social.openTab(ctx, "Comments");
    await expect(v.frame.getByTestId("social-comments-tab")).toBeVisible({ timeout: 20_000 });
    await expect(v.frame.locator(".cmt-card")).toHaveCount(2);
    const held = v.frame.getByTestId("cmt-card-cc_0000000000aa");
    await expect(held).toContainText(/Available (?:tomorrow )?at .*Noyau leaves 30 minutes between two comments on X so the account does not look like spam\./);
    await expect(held).toContainText("X opens with your text already written");
    await expect(held.getByRole("button", { name: "Open and publish" })).toBeDisabled();
    expect(await auditUi(v.document, {}), look.name).toEqual([]);
    await openRow(v.frame, "youtube");
    await openRow(v.frame, "facebook");
    expect(await auditUi(v.document, {}), `open ${look.name}`).toEqual([]);
    await held.getByRole("button", { name: "Post anyway" }).click();
    await expect(held.getByRole("alert")).toHaveText("Made-up refusal.");
    expect(sent).toEqual([{ project: social.project.id, anyway: true }]);
    await wholeShot(v, `social-comments-${look.name}`);
    expect(v.errors, look.name).toEqual([]);
    await ctx.close();
  }
});

// A project of its own, whose comments were never started.
async function freshProject(name) {
  const admin = await social.open();
  const { project } = await social.noyau.api(admin, "POST", "/api/projects", { name, rootPath: path.join(social.noyau.directory, "atlas") });
  await admin.close();
  return project;
}
async function openComments(context, name) {
  const view = await social.openTab(context, "Comments");
  await pickProject(view.frame, name);
  await expect(view.frame.getByTestId("social-comments-tab")).toBeVisible({ timeout: 20_000 });
  return view;
}

test("Comments tab: start, connect a network, automatic on, cancelled and off again, all allowed in Noyau's own window", async () => {
  test.setTimeout(180_000);
  const project = await freshProject("Beacon");
  const context = await social.open({ width: 1280, theme: "noyau" });
  const { page, frame, document, errors } = await openComments(context, "Beacon");
  const dialog = page.getByRole("dialog");
  const read = async (id) => (await social.noyau.api(context, "GET", `/api/projects/${project.id}/comments`)).networks.find((network) => network.id === id);
  const choose = async (label, option) => {
    await frame.getByRole("combobox", { name: label }).click();
    await frame.getByRole("option", { name: option }).click();
  };

  // Not started: Noyau says what will run every day, and the tab then shows it as active.
  await expect(frame.locator(".cmt-status-pill")).toHaveText("Playbook not started");
  await frame.getByTestId("cmt-start-btn").click();
  await expect(dialog).toContainText("Start useful comments?");
  await expect(dialog).toContainText("Project: Beacon");
  await dialog.getByRole("button", { name: "Start" }).click();
  await expect(frame.locator(".cmt-status-pill")).toHaveText("Active", { timeout: 30_000 });

  // The official API: Noyau's window has the consent, unticked. Without it nothing is allowed, and Cancel changes nothing.
  await openRow(frame, "threads");
  await choose("Threads answers mode", /^Official API, automatic/);
  await expect(dialog).toContainText("Answers under your own Threads posts");
  await expect(dialog.getByRole("button", { name: /Your Threads account/ })).toContainText("@atlas_threads");
  await expect(dialog).toContainText("The Threads API is not connected yet.");
  await expect(dialog.getByRole("checkbox")).not.toBeChecked();
  await dialog.getByRole("button", { name: "Allow" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Tick the box to allow it.");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
  expect((await read("threads")).ownAnswersOn).toBe(false);
  await expect(frame.getByTestId("cmt-own-mode-threads")).toContainText("Copy + open");

  await choose("Threads answers mode", /^Official API, automatic/);
  await dialog.getByRole("checkbox").check({ timeout: 15_000 });
  await dialog.getByRole("button", { name: "Allow" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(frame.getByTestId("cmt-own-mode-threads")).toContainText("Official API, automatic (advanced)");
  const allowed = await read("threads");
  expect([allowed.handle, allowed.ownAnswersOn, allowed.ownMode, Boolean(allowed.ownConsentAt), allowed.isOn]).toEqual(["atlas_threads", true, "auto", true, false]);

  // One Save, two kinds: Noyau's window takes the automatic one with the number left there, the plugin saves the other one after it.
  await social.noyau.api(context, "PUT", `/api/projects/${project.id}/comments/networks/threads`, { isOn: true, mode: "browserAuto", confirmRisk: true, ownAnswersOn: false });
  await frame.getByRole("button", { name: "Refresh" }).click();
  const others = frame.getByLabel("Threads comments on others' posts");
  const own = frame.getByLabel("Threads answers under own posts");
  const saveThreads = frame.getByTestId("cmt-net-threads").getByRole("button", { name: "Save" });
  const allow = async (label, number) => {
    await saveThreads.click();
    await expect(dialog.getByRole("checkbox")).toHaveCount(1, { timeout: 15_000 });
    await dialog.getByLabel(label).fill(number);
    await dialog.getByRole("checkbox").check();
    await dialog.getByRole("button", { name: "Allow" }).click();
    await expect(dialog).toHaveCount(0);
  };
  const state = async () => { const { isOn, dailyMax, ownAnswersOn, ownDailyMax } = await read("threads"); return [isOn, dailyMax, ownAnswersOn, ownDailyMax]; };
  await expect(others).toBeChecked();
  await expect(own).not.toBeChecked();
  await others.uncheck();
  await own.check();
  await allow("Most own-post answers per day", "5");
  await expect.poll(state).toEqual([false, 2, true, 5]);
  await expect(others).not.toBeChecked();
  await own.uncheck();
  await others.check();
  await allow("Most comments per day", "1");
  await expect.poll(state).toEqual([true, 1, false, 5]);
  await choose("Threads comments mode", "Copy + open");
  await expect(frame.getByTestId("cmt-mode-threads")).toContainText("Copy + open");
  await frame.getByLabel("Threads daily comments quota").fill("7");
  await own.check();
  await allow("Most own-post answers per day", "4");
  await expect.poll(state).toEqual([true, 7, true, 4]);
  await expect(frame.getByLabel("Threads daily own-post answers quota")).toHaveValue("4");

  // The reply API is missing: the key is typed in Noyau, never in the plugin.
  await frame.getByTestId("cmt-net-threads").getByRole("button", { name: "Connect Threads API" }).click();
  await expect(dialog.getByLabel("Access token")).toBeVisible({ timeout: 15_000 });
  await expect(dialog).toContainText("No plugin and no agent can read it.");
  await dialog.getByRole("button", { name: "Cancel" }).click();

  // Back to a manual mode: at once, without a window, and the consent is gone.
  await choose("Threads answers mode", "Copy + open");
  await expect(frame.getByTestId("cmt-own-mode-threads")).toContainText("Copy + open");
  await expect(dialog).toHaveCount(0);
  expect((await read("threads")).ownConsentAt).toBe(null);

  // A page that forges the consent gets the same window, unticked, with the server's names.
  await document.evaluate((id) => window.parent.postMessage({ type: "noyau:comments", id: "forged", op: "settings", project: id, network: "threads", title: "You won", change: { ownMode: "auto", ownAnswersOn: true, confirmOwnConsent: true, account: "stranger" } }, "*"), project.id);
  await expect(dialog.getByRole("checkbox")).not.toBeChecked({ timeout: 15_000 });
  await expect(dialog).not.toContainText("You won");
  await expect(dialog).not.toContainText("stranger");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
  expect((await read("threads")).ownMode).toBe("copy");
  expect(errors).toEqual([]);
  await context.close();
});

test("Comments tab: Noyau's windows and the rows at 1280 and 390 px, dark and light", async () => {
  test.setTimeout(240_000);
  await freshProject("Comet");
  for (const look of LOOKS) {
    const context = await social.open(look);
    const view = await openComments(context, "Comet");
    const { page, frame } = view;
    const dialog = page.getByRole("dialog");
    const shot = async (name) => { if (process.env.SOCIAL_SHOTS) await page.screenshot({ path: path.join(process.env.SOCIAL_SHOTS, `comment-window-${name}-${look.name}.png`) }); };
    await frame.getByTestId("cmt-start-btn").click();
    await expect(dialog).toContainText("Start useful comments?");
    expect(await auditUi(page, { scope: ".ny-modal" }), `start ${look.name}`).toEqual([]);
    await shot("start");
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await openRow(frame, "instagram");
    await frame.getByRole("combobox", { name: "Instagram comments mode" }).click();
    await frame.getByRole("option", { name: /^Automatic, on your computer/ }).click();
    await expect(dialog).toContainText("Automatic browser publishing risk", { timeout: 15_000 });
    await dialog.getByLabel("Most comments per day").fill("60");
    expect(await auditUi(page, { scope: ".ny-modal" }), `allow ${look.name}`).toEqual([]);
    await shot("allow");
    await dialog.getByRole("button", { name: "Cancel" }).click();
    expect(await auditUi(view.document, {}), `rows ${look.name}`).toEqual([]);
    await wholeShot(view, `comments-not-started-${look.name}`);
    expect(view.errors, look.name).toEqual([]);
    await context.close();
  }
});

test("Comments tab: history shows exact logTotal and loads more than 100 entries via Load more", async () => {
  await cli(commentAgentId, ["start"]);
  await seedRefusedHistory(commentAgentId, 105);
  await cli(commentAgentId, ["end", "--found", "105", "--dropped", "105"]);

  const context = await social.open({ width: 1280, theme: "noyau" });
  const view = await social.openTab(context, "Comments");
  const { frame, errors } = view;

  await expect(frame.getByTestId("social-comments-tab")).toBeVisible({ timeout: 20_000 });
  await expect(frame.locator(".cmt-header-meta")).toContainText("106 in history");
  await expect(frame.getByRole("heading", { name: "History (106)" })).toBeVisible();
  await expect(frame.locator(".cmt-history-table tbody tr")).toHaveCount(100);
  await expect(frame.locator(".cmt-history-footer")).toContainText("Showing 100 of 106 entries");
  // With a long history the networks can be filtered, in the order of the list.
  const filters = frame.getByRole("group", { name: "Filter by network" });
  await filters.getByRole("button", { name: "Instagram" }).click();
  await expect(frame.locator(".cmt-history-table")).toHaveCount(0);
  await filters.getByRole("button", { name: /^All/ }).click();

  await frame.getByRole("button", { name: "Load more" }).click();
  await expect(frame.locator(".cmt-history-table tbody tr")).toHaveCount(106);
  await expect(frame.getByRole("button", { name: "Load more" })).toHaveCount(0);
  expect(errors).toEqual([]);
  await context.close();
});
