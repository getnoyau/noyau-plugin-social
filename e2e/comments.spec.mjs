// Comments tab in Social: queue, sending card, ownMode auto visibility, consentInNoyau redirect, >100 history pagination, quotas + ceilings, pause, audited at 1280 & 390 dark + light.
import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";
import { expect, test } from "@playwright/test";
import { auditUi, LOOKS, startSocial, wholeShot } from "./harness.mjs";

const exec = promisify(execFile);
const NOYAU_DIR = process.env.NOYAU_DIR || process.cwd();
const CLI = path.join(NOYAU_DIR, "scripts/noyau-comments.mjs");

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
  social = await startSocial(browser, { files: { "README.md": "# Atlas\nRuns on Linux and macOS." } });
  const admin = await social.open();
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
  await cli(commentAgentId, ["claim", igCard.id]);
  await cli(commentAgentId, ["end", "--found", "4", "--dropped", "2"]);
  await admin.close();
});

test.afterAll(async () => { await social?.stop(); });

test("Comments tab: ownMode auto visible before Save, sending card has no actions, quotas, pause, edit, open & publish, consentInNoyau, and auditUi []", async () => {
  const context = await social.open({ width: 1280, theme: "noyau" });
  const view = await social.openTab(context, "Comments");
  const { frame, errors } = view;

  await expect(frame.getByTestId("social-comments-tab")).toBeVisible({ timeout: 20_000 });
  await expect(frame.getByTestId("cmt-net-youtube")).toContainText("max 3");
  await expect(frame.getByTestId("cmt-net-youtube")).toContainText("max 50");

  // Both row modes are visible at all times, BEFORE ticking or clicking Save (Facebook ownMode is auto while off!).
  await expect(frame.getByTestId("cmt-mode-youtube")).toContainText("Copy + open");
  await expect(frame.getByTestId("cmt-own-mode-facebook")).toContainText("Automatic · sends alone");
  await expect(frame.getByTestId("cmt-mode-instagram")).toContainText("Auto in browser · sends alone");

  // Card in status "sending" shows "Sending…" and NO action buttons (no Send / Edit / Skip / Open and publish).
  const sendingCard = frame.locator(".cmt-card").filter({ hasText: "Keeping daily devlogs" });
  await expect(sendingCard).toContainText("Sending…");
  await expect(sendingCard.locator(".cmt-card-actions")).toHaveCount(0);
  await expect(sendingCard.getByRole("button", { name: /^(Send|Edit|Skip|Open and publish)$/ })).toHaveCount(0);

  // Raise YouTube daily comments quota from 2 to 3 and own-post quota from 20 to 30.
  await frame.getByLabel("YouTube daily comments quota").fill("3");
  await frame.getByLabel("YouTube daily own-post answers quota").fill("30");
  await frame.getByTestId("cmt-net-youtube").getByRole("button", { name: "Save" }).click();
  await expect(frame.getByTestId("cmt-net-youtube")).toContainText("0/3 today");
  await expect(frame.getByTestId("cmt-net-youtube")).toContainText("0/30 today");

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

  // Filter by YouTube, then back to All.
  await frame.getByRole("button", { name: /^YouTube \(1\)/ }).click();
  await expect(frame.locator(".cmt-card")).toHaveCount(1);
  await frame.getByRole("button", { name: /^All \(2\)/ }).click();
  await expect(frame.locator(".cmt-card")).toHaveCount(2);

  // Open and publish -> Sent -> moves from queue to History!
  await ytCard.getByRole("button", { name: "Open and publish" }).click();
  await ytCard.getByRole("button", { name: "Sent", exact: true }).click();
  await expect(frame.locator(".cmt-card")).toHaveCount(1);
  await expect(frame.locator(".cmt-history-table")).toContainText("fighting over locks");
  await expect(frame.locator(".cmt-history-table")).toContainText("Sent");

  // Turning on Facebook own-post answers (kept in auto with cleared consent) shows consentInNoyau + Open Useful comments in Noyau button!
  await frame.getByLabel("Facebook answers under own posts").check();
  await frame.getByTestId("cmt-net-facebook").getByRole("button", { name: "Save" }).click();
  const fbRow = frame.getByTestId("cmt-net-facebook");
  await expect(fbRow).toContainText("Open Useful comments in Noyau");
  const openNoyauBtn = fbRow.getByRole("button", { name: "Open Useful comments in Noyau" });
  await expect(openNoyauBtn).toBeVisible();
  await openNoyauBtn.click();
  // Host Noyau navigates straight to the Useful comments panel of this project's run!
  await expect(view.page.getByTestId("comments-panel")).toBeVisible({ timeout: 15_000 });

  expect(errors).toEqual([]);
  await context.close();

  // Audit all 4 combinations with the sending card + populated history + mode badges: 1280 dark, 1280 light, 390 dark, 390 light.
  for (const look of LOOKS) {
    const ctx = await social.open(look);
    const v = await social.openTab(ctx, "Comments");
    await expect(v.frame.getByTestId("social-comments-tab")).toBeVisible({ timeout: 20_000 });
    await expect(v.frame.locator(".cmt-card")).toHaveCount(1);
    expect(await auditUi(v.document, {}), look.name).toEqual([]);
    await wholeShot(v, `social-comments-${look.name}`);
    expect(v.errors, look.name).toEqual([]);
    await ctx.close();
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

  await frame.getByRole("button", { name: "Load more" }).click();
  await expect(frame.locator(".cmt-history-table tbody tr")).toHaveCount(106);
  await expect(frame.getByRole("button", { name: "Load more" })).toHaveCount(0);
  expect(errors).toEqual([]);
  await context.close();
});
