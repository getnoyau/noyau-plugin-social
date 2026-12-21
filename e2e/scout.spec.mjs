// Channel trends in a real Noyau: the niche found from the project, one web search per network, checked sources, drafts. Made-up AI and pages.
import { expect, test } from "@playwright/test";
import { auditUi, LOOKS, startSocial, wholeShot } from "./harness.mjs";

test.describe.configure({ mode: "serial" });
let social;
test.beforeAll(async ({ browser }) => {
  test.setTimeout(120_000);
  social = await startSocial(browser, { files: { "docs/brand.md": "# Atlas brand\n\nAtlas helps small product teams plan their week.\n\n## Tone of voice\nCalm and direct.\n" } });
});
test.afterAll(async () => { await social?.stop(); });
const part = (frame, name) => frame.getByRole("region", { name, exact: true });

test("scout from nothing: no topic typed, a niche found, findings per network with checked sources, an idea drafted", async () => {
  const context = await social.open();
  const empty = await social.openTab(context, "Trends");
  await expect(empty.frame.getByText("No channel yet")).toBeVisible();
  await expect(part(empty.frame, "Channel trends").getByRole("button", { name: "Analyze trends" })).toHaveCount(0);
  await empty.page.close();
  await social.link();

  const { page, frame, errors, document } = await social.openTab(context, "Trends");
  const head = part(frame, "Channel trends");
  await expect(frame.getByText("No analysis yet")).toBeVisible();
  await expect(frame.getByText(/looks for what works now on Instagram and X/)).toBeVisible();
  let release;
  social.ai.state.scoutHold = new Promise((resolve) => { release = resolve; });
  await head.getByRole("button", { name: "Analyze trends" }).click();
  const progress = head.getByRole("status");
  await expect(progress).toContainText("Reading…", { timeout: 30_000 });
  await expect(progress).toContainText("Instagram");
  expect(await auditUi(document, {}), "while it runs").toEqual([]);
  social.ai.state.scoutHold = null;
  release();

  const instagram = part(frame, "Trends on Instagram");
  await expect(instagram).toBeVisible({ timeout: 60_000 });
  await expect(head.getByRole("status")).toHaveCount(0, { timeout: 30_000 });
  await expect(head).toContainText("Planning tools for small product teams");
  await expect(head).toContainText("Found by AI from docs/brand.md and 2 accounts.");
  await expect(instagram.getByRole("heading", { name: "Working on Instagram now" })).toBeVisible();
  await expect(instagram.getByRole("heading", { name: "In your niche" })).toBeVisible();
  await expect(instagram.locator(".trend")).toHaveCount(3);
  await expect(instagram).toContainText("Stickman animations on Instagram");
  await expect(instagram).not.toContainText("Made-up format");
  await expect(instagram).not.toContainText("Too old to count");
  const stickman = instagram.locator(".trend").first();
  await expect(stickman).toContainText("Seen ");
  await expect(stickman.getByRole("list", { name: "Sources" })).toContainText("Trends Example");
  await expect(stickman.getByRole("list", { name: "Sources" })).toContainText("Example, not read by Noyau");
  const x = part(frame, "Trends on X");
  await expect(x).toContainText("Not readable publicly");
  await expect(x).toContainText("without signing in");
  // The niche is asked without the web, each network with it, on Claude only: the flag went through Noyau to the proxy.
  expect(social.ai.state.scout.map(({ web, only }) => [web, only])).toEqual([[false, null], [true, "claude"], [true, "claude"]]);

  await stickman.getByRole("button", { name: "Add to calendar" }).click();
  await expect(stickman).toContainText("Draft in the calendar");
  const admin = await social.open();
  const from = new Date(Date.now() - 86_400_000).toISOString();
  const to = new Date(Date.now() + 3 * 86_400_000).toISOString();
  const calendar = await social.noyau.api(admin, "GET", `/api/plugins/social-copy/routes/calendar?project=${social.project.id}&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`);
  const drafts = JSON.stringify(calendar);
  expect(drafts).toContain("Animate a stickman planning a release week");
  expect(drafts).not.toContain("\"status\":\"scheduled\"");
  await admin.close();

  await head.getByRole("button", { name: "Correct" }).click();
  await frame.getByRole("textbox", { name: "Niche" }).fill("Calm planning for indie game studios");
  await frame.getByRole("button", { name: "Save" }).click();
  await expect(head).toContainText("Calm planning for indie game studios");
  await expect(head).toContainText("Written by you.");
  await expect(head).toContainText(/Last analysis .*, next /);
  await head.getByRole("checkbox", { name: "Analyze again every week" }).uncheck();
  await expect(head).not.toContainText(", next ");
  await head.getByRole("checkbox", { name: "Analyze again every week" }).check();
  await expect(head).toContainText(", next ");
  expect(errors).toEqual([]);
  await page.close();
  await context.close();
});

for (const look of LOOKS) {
  test(`scout looks: ${look.name}`, async () => {
    const context = await social.open(look);
    const view = await social.openTab(context, "Trends");
    await expect(part(view.frame, "Trends on Instagram")).toBeVisible({ timeout: 30_000 });
    expect(await auditUi(view.document, {})).toEqual([]);
    await wholeShot(view, `scout-${look.name}`);
    expect(view.errors).toEqual([]);
    await context.close();
  });
}
