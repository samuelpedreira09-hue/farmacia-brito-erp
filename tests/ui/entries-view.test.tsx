import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { LazyMotion, domAnimation } from "motion/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/ui/api", () => ({
  callAction: vi.fn(async () => ({ ok: true, data: { rows: [], total: 0, page: 1, pageSize: 10 } })),
  isMocked: () => false,
}));
let searchParams = new URLSearchParams();
const router = { replace: vi.fn(), push: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/estoque/entradas", useSearchParams: () => searchParams }));

const { EntriesView } = await import("@/components/entries/entries-view");

function renderView() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <LazyMotion features={domAnimation}>
        <EntriesView />
      </LazyMotion>
    </QueryClientProvider>,
  );
}
afterEach(() => {
  cleanup();
  router.replace.mockReset();
});

describe("Entradas — abas", () => {
  it("sem ?aba (F4) abre a Manual com o scanner focado", () => {
    searchParams = new URLSearchParams();
    renderView();
    expect(screen.getByRole("tab", { name: "Manual" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("textbox", { name: /Leitor de código de barras/ })).toHaveFocus();
  });

  it("?aba=nfe abre a NF-e com upload e histórico; setas trocam de aba", async () => {
    const user = userEvent.setup();
    searchParams = new URLSearchParams({ aba: "nfe" });
    renderView();
    expect(screen.getByRole("tab", { name: "NF-e (XML)" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("button", { name: "Escolher arquivo XML" })).toBeInTheDocument();
    expect(await screen.findByText("Nenhuma NF-e importada")).toBeInTheDocument();

    screen.getByRole("tab", { name: "NF-e (XML)" }).focus();
    await user.keyboard("{ArrowLeft}");
    expect(router.replace).toHaveBeenLastCalledWith("/estoque/entradas", { scroll: false });
  });
});
