import { expect, test, type Page } from "@playwright/test";

/**
 * Smoke E2E.
 * - Públicos: sempre rodam (proxy + /login).
 * - Autenticados: só com E2E_EMAIL/E2E_PASSWORD no ambiente (contas de dev, ADR-016). Nunca versionar senhas.
 */
const email = process.env.E2E_EMAIL;
const password = process.env.E2E_PASSWORD;

async function login(page: Page, next = "/") {
  await page.goto(`/login?next=${encodeURIComponent(next)}`);
  // espera a hidratação (sem requisições pendentes) e envia UMA vez; sob carga o redirect pode passar de 3 s
  await page.waitForLoadState("networkidle");
  await page.getByLabel(/e-mail/i).fill(email!);
  await page.getByLabel(/senha/i).first().fill(password!);
  await page.getByRole("button", { name: /entrar/i }).click();
  await expect(page).not.toHaveURL(/\/login/, { timeout: 20_000 });
}

test.describe("público", () => {
  test("rota protegida sem sessão redireciona para /login com next", async ({ page }) => {
    await page.goto("/estoque/lotes");
    await expect(page).toHaveURL(/\/login\?next=%2Festoque%2Flotes/);
    await expect(page.locator("html")).toHaveAttribute("lang", "pt-BR");
    await expect(page.getByRole("button", { name: /entrar/i })).toBeVisible();
  });

  test("next externo é ignorado na tela de login (sem open redirect)", async ({ page }) => {
    await page.goto("/login?next=//evil.example");
    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByRole("button", { name: /entrar/i })).toBeVisible();
  });
});

test.describe("autenticado", () => {
  test.skip(!email || !password, "defina E2E_EMAIL e E2E_PASSWORD para rodar");

  test("login leva ao destino e mostra o Dashboard", async ({ page }) => {
    await login(page, "/");
    await expect(page.getByRole("heading", { name: "Visão geral" })).toBeVisible({ timeout: 15_000 });
  });

  test("navega pela sidebar e abre a paleta com Ctrl+K", async ({ page }) => {
    await login(page, "/");
    await page.getByRole("link", { name: /Lotes/ }).first().click();
    await expect(page).toHaveURL(/\/estoque\/lotes/, { timeout: 15_000 });
    await expect(async () => {
      await page.keyboard.press("Control+k");
      await expect(page.getByRole("dialog")).toBeVisible({ timeout: 1_000 });
    }).toPass({ timeout: 15_000 });
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toBeHidden();
  });

  test("sair volta para /login", async ({ page }) => {
    await login(page, "/");
    await page.getByRole("button", { name: /^Menu do usuário/ }).click();
    await page.getByRole("menuitem", { name: /sair/i }).click();
    await expect(page).toHaveURL(/\/login/, { timeout: 15_000 });
  });
});
