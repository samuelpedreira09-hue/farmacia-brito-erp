import { unwrap, type DatabaseResponse } from "./actions/run-action";

const batchSize = 500;

export async function readPages<T>(
  read: (from: number, to: number) => PromiseLike<DatabaseResponse<T[] | null>>,
): Promise<T[]> {
  const rows: T[] = [];
  for (let offset = 0; ; offset += batchSize) {
    const batch = await unwrap(read(offset, offset + batchSize - 1));
    if (!batch) throw new Error("Resposta vazia do banco de dados.");
    rows.push(...batch);
    if (batch.length < batchSize) return rows;
  }
}
