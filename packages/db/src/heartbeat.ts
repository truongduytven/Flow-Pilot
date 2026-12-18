import { pool, type DB } from "./client";

export async function queueReady() {
  if (process.env.WORKER_ENABLED !== "true") return false;
  const { rowCount } = await pool().query(
    "select 1 from usage_counters where scope_key='worker' and expires_at>now() limit 1",
  );
  return rowCount === 1;
}

// Refresh during both idle polling and long-running jobs.
export async function heartbeat(db: DB) {
  await db.query(
    "insert into usage_counters values('worker',to_timestamp(0),1,now()+interval '30 seconds') on conflict(scope_key,bucket_start) do update set expires_at=excluded.expires_at",
  );
}
