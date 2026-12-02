import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { LazyMotion, domAnimation } from "motion/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { todayInAppTz, type ActionResult, type DispensationRow } from "@/lib/contracts";
import { addDaysIsoUtc } from "@/lib/ui/date-math";
import { allowedKinds, needsNotification, requiredKinds, validUntil } from "@/lib/ui/prescription-rules";

const callAction = vi.fn<(name: string, input?: unknown) => Promise<ActionResult<unknown>>>();
vi.mock("@/lib/ui/api", () => ({
  callAction: (name: string, input?: unknown) => callAction(name, input),
  isMocked: () => false,
}));
const toastSuccess = vi.fn();
vi.mock("sonner", () => ({ toast: { success: (m: string) => toastSuccess(m), error: vi.fn(), info: vi.fn() } }));

const { NewDispensation } = await import("@/components/controlled/new-dispensation");
const { DispensationDrawer } = await import("@/components/controlled/dispensation-queue");

const VALID_CPF = "52998224725";
const br = (iso: string) => iso.split("-").reverse().join("/");
const today = todayInAppTz();

const product = (ean: string, name: string, classification: string, controlled_list: string | null) => ({
  id: `10000000-0000-4000-8000-${ean.slice(-12)}`,
  ean,
  name,
  presentation: "cx",
  classification,
  controlled_list,
  sale_price: 10,
  active: true,
  stock: { sellable_balance: 30 },
});
const CATALOG: Record<string, ReturnType<typeof product>> = {
  "7896226500126": product("7896226500126", "Rivotril 2mg", "controlled", "B1"),
  "7896004712345": product("7896004712345", "Amoxicilina 500mg", "antimicrobial", null),
  "7897705201237": product("7897705201237", "Ozempic 1mg", "glp1", null),
  "7891058000110": product("7891058000110", "Dipirona 500mg", "free", null),
  "7891000000014": product("7891000000014", "Fenobarbital 100mg", "controlled", "C1"),
};

function wrap(ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <LazyMotion features={domAnimation}>{ui}</LazyMotion>
    </QueryClientProvider>,
  );
}

async function scan(user: ReturnType<typeof userEvent.setup>, ean: string) {
  await user.click(screen.getByRole("textbox", { name: /Leitor de código de barras/ }));
  await user.keyboard(`${ean}{Enter}`);
}

async function fillCommon(user: ReturnType<typeof userEvent.setup>, overrides: Partial<Record<string, string>> = {}) {
  const v = { prescriber: "Ana Souza", number: "12345", patient: "Maria da Silva", date: br(today), ...overrides };
  await user.type(screen.getByLabelText(/^Nome do prescritor/), v.prescriber);
  await user.type(screen.getByLabelText(/^Número/), v.number);
  await user.type(screen.getByLabelText(/^Nome do paciente/), v.patient);
  await user.type(screen.getByLabelText(/^Data da receita/), v.date);
}

const kindOptions = () =>
  within(screen.getByLabelText(/^Tipo de receita/))
    .getAllByRole("option")
    .map((o) => o.textContent)
    .filter((t) => t !== "Selecione" && t !== "Adicione os itens primeiro");

beforeEach(() => {
  callAction.mockReset();
  toastSuccess.mockReset();
  callAction.mockImplementation(async (name, input) => {
    if (name === "products.getByEan") return { ok: true, data: CATALOG[(input as { ean: string }).ean] ?? null };
    if (name === "dispensation.create") return { ok: true, data: { prescription: {}, dispensation: { id: "d1" }, items: [] } };
    return { ok: false, error: { code: "INTERNAL", message: "inesperado" } };
  });
});
afterEach(cleanup);

describe("Regras de receita (espelho de required_prescription_kinds)", () => {
  it("tipos por classe/lista e interseção entre itens", () => {
    expect(requiredKinds("controlled", "A1")).toEqual(["notification_a"]);
    expect(requiredKinds("controlled", "B2")).toEqual(["notification_b"]);
    expect(requiredKinds("controlled", "C1")).toEqual(["special_control"]);
    expect(requiredKinds("antimicrobial", null)).toEqual(["antimicrobial", "special_control"]);
    expect(requiredKinds("glp1", null)).toEqual(["special_control", "common"]);
    expect(requiredKinds("free", null)).toBeNull();
    expect(allowedKinds([{ classification: "antimicrobial", controlled_list: null }, { classification: "glp1", controlled_list: null }])).toEqual(["special_control"]);
    expect(allowedKinds([{ classification: "controlled", controlled_list: "B1" }, { classification: "antimicrobial", controlled_list: null }])).toEqual([]);
    expect(needsNotification([{ classification: "controlled", controlled_list: "B1" }])).toBe(true);
    expect(needsNotification([{ classification: "controlled", controlled_list: "C1" }])).toBe(false);
    expect(validUntil("2026-12-01", "antimicrobial")).toBe("2026-12-11");
    expect(validUntil("2026-12-01", "special_control")).toBe("2026-12-31");
  });
});

describe("Nova dispensação", () => {
  it("produto livre não entra: 'venda pelo Balcão'", async () => {
    const user = userEvent.setup();
    wrap(<NewDispensation />);
    await scan(user, "7891058000110");
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Dipirona 500mg não exige receita retida.");
    expect(within(alert).getByRole("link", { name: "Venda pelo Balcão." })).toHaveAttribute("href", "/balcao");
    expect(screen.queryByRole("list", { name: "Itens da dispensação" })).not.toBeInTheDocument();
  });

  it("filtra os tipos de receita pelos itens", async () => {
    const user = userEvent.setup();
    wrap(<NewDispensation />);
    expect(screen.getByLabelText(/^Tipo de receita/)).toBeDisabled();

    await scan(user, "7896004712345"); // antimicrobiano
    await screen.findByRole("list", { name: "Itens da dispensação" });
    expect(kindOptions()).toEqual(["Receita de antimicrobiano (retenção)", "Receita de Controle Especial (2 vias)"]);

    await scan(user, "7897705201237"); // + GLP-1 → só controle especial (auto-selecionado)
    await waitFor(() => expect(kindOptions()).toEqual(["Receita de Controle Especial (2 vias)"]));
    expect(screen.getByLabelText(/^Tipo de receita/)).toHaveValue("special_control");
  });

  it("B1 + antimicrobiano: tipos incompatíveis pedem dispensações separadas", async () => {
    const user = userEvent.setup();
    wrap(<NewDispensation />);
    await scan(user, "7896226500126");
    await waitFor(() => expect(screen.getByLabelText(/^Tipo de receita/)).toHaveValue("notification_b"));
    await scan(user, "7896004712345");
    expect(await screen.findByText("Os itens exigem tipos de receita diferentes: faça dispensações separadas.")).toBeInTheDocument();
    expect(screen.getByLabelText(/^Tipo de receita/)).toHaveValue("");
  });

  it("lista B exige CPF válido do paciente e nº da notificação", async () => {
    const user = userEvent.setup();
    wrap(<NewDispensation />);
    await scan(user, "7896226500126");
    await waitFor(() => expect(screen.getByLabelText(/^Tipo de receita/)).toHaveValue("notification_b"));
    await fillCommon(user);
    await user.click(screen.getByRole("button", { name: "Registrar dispensação" }));
    expect(await screen.findByText("CPF do paciente é obrigatório para listas A e B")).toBeInTheDocument();
    expect(screen.getByText("Número da notificação é obrigatório para listas A e B")).toBeInTheDocument();

    await user.type(screen.getByLabelText(/^CPF do paciente/), "123.456.789-00");
    await user.click(screen.getByRole("button", { name: "Registrar dispensação" }));
    expect(await screen.findByText("CPF inválido")).toBeInTheDocument();

    await user.clear(screen.getByLabelText(/^CPF do paciente/));
    await user.type(screen.getByLabelText(/^CPF do paciente/), "529.982.247-25");
    await user.type(screen.getByLabelText(/^Nº da notificação/), "BA-0001234");
    await user.click(screen.getByRole("button", { name: "Registrar dispensação" }));
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith("Dispensação registrada — aguardando o farmacêutico RT"));
    expect(callAction).toHaveBeenCalledWith("dispensation.create", {
      prescription: expect.objectContaining({
        kind: "notification_b",
        prescriber_name: "Ana Souza",
        prescriber_council: "CRM",
        prescriber_number: "12345",
        prescriber_uf: "BA",
        patient_name: "Maria da Silva",
        patient_document: VALID_CPF,
        notification_number: "BA-0001234",
        prescribed_on: today,
        is_electronic: false,
      }),
      items: [{ product_id: CATALOG["7896226500126"]!.id, quantity: 1 }],
    });
  });

  it("data futura é recusada; receita vencida avisa a validade", async () => {
    const user = userEvent.setup();
    wrap(<NewDispensation />);
    await scan(user, "7891000000014"); // C1 → controle especial (30 dias)
    await waitFor(() => expect(screen.getByLabelText(/^Tipo de receita/)).toHaveValue("special_control"));
    await fillCommon(user, { date: br(addDaysIsoUtc(today, 1)) });
    await user.click(screen.getByRole("button", { name: "Registrar dispensação" }));
    expect(await screen.findByText("A data da receita não pode ser futura")).toBeInTheDocument();

    const date = screen.getByLabelText(/^Data da receita/);
    await user.clear(date);
    await user.type(date, br(addDaysIsoUtc(today, -31)));
    expect(await screen.findByText(/^Receita vencida: valia até/)).toBeInTheDocument();
    expect(callAction).not.toHaveBeenCalledWith("dispensation.create", expect.anything());

    await user.clear(date);
    await user.type(date, br(today));
    expect(await screen.findByText(`Válida até ${br(addDaysIsoUtc(today, 30))} (30 dias)`)).toBeInTheDocument();
  });

  it("clique duplo em Registrar → uma única dispensation.create; erro do banco em pt-BR", async () => {
    const user = userEvent.setup();
    let resolve: (v: ActionResult<unknown>) => void = () => {};
    callAction.mockImplementation(async (name, input) => {
      if (name === "products.getByEan") return { ok: true, data: CATALOG[(input as { ean: string }).ean] ?? null };
      return new Promise<ActionResult<unknown>>((r) => (resolve = r));
    });
    wrap(<NewDispensation />);
    await scan(user, "7891000000014");
    await waitFor(() => expect(screen.getByLabelText(/^Tipo de receita/)).toHaveValue("special_control"));
    await fillCommon(user);
    const submit = screen.getByRole("button", { name: "Registrar dispensação" });
    act(() => {
      fireEvent.click(submit);
      fireEvent.click(submit);
    });
    const calls = () => callAction.mock.calls.filter(([n]) => n === "dispensation.create").length;
    await waitFor(() => expect(calls()).toBe(1));
    resolve({ ok: false, error: { code: "BUSINESS_RULE", message: "Tipo de receita incompatível com Fenobarbital 100mg (C1)." } });
    expect(await screen.findByText("Tipo de receita incompatível com Fenobarbital 100mg (C1).")).toBeInTheDocument();
    expect(calls()).toBe(1);
  });
});

describe("Nova dispensação — limites do contrato", () => {
  const ean13 = (base12: string) => {
    let sum = 0;
    for (let i = 0; i < 12; i++) sum += Number(base12[i]) * (i % 2 ? 3 : 1);
    return base12 + ((10 - (sum % 10)) % 10);
  };

  it("o 21º produto distinto é recusado com 'Máximo de 20 itens por dispensação'", async () => {
    const user = userEvent.setup();
    const many: Record<string, ReturnType<typeof product>> = {};
    for (let i = 0; i < 21; i++) {
      const ean = ean13(`7899000000${String(i).padStart(2, "0")}`);
      many[ean] = { ...product(ean, `Antimicrobiano ${i + 1}`, "antimicrobial", null), id: `10000000-0000-4000-8000-${String(900 + i).padStart(12, "0")}` };
    }
    callAction.mockImplementation(async (name, input) =>
      name === "products.getByEan" ? { ok: true, data: many[(input as { ean: string }).ean] ?? null } : { ok: false, error: { code: "INTERNAL", message: "x" } },
    );
    wrap(<NewDispensation />);
    const eans = Object.keys(many);
    for (const ean of eans.slice(0, 20)) await scan(user, ean);
    await waitFor(() => expect(within(screen.getByRole("list", { name: "Itens da dispensação" })).getAllByRole("listitem")).toHaveLength(20));
    await scan(user, eans[20]!);
    expect(await screen.findByText("Máximo de 20 itens por dispensação.")).toBeInTheDocument();
    expect(within(screen.getByRole("list", { name: "Itens da dispensação" })).getAllByRole("listitem")).toHaveLength(20);
    expect(screen.getByText("20 de 20 itens")).toBeInTheDocument();
    // Repetir um item já no carrinho ainda soma (não é linha nova).
    await scan(user, eans[0]!);
    await waitFor(() => expect(screen.getByRole("spinbutton", { name: "Quantidade de Antimicrobiano 1" })).toHaveValue(2));
  }, 30_000);

  it("payload que não passa no createDispensationInput não chama a action e mostra o erro dos itens", async () => {
    const user = userEvent.setup();
    const bad = { ...CATALOG["7891000000014"]!, id: "nao-e-uuid" };
    callAction.mockImplementation(async (name) => (name === "products.getByEan" ? { ok: true, data: bad } : { ok: true, data: {} }));
    wrap(<NewDispensation />);
    await scan(user, "7891000000014");
    await waitFor(() => expect(screen.getByLabelText(/^Tipo de receita/)).toHaveValue("special_control"));
    await fillCommon(user);
    await user.click(screen.getByRole("button", { name: "Registrar dispensação" }));
    expect(await screen.findByText("Item inválido: Fenobarbital 100mg. Remova e leia o produto de novo.")).toBeInTheDocument();
    expect(callAction).not.toHaveBeenCalledWith("dispensation.create", expect.anything());
  });
});

const ROW: DispensationRow = {
  id: "80000000-0000-4000-8000-000000000001",
  status: "pending",
  created_at: "2026-12-01T10:00:00-03:00",
  created_by_name: "Carlos Balconista",
  finalized_at: null,
  finalized_by_name: null,
  patient_name: "Maria da Silva",
  prescriber: "Dr(a). Ana Souza — CRM 12345/BA",
  prescription_kind: "notification_b",
  items: [{ product_name: "Rivotril 2mg", lot_number: "RIV-9910", quantity: 1 }],
};

describe("Fila do RT — Drawer", () => {
  const session = (role: string): ActionResult<unknown> => ({ ok: true, data: { user_id: "u", email: "x@y.z", profile: { id: "u", full_name: "X", role, crf_number: null, crf_uf: null, active: true } } });

  it("não-RT vê 'Aguardando o RT' (sem Finalizar), mas pode cancelar", async () => {
    callAction.mockImplementation(async (name) => (name === "auth.getSession" ? session("clerk") : { ok: false, error: { code: "INTERNAL", message: "x" } }));
    wrap(<DispensationDrawer row={ROW} onClose={vi.fn()} />);
    expect(await screen.findByText("Aguardando o RT")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Finalizar" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancelar dispensação" })).toBeInTheDocument();
  });

  it("RT finaliza com confirmação; clique duplo → um único dispensation.finalize", async () => {
    const user = userEvent.setup();
    let resolve: (v: ActionResult<unknown>) => void = () => {};
    callAction.mockImplementation(async (name) => {
      if (name === "auth.getSession") return session("pharmacist");
      if (name === "dispensation.finalize") return new Promise<ActionResult<unknown>>((r) => (resolve = r));
      return { ok: false, error: { code: "INTERNAL", message: "x" } };
    });
    const onClose = vi.fn();
    wrap(<DispensationDrawer row={ROW} onClose={onClose} />);
    await user.click(await screen.findByRole("button", { name: "Finalizar" }));
    const dialog = await screen.findByRole("alertdialog", { name: "Finalizar a dispensação?" });
    const confirm = within(dialog).getByRole("button", { name: "Finalizar" });
    act(() => {
      fireEvent.click(confirm);
      fireEvent.click(confirm);
    });
    const calls = () => callAction.mock.calls.filter(([n]) => n === "dispensation.finalize").length;
    await waitFor(() => expect(calls()).toBe(1));
    resolve({ ok: true, data: { dispensation: {}, sale: { total_amount: 32.9 }, movements: [] } });
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(calls()).toBe(1);
    expect(callAction).toHaveBeenCalledWith("dispensation.finalize", { dispensation_id: ROW.id });
  });

  it("dispensação finalizada não tem ações", async () => {
    callAction.mockImplementation(async () => session("pharmacist"));
    wrap(<DispensationDrawer row={{ ...ROW, status: "finalized", finalized_at: "2026-12-01T11:00:00-03:00", finalized_by_name: "Dr. Paulo RT" }} onClose={vi.fn()} />);
    expect(await screen.findByText(/Finalizada em/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Finalizar" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Cancelar dispensação" })).not.toBeInTheDocument();
  });
});
