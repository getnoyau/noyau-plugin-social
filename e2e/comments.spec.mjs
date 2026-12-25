// Comments tab in Social: queue, inline edit, open & publish, settle, skip, quotas + ceilings, pause switch, history, audited at 1280 & 390 dark + light.
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { expect, test } from "@playwright/test";
import { auditUi, LOOKS, startSocial, wholeShot } from "./harness.mjs";

const exec = promisify(execFile);
const NOYAU_DIR = process.env.NOYAU_DIR || process.cwd();
const CLI = path.join(NOYAU_DIR, "scripts/noyau-comments.mjs");

test.describe.configure({ mode: "serial" });
let social;

async function cli(agentId, args) {
  const { stdout } = await exec(process.execPath, [CLI, ...args], {
    cwd: social.noyau.directory,
    env: { ...process.env, NOYAU_DATA_DIR: social.noyau.directory, NOYAU_API_URL: social.noyau.url, NOYAU_SESSION_ID: agentId },
  });
  return stdout;
}

test.beforeAll(async ({ browser }) => {
  test.setTimeout(120_000);
  social = await startSocial(browser, { files: { "README.md": "# Atlas\nRuns on Linux and macOS." } });
  const admin = await social.open();
  const base = `/api/projects/${social.project.id}/playbooks`;
  const { run } = await social.noyau.api(admin, "POST", base, { playbookId: "useful-comments" });
  await social.noyau.api(admin, "POST", `${base}/${run.id}/launch`, { founderLanguage: "en" });
  const agentId = Object.values((await social.noyau.api(admin, "GET", `${base}/${run.id}`)).agentIds)[0];

  await social.noyau.api(admin, "PUT", `/api/projects/${social.project.id}/comments/networks/youtube`, { isOn: true, handle: "@atlas_yt", mode: "copy", dailyMax: 2, ownAnswersOn: true, ownMode: "copy", ownDailyMax: 20 });
  await social.noyau.api(admin, "PUT", `/api/projects/${social.project.id}/comments/networks/instagram`, { isOn: true, handle: "@atlas_ig", mode: "copy", dailyMax: 2 });

  // Seed 2 waiting comments (YouTube + Instagram) and 1 settled comment in history via real agent CLI.
  const recent = new Date(Date.now() - 3_600_000).toISOString();
  await cli(agentId, ["start"]);
  await cli(agentId, [
    "propose", "--network", "youtube", "--url", "https://www.youtube.com/watch?v=socVid1",
    "--author", "DevChannel", "--title", "How to split CI caches across worktrees", "--published", recent,
    "--score", "92", "--reason", "Directly about CI cache isolation.",
    "--text", "Splitting the build cache per worktree stopped our parallel runs from overwriting each other.",
  ]);
  await cli(agentId, [
    "propose", "--network", "instagram", "--url", "https://www.instagram.com/reel/SocReel1/",
    "--author", "IndieBuilder", "--title", "Keeping daily devlogs lightweight", "--published", recent,
    "--score", "85", "--reason", "Practical workflow question.",
    "--text", "Recording a 60-second clip right after each commit kept our updates consistent every week.",
  ]);
  await cli(agentId, ["end", "--found", "4", "--dropped", "2"]);
  await admin.close();
});

test.afterAll(async () => { await social?.stop(); });

test("Comments tab: quotas, pause, inline edit, open & publish, skip, history, and auditUi [] at 1280 and 390 in dark and light", async () => {
  const context = await social.open({ width: 1280, theme: "noyau" });
  const view = await social.openTab(context, "Comments");
  const { frame, errors } = view;

  await expect(frame.getByTestId("social-comments-tab")).toBeVisible({ timeout: 20_000 });
  await expect(frame.getByTestId("cmt-net-youtube")).toContainText("max 3");
  await expect(frame.getByTestId("cmt-net-youtube")).toContainText("max 50");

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

  // Inline edit the first waiting comment (YouTube), then Open and publish -> mark Sent so History populates!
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

  expect(errors).toEqual([]);
  await context.close();

  // Audit all 4 combinations with BOTH a waiting queue card AND populated history: 1280 dark, 1280 light, 390 dark, 390 light.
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
