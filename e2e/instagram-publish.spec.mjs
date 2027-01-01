// Instagram with the user's own key: what the key can do, a reel of the project's files planned in the editor, and its publication at its time by Noyau's own background check.
import fs from "node:fs/promises";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { KEYS } from "../test/fake-services.js";
import { auditUi, LOOKS, startSocial, wholeShot } from "./harness.mjs";

test.describe.configure({ mode: "serial" });
const route = (name) => `/api/plugins/social-copy/routes/${name}`;
const SIZE = 200_024;
let social;
let state;

async function change(file, from, to) {
  const text = await fs.readFile(file, "utf8");
  if (!text.includes(from)) throw new Error(`${from} not found in ${file}`);
  await fs.writeFile(file, text.replace(from, to));
}
// The copy takes a time seconds away, and runs its background check when the test asks instead of every 15 minutes.
async function hurry(plugin) {
  await change(path.join(plugin, "lib/posts.js"), "const LEAD_MS = 5 * 60_000;", "const LEAD_MS = 0;");
  await change(path.join(plugin, "server.js"), '  "GET /connected"', '  "POST /run-posts": async (_request, ctx) => { await ctx.schedules.run("posts"); return { ok: true }; },\n  "GET /connected"');
}

test.beforeAll(async ({ browser }) => {
  test.setTimeout(120_000);
  social = await startSocial(browser, { files: { "README.md": "# Atlas" }, patch: hurry });
  state = social.zernio.state;
  const admin = await social.open();
  await social.noyau.api(admin, "POST", route("accounts"), { project: social.project.id, items: [{ network: "instagram", handle: "atlas.app" }] });
  const page = await admin.newPage();
  await page.goto(`${social.noyau.url}/version.json`);
  const text = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from("ftypmp42"), Buffer.alloc(SIZE - 12, 1)]).toString("base64");
  await page.evaluate(async ({ id, bytes }) => {
    const form = new FormData();
    form.append("file", new File([Uint8Array.from(atob(bytes), (letter) => letter.charCodeAt(0))], "launch.mp4", { type: "video/mp4" }));
    const response = await fetch(`/api/projects/${id}/files`, { method: "POST", body: form });
    if (!response.ok) throw new Error(`upload: ${response.status}`);
  }, { id: social.project.id, bytes: text });
  await admin.close();
});
test.afterAll(async () => { await social?.stop(); });

const part = (frame, name) => frame.getByRole("region", { name, exact: true });
const button = (scope, name) => scope.getByRole("button", { name, exact: true });
const longDay = (date) => new Intl.DateTimeFormat("en", { weekday: "long", day: "numeric", month: "long" }).format(date);
async function clean({ document }, what) {
  expect(await auditUi(document, {}), what).toEqual([]);
  expect(await document.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), what).toBeLessThanOrEqual(0);
}
const shot = async ({ page }, name) => { if (process.env.SOCIAL_SHOTS) await page.screenshot({ path: `${process.env.SOCIAL_SHOTS}/${name}.png` }); };

for (const look of LOOKS) {
  test(`a key that reads, one that publishes, a reel planned then published, ${look.name}`, async () => {
    test.setTimeout(120_000);
    const text = `Launch day ${look.name}`;
    const before = (state.instagramPosts || []).length;
    const context = await social.open(look);
    const api = (method, name, body) => social.noyau.api(context, method, route(name), body);
    const key = () => api("PUT", "connections/instagram", { key: KEYS["instagram-unified"], project: social.project.id, shared: true });

    state.publishes = false;
    await key();
    const reading = await social.openTab(context, "Connections");
    const reads = part(reading.frame, "Instagram");
    await expect(reads).toContainText("This key only reads figures. To publish, create a key that also has the right to publish");
    await expect(reads.getByRole("list", { name: "Accounts in Instagram" }).getByRole("listitem")).toContainText("Figures only");
    await expect(reads).toContainText("Read only");
    await clean(reading, "a key that reads");
    await wholeShot(reading, `instagram-reads-${look.name}`);

    state.publishes = true;
    await key();
    const view = await social.openTab(context, "Connections");
    const publishes = part(view.frame, "Instagram");
    await expect(publishes).toContainText("This key can publish. While your Meta app is in Development mode, only people with a role on it see the posts.");
    await expect(publishes.getByRole("list", { name: "Accounts in Instagram" }).getByRole("listitem")).toContainText("Can publish");
    await clean(view, "a key that publishes");
    await wholeShot(view, `instagram-publishes-${look.name}`);

    const calendar = await social.openTab(context, "Calendar");
    const { frame } = calendar;
    await button(frame, "New post").click();
    const editor = frame.getByRole("dialog", { name: "New post" });
    // The only account of the project is chosen in advance.
    await expect(button(editor, "@atlas.app on Instagram")).toHaveAttribute("aria-pressed", "true");
    await editor.getByLabel("Text").fill(text);
    await expect(editor).toContainText("Instagram cannot take a file from this device directly. Put it in this project's Files");
    await button(editor, "From the project").click();
    await frame.getByRole("dialog", { name: "Files of the project" }).getByRole("button", { name: /launch\.mp4/ }).click();
    await expect(editor.getByRole("group", { name: "File 1" })).toContainText("From the project");
    await editor.getByRole("button", { name: /^Date/ }).click();
    const picker = editor.getByRole("group", { name: "Choose a date" });
    const day = new Date(Date.now() + 86_400_000);
    if (!(await picker.getByRole("button", { name: longDay(day), exact: true }).count())) await picker.getByRole("button", { name: "Next month" }).click();
    await picker.getByRole("button", { name: longDay(day), exact: true }).click();
    const note = editor.getByText("On Instagram it goes out up to 15 minutes after this time, while Noyau is running.");
    await note.scrollIntoViewIfNeeded();
    await clean(calendar, "editor");
    await shot(calendar, `instagram-editor-${look.name}`);
    await button(editor, "Schedule").click();
    await expect(editor).toBeHidden();
    const planned = frame.getByRole("button", { name: new RegExp(`${text}.*Scheduled`) });
    await expect(planned).toHaveCount(1);

    // Its time comes: Noyau's own background check sends the file, waits for Meta, and publishes.
    const { posts } = await api("GET", `calendar?project=${social.project.id}&from=${new Date(Date.now() - 86_400_000).toISOString()}&to=${new Date(Date.now() + 5 * 86_400_000).toISOString()}`);
    const { id } = posts.find((post) => post.text === text);
    await api("POST", "run-posts", {});
    expect((state.instagramPosts || []).length, "nothing leaves before its time").toBe(before);
    const moved = await api("POST", `posts/${id}/move`, { project: social.project.id, at: new Date(Date.now() + 2000).toISOString() });
    expect(moved.post.status).toBe("scheduled");
    await expect(async () => {
      await api("POST", "run-posts", {});
      expect((state.instagramPosts || []).length).toBe(before + 1);
    }).toPass({ timeout: 90_000, intervals: [3000] });
    const reel = state.instagramPosts.at(-1);
    expect([reel.media_type, reel.caption, reel.file]).toEqual(["REELS", text, SIZE]);

    // Opened again, on today: a phone shows one day at a time.
    const today = await social.openTab(context, "Calendar");
    await expect(async () => {
      await button(today.frame, "Refresh").click();
      await expect(today.frame.getByRole("button", { name: new RegExp(`${text}.*Published`) })).toHaveCount(1, { timeout: 4000 });
    }).toPass({ timeout: 60_000 });
    await today.frame.getByRole("button", { name: new RegExp(`${text}.*Published`) }).click();
    const details = today.frame.getByRole("dialog", { name: "Post" });
    await expect(button(details, "View post")).toBeVisible();
    await expect(details).toContainText("launch.mp4");
    await clean(today, "published");
    await shot(today, `instagram-published-${look.name}`);
    await api("POST", "run-posts", {});
    expect(state.instagramPosts.length, "published once").toBe(before + 1);
    expect(await today.document.evaluate(() => document.documentElement.outerHTML)).not.toContain(KEYS["instagram-unified"]);
    expect([...reading.errors, ...view.errors, ...calendar.errors, ...today.errors]).toEqual([]);
    await context.close();
  });
}
