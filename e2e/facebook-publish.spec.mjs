// Facebook with the user's own key: a post planned in the editor is given to Facebook at once, changed and cancelled there, and the page says who will publish it.
import { expect, test } from "@playwright/test";
import { KEYS } from "../test/fake-services.js";
import { png } from "../test/png.js";
import { auditUi, LOOKS, startSocial, wholeShot } from "./harness.mjs";

test.describe.configure({ mode: "serial" });
const route = (name) => `/api/plugins/social-copy/routes/${name}`;
let social;
let state;

test.beforeAll(async ({ browser }) => {
  test.setTimeout(120_000);
  social = await startSocial(browser, { files: { "README.md": "# Atlas" } });
  state = social.zernio.state;
  Object.assign(state, { publishes: true, pagePosts: [] });
  const admin = await social.open();
  await social.noyau.api(admin, "POST", route("accounts"), { project: social.project.id, items: [{ network: "facebook", handle: "atlas.page" }] });
  const page = await admin.newPage();
  await page.goto(`${social.noyau.url}/version.json`);
  await page.evaluate(async ({ id, bytes }) => {
    const form = new FormData();
    form.append("file", new File([Uint8Array.from(atob(bytes), (letter) => letter.charCodeAt(0))], "beach.png", { type: "image/png" }));
    const response = await fetch(`/api/projects/${id}/files`, { method: "POST", body: form });
    if (!response.ok) throw new Error(`upload: ${response.status}`);
  }, { id: social.project.id, bytes: png(7, 900, 1200).toString("base64") });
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
  test(`planned, handed over, moved, disconnected, ${look.name}`, async () => {
    test.setTimeout(120_000);
    const text = `Page news ${look.name}`;
    const context = await social.open(look);
    const api = (method, name, body) => social.noyau.api(context, method, route(name), body);
    await api("PUT", "connections/facebook", { key: KEYS["facebook-person"], project: social.project.id, shared: true });
    const view = await social.openTab(context, "Connections");
    await expect(part(view.frame, "Facebook")).toContainText("This key can publish.");
    await clean(view, "connected");
    await wholeShot(view, `facebook-connected-${look.name}`);

    const calendar = await social.openTab(context, "Calendar");
    const { frame } = calendar;
    await button(frame, "New post").click();
    const editor = frame.getByRole("dialog", { name: "New post" });
    await editor.getByLabel("Text").fill(text);
    if (process.env.SOCIAL_FORM) {
      // Needs a Noyau whose ctx.fetch sends a file as a form.
      await button(editor, "From the project").click();
      await frame.getByRole("dialog", { name: "Files of the project" }).getByRole("button", { name: /beach\.png/ }).click();
      await expect(editor.getByRole("group", { name: "File 1" })).toContainText("From the project");
    }
    await editor.getByRole("button", { name: /^Date/ }).click();
    const picker = editor.getByRole("group", { name: "Choose a date" });
    const day = new Date(Date.now() + 86_400_000);
    if (!(await picker.getByRole("button", { name: longDay(day), exact: true }).count())) await picker.getByRole("button", { name: "Next month" }).click();
    await picker.getByRole("button", { name: longDay(day), exact: true }).click();
    await editor.getByText("Facebook receives it in advance and publishes it itself").scrollIntoViewIfNeeded();
    await clean(calendar, "editor");
    await shot(calendar, `facebook-editor-${look.name}`);
    await button(editor, "Schedule").click();
    await expect(editor).toBeHidden();
    // Given to Facebook by Noyau's own background task, within seconds.
    const mine = () => state.pagePosts.filter(({ message }) => message === text);
    await expect.poll(() => mine().length, { timeout: 20_000 }).toBe(1);
    const [first] = mine();
    expect(first.published).toBe("false");

    await expect(async () => {
      await button(frame, "Refresh").click();
      await expect(part(frame, "Calendar").getByText("Up to date")).toBeVisible();
      await frame.getByRole("button", { name: new RegExp(`${text}.*Scheduled`) }).click();
      const said = frame.getByRole("dialog", { name: "Edit scheduled post" });
      try { await expect(said).toContainText("Facebook has this post and will publish it, even when this computer is off.", { timeout: 2000 }); } catch (error) { await button(said, "Close").click(); throw error; }
    }).toPass({ timeout: 40_000 });
    const edit = frame.getByRole("dialog", { name: "Edit scheduled post" });
    await clean(calendar, "held by Facebook");
    await shot(calendar, `facebook-held-${look.name}`);
    await edit.getByLabel("Text").fill(`${text}, changed`);
    await button(edit, "Save changes").click();
    await expect(edit).toBeHidden({ timeout: 15_000 });
    if (process.env.SOCIAL_FORM) expect(state.photos.at(-1)).toMatchObject({ file: "source", published: "false" });
    await expect.poll(() => state.pagePosts.filter(({ message }) => message === `${text}, changed`).length, { timeout: 20_000 }).toBe(1);
    expect(mine(), "the first one is gone from Facebook").toEqual([]);
    expect(state.deleted).toContain(first.id);

    const again = await social.openTab(context, "Connections");
    const service = part(again.frame, "Facebook");
    await button(service, "Disconnect").click();
    await expect(service.getByText("Posts Facebook already has will still be published.")).toBeVisible();
    await clean(again, "leaving");
    await shot(again, `facebook-leaving-${look.name}`);
    expect([...view.errors, ...calendar.errors, ...again.errors]).toEqual([]);
    await context.close();
  });
}

for (const look of LOOKS) {
  test(`one post for Instagram and Facebook says when each goes out, ${look.name}`, async () => {
    const context = await social.open(look);
    const api = (method, name, body) => social.noyau.api(context, method, route(name), body);
    await api("POST", "accounts", { project: social.project.id, items: [{ network: "facebook", handle: "atlas.page" }, { network: "instagram", handle: "atlas.app" }] });
    for (const [service, key] of [["facebook", "facebook-person"], ["instagram", "instagram-unified"]]) await api("PUT", `connections/${service}`, { key: KEYS[key], project: social.project.id, shared: true });
    const calendar = await social.openTab(context, "Calendar");
    await button(calendar.frame, "New post").click();
    const editor = calendar.frame.getByRole("dialog", { name: "New post" });
    for (const name of ["@atlas.page on Facebook", "@atlas.app on Instagram"]) {
      const chip = button(editor, name);
      if (await chip.getAttribute("aria-pressed") !== "true") await chip.click();
      await expect(chip).toHaveAttribute("aria-pressed", "true");
    }
    await expect(editor).toContainText("On Instagram it goes out up to 15 minutes after this time, while Noyau is running. Facebook receives it in advance and publishes it itself");
    await editor.getByText("Facebook receives it in advance").scrollIntoViewIfNeeded();
    await clean(calendar, "both");
    await shot(calendar, `facebook-both-${look.name}`);
    expect(calendar.errors).toEqual([]);
    await context.close();
  });
}
