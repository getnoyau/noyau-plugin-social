// A project without any account: its calendar, its drafts tagged with networks, and the images and videos of its shared files.
import { expect, test } from "@playwright/test";
import { KEY } from "../test/fake-zernio.js";
import { png } from "../test/png.js";
import { auditUi, LOOKS, startSocial, wholeShot } from "./harness.mjs";

test.describe.configure({ mode: "serial" });
const SHOTS = process.env.SOCIAL_SHOTS;
const HINT = "They stay drafts until this project has a connected account";
let social;
let clip;
const route = (name) => `/api/plugins/social-copy/routes/${name}`;
const inDays = (days) => { const at = new Date(); at.setDate(at.getDate() + days); at.setHours(12, 0, 0, 0); return at; };
const chip = (scope, name) => scope.getByRole("button", { name, exact: true });

// A one-second video drawn and recorded by the browser: the catalogue only takes source files, no binary.
async function recordClip(browser) {
  const page = await browser.newPage();
  const text = await page.evaluate(async () => {
    const canvas = Object.assign(document.createElement("canvas"), { width: 180, height: 320 });
    const context = canvas.getContext("2d");
    const recorder = new MediaRecorder(canvas.captureStream(25), { mimeType: "video/webm;codecs=vp8" });
    const parts = [];
    recorder.ondataavailable = ({ data }) => parts.push(data);
    const stopped = new Promise((resolve) => { recorder.onstop = resolve; });
    let frame = 0;
    const draw = () => { context.fillStyle = `hsl(${frame * 12} 70% 45%)`; context.fillRect(0, 0, 180, 320); frame += 1; };
    draw();
    recorder.start();
    const timer = setInterval(draw, 40);
    await new Promise((resolve) => { setTimeout(resolve, 1000); });
    clearInterval(timer);
    recorder.stop();
    await stopped;
    const bytes = new Uint8Array(await new Blob(parts).arrayBuffer());
    return btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(""));
  });
  await page.close();
  return Buffer.from(text, "base64");
}

// The bytes go through Noyau's own upload, as from its Files page.
async function share(files) {
  const context = await social.open();
  const page = await context.newPage();
  await page.goto(`${social.noyau.url}/version.json`);
  for (const [name, type, bytes] of files) await page.evaluate(async ({ id, name, type, text }) => {
    const form = new FormData();
    form.append("file", new File([Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0))], name, { type }));
    const response = await fetch(`/api/projects/${id}/files`, { method: "POST", body: form });
    if (!response.ok) throw new Error(`upload ${name}: ${response.status}`);
  }, { id: social.project.id, name, type, text: bytes.toString("base64") });
  await context.close();
}

test.beforeAll(async ({ browser }) => {
  test.setTimeout(120_000);
  clip = await recordClip(browser);
  expect(clip.length).toBeGreaterThan(1000);
  social = await startSocial(browser, { files: { "README.md": "# Atlas" } });
});
test.afterAll(async () => { await social?.stop(); });

async function clean(view) {
  expect(await auditUi(view.document, {})).toEqual([]);
  expect(await view.document.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
}
const shot = async (page, name) => { if (SHOTS) { await page.waitForTimeout(250); await page.screenshot({ path: `${SHOTS}/${name}.png` }); } };
const posts = async (context) => { const { posts: dated, undated } = await social.noyau.api(context, "GET", route(`calendar?project=${social.project.id}&from=${inDays(-1).toISOString()}&to=${inDays(30).toISOString()}`)); return [...dated, ...undated]; };

test("from nothing: the calendar is there, and a file picker without files says what to do", async ({ browser: _browser }) => {
  const context = await social.open();
  const view = await social.openTab(context, "Calendar");
  await expect(view.frame.getByRole("region", { name: "Calendar", exact: true })).toBeVisible();
  await expect(view.frame.getByText(HINT)).toBeVisible();
  await expect(view.frame.getByRole("group", { name: "Network", exact: true })).toHaveCount(0);
  await view.frame.getByRole("button", { name: "New post", exact: true }).click();
  await view.frame.getByRole("button", { name: "From the project" }).click();
  await expect(view.frame.getByText("No image or video in this project's files yet.")).toBeVisible();
  await clean(view);
  await view.page.keyboard.press("Escape");
  await expect(view.frame.getByRole("dialog", { name: "Files of the project" })).toHaveCount(0);
  await expect(view.frame.getByRole("dialog", { name: "New post" })).toBeVisible();
  // Leaving the device's own file picker empty handed keeps the post open too.
  await view.frame.locator('input[type="file"]').dispatchEvent("cancel", { bubbles: true });
  await expect(view.frame.getByRole("dialog", { name: "New post" })).toBeVisible();
  await chip(view.frame.getByRole("dialog"), "Close").click();
  await view.frame.getByRole("button", { name: "Add accounts" }).click();
  await expect(view.frame.getByRole("tab", { name: "Accounts" })).toHaveAttribute("aria-selected", "true");
  expect(view.errors).toEqual([]);
  await context.close();
  await share([["cover of the launch with quite a long name.png", "image/png", png(3, 900, 1200)], ["reel.webm", "video/webm", clip], ["studio.png", "image/png", png(8, 1200, 800)], ["notes.md", "text/markdown", Buffer.from("# Private notes")],
    ["raw footage.mp4", "video/mp4", Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from("ftypmp42"), Buffer.alloc(200_000, 1)])], ["poster in print quality.png", "image/png", Buffer.concat([png(5, 300, 300), Buffer.alloc(20_500_000)])]]);
});

for (const { width, theme, name } of LOOKS) {
  test(`plan without accounts, ${name}: tagged draft, a video and an image of the project, filter`, async () => {
    const context = await social.open({ width, theme });
    for (const { id } of await posts(context)) await social.noyau.api(context, "DELETE", route(`posts/${id}?project=${social.project.id}`));
    const view = await social.openTab(context, "Calendar");
    const { frame, page } = view;
    await expect(frame.getByText(HINT)).toBeVisible();
    await clean(view);
    await shot(page, `plan-empty-${name}`);

    await frame.getByRole("button", { name: "New post", exact: true }).click();
    const editor = frame.getByRole("dialog", { name: "New post" });
    const networks = editor.getByRole("group", { name: "Networks" });
    await expect(networks.getByRole("button")).toHaveCount(8);
    await expect(networks).toContainText("The post stays a draft until this project has a connected account.");
    await chip(networks, "Instagram").click();
    await chip(networks, "TikTok").click();
    await expect(networks).toContainText("Instagram and TikTok: this post stays a draft until you add their accounts.");
    await expect(chip(editor, "Schedule")).toHaveCount(0);
    await editor.getByLabel("Text").fill("Teaser of the launch");

    // The picker: a still for the video, the reason for a file that cannot be used, and never the other documents.
    await editor.getByRole("button", { name: "From the project" }).click();
    const picker = frame.getByRole("dialog", { name: "Files of the project" });
    const choices = picker.getByRole("list", { name: "Images and videos" });
    await expect(choices.getByRole("listitem")).toHaveCount(5);
    const video = choices.getByRole("button", { name: /^reel\.webm, Video/ });
    await video.scrollIntoViewIfNeeded();
    await expect(video.locator("img")).toHaveAttribute("src", /^data:image\/jpeg/, { timeout: 20_000 });
    await expect(choices.getByRole("button", { name: /^studio\.png, Image/ }).locator("img")).toHaveAttribute("src", /^data:image\/webp/);
    await expect(choices.getByRole("button", { name: /^poster in print quality\.png, Image, too large/ })).toBeDisabled();
    await expect(picker).not.toContainText("notes.md");
    await clean(view);
    await shot(page, `plan-picker-${name}`);
    await picker.getByLabel("Search the files").fill("nothing like this");
    await expect(picker).toContainText("No image or video named “nothing like this”.");
    await picker.getByLabel("Search the files").fill("REEL");
    await expect(choices.getByRole("listitem")).toHaveCount(1);
    await video.click();
    await expect(picker).toHaveCount(0);
    await expect(editor.getByRole("group", { name: "File 1" })).toContainText("From the project");
    await expect(editor.getByRole("group", { name: "File 1" }).locator("img")).toBeVisible();
    await editor.getByRole("button", { name: "From the project" }).click();
    await choices.getByRole("button", { name: /^cover of the launch/ }).click();
    await expect(editor.getByRole("group", { name: "File 2" }).locator("img")).toBeVisible();
    await clean(view);
    await shot(page, `plan-editor-${name}`);
    await editor.getByRole("group", { name: "File 2" }).scrollIntoViewIfNeeded();
    await shot(page, `plan-editor-files-${name}`);
    await chip(editor, "Save draft").click();
    await expect(editor).toHaveCount(0);

    // On the calendar, with a filter per tag, and the same after a reload.
    const mine = frame.getByRole("button", { name: /Teaser of the launch, Instagram and TikTok, Draft/ });
    await expect(mine).toBeVisible();
    await social.noyau.api(context, "POST", route("posts"), { project: social.project.id, text: "A thread for readers", networks: ["x"], at: inDays(2).toISOString() });
    await social.noyau.api(context, "POST", route("posts"), { project: social.project.id, text: "Undated idea", networks: ["youtube"] });
    await frame.getByRole("button", { name: "Refresh" }).click();
    await expect(frame.getByRole("region", { name: "Drafts without a date" })).toContainText("Undated idea");
    const filter = frame.getByRole("group", { name: "Network", exact: true });
    await expect(filter.getByRole("button")).toHaveCount(5);
    await clean(view);
    await shot(page, `plan-calendar-${name}`);
    await chip(filter, "TikTok").click();
    await expect(mine).toBeVisible();
    await expect(frame.getByText("Undated idea")).toHaveCount(0);
    await chip(filter, "X").click();
    await expect(mine).toHaveCount(0);
    await chip(filter, "All").click();
    const [post] = (await posts(context)).filter(({ text }) => text.startsWith("Teaser"));
    expect(post.media.map(({ type, file, url }) => [type, file, url])).toEqual([["video", "reel.webm", undefined], ["image", "cover of the launch with quite a long name.png", undefined]]);
    await mine.click();
    await expect(frame.getByRole("dialog", { name: "Edit draft" }).getByRole("group", { name: "File 1" }).locator("img")).toBeVisible();
    expect(view.errors).toEqual([]);
    expect(social.zernio.state.requests).toEqual([]);
    await wholeShot(view, `plan-whole-${name}`);
    await context.close();
  });
}

test("once an account exists: refused without it, then the draft is attached and its project files are sent", async () => {
  const { state } = social.zernio;
  Object.assign(state, { posts: [], uploads: [], published: [] });
  const context = await social.open();
  const { project } = social;
  await social.noyau.api(context, "PUT", route("connections/zernio"), { key: KEY });
  const view = await social.openTab(context, "Calendar");
  const { frame, page } = view;
  const mine = frame.getByRole("button", { name: /Teaser of the launch/ });
  const editor = frame.getByRole("dialog", { name: "Edit draft" });
  await mine.click();
  await chip(editor.getByRole("group", { name: "Networks" }), "TikTok").click();
  await chip(editor, "Schedule").click();
  await expect(editor.locator(".field-error")).toHaveText("Instagram has no account yet. Publishing needs one: add it in Accounts. Until then this post stays a draft.");
  expect([state.posts, state.uploads]).toEqual([[], []]);
  await clean(view);
  await shot(page, "plan-refused-desktop-dark");
  await chip(editor, "Close").click();

  await social.noyau.api(context, "POST", route("accounts"), { project: project.id, items: [{ network: "instagram", handle: "atlas.app", links: { zernio: "acc-instagram" } }, { network: "x", handle: "atlas_hq", links: { zernio: "acc-x" } }] });
  await frame.getByRole("button", { name: "Refresh" }).click();
  await expect(frame.getByText(HINT)).toHaveCount(0);
  await mine.click();
  const accounts = editor.getByRole("group", { name: "Accounts" });
  await expect(chip(accounts, "@atlas.app on Instagram")).toHaveAttribute("aria-pressed", "true");
  await expect(accounts).toContainText("@atlas.app on Instagram chosen from the networks of this draft.");
  await chip(accounts, "Other networks").click();
  await expect(chip(accounts, "TikTok, no account chosen")).toBeVisible();
  await clean(view);
  await shot(page, "plan-attached-desktop-dark");
  await editor.getByRole("button", { name: /^Date/ }).click();
  const picker = editor.getByRole("group", { name: "Choose a date" });
  const label = new Intl.DateTimeFormat("en", { weekday: "long", day: "numeric", month: "long" }).format(inDays(1));
  if (!(await picker.getByRole("button", { name: label }).count())) await picker.getByRole("button", { name: "Next month" }).click();
  await picker.getByRole("button", { name: label }).click();
  await chip(editor, "Schedule").click();
  await expect(editor).toHaveCount(0, { timeout: 30_000 });
  expect(state.posts).toHaveLength(1);
  expect(state.posts[0].mediaItems.map(({ type, url }) => [type, url.startsWith(state.media)])).toEqual([["video", true], ["image", true]]);
  expect(state.uploads.map(({ bytes }) => bytes)).toEqual([clip.length, png(3, 900, 1200).length]);
  await expect(frame.getByRole("button", { name: /Teaser of the launch, Instagram, @?.*Scheduled|Teaser of the launch, Instagram, Scheduled/ })).toBeVisible();
  expect(state.published).toEqual([]);
  expect(view.errors).toEqual([]);
  await context.close();
});
