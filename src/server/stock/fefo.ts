import type { PlanFefoOutput } from "@/lib/contracts";

interface FefoLot {
  id: string;
  lot_number: string;
  expires_on: string;
  created_at: string;
  balance: number;
}

export function planFefo(lots: readonly FefoLot[], quantity: number, today: string): PlanFefoOutput {
  const eligible = lots.filter((lot) => lot.expires_on >= today && lot.balance > 0);
  eligible.sort((a, b) =>
    a.expires_on.localeCompare(b.expires_on) ||
    Date.parse(a.created_at) - Date.parse(b.created_at) ||
    a.lot_number.localeCompare(b.lot_number, "pt-BR", { sensitivity: "variant" }) ||
    a.id.localeCompare(b.id),
  );

  const allocations: PlanFefoOutput["allocations"] = [];
  let remaining = quantity;
  for (const lot of eligible) {
    if (remaining === 0) break;
    const allocated = Math.min(remaining, lot.balance);
    allocations.push({
      lot_id: lot.id, lot_number: lot.lot_number, expires_on: lot.expires_on,
      available: lot.balance, quantity: allocated,
    });
    remaining -= allocated;
  }
  return { allocations, allocated: quantity - remaining, shortfall: remaining };
}
