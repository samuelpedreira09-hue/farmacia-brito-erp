import type { Page, PageQuery } from "@/lib/contracts";
import { ActionError, unwrap } from "./actions/run-action";

export function stableSort(input: PageQuery, allowed: Set<string>, defaults: PageQuery["sort"], tie: PageQuery["sort"][number]) {
  const used = new Set<string>();
  const sort = input.sort.filter(({ id }) => {
    if (!allowed.has(id) || used.has(id)) return false;
    used.add(id);
    return true;
  });
  if (sort.length === 0) sort.push(...defaults);
  if (!used.has(tie.id)) sort.push(tie);
  return sort;
}

export function likePattern(value: string) {
  return "%" + value.replace(/[\\%_]/g, "\\$&") + "%";
}

export function regexPattern(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

interface PageResponse<T> {
  data: T[] | null;
  count: number | null;
  error: { code: string; message: string } | null;
}

export async function readPage<T>(input: PageQuery, request: (from: number, to: number) => PromiseLike<PageResponse<T>>): Promise<Page<T>> {
  const { page, pageSize } = input;
  const offset = (page - 1) * pageSize;
  const result = await request(offset, offset + pageSize - 1);
  if (result.error?.code === "PGRST103" && offset > 0) {
    const first = await request(0, 0);
    await unwrap(first);
    if (first.count === null) throw new ActionError("INTERNAL");
    return { rows: [], total: first.count, page, pageSize };
  }
  const rows = await unwrap(result);
  if (rows === null || result.count === null) throw new ActionError("INTERNAL");
  return { rows, total: result.count, page, pageSize };
}
