// A project whose agents already list its accounts: followed from the first opening, then left to the user.
import { expect, test } from "@playwright/test";
import { agentsFile } from "../test/fake-agents.js";
import { auditUi, LOOKS, startSocial, wholeShot } from "./harness.mjs";

test.describe.configure({ mode: "serial" });
let social;
test.beforeAll(async ({ browser }) => {
  test.setTimeout(120_000);
  // The file bears the id of the plugin, and the copy under test has its own.
  social = await startSocial(browser, { files: { "README.md": "# Atlas", ".noyau/plugins/social-copy.json": JSON.stringify(agentsFile()) } });
});
test.afterAll(async () => { await social?.stop(); });

const LINE = "These accounts come from the project's agents.";
const rows = (frame) => frame.getByRole("region", { name: "Followed accounts" }).getByRole("listitem");
const check = async ({ document }) => {
  expect(await auditUi(document, {})).toEqual([]);
  expect(await document.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
};

for (const look of LOOKS) {
  test(`the accounts are there without adding any, with their figures and one line, ${look.name}`, async () => {
    const context = await social.open(look);
    for (const [tab, ready] of [["Overview", (frame) => expect(frame.getByRole("region", { name: "All networks, totals" })).toContainText("6,589", { timeout: 20_000 })], ["Accounts", (frame) => expect(rows(frame)).toHaveCount(3)]]) {
      const view = await social.openTab(context, tab);
      await ready(view.frame);
      await expect(view.frame.getByText(LINE)).toHaveCount(1);
      await expect(view.frame.getByRole("region", { name: "Accounts found" })).toHaveCount(0);
      await expect(view.frame.getByText("Updating…")).toHaveCount(0, { timeout: 20_000 });
      await check(view);
      await wholeShot(view, `opening-${tab.toLowerCase()}-${look.name}`);
      expect(view.errors).toEqual([]);
    }
    await context.close();
  });
}

test("an account removed stays removed, and is offered as coming from the agents", async () => {
  const context = await social.open();
  const { frame } = await social.openTab(context, "Accounts");
  await frame.getByRole("button", { name: "Remove @somebody_else on X" }).click();
  await frame.getByRole("button", { name: "Remove and delete history" }).click();
  await expect(rows(frame)).toHaveCount(2);
  await expect(frame.getByText(LINE)).toHaveCount(0);
  await context.close();
  for (const look of LOOKS) {
    const other = await social.open(look);
    const view = await social.openTab(other, "Accounts");
    await expect(rows(view.frame)).toHaveCount(2);
    await view.frame.getByRole("button", { name: "Find accounts" }).click();
    const found = view.frame.getByRole("region", { name: "Accounts found" });
    await expect(found.locator(".row--choice")).toHaveCount(1);
    await expect(found).toContainText("@somebody_else");
    await expect(found).toContainText("X · from your agents");
    await expect(found.getByRole("checkbox")).not.toBeChecked();
    await check(view);
    await wholeShot(view, `opening-found-${look.name}`);
    await other.close();
  }
});
