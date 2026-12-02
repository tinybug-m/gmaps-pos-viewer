import { expect, test, type Page } from "@playwright/test";
import { signIn, sql, state } from "./helpers";

/*
 * The calling workflow around the call panel: the call timer, the email
 * offer after an interested call, the phone bar on small screens, pushback
 * answers in the brief and today's tally on the queue.
 */

async function openLead(page: Page, leadId: string) {
  await page.goto(`/leads/${leadId}`);
  await expect(page.getByRole("heading", { name: "Log a call" })).toBeVisible();
  await page.waitForLoadState("networkidle");
}

test.beforeEach(async ({ page }) => {
  await signIn(page, "callerA");
});

test("the call timer runs from the start of the call and its length is saved with the outcome", async ({ page }) => {
  const leadId = state.leads.callerA[1];
  await openLead(page, leadId);
  // Don't follow the next lead, so the saved call can be read back here.
  await page.getByLabel("Open the next lead after saving").uncheck();

  const timer = page.getByTestId("call-timer");
  await timer.getByRole("button", { name: "Start timer" }).click();
  await expect(timer).toContainText("On the call");
  await page.waitForTimeout(1200);
  await page.getByRole("button", { name: /^Busy/ }).click();
  await expect(timer).toContainText("starts when you tap the number");

  const [row] = await sql<{ duration_sec: number | null }>(
    "select duration_sec from call_logs where lead_id = $1 and outcome = 'busy' order by called_at desc limit 1",
    [leadId],
  );
  expect(row.duration_sec).toBeGreaterThanOrEqual(1);
});

test("an interested call offers the follow-up email instead of moving on", async ({ page }) => {
  const leadId = state.leads.callerA[1];
  await openLead(page, leadId);
  await page.getByLabel("Open the next lead after saving").check();

  await page.getByRole("button", { name: /^Interested/ }).click();
  // It says what will happen: save, without "& next".
  await page.getByRole("button", { name: "Save", exact: true }).click();

  const prompt = page.getByRole("status").filter({ hasText: "Saved as interested" });
  await expect(prompt).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/leads/${leadId}$`));
  await prompt.getByRole("button", { name: "Write email" }).click();
  await expect(page.getByRole("dialog", { name: /^Email E2E Plumbing/ })).toBeVisible();
});

test("on a phone, a bottom bar keeps Call and Log in reach until the call panel is on screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openLead(page, state.leads.callerA[0]);

  const bar = page.getByTestId("mobile-call-bar");
  await expect(bar.getByRole("link", { name: /^Call / })).toBeVisible();
  await bar.getByRole("link", { name: "Log what happened" }).click();
  await expect(page.getByRole("heading", { name: "Log a call" })).toBeInViewport();
  await expect(bar).toHaveAttribute("inert", "");
});

test("the brief has answers for common pushback, using the lead's own website problem", async ({ page }) => {
  await openLead(page, state.leads.callerA[0]);
  const answers = page.getByTestId("objections");
  await answers.getByText("If they push back").click();
  await expect(answers.getByText("We already have someone for our website")).toBeVisible();
  await expect(answers.getByText(/I noticed there's no description for Google to show under your listing/)).toBeVisible();
});

test("the queue shows today's tally next to Start calling", async ({ page }) => {
  await page.goto("/queue");
  const today = page.getByRole("region", { name: "You today" });
  await expect(today).toBeVisible();
  await expect(today.getByText("calls")).toBeVisible();
  await expect(page.getByRole("link", { name: "Start calling" })).toBeVisible();
});
