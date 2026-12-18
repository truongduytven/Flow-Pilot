import type { Client, PoolClient } from "pg";
export async function cleanup(
  db: Client | PoolClient,
  dry = true,
  days = 30,
  limit = 100,
) {
  await db.query("begin");
  try {
    const stale = await db.query(
      "update executions set status='interrupted',finished_at=now() where status in ('running','paused') and heartbeat_at<now()-interval '2 minutes' and runner_kind='browser'",
    );
    await db.query(
      "create temporary table expired on commit drop as select id from (select e.id,finished_at,row_number() over(partition by v.workflow_id order by finished_at desc,e.id) n from executions e join workflow_versions v on e.workflow_version_id=v.id where finished_at is not null) t where n>$1 or finished_at<now()-make_interval(days=>$2)",
      [limit, days],
    );
    await db.query(
      "update executions set parent_execution_id=null where parent_execution_id in(select id from expired)",
    );
    const expired = await db.query(
      "delete from executions where id in(select id from expired)",
    );
    const counters = await db.query(
      "delete from usage_counters where expires_at<now()",
    );
    await db.query(dry ? "rollback" : "commit");
    return {
      dry,
      stale: stale.rowCount,
      expired: expired.rowCount,
      counters: counters.rowCount,
    };
  } catch (e) {
    await db.query("rollback");
    throw e;
  }
}
