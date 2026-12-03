import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/**
 * Acessibilidade (F4-T4-02): AxeBuilder com WCAG 2.0/2.1 níveis A e AA.
 * - /login é público e sempre roda.
 * - As telas internas só rodam com E2E_EMAIL/E2E_PASSWORD no ambiente (ADR-024); nunca versionar senhas.
 * - Falha apenas em violações serious/critical; as demais são listadas no console.
 */
const email = process.env.E2E_EMAIL;
const password = process.env.E2E_PASSWORD;

/** Telas internas auditadas. A tela de produtos do app vive em /estoque/produtos. */
const PRIVATE_PAGES = ["/", "/balcao", "/estoque/lotes", "/estoque/produtos", "/relatorios"] as const;

async function login(page: Page, next: string) {
  await page.goto(`/login?next=${encodeURIComponent(next)}`);
  await page.waitForLoadState("networkidle");
  await page.getByLabel(/e-mail/i).fill(email!);
  await page.getByLabel(/senha/i).first().fill(password!);
  await page.getByRole("button", { name: /entrar/i }).click();
  await expect(page).not.toHaveURL(/\/login/, { timeout: 20_000 });
}

async function audit(page: Page, path: string) {
  await page.waitForLoadState("networkidle");
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();

  const blocking = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  const rest = results.violations.filter((v) => v.impact !== "serious" && v.impact !== "critical");

  for (const v of rest) {
    console.warn(`[a11y] ${path}: ${v.impact ?? "sem impacto"} · ${v.id} — ${v.help} (${v.nodes.length} nó(s))`);
  }

  expect(
    blocking.map(
      (v) => `${v.impact} · ${v.id} — ${v.help} :: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`,
    ),
  ).toEqual([]);
}

test("login: sem violações serious/critical (WCAG A/AA)", async ({ page }) => {
  await page.goto("/login");
  await audit(page, "/login");
});

test.describe("telas internas", () => {
  test.skip(!email || !password, "defina E2E_EMAIL e E2E_PASSWORD para rodar");

  for (const path of PRIVATE_PAGES) {
    test(`${path}: sem violações serious/critical (WCAG A/AA)`, async ({ page }) => {
      await login(page, path);
      await audit(page, path);
    });
  }
});
