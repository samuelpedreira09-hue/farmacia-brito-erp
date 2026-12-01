import { expect, test } from "@playwright/test";

test("shell abre em pt-BR com a Visão geral", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("lang", "pt-BR");
  await expect(page.getByRole("heading", { name: "Visão geral" })).toBeVisible();
});

test("navega pela sidebar até Lotes & Validade", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: /Lotes/ }).first().click();
  await expect(page).toHaveURL(/\/estoque\/lotes$/);
});

test("Ctrl+K abre a paleta de comandos", async ({ page }) => {
  await page.goto("/");
  // o listener do atalho só existe após a hidratação: repete até a paleta abrir
  await expect(async () => {
    await page.keyboard.press("Control+k");
    await expect(page.getByRole("dialog")).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
});
