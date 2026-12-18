"use client";
import { useState, useRef, useEffect, type PointerEvent } from "react";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from "@tanstack/react-query";
import { useDialogs } from "./dialogs";
import { Dialog } from "@base-ui/react/dialog";
import { Menu } from "@base-ui/react/menu";
import { motion } from "motion/react";
import {
  Play,
  Stop,
  Pause,
  SkipForward,
  Bug,
  ArrowCounterClockwise,
  ArrowClockwise,
  Plus,
  SidebarSimple,
  FloppyDisk,
  ClockCounterClockwise,
  FolderOpen,
  Globe,
  FileArrowDown,
  Command,
  Sun,
  CloudCheck,
  Stack,
  ArrowRight,
  CheckCircle,
  WarningCircle,
  X,
  CaretDown,
  DotsThree,
  PencilSimple,
  CaretRight,
  SlidersHorizontal,
  ShieldCheck,
  FlowArrow,
  ArrowsClockwise,
  PaperPlaneTilt,
  Database,
  Trash,
  Copy,
  Monitor,
  Notebook,
} from "@phosphor-icons/react";
import {
  fixture,
  graph,
  publicOnly,
  types,
  titles,
  isHttp,
  isWrite,
  type Graph,
  type Dict,
  type Report,
  type Detail,
  type Env,
} from "../../../packages/contracts";
import { draftDiff } from "../../../packages/contracts/updates";
import { templates } from "../../../packages/contracts/templates";
import { template } from "../../../packages/contracts/transfer";
import { execute, adapter, Debugger, compile } from "../../../packages/engine";
import { metadata, diff, summary } from "../../../packages/engine/report";
import Canvas, { addNode, icon, label, statusText, arrange } from "./Canvas";
import { api, uid, useEditor, pretty, download } from "./store";
import { Inspector, Json } from "./Inspector";
import { Transfer, Environment } from "./Transfer";
import styles from "./page.module.css";
const query = new QueryClient({
  defaultOptions: {
    queries: { retry: false, refetchOnWindowFocus: false, staleTime: Infinity },
  },
});
export default function Page() {
  return (
    <QueryClientProvider client={query}>
      <Workspace />
    </QueryClientProvider>
  );
}
const stamp = (d: string) => new Date(d).toLocaleString("vi-VN");
function Logo() {
  return (
    <span className={styles.brand}>
      <svg width="29" height="29" viewBox="0 0 32 32" fill="none">
        <rect width="32" height="32" rx="8" fill="#006D65" />
        <path d="M7 10h10l4-4h5l-6 8H7zm0 8h12l-4 5h-4l-4 5z" fill="white" />
      </svg>
      FlowPilot
    </span>
  );
}
function RowActions({
  label,
  disabled,
  children,
}: {
  label: string;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Menu.Root>
      <Menu.Trigger
        className="rowActions"
        aria-label={label}
        title={label}
        disabled={disabled}
      >
        <DotsThree weight="bold" />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner className="actionLayer" sideOffset={4} align="end">
          <Menu.Popup className="actionMenu">{children}</Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
function Workspace() {
  const { request, ask, nameInput, popup } = useDialogs();
  const leaving = useRef(false);
  const reloadAfterArchive = () => {
    leaving.current = true;
    location.reload();
  };
  const compareFields = (value: string) =>
    request({
      title: "Tùy chọn so sánh",
      action: "So sánh",
      fields: [
        {
          label: "Bỏ qua các trường (cách nhau bằng dấu phẩy)",
          value,
          optional: true,
        },
        { label: "Khóa so sánh phần tử mảng (không bắt buộc)", optional: true },
      ],
    });
  const { w, g, rev, saved, edit, load, undo, selected, select, prev, future } =
    useEditor();
  const [project, setProject] = useState(""),
    [eid, setEnv] = useState(""),
    [dialog, modal] = useState(""),
    [message, msg] = useState(""),
    [theme, mode] = useState("light"),
    [tab, tabs] = useState(0),
    [bottom, panel] = useState(0),
    [search, filter] = useState(""),
    [ins, inspect] = useState(true),
    [side, sidebar] = useState(true),
    [sizes, resize] = useState([236, 344, 244]),
    [ready, start] = useState(false);
  const [events, logs] = useState<Detail[]>([]),
    [result, report] = useState<Report>(),
    [busy, running] = useState(false),
    [active, highlight] = useState(""),
    [focus, center] = useState(""),
    [tc, choose] = useState(1),
    [specific, detail] = useState(""),
    [history, list] = useState<Dict[]>([]),
    [versions, versionsOf] = useState<Dict[]>([]),
    [ver, version] = useState(0),
    [record, snapshot] = useState<Dict>(),
    [runId, track] = useState(""),
    [paused, pause] = useState<Dict>(),
    [patch, vars] = useState<Dict>({}),
    [comparison, compare] = useState<string[]>([]),
    [index, pick] = useState(0),
    [saving, saveState] = useState(false);
  const [baseline, setBaseline] = useState<{
    graph: Graph;
    env: Env;
    events: Detail[];
  }>();
  const [ranRows, setRanRows] = useState<number[]>([]);
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const control = useRef<AbortController | null>(null),
    debug = useRef<Debugger | null>(null),
    secrets = useRef<Dict>({}),
    blobs = useRef(new Map<string, Blob>()),
    draft = useRef<Dict | null>(null);
  const {
    data: info,
    error: offline,
    refetch,
  } = useQuery({
    queryKey: ["space", project],
    queryFn: () => api("init", project ? { p: project } : {}),
  });
  const p = info?.p,
    env: Env & { id?: string; revision?: number } =
      info?.envs?.find((v: Dict) => v.id === eid) ||
      info?.envs?.find((v: Dict) => v.kind === "fixture") ||
      fixture;
  const dirty = saved !== JSON.stringify(g),
    count = g.cases.filter((c) => c.enabled).length,
    selectedNode = g.nodes.find((n) => n.id === selected),
    current =
      events.find((e) => e.id === specific && e.key === selectedNode?.key) ||
      events.findLast((e) => e.caseNo === tc && e.key === selectedNode?.key);
  const error = (e: any) => msg(e.message || String(e)),
    call = (a: string, b: Dict = {}) => api(a, { p, w, e: env.id, ...b });
  const close = () => {
    modal("");
    filter("");
  };
  const check = async () =>
    !busy &&
    (!dirty ||
      (await ask(
        "Bỏ thay đổi chưa lưu?",
        "Các chỉnh sửa trong bản nháp hiện tại sẽ bị mất.",
        "Bỏ thay đổi",
        true,
      )));
  function clear() {
    setBaseline(undefined);
    setRanRows([]);
    logs([]);
    report(undefined);
    snapshot(undefined);
    draft.current = null;
    version(0);
    track("");
    detail("");
    choose(1);
    tabs(0);
    panel(0);
    msg("");
    close();
  }
  function opened(row: Dict) {
    clear();
    load(row);
    start(true);
    if (innerWidth < 1100) {
      sidebar(false);
      inspect(false);
    } else inspect(true);
    if (row.id) {
      localStorage.setItem("last", row.id);
      void call("versions", { w: row.id })
        .then((r) => version(r.items[0]?.version_no || 0))
        .catch(error);
    }
  }
  async function open(id: string, force = false) {
    if (!force && !(await check())) return;
    try {
      opened(await call("open", { w: id }));
    } catch (e) {
      error(e);
    }
  }
  function cacheWorkflow({ id, name, draft_revision, updated_at }: Dict) {
    query.setQueryData<Dict>(
      ["space", project],
      (old) =>
        old && {
          ...old,
          workflows: [
            { id, name, draft_revision, updated_at },
            ...old.workflows.filter((v: Dict) => v.id !== id),
          ],
        },
    );
  }
  async function renameWorkflow(row: Dict) {
    const active = row.id === w;
    const before = active ? g.name : row.name;
    const name = await nameInput(
      "Đổi tên workflow",
      "Tên workflow",
      before,
      "Đổi tên",
    );
    if (!name || name === before) return;
    saveState(true);
    try {
      const updated = await call("updateDraft", {
        w: row.id,
        revision: active ? rev : row.draft_revision,
        changes: [{ section: "settings", fields: { name } }],
      });
      cacheWorkflow(updated);
      useEditor.setState((state) => {
        if (state.w !== row.id || state.rev >= updated.draft_revision)
          return state;
        return {
          rev: updated.draft_revision,
          saved: JSON.stringify({
            ...JSON.parse(state.saved),
            name: updated.name,
          }),
          g:
            state.g.name === before
              ? { ...state.g, name: updated.name }
              : state.g,
        };
      });
    } catch (e) {
      error(e);
      void refetch();
    } finally {
      saveState(false);
    }
  }
  async function duplicateWorkflow(row: Dict) {
    const active = row.id === w;
    const name = await nameInput(
      "Nhân bản workflow",
      "Tên workflow",
      "Bản sao · " + (active ? g.name : row.name).slice(0, 110),
      "Nhân bản",
    );
    if (!name) return;
    saveState(true);
    try {
      const source = active
        ? g
        : (await call("open", { w: row.id })).draft_graph;
      cacheWorkflow(
        await call("save", { w: undefined, graph: { ...source, name } }),
      );
    } catch (e) {
      error(e);
    } finally {
      saveState(false);
    }
  }
  async function removeWorkflow(row: Dict, fromProject = false) {
    if (busy || saving) return;
    const current = row.id === w;
    const action = fromProject ? "Lưu trữ workflow" : "Xóa workflow";
    if (
      !(await ask(
        action + "?",
        "Workflow “" +
          (current ? g.name : row.name) +
          "” sẽ được lưu trữ và gỡ khỏi danh sách. Lịch chạy sẽ bị tắt và webhook sẽ không kích hoạt workflow này." +
          (current && dirty ? " Thay đổi chưa lưu sẽ bị mất." : ""),
        action,
        true,
      ))
    )
      return;
    saveState(true);
    try {
      await call("archive", {
        w: row.id,
        revision: current ? rev : row.draft_revision,
      });
      const data = query.setQueryData<Dict>(
        ["space", project],
        (old) =>
          old && {
            ...old,
            workflows: old.workflows.filter((v: Dict) => v.id !== row.id),
            schedules: old.schedules.filter(
              (s: Dict) => s.workflow_id !== row.id,
            ),
          },
      );
      if (localStorage.getItem("last") === row.id)
        localStorage.removeItem("last");
      if (useEditor.getState().w === row.id) {
        opened({ draft_graph: templates.blank, draft_revision: 0 });
        if (data?.workflows.length) await open(data.workflows[0].id, true);
      }
    } catch (e) {
      error(e);
      void refetch();
    } finally {
      saveState(false);
    }
  }
  async function removeCollection(collection: Dict, count: number) {
    if (
      !(await ask(
        "Xóa bộ sưu tập?",
        "Xóa " +
          count +
          " endpoint của “" +
          collection.origin +
          "” khỏi thư viện. Các bước trong workflow vẫn được giữ nguyên.",
        "Xóa bộ sưu tập",
        true,
      ))
    )
      return;
    try {
      await call("removeCollection", {
        collection: collection.id,
        previous: collection.source_hash,
      });
      await refetch();
    } catch (e) {
      error(e);
    }
  }
  async function create(data: Graph) {
    if (!(await check())) return;
    try {
      const row = await call("save", { w: undefined, graph: data });
      cacheWorkflow(row);
      opened(row);
    } catch (e) {
      error(e);
    }
  }
  useEffect(() => {
    mode(localStorage.getItem("theme") || "light");
    const stored = localStorage.getItem("sizes");
    if (stored) resize(JSON.parse(stored));
    const mq = matchMedia("(max-width:1099px)");
    const adjust = () => {
      sidebar(!mq.matches);
      inspect(!mq.matches);
    };
    adjust();
    mq.addEventListener("change", adjust);
    return () => mq.removeEventListener("change", adjust);
  }, []);
  useEffect(() => {
    const mq = matchMedia("(prefers-color-scheme: dark)"),
      apply = () => {
        document.documentElement.dataset.theme =
          theme === "system" ? (mq.matches ? "dark" : "light") : theme;
      };
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, [theme]);
  useEffect(() => {
    if (info && !ready) {
      const last = localStorage.getItem("last"),
        row =
          info.workflows?.find((r: Dict) => r.id === last) ||
          info.workflows?.[0];
      if (row) void open(row.id, true);
      else start(true);
    }
  }, [info, ready]);
  useEffect(() => {
    const before = (e: BeforeUnloadEvent) => {
      if (!leaving.current && (dirty || busy)) {
        e.preventDefault();
        e.returnValue = true;
      }
    };
    window.addEventListener("beforeunload", before);
    return () => window.removeEventListener("beforeunload", before);
  }, [dirty, busy]);
  function divider(i: number) {
    return (e: PointerEvent) => {
      const move = (ev: globalThis.PointerEvent) => {
        const a = [...sizes];
        a[i] = Math.max(
          i === 2 ? 100 : 194,
          Math.min(
            i === 2 ? innerHeight * 0.65 : 480,
            i === 0
              ? ev.clientX
              : i === 1
                ? innerWidth - ev.clientX
                : innerHeight - ev.clientY,
          ),
        );
        resize(a);
        localStorage.setItem("sizes", JSON.stringify(a));
      };
      window.addEventListener("pointermove", move);
      window.addEventListener(
        "pointerup",
        () => window.removeEventListener("pointermove", move),
        { once: true },
      );
    };
  }
  async function save(freeze = false, copy = false) {
    if (!w || record || saving) return;
    saveState(true);
    try {
      const data = graph.parse(publicOnly(g));
      const changes = copy ? [] : draftDiff(JSON.parse(saved), data);
      const row = copy
        ? await call("save", { graph: data, w: undefined })
        : changes.length
          ? await call("updateDraft", { changes, revision: rev })
          : { id: w, draft_revision: rev };
      if (copy || changes.length) cacheWorkflow(row);
      if (useEditor.getState().w !== w) return;
      useEditor.setState((state) => ({
        ...(state.g === g ? { g: data } : {}),
        saved: JSON.stringify(data),
        rev: row.draft_revision,
        w: row.id,
      }));
      if (freeze) {
        const v = await call("freezeDraft", {
          revision: row.draft_revision,
          w: row.id,
        });
        version(v.version_no);
      }
      msg("");
      close();
    } catch (e) {
      error(e);
    } finally {
      saveState(false);
    }
  }
  function show(d: Detail) {
    const n = g.nodes.find((n) => n.key === d.key);
    if (n) {
      select(n.id);
      choose(d.caseNo);
      detail(d.id);
      tabs(2);
      inspect(true);
      center(uid());
    }
  }
  async function run(
    opts: {
      single?: number;
      debug?: boolean;
      only?: string;
      from?: Detail;
      compare?: boolean;
    } = {},
  ) {
    if (!w || busy || control.current || record) return;
    const original = opts.compare && baseline ? baseline.graph : g;
    if (
      opts.compare &&
      original.nodes.some(isWrite) &&
      !(await ask(
        "Ghi dữ liệu để so sánh?",
        "Xác nhận bạn được phép ghi dữ liệu thử nghiệm vào " + env.base + ".",
        "Tiếp tục",
      ))
    )
      return;
    const selectedCases =
      opts.single !== undefined
        ? [{ ...original.cases[opts.single], enabled: true }]
        : original.cases;
    const plan = { ...original, cases: selectedCases },
      host = new URL(env.base).origin;
    const sec = Object.fromEntries(
      Object.entries(secrets.current)
        .filter(([k]) => k.startsWith(env.base + "#"))
        .map(([k, v]) => [k.split("#").at(-1)!, v]),
    );
    let ctx: Dict | undefined =
      opts.from?.context || (opts.only ? current?.context : undefined);
    if (opts.only || opts.from) {
      const values = await request({
        title: "Chạy thử bước",
        message: "Điền lại giá trị thiếu, chỉ dùng dữ liệu giả.",
        action: "Tiếp tục",
        fields: [
          {
            label: "Context thử nghiệm (JSON)",
            multiline: true,
            value: pretty(
              ctx || {
                input: plan.cases.find((c) => c.enabled)?.input,
                variables: {},
              },
            ),
          },
        ],
      });
      const s = values?.[0];
      if (!s) return;
      try {
        ctx = JSON.parse(s);
        if (s.includes("•••")) throw Error("Cần nhập lại giá trị đã che");
      } catch (e) {
        error(e);
        return;
      }
    }
    let id = "",
      heartbeat: ReturnType<typeof setInterval> | undefined;
    try {
      compile(plan, env, sec);
      if (
        env.kind === "fixture" &&
        env.base !== location.origin + "/fixtures/mock/insurance/dev"
      )
        throw Error("Sai đích mẫu");
      let allowRetryWrites = false;
      if (env.kind !== "fixture") {
        const retry = plan.nodes.some(
          (n) => isWrite(n) && n.config.idempotent && n.config.retries,
        );
        const approval = await request({
          title: "Gửi yêu cầu đến máy chủ?",
          message:
            "Đích " +
            host +
            " · " +
            plan.nodes
              .filter(isHttp)
              .map((n) => n.config.method + " " + n.config.path)
              .join(", ") +
            " · " +
            plan.cases.filter((c) => c.enabled).length +
            " ca. Chỉ gửi dữ liệu giả. Dừng không hoàn tác thao tác đã tới máy chủ.",
          optIn: retry
            ? "Đích hỗ trợ Idempotency-Key. Cho phép thử lại các bước ghi đã đánh dấu."
            : undefined,
          action: "Chạy",
        });
        if (!approval) return;
        allowRetryWrites = retry && approval.includes("enabled");
      }
      const abort = (control.current = new AbortController()),
        dbg = (debug.current = new Debugger());
      setRanRows(
        opts.single !== undefined
          ? [opts.single]
          : g.cases.flatMap((c, i) => (c.enabled ? [i] : [])),
      );
      running(true);
      msg("");
      logs([]);
      report(undefined);
      detail("");
      panel(0);
      choose(1);
      blobs.current.clear();
      close();
      const created = await call("run", {
        graph: plan,
        key: uid(),
        parent: runId || undefined,
      });
      if (created.duplicate) throw Error("Lần chạy đã tồn tại");
      id = created.id;
      track(id);
      if (
        created.snapshot.env.base !== env.base ||
        created.snapshot.env.kind !== env.kind ||
        created.snapshot.env.mockKey !== env.mockKey
      )
        throw Error("Đích đã thay đổi. Cập nhật môi trường trước khi chạy.");
      const pending: Detail[] = [],
        all: Detail[] = [];
      const flush = async () => {
        while (pending.length) {
          const batch = pending.slice(0, 50).map(metadata);
          await call("batch", { run: id, events: batch });
          pending.splice(0, batch.length);
        }
      };
      let sending = Promise.resolve();
      const queue = () => {
        sending = sending.catch(() => {}).then(flush);
        void sending.catch(error);
      };
      heartbeat = setInterval(
        () =>
          void call("heartbeat", { run: id, paused: dbg.waiting }).catch(error),
        15000,
      );
      dbg.onPause = (n, ctx) => {
        pause(ctx);
        vars(ctx.variables);
        select(n.id);
        panel(2);
        tabs(1);
        queue();
      };
      if (opts.debug) dbg.pause();
      const r = await execute(created.snapshot.graph, created.snapshot.env, {
        http: adapter(),
        debug: dbg,
        signal: abort.signal,
        secrets: sec,
        context: ctx,
        only: opts.only,
        from: opts.from?.key,
        allowRetryWrites,
        storage: (k, v) => blobs.current.set(k, v),
        active: highlight,
        emit: (d) => {
          all.push(d);
          pending.push(d);
          logs([...all]);
          if (pending.length >= 20) queue();
        },
      });
      report(r);
      queue();
      await sending;
      await call("finish", { run: id, ...r, events: [] });
      if (opts.compare && baseline) {
        const options = await compareFields("timestamp,uuid,date,id");
        if (options) {
          const ignore = options[0].split(",").map((s) => s.trim()),
            key = options[1];
          const view = (items: Detail[]) =>
            items
              .filter((x) => x.source === "network")
              .map((x) => ({
                key: x.key,
                scope: x.scope,
                caseNo: x.caseNo,
                http: x.http,
                duration: x.duration,
                body: x.output?.body,
              }));
          const changes = diff(view(baseline.events), view(all), ignore, key);
          compare([
            baseline.env.name + " → " + env.name,
            ...(changes.length ? changes : ["Không có khác biệt"]),
          ]);
          modal("So sánh môi trường");
        }
      }
      if (!opts.from && !opts.only)
        setBaseline({ graph: plan, env, events: all });
      const bad = all.find(
        (d) =>
          r.cases[d.caseNo - 1] === "failed" &&
          d.status === "failed" &&
          !all.some(
            (x) =>
              x.scope === d.scope &&
              x.key === d.key &&
              x.caseNo === d.caseNo &&
              x.attempt > d.attempt,
          ),
      );
      if (bad) {
        show(bad);
        msg(bad.error || "Bước lỗi");
      } else if (selectedNode) tabs(2);
      const v = await call("versions");
      version(v.items[0]?.version_no || 0);
    } catch (e) {
      error(e);
      if (id) void call("cancel", { run: id }).catch(() => {});
    } finally {
      clearInterval(heartbeat);
      control.current = null;
      running(false);
      highlight("");
      pause(undefined);
    }
  }
  async function browse() {
    try {
      const [h, v] = await Promise.all([call("history"), call("versions")]);
      list(h.items);
      versionsOf(v.items);
      modal("Lịch sử");
    } catch (e) {
      error(e);
    }
  }
  async function replay(id: string, compareOnly = false) {
    try {
      const r = await call("replay", { run: id }),
        s = r.run.summary;
      if (compareOnly) {
        const options = await compareFields("id,at,seq,timestamp,uuid");
        if (!options) return;
        const [skip, k] = options;
        const changes = diff(
          result?.events.map(metadata),
          r.events,
          skip.split(",").map((s) => s.trim()),
          k,
        );
        compare(changes.length ? changes : ["Không khác biệt"]);
        return;
      }
      if (!draft.current)
        draft.current = {
          ranRows,
          editor: useEditor.getState(),
          events,
          result,
          runId,
        };
      load({ draft_graph: r.run.snapshot.graph, draft_revision: rev, id: w });
      setRanRows([]);
      snapshot(r.run);
      logs(r.events.map((e: Detail) => ({ ...e, source: "record" })));
      report({
        schemaVersion: 1,
        status: r.run.status,
        cases: s.cases || [],
        duration: s.duration || 0,
        events: r.events,
      });
      choose(1);
      panel(1);
      track(id);
      close();
    } catch (e) {
      error(e);
    }
  }
  function restore() {
    const d = draft.current!;
    setRanRows(d.ranRows);
    useEditor.setState(d.editor);
    logs(d.events);
    report(d.result);
    track(d.runId);
    draft.current = null;
    snapshot(undefined);
  }
  useEffect(() => {
    function hot(e: KeyboardEvent) {
      if (
        popup ||
        e.defaultPrevented ||
        (e.target as Element)?.closest?.('[role="menu"]')
      )
        return;
      if (e.key === "Escape" && !dialog) inspect(false);
      if (
        !(e.metaKey || e.ctrlKey) ||
        dialog ||
        (e.target as Element)?.closest(
          ".cm-editor,input,textarea,[contenteditable]",
        )
      )
        return;
      const k = e.key.toLowerCase();
      if (["s", "k", "enter", "z"].includes(k)) {
        e.preventDefault();
        if (k === "k") modal("Lệnh nhanh");
        if (k === "s") void save();
        if (k === "enter") void run();
        if (k === "z" && !record) undo(e.shiftKey);
      }
    }
    window.addEventListener("keydown", hot);
    return () => window.removeEventListener("keydown", hot);
  });
  const library = (
    <>
      <input
        placeholder="Tìm bước…"
        aria-label="Tìm bước"
        value={search}
        onChange={(e) => filter(e.target.value)}
      />
      {types
        .filter((t) =>
          (titles[t] + t).toLowerCase().includes(search.toLowerCase()),
        )
        .map((t) => {
          const I = icon(t);
          return (
            <button
              key={t}
              draggable
              onDragStart={(e) => e.dataTransfer.setData("node", t)}
              onClick={() => {
                addNode(t);
                tabs(0);
                inspect(true);
                close();
                if (innerWidth < 1100) sidebar(false);
              }}
              className="full"
            >
              <I />
              {titles[t]}
            </button>
          );
        })}
    </>
  );
  if (offline)
    return (
      <main className="loading">
        Mất kết nối <button onClick={() => refetch()}>Thử lại</button>
      </main>
    );
  if (!info || !ready)
    return (
      <main className="loading">
        <Logo />
        {message || "Đang mở không gian…"}
        {message && <button onClick={() => start(true)}>Về thư viện</button>}
      </main>
    );
  const collections = [
    ...(info.integrations || []),
    { id: null, origin: "Từ bản sao lưu" },
  ]
    .map((collection: Dict) => ({
      collection,
      items: (info.library || []).filter(
        (item: Dict) => item.integration_id === collection.id,
      ),
    }))
    .filter(({ items }) => items.length);
  const tools = (
    <>
      <button
        title="Hoàn tác"
        disabled={!prev.length || !!record}
        onClick={() => undo()}
      >
        <ArrowCounterClockwise />
      </button>
      <button
        title="Làm lại"
        disabled={!future.length || !!record}
        onClick={() => undo(true)}
      >
        <ArrowClockwise />
      </button>
      <button
        title="Lưu bản nháp"
        disabled={saving || !!record}
        onClick={() => save()}
      >
        <FloppyDisk />
      </button>
      <button
        title="Lưu phiên bản"
        disabled={!!record}
        onClick={() => save(true)}
      >
        <Stack />v{ver}
        <Plus size={12} />
      </button>
      <button title="Lịch sử" onClick={browse}>
        <ClockCounterClockwise />
      </button>
    </>
  );
  const selectedCases = g.cases.filter((c) => c.enabled);
  const metrics = result && summary(result);
  const newProject = async () => {
    const name = await nameInput("Dự án mới", "Tên dự án", "", "Tạo dự án");
    if (name && (await check())) {
      const r = await call("project", { name });
      setProject(r.id);
      opened({ draft_graph: templates.blank, draft_revision: 0 });
      close();
    }
  };
  const openTemplate = (t: string) =>
    void create(structuredClone(templates[t]));
  return (
    <main className={styles.workspace}>
      <header>
        <button title="Thanh bên" onClick={() => sidebar(!side)}>
          <SidebarSimple />
        </button>
        <Logo />
        <div className="crumb row">
          <span className="muted ell">
            {info.projects.find((r: Dict) => r.id === p)?.name}
          </span>
          <span className="muted">/</span>
          <button
            title={g.name}
            className="ell"
            onClick={async () => {
              if (w) {
                const name = await nameInput(
                  "Đổi tên workflow",
                  "Tên workflow",
                  g.name,
                  "Đổi tên",
                );
                if (name) edit({ name });
              }
            }}
          >
            {w ? g.name : "Thư viện mẫu"}
          </button>
        </div>
        <span className="spacer" />
        {w && (
          <>
            <span className="saveState row">
              {dirty ? (
                "Chưa lưu"
              ) : saving ? (
                "Đang lưu"
              ) : (
                <>
                  <CloudCheck />
                  Đã lưu
                </>
              )}
            </span>
            <div className="wide row">{tools}</div>
          </>
        )}
        <button title="Lệnh nhanh" onClick={() => modal("Lệnh nhanh")}>
          <Command />
        </button>
        <button
          title="Giao diện"
          onClick={() => {
            const t =
              theme === "light"
                ? "dark"
                : theme === "dark"
                  ? "system"
                  : "light";
            mode(t);
            localStorage.setItem("theme", t);
          }}
        >
          {theme === "system" ? <Monitor /> : <Sun />}
        </button>
      </header>
      <div className="shell">
        {side && (
          <nav style={{ width: sizes[0] }}>
            <div className="row">
              <select
                aria-label="Dự án"
                value={p || ""}
                onChange={async (e) => {
                  const id = e.target.value;
                  if (await check()) {
                    clear();
                    setProject(id);
                    setEnv("");
                    start(false);
                    load({ draft_graph: templates.blank, draft_revision: 0 });
                  }
                }}
              >
                {info.projects.map((r: Dict) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
              <button title="Quản lý dự án" onClick={() => modal("Dự án")}>
                <DotsThree />
              </button>
            </div>
            <h5>
              Workflow{" "}
              <button
                title="Tạo workflow"
                onClick={() => modal("Thư viện mẫu")}
              >
                <Plus />
              </button>
            </h5>
            {!!info.workflows?.length && (
              <div className="scroll workflows">
                {info.workflows.map((r: Dict) => (
                  <div key={r.id} className="row">
                    <button
                      className={"full " + (r.id === w ? "sel" : "")}
                      title={r.name}
                      onClick={() => open(r.id)}
                    >
                      <FlowArrow />
                      <span className="ell">{r.name}</span>
                    </button>
                    <RowActions
                      label={"Thao tác workflow " + r.name}
                      disabled={saving || busy || (!!record && w === r.id)}
                    >
                      <Menu.Item onClick={() => renameWorkflow(r)}>
                        <PencilSimple /> Đổi tên
                      </Menu.Item>
                      <Menu.Item onClick={() => duplicateWorkflow(r)}>
                        <Copy /> Nhân bản
                      </Menu.Item>
                      <Menu.Item
                        className="danger"
                        onClick={() => removeWorkflow(r)}
                      >
                        <Trash /> Xóa workflow
                      </Menu.Item>
                    </RowActions>
                  </div>
                ))}
              </div>
            )}
            <button
              className="full muted"
              onClick={() => modal("Thư viện mẫu")}
            >
              <Stack />
              Thư viện mẫu
            </button>
            <h5>
              Bộ sưu tập API{" "}
              <button title="Nhập API" onClick={() => modal("Nhập và xuất")}>
                <Plus />
              </button>
            </h5>
            {!!info.library?.length && (
              <div className="scroll collections">
                {collections.map(({ collection, items }) => (
                  <section key={collection.id}>
                    <div className="row">
                      <strong className="ell" title={collection.origin}>
                        {collection.origin}
                      </strong>
                      <span className="spacer" />
                      <small>{items.length}</small>
                      {collection.id && (
                        <RowActions
                          label={"Thao tác bộ sưu tập " + collection.origin}
                        >
                          <Menu.Item
                            onClick={() =>
                              setCollapsed((ids) =>
                                ids.includes(collection.id)
                                  ? ids.filter((id) => id !== collection.id)
                                  : [...ids, collection.id],
                              )
                            }
                          >
                            {collapsed.includes(collection.id) ? (
                              <>
                                <CaretDown /> Mở rộng
                              </>
                            ) : (
                              <>
                                <CaretRight /> Thu gọn
                              </>
                            )}
                          </Menu.Item>
                          <Menu.Item
                            className="danger"
                            onClick={() =>
                              removeCollection(collection, items.length)
                            }
                          >
                            <Trash /> Xóa bộ sưu tập
                          </Menu.Item>
                        </RowActions>
                      )}
                    </div>
                    {!collapsed.includes(collection.id) &&
                      items.map(({ template: i }: Dict) => (
                        <button
                          className="full"
                          key={i.key}
                          disabled={!w}
                          onClick={() =>
                            addNode(
                              i.key.startsWith("mock/") ? "mockforge" : "http",
                              template(i),
                            )
                          }
                        >
                          <b className="green mono">{i.method}</b>
                          <span className="ell">{i.path}</span>
                        </button>
                      ))}
                  </section>
                ))}
              </div>
            )}
            {!info.library?.length && (
              <button
                className="full muted"
                onClick={() => modal("Nhập và xuất")}
              >
                <FolderOpen />
                Nhập bộ sưu tập
              </button>
            )}
            {w && (
              <>
                <h5>Thư viện bước</h5>
                <div className="scroll library">{library}</div>
              </>
            )}
            <span className="spacer" />
            <button className="full" onClick={() => modal("Nhập và xuất")}>
              <FileArrowDown />
              Nhập và xuất
            </button>
            <button
              className="full muted"
              onClick={() => modal("Không gian riêng")}
            >
              <ShieldCheck />
              Phiên riêng tư
            </button>
            <div className="divider right" onPointerDown={divider(0)} />
          </nav>
        )}
        {!w ? (
          <div className={styles.lobby}>
            <motion.div
              initial={false}
              animate={{ opacity: 1, y: 0 }}
              className={styles.start}
            >
              <div className="row">
                <span className="tile mockforge">
                  <PaperPlaneTilt weight="duotone" />
                </span>
                <h2>Bắt đầu với FlowPilot</h2>
              </div>
              <p>Chọn một workflow mẫu để gửi request và kiểm tra phản hồi.</p>
              <button
                className={styles.demo}
                onClick={() => openTemplate("claims")}
              >
                <span className="row">
                  <ShieldCheck size={24} />
                  Chạy thử hồ sơ bảo hiểm
                </span>
                <ArrowRight size={20} />
              </button>
              <div className="row muted">
                <Database />
                Dữ liệu mẫu · 3 ca nhanh · Không cần API key
              </div>
              <div className={styles.cards}>
                {Object.entries(templates)
                  .slice(1)
                  .map(([t, v], i) => {
                    const I = [
                      Plus,
                      Notebook,
                      ShieldCheck,
                      Stack,
                      ArrowsClockwise,
                    ][i];
                    return (
                      <button key={t} onClick={() => openTemplate(t)}>
                        <I />
                        {v.name}
                      </button>
                    );
                  })}
              </div>
              <p>
                Phiên riêng tư gắn với cookie. Hãy xuất bản sao trước khi xóa
                cookie, đổi thiết bị hoặc hết hạn sau 90 ngày.
              </p>
            </motion.div>
          </div>
        ) : (
          <div className="work">
            <div className="bar">
              {record ? (
                <button className="outline" onClick={restore}>
                  <ArrowCounterClockwise />
                  Về bản nháp
                </button>
              ) : (
                <>
                  <button
                    className="outline env"
                    onClick={() => modal("Môi trường")}
                  >
                    <Globe />
                    <span className="ell">{env.name}</span>
                    <CaretDown size={12} />
                  </button>
                  <button
                    title="Runner và lịch"
                    className="runner"
                    onClick={() => modal("Runner")}
                  >
                    <Monitor />
                    Browser
                  </button>
                </>
              )}
              <span className="spacer" />
              <button title="Bảng cấu hình" onClick={() => inspect(!ins)}>
                <SlidersHorizontal />
              </button>
              {busy ? (
                <>
                  {paused ? (
                    <>
                      <button
                        title="Chạy một bước"
                        onClick={() => {
                          debug.current?.resume(patch, true);
                          pause(undefined);
                        }}
                      >
                        <SkipForward />
                        Step
                      </button>
                      <button
                        className="primary"
                        onClick={() => {
                          debug.current?.resume(patch);
                          pause(undefined);
                        }}
                      >
                        <Play />
                        Tiếp
                      </button>
                    </>
                  ) : (
                    <button onClick={() => debug.current?.pause()}>
                      <Pause />
                      Dừng tạm
                    </button>
                  )}
                  <button
                    className="danger"
                    onClick={() => {
                      control.current?.abort();
                      msg("Dừng không hoàn tác request đã gửi.");
                    }}
                  >
                    <Stop weight="fill" />
                    Dừng
                  </button>
                </>
              ) : (
                !record && (
                  <>
                    <button
                      className="outline"
                      title="Debug"
                      onClick={() => run({ debug: true })}
                    >
                      <Bug />
                      <span className="wide">Debug</span>
                    </button>
                    <button
                      disabled={!count}
                      className="primary"
                      onClick={() => run()}
                    >
                      <Play weight="fill" />
                      Chạy {count} ca
                    </button>
                  </>
                )
              )}
            </div>
            <div className="targetInfo">
              <span className="dot" />{" "}
              {new URL(record?.snapshot.env.base || env.base).host} ·{" "}
              {count * g.nodes.filter(isHttp).length} request dự kiến{" "}
              {record && " · Replay ngoại tuyến"}
            </div>
            <div className="stage">
              <Canvas
                askGroup={() =>
                  nameInput("Nhóm các bước", "Tên nhóm", "", "Tạo nhóm")
                }
                events={events.filter((d) => d.caseNo === tc)}
                focus={focus}
                active={active}
                open={() => {
                  inspect(true);
                  tabs(0);
                  detail("");
                }}
                add={() => modal("Thêm bước")}
                readOnly={!!record}
              />
              <div className="mobileList scroll">
                {g.nodes.map((n, i) => {
                  const I = icon(n.type);
                  return (
                    <button
                      key={n.id}
                      className="full"
                      onClick={() => {
                        select(n.id);
                        inspect(true);
                        tabs(0);
                      }}
                    >
                      {i + 1}
                      <I />
                      {label(n)}
                      <span className="spacer" />
                      {
                        statusText[
                          events.findLast(
                            (d) => d.key === n.key && d.caseNo === tc,
                          )?.status || ""
                        ]
                      }
                    </button>
                  );
                })}
                <button onClick={() => modal("Thêm bước")}>
                  <Plus />
                  Thêm bước
                </button>
              </div>
            </div>
            <section className="console" style={{ height: sizes[2] }}>
              <div className="divider top" onPointerDown={divider(2)} />
              <div className="tabs">
                {["Ca kiểm thử", "Timeline", "Console"].map((t, i) => (
                  <button
                    key={i}
                    onClick={() => panel(i)}
                    className={bottom === i ? "current" : ""}
                  >
                    {t}
                  </button>
                ))}
                <span className="spacer" />
                <button title="Lịch sử chạy" onClick={browse}>
                  <ClockCounterClockwise />
                </button>
                <button
                  title="Xuất báo cáo"
                  onClick={() => modal("Nhập và xuất")}
                >
                  <FileArrowDown />
                </button>
              </div>
              {metrics && (
                <div className="metrics">
                  <b className="green">{metrics.passed} đạt</b>
                  <b className="red">{metrics.failed} lỗi</b>
                  {metrics.skipped} bỏ qua · {metrics.duration} ms ·{" "}
                  {metrics.requests} request · P95 {metrics.p95 ?? "—"} ms
                </div>
              )}
              <div className="scroll">
                {bottom === 0 ? (
                  <>
                    <table>
                      <thead>
                        <tr>
                          <th>
                            <input
                              type="checkbox"
                              title="Chọn cả bộ"
                              checked={count === g.cases.length}
                              onChange={(e) =>
                                edit({
                                  cases: g.cases.map((c) => ({
                                    ...c,
                                    enabled: e.target.checked,
                                  })),
                                })
                              }
                            />
                          </th>
                          <th>Ca kiểm thử</th>
                          <th className="wideCell">Scenario</th>
                          <th>Kỳ vọng</th>
                          <th>Kết quả</th>
                          <th />
                        </tr>
                      </thead>
                      <tbody>
                        {g.cases.map((c, i) => {
                          const no = ranRows.length
                              ? ranRows.indexOf(i) + 1
                              : selectedCases.indexOf(c) + 1,
                            st = result?.cases[no - 1],
                            response = events.find(
                              (d) => d.caseNo === no && d.http,
                            );
                          const update = (v: Dict) =>
                            edit({
                              cases: g.cases.map((x, j) =>
                                i === j ? { ...x, ...v } : x,
                              ),
                            });
                          return (
                            <tr key={i} className={no === tc ? "chosen" : ""}>
                              <td>
                                <input
                                  type="checkbox"
                                  checked={c.enabled}
                                  disabled={!!record}
                                  onChange={(e) =>
                                    update({ enabled: e.target.checked })
                                  }
                                />
                              </td>
                              <td>
                                <button
                                  disabled={!!record}
                                  onClick={() => {
                                    pick(i);
                                    modal("Sửa ca");
                                  }}
                                >
                                  {c.label}
                                </button>
                              </td>
                              <td className="wideCell mono">
                                {c.scenario || "Mặc định"}
                              </td>
                              <td>
                                <input
                                  aria-label={"Kỳ vọng " + c.label}
                                  disabled={!!record}
                                  className="statusInput mono"
                                  type="number"
                                  placeholder="—"
                                  value={c.expected.status ?? ""}
                                  onChange={(e) =>
                                    update({
                                      expected: {
                                        ...c.expected,
                                        status: e.target.value
                                          ? +e.target.value
                                          : undefined,
                                      },
                                    })
                                  }
                                />
                              </td>
                              <td>
                                <button
                                  className={st}
                                  onClick={() => {
                                    if (response) show(response);
                                    else choose(no);
                                  }}
                                >
                                  {st === "passed" ? (
                                    <CheckCircle weight="fill" />
                                  ) : st === "failed" ? (
                                    <WarningCircle />
                                  ) : null}
                                  {statusText[st || ""] || "—"} {response?.http}
                                </button>
                              </td>
                              <td>
                                <button
                                  title={"Chạy riêng " + c.label}
                                  disabled={busy || !!record}
                                  onClick={() => run({ single: i })}
                                >
                                  <Play />
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                    <button
                      onClick={() => {
                        pick(g.cases.length);
                        edit({
                          cases: [
                            ...g.cases,
                            {
                              label: "TC" + (g.cases.length + 1),
                              input: {},
                              expected: {},
                              enabled: true,
                              scenario: "",
                            },
                          ],
                        });
                        modal("Sửa ca");
                      }}
                    >
                      <Plus />
                      Thêm ca
                    </button>
                    <button onClick={() => modal("Tùy chọn chạy")}>
                      <SlidersHorizontal />
                      Tùy chọn chạy
                    </button>
                  </>
                ) : (
                  <div className="log">
                    {paused && (
                      <>
                        <b>Tạm dừng · Biến trong phiên</b>
                        <Json value={patch} set={vars} />
                        <pre>{pretty(paused)}</pre>
                      </>
                    )}
                    {!events.length && !paused && (
                      <p>Chưa có bản ghi. Chạy workflow để xem kết quả.</p>
                    )}
                    {events
                      .filter((d) => bottom === 1 || d.status !== "skipped")
                      .map((d) => (
                        <div className="row" key={d.id}>
                          <button className="full" onClick={() => show(d)}>
                            <b className={d.status}>{statusText[d.status]}</b>{" "}
                            TC{d.caseNo} · {d.key} · {d.scope} #{d.attempt}{" "}
                            {d.http} · {d.duration} ms{" "}
                            <span className="red">{d.error}</span>
                          </button>
                          {blobs.current.has(d.id) && (
                            <button
                              onClick={() =>
                                download(
                                  "response.bin",
                                  blobs.current.get(d.id)!,
                                )
                              }
                            >
                              Tải
                            </button>
                          )}
                          {d.status === "failed" && !record && (
                            <button
                              onClick={() =>
                                run({ from: d, single: ranRows[d.caseNo - 1] })
                              }
                            >
                              Chạy từ đây
                            </button>
                          )}
                        </div>
                      ))}
                  </div>
                )}
              </div>
            </section>
          </div>
        )}
        {w && ins && (
          <div className="inspectWrap" style={{ width: sizes[1] }}>
            <div className="divider left" onPointerDown={divider(1)} />
            <Inspector
              tab={tab}
              onTab={tabs}
              close={() => inspect(false)}
              base={env.base}
              detail={current}
              run={(only) => run({ only })}
              disabled={busy || !!record}
            />
          </div>
        )}
      </div>
      <Dialog.Root
        open={!!dialog}
        onOpenChange={(v) => {
          if (!v) close();
        }}
      >
        <Dialog.Portal>
          <Dialog.Backdrop className="shade" />
          <Dialog.Popup className="modal stack">
            <div className="row">
              <Dialog.Title>{dialog}</Dialog.Title>
              <span className="spacer" />
              <Dialog.Close aria-label="Đóng">
                <X />
              </Dialog.Close>
            </div>
            {dialog === "Dự án" && (
              <>
                <button onClick={newProject}>
                  <Plus />
                  Dự án mới
                </button>
                <button
                  onClick={async () => {
                    const name = await nameInput(
                      "Đổi tên dự án",
                      "Tên dự án",
                      info.projects.find((item: Dict) => item.id === p)?.name,
                      "Đổi tên",
                    );
                    if (name) {
                      await call("rename", { name });
                      void refetch();
                      close();
                    }
                  }}
                >
                  Đổi tên
                </button>
                <button
                  onClick={async () => {
                    if (
                      info.projects.length > 1 &&
                      (await ask(
                        "Lưu trữ dự án?",
                        "Dự án sẽ bị ẩn khỏi danh sách. Thay đổi chưa lưu sẽ bị mất.",
                        "Lưu trữ",
                        true,
                      ))
                    ) {
                      await call("archiveProject");
                      reloadAfterArchive();
                    }
                  }}
                  disabled={info.projects.length <= 1}
                >
                  Lưu trữ dự án
                </button>
                {w && (
                  <button
                    disabled={saving || busy}
                    onClick={() => removeWorkflow({ id: w }, true)}
                  >
                    Lưu trữ workflow
                  </button>
                )}
              </>
            )}
            {dialog === "Thư viện mẫu" &&
              Object.entries(templates).map(([k, t]) => (
                <button key={k} onClick={() => openTemplate(k)}>
                  {t.name}
                </button>
              ))}
            {dialog === "Lệnh nhanh" && (
              <>
                {w && (
                  <>
                    <div className="row">{tools}</div>
                    <button onClick={() => save(false, true)}>
                      Lưu bản sao
                    </button>
                    <button
                      onClick={() => {
                        edit({ nodes: arrange(g) });
                        close();
                      }}
                    >
                      Sắp xếp các bước
                    </button>
                  </>
                )}
                {[
                  "Thư viện mẫu",
                  "Nhập và xuất",
                  "Môi trường",
                  "Runner",
                  "Dự án",
                  "Không gian riêng",
                ].map((k) => (
                  <button key={k} onClick={() => modal(k)}>
                    {k}
                  </button>
                ))}
                {w && library}
              </>
            )}
            {dialog === "Thêm bước" && library}
            {dialog === "Không gian riêng" && (
              <p>
                Cookie riêng có hạn 90 ngày. Xuất workflow trước khi đổi thiết
                bị hoặc xóa cookie. Chỉ lưu dữ liệu giả trong cấu hình. DB giữ
                cấu hình, metadata và kiểm tra đã lọc. Body phản hồi và secret
                tạm chỉ ở tab hiện tại.
              </p>
            )}
            {dialog === "Nhập và xuất" && (
              <Transfer
                call={call}
                result={result}
                info={info}
                env={env}
                error={error}
                close={close}
                imported={(row) => {
                  cacheWorkflow(row);
                  const current = useEditor.getState();
                  if (
                    !busy &&
                    !record &&
                    current.w === w &&
                    current.saved === JSON.stringify(current.g)
                  )
                    opened(row);
                  else msg("Đã thêm workflow mới. Bản nháp hiện tại vẫn mở.");
                }}
                refresh={refetch}
                loadReport={(r) => {
                  report(r);
                  logs(r.events);
                  panel(1);
                }}
              />
            )}
            {dialog === "So sánh môi trường" && (
              <pre>{comparison.join("\n")}</pre>
            )}
            {dialog === "Môi trường" && (
              <>
                {baseline && baseline.env.base !== env.base && (
                  <button
                    className="outline"
                    disabled={busy || !!record}
                    onClick={() => run({ compare: true })}
                  >
                    Chạy cùng snapshot và so sánh với {baseline.env.name}
                  </button>
                )}
                {info.envs.map((v: Dict) => (
                  <button
                    className={v.id === env.id ? "sel" : ""}
                    key={v.id}
                    onClick={() => {
                      setEnv(v.id);
                      close();
                    }}
                  >
                    {v.name} · {new URL(v.base).host}
                  </button>
                ))}
                <Environment
                  call={call}
                  env={env}
                  done={(id, item) => {
                    setEnv(id);
                    query.setQueryData<Dict>(
                      ["space", project],
                      (old) =>
                        old && {
                          ...old,
                          envs: [
                            ...old.envs.filter(
                              (v: Dict) => v.id !== (id || env.id),
                            ),
                            ...(item ? [item] : []),
                          ],
                        },
                    );
                    close();
                  }}
                  secrets={secrets.current}
                  error={error}
                />
              </>
            )}
            {dialog === "Runner" && (
              <>
                <h4>Browser Runner</h4>
                <p>
                  Request đi từ trình duyệt. Đóng tab có thể ngắt tiến trình.
                  Với CLI, xuất JSON và chạy lệnh dưới đây.
                </p>
                <pre>
                  pnpm flowpilot run workflow.flowpilot.json --env mock --report
                  junit
                </pre>
                <h4>Worker</h4>
                {!info.worker ? (
                  <p>
                    Chưa kết nối. Xem docs/production.md để duyệt version và
                    đích HTTPS, sau đó chạy pnpm worker.
                  </p>
                ) : (
                  <>
                    <button
                      onClick={async () => {
                        try {
                          const values = await request({
                            title: "Thêm lịch chạy",
                            action: "Thêm lịch",
                            fields: [
                              {
                                label: "Biểu thức Cron",
                                value: "0 8 * * *",
                                maxLength: 120,
                              },
                              {
                                label: "Múi giờ",
                                value: "Asia/Ho_Chi_Minh",
                                maxLength: 120,
                              },
                            ],
                          });
                          if (!values) return;
                          const [cron, timezone] = values;
                          const v = await call("freeze", { graph: g });
                          await call("schedule", { v: v.id, cron, timezone });
                          void refetch();
                        } catch (e) {
                          error(e);
                        }
                      }}
                    >
                      Thêm lịch cho phiên bản này
                    </button>
                    {info.schedules.map((s: Dict) => (
                      <button
                        key={s.id}
                        onClick={async () => {
                          await call("toggle", {
                            v: s.workflow_version_id,
                            schedule: s.id,
                          });
                          void refetch();
                        }}
                      >
                        {s.enabled ? "Tạm dừng" : "Bật"} {s.cron} ·{" "}
                        {stamp(s.next_run_at)}
                      </button>
                    ))}
                    <pre>{pretty(info.jobs)}</pre>
                  </>
                )}
              </>
            )}
            {dialog === "Sửa ca" && g.cases[index] && (
              <>
                <Json
                  value={g.cases[index]}
                  set={(value) => {
                    if (value?.expected && value.input && value.label)
                      edit({
                        cases: g.cases.map((c, i) => (i === index ? value : c)),
                      });
                  }}
                  height="440px"
                />
                <button
                  onClick={() => {
                    edit({ cases: g.cases.filter((_, i) => i !== index) });
                    close();
                  }}
                >
                  <Trash />
                  Xóa ca
                </button>
                <button className="primary" onClick={close}>
                  Xong
                </button>
              </>
            )}
            {dialog === "Tùy chọn chạy" && (
              <>
                <label>
                  Số ca song song
                  <input
                    type="number"
                    min={1}
                    max={5}
                    value={g.concurrency}
                    onChange={(e) => edit({ concurrency: +e.target.value })}
                  />
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={g.stopOnFailure}
                    onChange={(e) => edit({ stopOnFailure: e.target.checked })}
                  />{" "}
                  Dừng khi gặp lỗi
                </label>
                <label>
                  Ẩn thêm trường, cách nhau bằng dấu phẩy
                  <input
                    value={g.redact.join(",")}
                    onChange={(e) =>
                      edit({
                        redact: e.target.value.split(",").filter(Boolean),
                      })
                    }
                  />
                </label>
              </>
            )}
            {dialog === "Lịch sử" && (
              <>
                <h4>Báo cáo · replay không gửi request</h4>
                {history.map((r) => (
                  <div className="row wrap" key={r.id}>
                    <button onClick={() => replay(r.id)}>
                      v{r.version_no} · {stamp(r.started_at)}{" "}
                      <b className={r.status}>{statusText[r.status]}</b>
                    </button>
                    {result && (
                      <button onClick={() => replay(r.id, true)}>
                        So sánh
                      </button>
                    )}
                  </div>
                ))}
                {history.length === 0 && <p>Chưa có lần chạy nào.</p>}
                {history.length >= 30 && (
                  <button
                    onClick={async () =>
                      list([
                        ...history,
                        ...(
                          await call("history", { cursor: history.at(-1)?.id })
                        ).items,
                      ])
                    }
                  >
                    Xem thêm
                  </button>
                )}
                <h4>Phiên bản</h4>
                {versions.map((v) => (
                  <div className="row wrap" key={v.id}>
                    <span>
                      v{v.version_no} · {stamp(v.created_at)}
                    </span>
                    <button
                      title="Chép ID"
                      onClick={() => navigator.clipboard.writeText(v.id)}
                    >
                      <Copy />
                    </button>
                    <button
                      onClick={async () => {
                        const r = await call("version", { v: v.id });
                        compare(diff(g, r.graph));
                      }}
                    >
                      Diff
                    </button>
                    <button
                      onClick={async () => {
                        if (await check())
                          opened(
                            await call("restore", { v: v.id, revision: rev }),
                          );
                      }}
                    >
                      Khôi phục
                    </button>
                  </div>
                ))}
                {!!comparison.length && <pre>{comparison.join("\n")}</pre>}
              </>
            )}
            {message && <span className="red">{message}</span>}
            {dialog && popup}
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>
      {!dialog && popup}
      {message && !dialog && (
        <div role="alert" className="toast">
          <WarningCircle />
          {message}
          {message.includes("tab khác") && (
            <button onClick={() => save(false, true)}>Lưu bản sao</button>
          )}
          <button onClick={() => msg("")}>
            <X />
          </button>
        </div>
      )}
    </main>
  );
}
