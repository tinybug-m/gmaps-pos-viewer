import { expect, test } from "@playwright/test";
import { signIn, sql, state } from "./helpers";

/*
 * Writing, reviewing and sending the outreach email. The E2E server runs
 * with EMAIL_DELIVERY=log (playwright.config.ts): emails are recorded in the
 * history but never sent.
 */

test("a caller writes, reviews and sends the outreach email, and it lands in the history", async ({ page }) => {
  await signIn(page, "callerA");
  const leadId = state.leads.callerA[2];
  await page.goto(`/leads/${leadId}`);
  await page.waitForLoadState("networkidle");

  await page.getByRole("button", { name: "Write email" }).click();
  const dialog = page.getByRole("dialog", { name: /^Email E2E Plumbing/ });
  await expect(dialog).toBeVisible();

  // Filled in from the lead, in the house template.
  await expect(dialog.getByLabel("Subject")).toHaveValue(/^A free website redesign for E2E Plumbing \d$/);
  await expect(dialog.getByLabel("Message")).toHaveValue(/\*\*an SEO package with a FREE full website redesign\*\*/);
  await expect(dialog.getByLabel("Message")).toHaveValue(/there's no description for Google to show/);
  const preview = dialog.frameLocator('iframe[title="Email preview"]');
  await expect(preview.locator("strong", { hasText: "FREE full website redesign" })).toBeVisible();

  // No address on file: sending is blocked until there is one.
  await expect(dialog.getByRole("button", { name: /Review & send/ })).toBeDisabled();
  // The caller adds the addresses they found; each is saved on the lead and ticked.
  for (const address of ["owner@e2e-plumbing.example.com", "Info@E2E-Plumbing.example.com"]) {
    await dialog.getByLabel("Add an email address").fill(address);
    await dialog.getByRole("button", { name: "Save email" }).click();
    await expect(dialog.getByRole("checkbox", { name: new RegExp(address.toLowerCase().replace(/\./g, "\\.")) })).toBeChecked();
  }
  await dialog.getByLabel("Subject").fill("A free website redesign for your plumbing business");
  await expect.poll(() => preview.locator("title").textContent()).toBe("A free website redesign for your plumbing business");

  await dialog.getByRole("button", { name: /Review & send/ }).click();
  await expect(dialog.getByText("owner@e2e-plumbing.example.com, info@e2e-plumbing.example.com", { exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "Send to 2 addresses" }).click();
  await expect(dialog.getByText(/Email recorded for owner@e2e-plumbing\.example\.com, info@e2e-plumbing\.example\.com/)).toBeVisible();
  await dialog.getByRole("button", { name: "Done" }).click();

  const history = page.getByRole("region", { name: "History" });
  await expect(history.getByText("A free website redesign for your plumbing business")).toBeVisible();
  const rows = await sql<{ status: string; to_address: string }>("select status, to_address from lead_emails where lead_id = $1", [leadId]);
  expect(rows).toEqual([{ status: "sent", to_address: "owner@e2e-plumbing.example.com, info@e2e-plumbing.example.com" }]);
  const saved = await sql<{ address: string }>("select address from lead_contact_emails where lead_id = $1 order by created_at", [leadId]);
  expect(saved.map((r) => r.address)).toEqual(["owner@e2e-plumbing.example.com", "info@e2e-plumbing.example.com"]);
});

test("a supervisor can't email a prospect", async ({ page }) => {
  await signIn(page, "supervisor");
  await page.goto(`/leads/${state.leads.callerA[0]}`);
  await expect(page.getByRole("heading", { name: "Add a note" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Write email" })).toHaveCount(0);
});
