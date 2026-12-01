import { expect, test, type Page } from "@playwright/test";
import { signIn, sql, state } from "./helpers";

/*
 * The call panel's safety net: one-tap outcomes with undo that follows you
 * to the next lead, a confirm step before anything closes a lead, skip kept
 * apart with a reason, and correcting an earlier outcome from the history.
 */

const liveCalls = async (leadId: string) =>
  Number((await sql<{ n: string }>("select count(*) as n from call_logs where lead_id = $1 and voided_at is null", [leadId]))[0].n);
const skips = async (leadId: string) =>
  Number((await sql<{ n: string }>("select count(*) as n from lead_skips where lead_id = $1 and voided_at is null", [leadId]))[0].n);

async function openLead(page: Page, leadId: string) {
  await page.goto(`/leads/${leadId}`);
  await expect(page.getByRole("heading", { name: "Log a call" })).toBeVisible();
  await page.waitForLoadState("networkidle");
}

test.beforeEach(async ({ page }) => {
  await signIn(page, "callerA");
});

test("an accidental tap is undone from the undo bar, even after moving to the next lead", async ({ page }) => {
  const leadId = state.leads.callerA[2];
  await openLead(page, leadId);
  const before = await liveCalls(leadId);

  await page.getByRole("button", { name: /^Busy/ }).click();
  await expect(page).not.toHaveURL(new RegExp(leadId));
  const bar = page.getByTestId("undo-bar");
  await expect(bar).toContainText("Busy");
  expect(await liveCalls(leadId)).toBe(before + 1);

  await bar.getByRole("button", { name: /^Undo/ }).click();
  await expect(bar).toContainText("Undone");
  await expect(page).toHaveURL(new RegExp(`/leads/${leadId}$`));
  expect(await liveCalls(leadId)).toBe(before);
  await expect(page.getByText("Undone by Casey Caller").first()).toBeVisible();
});

test("outcomes that close a lead ask first, and Cancel records nothing", async ({ page }) => {
  const leadId = state.leads.callerA[2];
  await openLead(page, leadId);
  const before = await liveCalls(leadId);

  await page.getByRole("button", { name: /^Do not call/ }).click();
  await expect(page.getByText("Closes the lead for good.")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Save: do not call/ })).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("button", { name: /^Do not call/ })).toBeVisible();
  expect(await liveCalls(leadId)).toBe(before);
});

test("skipping is separate from outcomes, needs a reason, and can be undone", async ({ page }) => {
  const leadId = state.leads.callerA[2];
  await openLead(page, leadId);
  const before = await skips(leadId);

  await page.getByRole("button", { name: "Skip this lead…" }).click();
  const skip = page.getByRole("button", { name: /^Skip & go to next lead|^Skip lead$/ });
  await expect(skip).toBeDisabled();
  await page.getByLabel("Closed right now").check();
  await skip.click();

  const bar = page.getByTestId("undo-bar");
  await expect(bar).toContainText("Skipped: Closed right now");
  expect(await skips(leadId)).toBe(before + 1);
  await bar.getByRole("button", { name: /^Undo/ }).click();
  await expect(page).toHaveURL(new RegExp(`/leads/${leadId}$`));
  expect(await skips(leadId)).toBe(before);
});

test("an earlier outcome can be corrected from the history", async ({ page }) => {
  const leadId = state.leads.callerA[2];
  await openLead(page, leadId);
  // Stay on this lead after saving.
  await page.getByLabel("Open the next lead after saving").uncheck();
  await page.getByRole("button", { name: /^No answer/ }).click();
  await expect(page.getByTestId("last-saved")).toContainText("No answer");

  const history = page.getByRole("region", { name: "History" });
  await history.getByRole("button", { name: "Correct outcome" }).first().click();
  await history.getByLabel("It was actually…").selectOption("voicemail");
  await history.getByLabel(/^Why/).fill("Tapped the wrong outcome");
  await history.getByRole("button", { name: "Save correction" }).click();

  await expect(history.getByText(/Corrected from No answer by Casey Caller/)).toBeVisible();
  const [latest] = await sql<{ outcome: string }>(
    "select outcome from call_logs where lead_id = $1 and voided_at is null order by called_at desc limit 1",
    [leadId],
  );
  expect(latest.outcome).toBe("voicemail");
});
