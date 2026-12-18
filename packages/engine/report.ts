import { type Report, type Event, report, event } from "../contracts";
export function summary(r: Report) {
  const ms = r.events
    .filter((e) => e.http)
    .map((e) => e.duration)
    .sort((a, b) => a - b);
  return {
    status: r.status,
    duration: r.duration,
    passed: r.cases.filter((c) => c === "passed").length,
    failed: r.cases.filter((c) => c === "failed").length,
    skipped: r.cases.filter((c) => c === "skipped").length,
    requests: ms.length,
    p95: ms[Math.ceil(0.95 * ms.length) - 1] ?? null,
  };
}
export function metadata(data: Event) {
  const e = event.parse(data);
  const checks = e.checks.map((c) => {
    const status = /^Mong đợi HTTP \d{3}, nhận HTTP \d{3}$/.test(c.message);
    return {
      passed: c.passed,
      message: status ? c.message : c.passed ? "Đạt" : "Không khớp",
      ...(status
        ? {
            expected: Number(c.message.match(/\d{3}/)?.[0]),
            actual: Number(c.message.slice(-3)),
          }
        : {}),
    };
  });
  return {
    ...e,
    checks,
    error: e.error
      ? checks.find((c) => !c.passed)?.message ||
        (/^HTTP \d{3}$/.test(e.error) ? e.error : "Bước lỗi")
      : undefined,
  };
}
const esc = (s: unknown) =>
  String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
export function format(r: Report, kind: string) {
  const safe = report.parse({ ...r, events: r.events.map(metadata) });
  const rows = [
    ["case", "node", "scope", "attempt", "status", "http", "ms", "error"],
    ...safe.events.map((e) => [
      e.caseNo,
      e.key,
      e.scope,
      e.attempt,
      e.status,
      e.http ?? "",
      e.duration,
      e.error || "",
    ]),
  ];
  if (kind === "csv")
    return rows
      .map((row) =>
        row
          .map(
            (x) =>
              '"' +
              String(x)
                .replace(/^[\s]*[=+@-]/, "'$&")
                .replaceAll('"', '""') +
              '"',
          )
          .join(","),
      )
      .join("\r\n");
  if (kind === "html")
    return (
      '<!doctype html><meta charset="utf-8"><title>FlowPilot</title><h1>FlowPilot</h1><p>' +
      esc(JSON.stringify(summary(r))) +
      "</p><table>" +
      rows
        .map(
          (row) =>
            "<tr>" +
            row.map((x) => "<td>" + esc(x) + "</td>").join("") +
            "</tr>",
        )
        .join("") +
      "</table>"
    );
  if (kind === "junit")
    return (
      '<?xml version="1.0" encoding="UTF-8"?><testsuite name="FlowPilot" tests="' +
      safe.cases.length +
      '" failures="' +
      safe.cases.filter((s) => !["skipped", "passed"].includes(s)).length +
      '" time="' +
      safe.duration / 1000 +
      '">' +
      safe.cases
        .map((s, i) => {
          const steps = safe.events.filter((e) => e.caseNo === i + 1),
            bad = steps.findLast((e) => e.error);
          return (
            '<testcase name="TC' +
            (i + 1) +
            '">' +
            (s === "passed"
              ? ""
              : s === "skipped"
                ? "<skipped/>"
                : '<failure message="' +
                  esc(bad?.key + " " + (bad?.error || s)) +
                  '"/>') +
            "<system-out>" +
            esc(JSON.stringify(steps)) +
            "</system-out></testcase>"
          );
        })
        .join("") +
      "</testsuite>"
    );
  return JSON.stringify(safe, null, 2);
}
export function diff(
  a: any,
  b: any,
  ignore: string[] = [],
  arrayKey = "",
  path = "",
): string[] {
  if (Object.is(a, b)) return [];
  if (
    Array.isArray(a) &&
    Array.isArray(b) &&
    arrayKey &&
    [...a, ...b].every((v) => v && Object.hasOwn(v, arrayKey))
  ) {
    const index = (xs: any[]) =>
      Object.fromEntries(xs.map((x) => [x[arrayKey], x]));
    return diff(index(a), index(b), ignore, arrayKey, path);
  }
  if (
    a &&
    b &&
    typeof a === "object" &&
    typeof b === "object" &&
    Array.isArray(a) === Array.isArray(b)
  )
    return [...new Set([...Object.keys(a), ...Object.keys(b)])]
      .filter((k) => !ignore.includes(k))
      .flatMap((k) => diff(a[k], b[k], ignore, arrayKey, path + "." + k));
  return [
    path +
      " · " +
      (a === undefined || b === undefined
        ? "schema"
        : typeof a !== typeof b ||
            Array.isArray(a) !== Array.isArray(b) ||
            a === null ||
            b === null
          ? "kiểu"
          : path.endsWith("duration")
            ? "thời gian"
            : path.endsWith("http")
              ? "HTTP"
              : "giá trị") +
      " · " +
      JSON.stringify(a) +
      " → " +
      JSON.stringify(b),
  ];
}
