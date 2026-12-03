import { expect, test, type Page } from "@playwright/test";

/**
 * E2E dos fluxos principais (F4-T4-01).
 * - Credenciais por papel (contas de dev, ADR-016); sem elas o fluxo se pula.
 * - Banco compartilhado: cada entrada usa um lote próprio com sufixo aleatório.
 * - Seletores só por role/label (getByRole/getByLabel), nunca por classe CSS.
 */
const FREE_EAN = "7891000000007"; // Novalgina (seed, classe livre, com lotes válidos)
const CONTROLLED_EAN = "7891000001523"; // Rivotril (seed, controlado B1)

const clerkEmail = process.env.E2E_EMAIL_CLERK;
const clerkPassword = process.env.E2E_PASSWORD_CLERK;
const stockEmail = process.env.E2E_EMAIL_STOCK;
const stockPassword = process.env.E2E_PASSWORD_STOCK;
const managerEmail = process.env.E2E_EMAIL;
const managerPassword = process.env.E2E_PASSWORD;

function skipWithout(email: string | undefined, password: string | undefined, label: string) {
  test.skip(!email || !password, `defina ${label} para rodar`);
}

async function login(page: Page, email: string, password: string, next: string) {
  await page.goto(`/login?next=${encodeURIComponent(next)}`);
  // espera a hidratação (sem requisições pendentes) e envia UMA vez; sob carga o redirect pode passar de 3 s
  await page.waitForLoadState("networkidle");
  await page.getByLabel(/e-mail/i).fill(email);
  await page.getByLabel(/senha/i).first().fill(password);
  await page.getByRole("button", { name: /entrar/i }).click();
  await expect(page).not.toHaveURL(/\/login/, { timeout: 20_000 });
}

/** Bipa o EAN no leitor de código de barras (o leitor USB age como teclado: Enter confirma). */
async function scan(page: Page, ean: string) {
  const scanner = page.getByLabel("Leitor de código de barras");
  await expect(scanner).toBeVisible();
  await scanner.fill(ean);
  await scanner.press("Enter");
}

/** Sufixo único por execução: o banco é compartilhado entre projetos e rodadas. */
function uniqueLot() {
  const stamp = Date.now().toString(36).toUpperCase();
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `E2E-${stamp}-${rand}`;
}

test.describe("fluxos principais", () => {
  test("estoque: entrada manual de produto livre e lote listado em /estoque/lotes", async ({ page }) => {
    skipWithout(stockEmail, stockPassword, "E2E_EMAIL_STOCK e E2E_PASSWORD_STOCK");
    const lot = uniqueLot();

    await login(page, stockEmail!, stockPassword!, "/estoque/entradas");
    await scan(page, FREE_EAN);

    const form = page.getByRole("form", { name: /Entrada de Novalgina/ });
    await expect(form).toBeVisible({ timeout: 20_000 });
    await form.getByLabel(/^Lote/).fill(lot);
    await form.getByLabel(/^Validade/).fill("31/12/2030");
    await form.getByLabel(/^Quantidade/).fill("7");
    await form.getByRole("button", { name: "Registrar entrada" }).click();

    await expect(page.getByText(/Entrada registrada/)).toBeVisible({ timeout: 20_000 });

    await page.goto("/estoque/lotes");
    const search = page.getByRole("searchbox", { name: "Buscar por produto, EAN ou lote" });
    // A DataTable só aplica o filtro no submit do form (ou ao limpar): fill sozinho não busca.
    await search.fill(lot);
    await search.press("Enter");
    await expect(page.getByRole("cell", { name: lot, exact: false })).toBeVisible({ timeout: 20_000 });
  });

  test("balcão: bipa produto livre, F9 finaliza e mostra o toast de venda", async ({ page }) => {
    skipWithout(clerkEmail, clerkPassword, "E2E_EMAIL_CLERK e E2E_PASSWORD_CLERK");

    await login(page, clerkEmail!, clerkPassword!, "/balcao");
    await scan(page, FREE_EAN);

    await expect(page.getByRole("list", { name: "Carrinho" })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole("listitem", { name: /Novalgina/ })).toBeVisible({ timeout: 20_000 });

    await page.keyboard.press("F9");
    await expect(page.getByText(/Venda registrada/)).toBeVisible({ timeout: 20_000 });
  });

  test("balcão: produto controlado é bloqueado com o aviso de receita", async ({ page }) => {
    skipWithout(clerkEmail, clerkPassword, "E2E_EMAIL_CLERK e E2E_PASSWORD_CLERK");

    await login(page, clerkEmail!, clerkPassword!, "/balcao");
    await scan(page, CONTROLLED_EAN);

    await expect(page.getByText("Exige receita — encaminhe ao farmacêutico")).toBeVisible({ timeout: 20_000 });
  });

  test("gerente: /relatorios abre a curva ABC", async ({ page }) => {
    skipWithout(managerEmail, managerPassword, "E2E_EMAIL e E2E_PASSWORD");

    await login(page, managerEmail!, managerPassword!, "/relatorios");

    await expect(page.getByRole("tab", { name: "Curva ABC" })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("heading", { name: "Pareto do faturamento" })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole("searchbox", { name: "Filtrar produto" })).toBeVisible();
  });

  test("gerente: /configuracoes/auditoria lista os eventos", async ({ page }) => {
    skipWithout(managerEmail, managerPassword, "E2E_EMAIL e E2E_PASSWORD");

    await login(page, managerEmail!, managerPassword!, "/configuracoes/auditoria");

    await expect(page.getByRole("heading", { name: "Auditoria" })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole("cell", { name: "Lotes" }).first()).toBeVisible({ timeout: 20_000 });
  });
});
