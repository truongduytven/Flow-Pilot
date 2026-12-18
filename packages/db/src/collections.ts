import { hash, one, rows, type DB } from "./client";
import { Fault } from "./execution";
import type { Item } from "../../contracts/transfer";

export async function importCollection(
  db: DB,
  p: string,
  source: string,
  items: Item[],
  commit?: { environment: string; hash: unknown; previous: unknown },
) {
  if (new Set(items.map((i) => i.key)).size !== items.length)
    throw new Fault("Trùng endpoint trong file. Chọn lại nguồn.");
  // Serialize imports even when this collection does not have an integration yet.
  if (commit)
    await db.query("select id from projects where id=$1 for update", [p]);
  const old = await one(
    db,
    "select id, source_hash from integrations where project_id=$1 and provider='file' and origin=$2 for update",
    p,
    source,
  );
  const existing = new Set<string>(
    (
      await rows(
        db,
        "select source_key from request_templates where project_id=$1 and source_key=any($2::text[])",
        p,
        items.map((i) => i.key),
      )
    ).map((r) => r.source_key),
  );
  const added = items.filter((i) => !existing.has(i.key));
  const digest = hash({ source, items, added: added.map((i) => i.key) });
  const previous = old?.source_hash || "";
  if (!commit) return { hash: digest, previous, skipped: [...existing] };
  if (commit.hash !== digest || commit.previous !== previous)
    throw new Fault(
      "Bộ sưu tập đã thay đổi. Xem lại file trước khi nhập.",
      409,
    );
  if (!added.length) return { id: old?.id, added: [] };
  const integration = await one(
    db,
    `insert into integrations(project_id,environment_id,provider,origin,source_version,source_hash)
      values($1,$2,'file',$3,1,$4)
      on conflict(project_id,provider,origin) do update set
      source_hash=excluded.source_hash,synced_at=now() returning id`,
    p,
    commit.environment,
    source,
    digest,
  );
  await db.query(
    `insert into request_templates(project_id,integration_id,source_key,method,path,template,scenario_metadata)
     select $1,$2,t->>'key',t->>'method',t->>'path',t,t->'scenarios' from jsonb_array_elements($3::jsonb) t`,
    [p, integration.id, JSON.stringify(added)],
  );
  return { id: integration.id, added: added.map((i) => i.key) };
}

export async function removeCollection(
  db: DB,
  p: string,
  id: string,
  previous: string,
) {
  const row = await one(
    db,
    "select source_hash from integrations where project_id=$1 and id=$2 and provider='file' for update",
    p,
    id,
  );
  if (!row || row.source_hash !== previous)
    throw new Fault("Bộ sưu tập đã thay đổi. Hãy tải lại trước khi xóa.", 409);
  await db.query(
    "delete from request_templates where project_id=$1 and integration_id=$2",
    [p, id],
  );
  await db.query("delete from integrations where project_id=$1 and id=$2", [
    p,
    id,
  ]);
  return { id };
}
