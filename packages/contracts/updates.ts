import { z } from "zod";
import { graph, node, testCase, type Graph, type Dict } from "./index";

export const collections = {
  nodes: node,
  edges: graph.shape.edges.element,
  cases: testCase,
};
export const settings = graph.omit({
  schemaVersion: true,
  nodes: true,
  edges: true,
  cases: true,
});
const collection = z.enum(["nodes", "edges", "cases"]);
const index = z.int().min(0).max(500);
export const draftChanges = z
  .array(
    z.union([
      z.strictObject({
        section: z.literal("settings"),
        fields: z.partialRecord(settings.keyof(), z.unknown()),
      }),
      z.strictObject({
        section: collection,
        index,
        fields: z.record(z.string(), z.unknown()),
      }),
      z.strictObject({
        section: collection,
        index,
        remove: index,
        insert: z.array(z.unknown()).max(500),
      }),
    ]),
  )
  .min(1)
  .max(1051);
type Change = z.infer<typeof draftChanges>[number];

// PostgreSQL jsonb may return object keys in a different order than Zod.
function equal(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (
    !a ||
    !b ||
    typeof a !== "object" ||
    typeof b !== "object" ||
    Array.isArray(a) !== Array.isArray(b)
  )
    return false;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every(
      (k) =>
        Object.hasOwn(b, k) &&
        equal(a[k as keyof typeof a], b[k as keyof typeof b]),
    )
  );
}

export function changedFields(before: Dict, after: Dict) {
  return Object.fromEntries(
    Object.entries(after).filter(([k, v]) => !equal(before[k], v)),
  );
}

export function draftDiff(before: Graph, after: Graph) {
  const changes: Change[] = [];
  const fields = changedFields(settings.parse(before), settings.parse(after));
  if (Object.keys(fields).length) changes.push({ section: "settings", fields });
  for (const section of collection.options) {
    const a = before[section],
      b = after[section];
    if (a === b) continue;
    const same = (i: number, j: number) => equal(a[i], b[j]);
    if (a.length !== b.length) {
      let index = 0,
        tail = 0;
      const min = Math.min(a.length, b.length);
      while (index < min && same(index, index)) index++;
      while (
        tail < min - index &&
        same(a.length - 1 - tail, b.length - 1 - tail)
      )
        tail++;
      changes.push({
        section,
        index,
        remove: a.length - index - tail,
        insert: b.slice(index, b.length - tail),
      });
      continue;
    }
    b.forEach((item, index) => {
      if (same(index, index)) return;
      const fields = changedFields(a[index], item);
      // Replace a node when a key was deleted. Otherwise merge only changed config keys.
      if (section === "nodes") {
        const old = before.nodes[index],
          next = after.nodes[index];
        if (
          Object.keys(old).some((k) => (next as Dict)[k] === undefined) ||
          Object.keys(old.config).some((k) => next.config[k] === undefined)
        ) {
          changes.push({ section, index, remove: 1, insert: [next] });
          return;
        }
        if (fields.config)
          fields.config = changedFields(old.config, next.config);
      }
      if (Object.keys(fields).length) changes.push({ section, index, fields });
    });
  }
  return changes;
}
