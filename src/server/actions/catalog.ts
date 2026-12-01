"use server";

import { z } from "zod";
import type { ActionResult, ListOptionsOutput } from "@/lib/contracts";
import { readPages } from "../read-pages";
import { runAction } from "./run-action";

export async function listManufacturers(): Promise<ActionResult<ListOptionsOutput>> {
  return runAction(z.undefined(), undefined, async (db) => {
    const rows = await readPages((from, to) => db.from("manufacturers").select("id,name")
      .order("name").order("id").range(from, to));
    return rows.map(({ id, name }) => ({ id, label: name }));
  });
}

export async function listSuppliers(): Promise<ActionResult<ListOptionsOutput>> {
  return runAction(z.undefined(), undefined, async (db) => {
    const rows = await readPages((from, to) => db.from("suppliers").select("id,legal_name")
      .eq("active", true).order("legal_name").order("id").range(from, to));
    return rows.map(({ id, legal_name }) => ({ id, label: legal_name }));
  });
}
