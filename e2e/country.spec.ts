import { expect, test } from "@playwright/test";
import { signIn, state } from "./helpers";

test("a caller switches country, and the queue and Next stay on it", async ({ page }) => {
  await signIn(page, "callerA");
  await page.goto("/queue");
  const country = page.getByRole("group", { name: "Country" });
  const row = (n: number) => page.getByRole("link", { name: `E2E Plumbing ${n}`, exact: true });

  await country.getByRole("button", { name: /^USA/ }).click();
  await expect(row(1)).toHaveCount(0);
  await expect(row(3)).toBeVisible();
  await page.screenshot({ path: "test-results/country-queue.png" });

  await page.reload();
  await expect(country.getByRole("button", { name: /^USA/ })).toHaveAttribute("aria-pressed", "true");

  await page.goto(`/leads/${state.leads.callerA[2]}`);
  await expect(page.getByRole("heading", { name: "Log a call" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Queue" })).toHaveCount(0); // the only US lead

  await page.goto("/queue");
  await country.getByRole("button", { name: /^UK/ }).click();
  await expect(row(3)).toHaveCount(0);
  await expect(row(1)).toBeVisible();

  await page.goto("/leads");
  await country.getByRole("button", { name: /^USA/ }).click();
  await expect(page).toHaveURL(/country=US/);
  await expect(page.getByText("E2E Plumbing 3").first()).toBeVisible();
  await expect(page.getByText("E2E Plumbing 1")).toHaveCount(0);
  await page.screenshot({ path: "test-results/country-leads.png" });
});
