"use server";

import type { SupabaseClient } from "@supabase/supabase-js";
import {
  reportAbcInput, reportLossesInput, reportPurchaseSuggestionInput, reportTurnoverInput,
  type AbcRow, type Database, type LossRow, type PurchaseSuggestionRow, type TurnoverRow,
} from "@/lib/contracts";
import { readPages } from "../read-pages";
import { ActionError, runAction, type DbClient } from "./run-action";

type Numeric = number | string;
type RangeArgs = { p_from: string; p_to: string };
type AbcRecord = Omit<AbcRow, "revenue" | "share" | "cumulative_share"> & {
  revenue: Numeric;
  share: Numeric | null;
  cumulative_share: Numeric | null;
};
type TurnoverRecord = Omit<TurnoverRow, "avg_daily_sales" | "coverage_days" | "turnover"> & {
  avg_daily_sales: Numeric;
  coverage_days: Numeric | null;
  turnover: Numeric | null;
};
type LossRecord = Omit<LossRow, "value"> & { value: Numeric };
type PurchaseRecord = Omit<PurchaseSuggestionRow, "avg_daily_sales" | "last_unit_cost"> & {
  avg_daily_sales: Numeric;
  last_unit_cost: Numeric | null;
};

// As RPCs dos relatórios ainda não constam do tipo Database compartilhado.
type ReportDatabase = {
  public: Database["public"] & {
    Functions: {
      report_abc: { Args: RangeArgs; Returns: AbcRecord[] };
      report_turnover: { Args: RangeArgs; Returns: TurnoverRecord[] };
      report_losses: { Args: RangeArgs; Returns: LossRecord[] };
      report_purchase_suggestion: {
        Args: { p_cover_days: number; p_history_days: number };
        Returns: PurchaseRecord[];
      };
    };
  };
};

function reportClient(db: DbClient) {
  return db as unknown as SupabaseClient<ReportDatabase>;
}

function nullableNumber(value: Numeric | null) {
  return value === null ? null : Number(value);
}

export async function reportAbc(input: unknown) {
  return runAction(reportAbcInput, input, async (db, { from, to }): Promise<AbcRow[]> => {
    const query = reportClient(db).rpc("report_abc", { p_from: from, p_to: to });
    const rows = await readPages((start, end) => query.range(start, end));
    return rows.map((row) => ({
      ...row,
      revenue: Number(row.revenue),
      share: Number(row.share ?? 0),
      cumulative_share: Number(row.cumulative_share ?? 0),
    }));
  });
}

export async function reportTurnover(input: unknown) {
  return runAction(reportTurnoverInput, input, async (db, { from, to }): Promise<TurnoverRow[]> => {
    const query = reportClient(db).rpc("report_turnover", { p_from: from, p_to: to });
    const rows = await readPages((start, end) => query.range(start, end));
    return rows.map((row) => ({
      ...row,
      avg_daily_sales: Number(row.avg_daily_sales),
      coverage_days: nullableNumber(row.coverage_days),
      turnover: nullableNumber(row.turnover),
    }));
  });
}

export async function reportLosses(input: unknown) {
  return runAction(reportLossesInput, input, async (db, { from, to }): Promise<LossRow[]> => {
    const query = reportClient(db).rpc("report_losses", { p_from: from, p_to: to });
    const rows = await readPages((start, end) => query.range(start, end));
    return rows.map((row) => ({ ...row, value: Number(row.value) }));
  });
}

export async function reportPurchaseSuggestion(input: unknown) {
  return runAction(reportPurchaseSuggestionInput, input, async (db, data, role): Promise<PurchaseSuggestionRow[]> => {
    if (role !== "admin" && role !== "pharmacist" && role !== "stock_keeper") {
      throw new ActionError("FORBIDDEN", "Seu perfil não pode consultar a sugestão de compra.");
    }
    const query = reportClient(db).rpc("report_purchase_suggestion", {
      p_cover_days: data.cover_days, p_history_days: data.history_days,
    });
    const rows = await readPages((start, end) => query.range(start, end));
    return rows.map((row) => ({
      ...row,
      avg_daily_sales: Number(row.avg_daily_sales),
      last_unit_cost: nullableNumber(row.last_unit_cost),
    }));
  });
}
