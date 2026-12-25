// The AI used for research, in a real Noyau that offers the choice: default, saved choice, and the card when another AI had to answer.
import { expect, test } from "@playwright/test";
import { auditUi, LOOKS, startSocial, wholeShot } from "./harness.mjs";

test.describe.configure({ mode: "serial" });
let social;
test.beforeAll(async ({ browser }) => {
  test.setTimeout(120_000);
  social = await startSocial(browser, { engines: ["claude", "antigravity", "codex"], files: { "docs/brand.md": "# Atlas brand\n\nAtlas helps small product teams plan their week.\n" } });
  await social.link();
});
test.afterAll(async () => { await social?.stop(); });
const part = (frame, name) => frame.getByRole("region", { name, exact: true });

test("Codex by default, the choice is kept, and the card says when another AI searched", async () => {
  const context = await social.open();
  const { page, frame, errors } = await social.openTab(context, "Trends");
  const head = part(frame, "Channel trends");
  const choice = head.getByRole("combobox", { name: "AI used for research" });
  await expect(choice).toHaveValue("codex");
  await expect(choice.getByRole("option")).toHaveText(["Codex", "Claude"]);
  social.ai.state.noQuota = "codex";
  await head.getByRole("button", { name: "Analyze trends" }).click();
  const instagram = part(frame, "Trends on Instagram");
  await expect(instagram).toContainText("by Claude, because Codex could not answer", { timeout: 60_000 });
  expect(social.ai.state.scout.filter(({ web }) => web).map(({ engine, only }) => [engine, only])).toEqual([["codex", "codex,claude"], ["codex", "codex,claude"]]);

  await choice.selectOption("claude");
  await expect(choice).toBeEnabled();
  await page.close();
  const again = await social.openTab(context, "Trends");
  await expect(part(again.frame, "Channel trends").getByRole("combobox", { name: "AI used for research" })).toHaveValue("claude");
  social.ai.state.noQuota = null;
  await part(again.frame, "Channel trends").getByRole("button", { name: "Analyze trends" }).click();
  await expect(part(again.frame, "Trends on Instagram")).toContainText(/Searched .* by Claude$|by Claude(?!,)/, { timeout: 60_000 });
  await expect(part(again.frame, "Trends on Instagram")).not.toContainText("could not answer");
  expect(social.ai.state.scout.at(-1).engine).toBe("claude");
  expect([...errors, ...again.errors]).toEqual([]);
  // For the screenshots: Codex chosen, Claude answered.
  social.ai.state.noQuota = "codex";
  await part(again.frame, "Channel trends").getByRole("combobox", { name: "AI used for research" }).selectOption("codex");
  await part(again.frame, "Channel trends").getByRole("button", { name: "Analyze trends" }).click();
  await expect(part(again.frame, "Trends on Instagram")).toContainText("because Codex could not answer", { timeout: 60_000 });
  await context.close();
});

for (const look of LOOKS) {
  test(`engine looks: ${look.name}`, async () => {
    const context = await social.open(look);
    const view = await social.openTab(context, "Trends");
    await expect(part(view.frame, "Trends on Instagram")).toBeVisible({ timeout: 30_000 });
    await expect(view.frame.getByRole("combobox", { name: "AI used for research" })).toBeVisible();
    expect(await auditUi(view.document, {})).toEqual([]);
    const state = await part(view.frame, "Trends on X").getByText("Not readable publicly", { exact: true }).boundingBox();
    expect(state.height, "the state stays on one line").toBeLessThan(32);
    await wholeShot(view, `scout-engine-${look.name}`);
    expect(view.errors).toEqual([]);
    await context.close();
  });
}
