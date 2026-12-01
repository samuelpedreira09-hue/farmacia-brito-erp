import { expect, test } from "@playwright/test";

test("página inicial abre em pt-BR", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("lang", "pt-BR");
  await expect(page.getByRole("heading", { name: "Farmácia Brito ERP" })).toBeVisible();
});
