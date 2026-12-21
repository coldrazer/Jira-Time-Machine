import { sql } from '@forge/sql';
import type { UpdateQueryResponse } from '@forge/sql';

export async function query<T>(statement: string, ...params: unknown[]): Promise<T[]> {
  const res = await sql.prepare<T>(statement).bindParams(...params).execute();
  return res.rows as T[];
}

export async function exec(statement: string, ...params: unknown[]): Promise<UpdateQueryResponse> {
  const res = await sql.prepare<UpdateQueryResponse>(statement).bindParams(...params).execute();
  return res.rows as UpdateQueryResponse;
}

/**
 * Multi-row insert that is safe to repeat: rows whose primary key already exists are left alone.
 * Batches stay small so each request is well under Forge SQL's 1 MiB request limit.
 */
export async function insertIgnoringDuplicates(
  table: string,
  columns: string[],
  rows: unknown[][],
  buildId: string,
  batchSize = 150,
): Promise<number> {
  columns = [...columns, 'build_id'];
  let written = 0;
  const tuple = `(${columns.map(() => '?').join(', ')})`;
  for (let i = 0; i < rows.length; i += batchSize) {
    const batch = rows.slice(i, i + batchSize);
    const statement =
      `INSERT INTO ${table} (${columns.join(', ')}) VALUES ${batch.map(() => tuple).join(', ')} ` +
      `ON DUPLICATE KEY UPDATE ${columns[0]} = ${columns[0]}`;
    const res = await exec(statement, ...batch.flatMap(row => [...row, buildId]));
    written += res.affectedRows ?? 0;
  }
  return written;
}

/** Deletes a project's rows in chunks so no single statement runs into the 10 s DML timeout. */
export async function deleteProjectRows(table: string, projectKey: string, buildId?: string, chunk = 5000): Promise<void> {
  for (;;) {
    const clause = buildId ? ' AND build_id = ?' : '';
    const res = await exec(`DELETE FROM ${table} WHERE project_key = ?${clause} LIMIT ${chunk}`,
      projectKey, ...(buildId ? [buildId] : []));
    if (!res.affectedRows || res.affectedRows < chunk) return;
  }
}

export const num = (v: unknown): number => (v === null || v === undefined ? 0 : Number(v));
