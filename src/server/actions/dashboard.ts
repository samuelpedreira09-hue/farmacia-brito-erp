"use server";

import { z } from "zod";
import { parseDashboardSummary } from "../dashboard/summary";
import { runAction, unwrap } from "./run-action";

export async function getDashboardSummary() {
  return runAction(z.undefined(), undefined, async (db) =>
    parseDashboardSummary(await unwrap(db.rpc("dashboard_summary"))),
  );
}
