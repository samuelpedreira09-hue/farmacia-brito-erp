import { afterEach, describe, expect, it } from "vitest";
import { MOCK_PASSWORD, mockGetSession, mockSignIn, mockSignOut, resetMockSession } from "@/lib/ui/mocks/actions";

afterEach(resetMockSession);

describe("mocks auth.signIn / signOut / getSession", () => {
  it("entra com conta de demonstração, troca o perfil e sai", async () => {
    const signed = await mockSignIn({ email: "pharmacist@farmaciabrito.dev", password: MOCK_PASSWORD });
    expect(signed.ok && signed.data.profile.role).toBe("pharmacist");
    const session = await mockGetSession();
    expect(session.ok && session.data?.profile.crf_number).toBe("12345");

    expect((await mockSignOut()).ok).toBe(true);
    const after = await mockGetSession();
    expect(after.ok && after.data).toBeNull();
  });

  it("senha errada ou conta desconhecida → UNAUTHENTICATED com mensagem genérica", async () => {
    for (const input of [
      { email: "admin@farmaciabrito.dev", password: "errada123" },
      { email: "fulano@farmaciabrito.dev", password: MOCK_PASSWORD },
    ]) {
      const r = await mockSignIn(input);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toMatchObject({ code: "UNAUTHENTICATED", message: "E-mail ou senha incorretos" });
    }
  });

  it("entrada inválida → VALIDATION com fieldErrors do contrato", async () => {
    const r = await mockSignIn({ email: "x", password: "1" });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.code).toBe("VALIDATION");
      expect(r.error.fieldErrors?.email?.[0]).toBe("Informe um e-mail válido");
    }
  });
});
