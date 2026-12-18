import { create } from "zustand";
import { templates } from "../../../packages/contracts/templates";
import {
  type Graph,
  type Step,
  type Dict,
  obj,
  publicOnly,
} from "../../../packages/contracts";
type Editor = {
  g: Graph;
  prev: Graph[];
  future: Graph[];
  saved: string;
  w?: string;
  rev: number;
  selected: string;
  load: (row: Dict) => void;
  edit: (g: Partial<Graph>, merge?: boolean) => void;
  patch: (id: string, data: Partial<Step>) => void;
  select: (id: string) => void;
  undo: (redo?: boolean) => void;
};
export const useEditor = create<Editor>((set, get) => ({
  g: templates.blank,
  prev: [],
  future: [],
  saved: JSON.stringify(templates.blank),
  selected: "",
  rev: 0,
  load: (r) =>
    set({
      g: r.draft_graph,
      saved: JSON.stringify(r.draft_graph),
      rev: r.draft_revision,
      w: r.id,
      prev: [],
      future: [],
      selected:
        r.draft_graph.nodes.find((n: Step) => n.type === "mockforge")?.id ||
        r.draft_graph.nodes[0]?.id ||
        "",
    }),
  edit: (data, merge) =>
    set((s) => ({
      prev: merge ? s.prev : [...s.prev.slice(-59), s.g],
      future: [],
      g: { ...s.g, ...data },
    })),
  patch: (id, data) =>
    get().edit({
      nodes: get().g.nodes.map((n) => (n.id === id ? { ...n, ...data } : n)),
    }),
  select: (selected) => set({ selected }),
  undo: (redo = false) =>
    set((s) => {
      const from = redo ? s.future : s.prev,
        to = redo ? s.prev : s.future;
      return from.length
        ? {
            g: from.at(-1)!,
            [redo ? "future" : "prev"]: from.slice(0, -1),
            [redo ? "prev" : "future"]: [...to, s.g],
          }
        : {};
    }),
}));
export async function api(action: string, data: Dict = {}) {
  if (data.graph) publicOnly(data.graph);
  if (data.env) publicOnly(data.env);
  if (data.cases && action === "dataset") publicOnly(data.cases);
  const res = await fetch("/api/v1", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...data, action }),
  });
  const value = obj.parse(await res.json());
  if (!res.ok) throw Error(value.error);
  return value;
}
export const pretty = (v: any) => JSON.stringify(v, null, 2);
export const uid = () => crypto.randomUUID();
export function download(name: string, text: string | Blob) {
  const url = URL.createObjectURL(
      typeof text === "string"
        ? new Blob([text], { type: "text/plain;charset=utf-8" })
        : text,
    ),
    a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
