import { expect, test } from "@playwright/test";
import { signIn, sql, state } from "./helpers";

/*
 * The one-click email from the call panel: a saved address, an Interested
 * call, and the offer goes out after a short countdown with Undo. The E2E
 * server runs with EMAIL_DELIVERY=log, so nothing is really sent.
 */

test("logging an interested call emails every address, after a countdown that can be undone", async ({ page }) => {
  await signIn(page, "admin");
  const leadId = state.leads.unassigned[0];
  await page.goto(`/leads/${leadId}`);
  await expect(page.getByRole("heading", { name: "Log a call" })).toBeVisible();

  const box = page.getByTestId("auto-email");
  await expect(box).toContainText("No email on file");
  await box.getByLabel("Add an email address").fill("owner@quick.example.com");
  await box.getByRole("button", { name: "Save email" }).click();
  const tick = box.getByRole("checkbox", { name: /Email the offer/ });
  await expect(tick).toBeChecked();
  await box.getByText("Add another email address").click();
  await box.getByLabel("Add an email address").fill("info@quick.example.com");
  await box.getByRole("button", { name: "Save email" }).click();
  await expect(box).toContainText("To owner@quick.example.com, info@quick.example.com");

  // Changed their mind: Undo during the countdown sends nothing.
  await page.getByRole("button", { name: /^Interested/ }).click();
  await page.getByRole("button", { name: /^Save( & next)?$/ }).click();
  const bar = page.getByTestId("outbox-bar");
  await expect(bar).toContainText(/Emailing .* \(2 addresses\) in \d+s/);
  await bar.getByRole("button", { name: "Undo" }).click();
  await expect(bar).toContainText("cancelled");
  expect(await sql("select 1 from lead_emails where lead_id = $1", [leadId])).toHaveLength(0);

  // The countdown carries on even if "Save & next" has moved to another lead.
  await page.goto(`/leads/${leadId}`);
  await expect(tick).toBeChecked();
  await page.getByRole("button", { name: /^Interested/ }).click();
  await page.getByRole("button", { name: /^Save( & next)?$/ }).click();
  await page.getByTestId("outbox-bar").filter({ hasText: "Emailing" }).getByRole("button", { name: "Send now" }).click();
  await expect(page.getByTestId("outbox-bar").filter({ hasText: "Email recorded" })).toBeVisible();

  const rows = await sql<{ status: string; to_address: string }>("select status, to_address from lead_emails where lead_id = $1", [leadId]);
  expect(rows).toEqual([{ status: "sent", to_address: "owner@quick.example.com, info@quick.example.com" }]);
});
