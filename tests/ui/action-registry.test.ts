import { describe, expect, it, vi } from "vitest";

const real = {
  signIn: vi.fn(async () => ({ ok: true as const, data: "real-signIn" })),
  signOut: vi.fn(async () => ({ ok: true as const, data: null })),
  getSession: vi.fn(async () => ({ ok: true as const, data: null })),
};
vi.mock("@/server/actions/auth", () => real);
const realDispensation = {
  createDispensation: vi.fn(async () => ({ ok: true as const, data: "real-create" })),
  finalizeDispensation: vi.fn(async () => ({ ok: true as const, data: null })),
  cancelDispensation: vi.fn(async () => ({ ok: true as const, data: null })),
  listDispensations: vi.fn(async () => ({ ok: true as const, data: null })),
};
vi.mock("@/server/actions/dispensation", () => realDispensation);
const realAudit = {
  listAudit: vi.fn(async () => ({ ok: true as const, data: "real-audit" })),
};
vi.mock("@/server/actions/audit", () => realAudit);
const realUsers = {
  listUsers: vi.fn(async () => ({ ok: true as const, data: "real-users" })),
  inviteUser: vi.fn(async () => ({ ok: true as const, data: "real-invite" })),
  updateUser: vi.fn(async () => ({ ok: true as const, data: "real-update" })),
};
vi.mock("@/server/actions/users", () => realUsers);
const realSngpc = {
  generateSngpcMovement: vi.fn(async () => ({ ok: true as const, data: "real-movement" })),
  generateSngpcInventory: vi.fn(async () => ({ ok: true as const, data: "real-inventory" })),
  listSngpcExports: vi.fn(async () => ({ ok: true as const, data: "real-list" })),
  getSngpcXml: vi.fn(async () => ({ ok: true as const, data: "real-xml" })),
  updateSngpcStatus: vi.fn(async () => ({ ok: true as const, data: "real-status" })),
  updateSngpcSettings: vi.fn(async () => ({ ok: true as const, data: "real-update-settings" })),
  getSngpcSettings: vi.fn(async () => ({ ok: true as const, data: "real-settings" })),
};
vi.mock("@/server/actions/sngpc", () => realSngpc);

const { callAction, isMocked, resolveAction, resolveDataSource, SERVER, UNAVAILABLE_MESSAGE } = await import("@/lib/ui/api");
const mocks = await import("@/lib/ui/mocks/actions");
type Name = Parameters<typeof callAction>[0];

describe("registry de actions (falha fechada)", () => {
  it("só o valor explícito 'mock' liga os mocks", () => {
    expect(resolveDataSource(undefined)).toBe("server");
    expect(resolveDataSource("")).toBe("server");
    expect(resolveDataSource("MOCK")).toBe("server");
    expect(resolveDataSource("true")).toBe("server");
    expect(resolveDataSource("mock")).toBe("mock");
    expect(isMocked("auth.signIn", "server")).toBe(false);
    expect(isMocked("auth.signIn", "mock")).toBe(true);
  });

  it("sem a variável, nome sem loader falha fechado com INTERNAL e nunca usa o mock", async () => {
    const result = await callAction("nada.existe" as Name, {}, "server");
    expect(result).toEqual({ ok: false, error: { code: "INTERNAL", message: UNAVAILABLE_MESSAGE } });
    expect(await resolveAction("nada.existe" as Name, "server")).toBeNull();
  });

  it("no modo mock usa o mock; nome sem mock também falha fechado", async () => {
    expect(await resolveAction("auth.signIn", "mock")).toBe(mocks.mockSignIn);
    expect(await resolveAction("dashboard.getSummary", "mock")).toBe(mocks.mockGetDashboardSummary);
    const r = await callAction("nfe.upload", { xml: "x" }, "mock");
    expect(r).toEqual({ ok: false, error: { code: "INTERNAL", message: UNAVAILABLE_MESSAGE } });
  });

  it("auth.signIn / getSession / signOut apontam para as server actions reais", async () => {
    expect(await resolveAction("auth.signIn", "server")).toBe(real.signIn);
    expect(await resolveAction("auth.getSession", "server")).toBe(real.getSession);
    expect(await resolveAction("auth.signOut", "server")).toBe(real.signOut);
    const r = await callAction("auth.signIn", { email: "a@b.dev", password: "12345678" }, "server");
    expect(r).toEqual({ ok: true, data: "real-signIn" });
    expect(real.signIn).toHaveBeenCalledWith({ email: "a@b.dev", password: "12345678" });
  });

  it("dispensation.* (F3) apontam para as server actions reais; no modo mock, para os mocks", async () => {
    expect(await resolveAction("dispensation.create", "server")).toBe(realDispensation.createDispensation);
    expect(await resolveAction("dispensation.finalize", "server")).toBe(realDispensation.finalizeDispensation);
    expect(await resolveAction("dispensation.cancel", "server")).toBe(realDispensation.cancelDispensation);
    expect(await resolveAction("dispensation.list", "server")).toBe(realDispensation.listDispensations);
    const dispMocks = await import("@/lib/ui/mocks/dispensation");
    expect(await resolveAction("dispensation.create", "mock")).toBe(dispMocks.mockCreateDispensation);
  });

  it("audit.list e users.* (F3) apontam para as server actions reais", async () => {
    expect(await resolveAction("audit.list", "server")).toBe(realAudit.listAudit);
    expect(await resolveAction("users.list", "server")).toBe(realUsers.listUsers);
    expect(await resolveAction("users.invite", "server")).toBe(realUsers.inviteUser);
    expect(await resolveAction("users.update", "server")).toBe(realUsers.updateUser);
  });

  it("sngpc.* apontam para as server actions reais; no modo mock, para os mocks", async () => {
    const adminMocks = await import("@/lib/ui/mocks/admin");
    expect(await resolveAction("sngpc.generateMovement", "server")).toBe(realSngpc.generateSngpcMovement);
    expect(await resolveAction("sngpc.generateInventory", "server")).toBe(realSngpc.generateSngpcInventory);
    expect(await resolveAction("sngpc.list", "server")).toBe(realSngpc.listSngpcExports);
    expect(await resolveAction("sngpc.getXml", "server")).toBe(realSngpc.getSngpcXml);
    expect(await resolveAction("sngpc.updateStatus", "server")).toBe(realSngpc.updateSngpcStatus);
    expect(await resolveAction("sngpc.updateSettings", "server")).toBe(realSngpc.updateSngpcSettings);
    expect(await resolveAction("sngpc.getSettings", "server")).toBe(realSngpc.getSngpcSettings);

    expect(await resolveAction("sngpc.generateMovement", "mock")).toBe(adminMocks.mockGenerateSngpcMovement);
    expect(await resolveAction("sngpc.generateInventory", "mock")).toBe(adminMocks.mockGenerateSngpcInventory);
    expect(await resolveAction("sngpc.list", "mock")).toBe(adminMocks.mockListSngpcExports);
    expect(await resolveAction("sngpc.getXml", "mock")).toBe(adminMocks.mockGetSngpcXml);
    expect(await resolveAction("sngpc.updateStatus", "mock")).toBe(adminMocks.mockUpdateSngpcStatus);
    expect(await resolveAction("sngpc.updateSettings", "mock")).toBe(adminMocks.mockUpdateSngpcSettings);
    expect(await resolveAction("sngpc.getSettings", "mock")).toBe(adminMocks.mockGetSngpcSettings);
  });

  it("todas as actions têm loader no servidor", async () => {
    const { ACTIONS, ACTIONS_F2, ACTIONS_F3, ACTIONS_F3_REPORTS, ACTIONS_F3_ADMIN, ACTIONS_F3_SNGPC } =
      await import("@/lib/contracts");
    const expected = new Set([
      ...Object.keys(ACTIONS),
      ...Object.keys(ACTIONS_F2),
      ...Object.keys(ACTIONS_F3),
      ...Object.keys(ACTIONS_F3_REPORTS),
      ...Object.keys(ACTIONS_F3_ADMIN),
      ...Object.keys(ACTIONS_F3_SNGPC),
    ]);
    expect(Object.keys(SERVER).sort()).toEqual([...expected].sort());
  });
});
