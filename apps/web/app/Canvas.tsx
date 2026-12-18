import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  Handle,
  Position,
  MarkerType,
  ReactFlowProvider,
  useReactFlow,
  type NodeProps,
  type Connection,
  ConnectionMode,
} from "@xyflow/react";
import { useEffect, useState, useMemo, useRef } from "react";
import * as dagre from "@dagrejs/dagre";
import {
  Play,
  Globe,
  SealCheck,
  FlagCheckered,
  Code,
  ArrowsOut,
  TreeStructure,
  Plus,
  Copy,
  Trash,
  AlignTop,
  SelectionAll,
  GitBranch,
  ArrowsClockwise,
  CheckCircle,
  XCircle,
  NotePencil,
  PauseCircle,
} from "@phosphor-icons/react";
import {
  titles,
  ports,
  defaults,
  type Step,
  type Graph,
  type Detail,
  type Dict,
  isHttp,
} from "../../../packages/contracts";
import { useEditor, uid } from "./store";
export const icon = (t: string) =>
  ({
    start: Play,
    http: Globe,
    mockforge: Globe,
    end: FlagCheckered,
    assert: SealCheck,
    if: GitBranch,
    switch: GitBranch,
    retry: ArrowsClockwise,
    note: NotePencil,
  })[t] || Code;
export const label = (n: Step) => n.name || titles[n.type];
export function addNode(
  type: Step["type"],
  config?: Dict,
  position?: { x: number; y: number },
) {
  const { g, edit, select, selected } = useEditor.getState(),
    id = uid(),
    key = type + "_" + id.slice(0, 6);
  const source = g.nodes.find((n) => n.id === selected) || g.nodes.at(-1);
  const node = {
    type,
    id,
    key,
    config: config || defaults[type] || {},
    position: position || {
      x: (source?.position.x || 0) + 40,
      y: (source?.position.y || 0) + 156,
    },
  };
  edit({ nodes: [...g.nodes, node] });
  select(id);
}
export function arrange(g: Graph) {
  const graph = new dagre.graphlib.Graph()
    .setGraph({ rankdir: "LR", nodesep: 60, ranksep: 68 })
    .setDefaultEdgeLabel(() => ({}));
  g.nodes.forEach((n) => graph.setNode(n.id, { width: 192, height: 104 }));
  g.edges.forEach((e) => graph.setEdge(e.source, e.target));
  dagre.layout(graph);
  return g.nodes.map((n) => {
    const { x, y } = graph.node(n.id);
    return { ...n, position: { x, y } };
  });
}
export const statusText: Record<string, string> = {
  running: "Đang chạy",
  passed: "Đạt",
  failed: "Lỗi",
  skipped: "Bỏ qua",
  timed_out: "Quá giờ",
  paused: "Tạm dừng",
  cancelled: "Đã dừng",
  interrupted: "Gián đoạn",
  queued: "Chờ",
};
function Card({ data, selected }: NodeProps) {
  const n = data.step as Step,
    c = n.config,
    ev = data.event as Detail | undefined,
    I = icon(n.type),
    status = data.active ? "running" : ev?.status;
  return (
    <div
      className={
        "node " +
        n.type +
        (selected ? " selected" : "") +
        (n.group ? " grouped" : "")
      }
      title={label(n)}
    >
      {n.type !== "start" && n.type !== "note" && (
        <Handle type="target" position={Position.Left} />
      )}
      <div className="row">
        <span className={"tile " + n.type}>
          <I size={20} weight="duotone" />
        </span>
        <b className="ell">{label(n)}</b>
        {n.breakpoint && <PauseCircle className="amber" weight="fill" />}
      </div>
      <div className="sub mono ell">
        {isHttp(n) ? (
          <>
            <strong>{c.method}</strong> {c.path}
          </>
        ) : n.type === "note" ? (
          c.text
        ) : n.type === "start" ? (
          "input"
        ) : n.type === "end" ? (
          "output"
        ) : (
          String(c.left || c.response || c.value || n.key)
        )}
      </div>
      <div className={"nodeFoot " + status}>
        {status === "passed" ? (
          <CheckCircle weight="fill" />
        ) : status === "failed" ? (
          <XCircle weight="fill" />
        ) : (
          <i />
        )}
        {status ? statusText[status] : n.group || "Sẵn sàng"}
        <span />
        {ev && status !== "skipped" && ev.duration + " ms"}
      </div>
      {ports(n).map((p, i, ps) => (
        <Handle
          key={p}
          id={p}
          type="source"
          title={p}
          position={Position.Right}
          style={{ top: ((i + 1) * 100) / (ps.length + 1) + "%" }}
        >
          {ps.length > 1 && <small>{p}</small>}
        </Handle>
      ))}
    </div>
  );
}
const nodeTypes = { step: Card };
type Props = {
  events: Detail[];
  active: string;
  focus: string;
  open: () => void;
  add: () => void;
  readOnly: boolean;
  askGroup: () => Promise<string | undefined>;
};
function Board({
  events,
  active,
  focus,
  open,
  add,
  readOnly,
  askGroup,
}: Props) {
  const { g, w, edit, select, selected } = useEditor(),
    flow = useReactFlow();
  const [multi, setMulti] = useState<string[]>([]),
    [drag, setDrag] = useState<Record<string, { x: number; y: number }>>({});
  const clip = useRef<Step[]>([]);
  const ids = multi.includes(selected) ? multi : [selected];
  const nodes = useMemo(
    () =>
      g.nodes.map((n) => ({
        id: n.id,
        width: 192,
        height: 119,
        measured: { width: 192, height: 119 },
        handles: [
          ...(n.type !== "start" && n.type !== "note"
            ? [
                {
                  id: null,
                  type: "target" as const,
                  position: Position.Left,
                  x: -5,
                  y: 54,
                  width: 11,
                  height: 11,
                },
              ]
            : []),
          ...ports(n).map((id, i, p) => ({
            id,
            type: "source" as const,
            position: Position.Right,
            x: 186,
            y: (119 * (i + 1)) / (p.length + 1) - 5,
            width: 11,
            height: 11,
          })),
        ],
        position: drag[n.id] || n.position,
        type: "step",
        selected: selected === n.id || multi.includes(n.id),
        data: {
          step: n,
          event: events.findLast((e) => e.key === n.key),
          active: active === n.key,
        },
      })),
    [g, selected, events, active, multi, drag],
  );
  const fit = () => flow.fitView({ padding: 0.18, maxZoom: 1.13 });
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const observer = new ResizeObserver(() => void fit());
    if (wrap.current) observer.observe(wrap.current);
    return () => observer.disconnect();
  }, [flow]);
  useEffect(() => {
    const frame = requestAnimationFrame(() => void fit());
    return () => cancelAnimationFrame(frame);
  }, [w]);
  useEffect(() => {
    if (focus) {
      const n = g.nodes.find((n) => n.id === selected);
      if (n)
        flow.setCenter(n.position.x + 96, n.position.y + 50, {
          zoom: Math.max(0.85, flow.getZoom()),
        });
    }
  }, [focus]);
  const remove = () => {
    edit({
      nodes: g.nodes.filter((n) => !ids.includes(n.id)),
      edges: g.edges.filter(
        (e) => !ids.includes(e.source) && !ids.includes(e.target),
      ),
    });
    select("");
    setMulti([]);
  };
  const copy = () => {
    clip.current = g.nodes.filter((n) => ids.includes(n.id));
  };
  function paste() {
    const copies = clip.current.map((n) => ({
      ...n,
      id: uid(),
      key: n.type + "_" + uid().slice(0, 6),
      position: { x: n.position.x + 24, y: n.position.y + 136 },
    }));
    if (copies.length) {
      edit({ nodes: [...g.nodes, ...copies] });
      select(copies[0].id);
      setMulti(copies.map((n) => n.id));
    }
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (
        readOnly ||
        (e.target as Element)?.closest(
          "input,textarea,select,[contenteditable],dialog,[role=dialog]",
        )
      )
        return;
      if ((e.ctrlKey || e.metaKey) && e.key === "c") copy();
      if ((e.ctrlKey || e.metaKey) && e.key === "v") paste();
      if (e.key === "Backspace" || e.key === "Delete") remove();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  const valid = (c: Connection) =>
    !readOnly &&
    c.source !== c.target &&
    !g.edges.some((e) => e.source === c.source && e.port === c.sourceHandle) &&
    g.nodes.some(
      (n) => n.id === c.target && n.type !== "start" && n.type !== "note",
    );
  return (
    <div
      ref={wrap}
      className="board"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        const t = e.dataTransfer.getData("node");
        if (!readOnly && t in titles)
          addNode(
            t as Step["type"],
            undefined,
            flow.screenToFlowPosition({ x: e.clientX, y: e.clientY }),
          );
      }}
    >
      <ReactFlow
        nodes={nodes}
        nodeTypes={nodeTypes}
        edges={g.edges.map((e) => ({
          id: e.id,
          source: e.source,
          target: e.target,
          sourceHandle: e.port,
          animated: g.nodes.some((n) => n.id === e.target && n.key === active),
          label: e.port === "next" ? "" : e.port,
          style: { stroke: "#829995", strokeWidth: 2 },
          markerEnd: { type: MarkerType.ArrowClosed, color: "#829995" },
        }))}
        fitView
        fitViewOptions={{ padding: 0.14, maxZoom: 1.13 }}
        minZoom={0.18}
        maxZoom={1.8}
        connectionMode={ConnectionMode.Strict}
        nodesDraggable={!readOnly}
        nodesConnectable={!readOnly}
        deleteKeyCode={null}
        onNodeClick={(e, n) => {
          select(n.id);
          if (!e.shiftKey && !e.metaKey) setMulti([]);
          open();
        }}
        onPaneClick={() => {
          setMulti([]);
          select("");
        }}
        onSelectionChange={({ nodes }) => {
          if (nodes.length > 1) setMulti(nodes.map((n) => n.id));
        }}
        onNodesChange={(changes) => {
          for (const c of changes)
            if (c.type === "position" && c.position)
              setDrag((d) => ({ ...d, [c.id]: c.position! }));
            else if (c.type === "select")
              setMulti((m) =>
                c.selected
                  ? [...new Set([...m, c.id])]
                  : m.filter((x) => x !== c.id),
              );
        }}
        onNodeDragStop={(_, n, group) => {
          const moved = group.length ? group : [n];
          edit({
            nodes: g.nodes.map((t) => ({
              ...t,
              position:
                moved.find((x) => x.id === t.id)?.position || t.position,
            })),
          });
          requestAnimationFrame(() => setDrag({}));
        }}
        isValidConnection={(c) => valid(c as Connection)}
        onConnect={(c) => {
          if (valid(c))
            edit({
              edges: [
                ...g.edges,
                {
                  id: uid(),
                  source: c.source,
                  target: c.target,
                  port: c.sourceHandle || "next",
                },
              ],
            });
        }}
        onEdgeDoubleClick={(_, edge) => {
          if (!readOnly)
            edit({ edges: g.edges.filter((e) => e.id !== edge.id) });
        }}
      >
        <Background gap={18} size={1.3} color="var(--dot)" />
        <Controls showInteractive={false} />
        <MiniMap
          pannable
          zoomable
          nodeColor="#64918b"
          maskColor="rgba(145,153,148,.14)"
        />
      </ReactFlow>
      <div className="tools">
        <button title="Vừa màn hình" onClick={fit}>
          <ArrowsOut />
        </button>
        {!readOnly && (
          <>
            <button
              title="Tự sắp xếp"
              onClick={() => {
                edit({ nodes: arrange(g) });
                requestAnimationFrame(() => void fit());
              }}
            >
              <TreeStructure />
            </button>
            <button title="Thêm bước" onClick={add}>
              <Plus />
            </button>
            {selected && (
              <>
                <button
                  title="Nhân bản"
                  onClick={() => {
                    copy();
                    paste();
                  }}
                >
                  <Copy />
                </button>
                <button title="Xóa node" onClick={remove}>
                  <Trash />
                </button>
              </>
            )}
            {ids.length > 1 && (
              <>
                <button
                  title="Căn trên"
                  onClick={() =>
                    edit({
                      nodes: g.nodes.map((n) =>
                        ids.includes(n.id)
                          ? {
                              ...n,
                              position: {
                                ...n.position,
                                y: Math.min(
                                  ...g.nodes
                                    .filter((t) => ids.includes(t.id))
                                    .map((t) => t.position.y),
                                ),
                              },
                            }
                          : n,
                      ),
                    })
                  }
                >
                  <AlignTop />
                </button>
                <button
                  title="Nhóm"
                  onClick={async () => {
                    const group = await askGroup();
                    if (group)
                      edit({
                        nodes: g.nodes.map((n) =>
                          ids.includes(n.id) ? { ...n, group } : n,
                        ),
                      });
                  }}
                >
                  <SelectionAll />
                </button>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
export default function Canvas(props: Props) {
  return (
    <ReactFlowProvider>
      <Board {...props} />
    </ReactFlowProvider>
  );
}
