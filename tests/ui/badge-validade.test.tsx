import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { BadgeValidade } from "@/components/badge-validade";

afterEach(cleanup);

const TODAY = "2026-12-01";

describe("BadgeValidade", () => {
  it("renderiza faixa vencido (< 0 dias)", () => {
    render(<BadgeValidade expiresOn="2026-11-28" today={TODAY} />);
    const badge = screen.getByText("vencido há 3 dias").closest("[data-slot='badge-validade']");
    expect(badge).toHaveAttribute("data-status", "expired");
    expect(badge?.querySelector("svg")).toBeInTheDocument();
  });

  it("renderiza 'vence hoje' como crítico (0 dias)", () => {
    render(<BadgeValidade expiresOn="2026-12-01" today={TODAY} />);
    const badge = screen.getByText("vence hoje").closest("[data-slot='badge-validade']");
    expect(badge).toHaveAttribute("data-status", "critical");
    expect(badge?.querySelector("svg")).toBeInTheDocument();
  });

  it("renderiza faixa crítico (1..30 dias)", () => {
    render(<BadgeValidade expiresOn="2026-12-13" today={TODAY} />);
    const badge = screen.getByText("vence em 12 dias").closest("[data-slot='badge-validade']");
    expect(badge).toHaveAttribute("data-status", "critical");
  });

  it("renderiza faixa atenção (31..90 dias)", () => {
    render(<BadgeValidade expiresOn="2027-01-20" today={TODAY} />);
    const badge = screen.getByText("vence em 50 dias").closest("[data-slot='badge-validade']");
    expect(badge).toHaveAttribute("data-status", "warning");
  });

  it("renderiza faixa OK (> 90 dias)", () => {
    render(<BadgeValidade expiresOn="2027-06-01" today={TODAY} />);
    const badge = screen.getByText("vence em 182 dias").closest("[data-slot='badge-validade']");
    expect(badge).toHaveAttribute("data-status", "ok");
  });
});
