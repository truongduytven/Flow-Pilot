import { collections, draftChanges, settings } from "../../contracts/updates";
import { graph, publicOnly, safeTree, obj, type Dict } from "../../contracts";
import { one, type DB } from "./client";
import { Fault } from "./execution";

function current(row: Dict | undefined): Dict {
  if (!row)
    throw new Fault(
      "Bản nháp đã thay đổi ở tab khác. Lưu bản sao để giữ chỉnh sửa.",
      409,
    );
  return row;
}

function mergeItem(
  section: keyof typeof collections,
  item: Dict,
  fields: Dict,
) {
  if (!item) throw new Fault("Sai vị trí trong workflow");
  const next = { ...item, ...fields };
  if (section === "nodes" && "config" in fields)
    next.config = { ...item.config, ...obj.parse(fields.config) };
  return collections[section].strict().parse(next);
}

export async function updateDraft(
  db: DB,
  p: string,
  w: string,
  rev: number,
  input: unknown,
) {
  safeTree(input);
  const changes = draftChanges.parse(input);
  const first = changes[0];
  const args = [p, w, rev];
  const match =
    "project_id=$1 and id=$2 and draft_revision=$3 and archived_at is null";
  const returning = "returning id,name,draft_revision,updated_at";
  // A single edit needs only the affected row. Redaction rules can span the entire graph.
  if (
    changes.length === 1 &&
    "fields" in first &&
    !("redact" in first.fields)
  ) {
    const path =
      first.section === "settings"
        ? null
        : [first.section, String(first.index)];
    const row = current(
      await one(
        db,
        `select
      case when $4::text[] is null then draft_graph - array['nodes','edges','cases']
      else draft_graph #> $4::text[] end as item,
      draft_graph->'redact' as redact from workflows where ${match} for update`,
        ...args,
        path,
      ),
    );
    if (!row.redact?.length) {
      const item =
        first.section === "settings"
          ? settings.parse({ ...row.item, ...first.fields })
          : mergeItem(first.section, row.item, first.fields);
      publicOnly(path ? { [first.section]: [item] } : item);
      const saved = current(
        await one(
          db,
          `update workflows set
        name=case when $4::text[] is null then $5::jsonb->>'name' else name end,
        draft_graph=case when $4::text[] is null then draft_graph || $5::jsonb
          else jsonb_set(draft_graph,$4::text[],$5::jsonb,false) end,
        draft_revision=draft_revision+1,updated_at=now() where ${match} ${returning},
        case when octet_length(draft_graph::text)>700000 then draft_graph end as large`,
          ...args,
          path,
          item,
        ),
      );
      // PostgreSQL prints extra whitespace. Check the exact compact size near the limit.
      if (saved.large) publicOnly(saved.large);
      delete saved.large;
      return saved;
    }
  }
  const { draft_graph: draft } = current(
    await one(
      db,
      `select draft_graph from workflows where ${match} for update`,
      ...args,
    ),
  );
  for (const change of changes) {
    if (change.section === "settings") {
      Object.assign(draft, change.fields);
      continue;
    }
    const items = draft[change.section];
    if ("insert" in change) {
      if (change.index + change.remove > items.length)
        throw new Fault("Sai vị trí trong workflow");
      items.splice(change.index, change.remove, ...change.insert);
    } else {
      items[change.index] = mergeItem(
        change.section,
        items[change.index],
        change.fields,
      );
    }
  }
  const g = graph.parse(publicOnly(draft));
  return current(
    await one(
      db,
      `update workflows set name=$4,draft_graph=$5,
    draft_revision=draft_revision+1,updated_at=now() where ${match} ${returning}`,
      ...args,
      g.name,
      g,
    ),
  );
}
