import { graph, testCase, type Graph, type Step, type Dict } from "./index";
type Spec = [Step["type"], string, string, Dict?];
const start: Spec = ["start", "start", "Bắt đầu"],
  end: Spec = ["end", "end", "Kết thúc"];
function make(
  name: string,
  steps: Spec[],
  cases: Dict[] = [{ label: "TC01", input: {} }],
): Graph {
  const nodes = [start, ...steps, end].map(
    ([type, key, name, config = {}], i) => ({
      type,
      key,
      id: key,
      name,
      config,
      position: { x: i * 248, y: 80 },
    }),
  );
  return graph.parse({
    schemaVersion: 1,
    name,
    nodes,
    edges: nodes
      .slice(1)
      .map((n, i) => ({
        id: "edge" + i,
        source: nodes[i].id,
        target: n.id,
        port: "next",
      })),
    cases: cases.map((c) => testCase.parse(c)),
  });
}
const cases = [
  {
    label: "TC01 · Hợp lệ",
    input: { policyNo: "HD-001", amount: 1250000 },
    scenario: "success",
    expected: {
      status: 201,
      "body.data.id": { exists: true },
      "body.data.amount": 1250000,
    },
  },
  {
    label: "TC02 · Thiếu hợp đồng",
    input: {},
    expected: { status: 422, "body.code": "POLICY_REQUIRED" },
  },
  {
    label: "TC03 · Lỗi máy chủ",
    input: { policyNo: "HD-002", amount: 0 },
    scenario: "server-error",
    expected: { status: 500 },
  },
  {
    label: "TC04 · Đã khóa",
    input: { policyNo: "HD-LOCK" },
    expected: { status: 200, "body.success": false, "body.code": "E001" },
    enabled: false,
  },
  {
    label: "TC05 · Trùng hồ sơ",
    input: { policyNo: "HD-DUP" },
    expected: { status: 409, "body.code": "DUPLICATE_CLAIM" },
    enabled: false,
  },
];
export const claims = make(
  "Hồ sơ bảo hiểm",
  [
    [
      "mockforge",
      "claim",
      "Tạo hồ sơ",
      {
        method: "POST",
        path: "/claims",
        scenario: "{{case.scenario}}",
        body: "{{input}}",
        headers: {},
        query: {},
        timeoutMs: 5000,
        retries: 0,
      },
    ],
    [
      "assert",
      "check",
      "Kiểm tra phản hồi",
      { response: "claim", expected: "{{case.expected}}" },
    ],
  ],
  cases,
);
const customer = "/customers/{{created.value}}";
export const templates: Record<string, Graph> = {
  claims,
  blank: make("Workflow mới", []),
  crud: make("Quản lý khách hàng", [
    [
      "http",
      "create",
      "Tạo khách hàng",
      {
        method: "POST",
        path: "/customers",
        body: { id: "{{system.uuid}}", name: "An" },
        expect: 201,
      },
    ],
    ["extract", "created", "Lấy ID", { value: "{{create.body.id}}" }],
    [
      "http",
      "read",
      "Đọc khách hàng",
      { method: "GET", path: customer, expect: 200 },
    ],
    [
      "http",
      "update",
      "Sửa tên",
      { method: "PATCH", path: customer, body: { name: "Minh" }, expect: 200 },
    ],
    [
      "http",
      "verify",
      "Đọc lại",
      { method: "GET", path: customer, expect: 200 },
    ],
    [
      "assert",
      "check",
      "Kiểm tra tên",
      { left: "{{verify.body.name}}", op: "eq", right: "Minh" },
    ],
    [
      "http",
      "remove",
      "Xóa bản vừa tạo",
      { method: "DELETE", path: customer, expect: 204, createdBy: "create" },
    ],
    [
      "http",
      "missing",
      "Xác nhận đã xóa",
      { method: "GET", path: customer, expect: 404 },
    ],
  ]),
  login: make("Đăng nhập mẫu", [
    [
      "http",
      "login",
      "Đăng nhập",
      {
        method: "POST",
        path: "/login",
        body: { username: "demo" },
        expect: 200,
      },
    ],
  ]),
  pages: make(
    "Phân trang",
    [
      [
        "http",
        "page",
        "Đọc danh sách",
        {
          method: "GET",
          path: "/customers",
          query: { page: "{{input.page}}" },
          expect: 200,
        },
      ],
    ],
    [1, 2, 3].map((page) => ({ label: "Trang " + page, input: { page } })),
  ),
  retry: make("Thử lại có giới hạn", [
    [
      "retry",
      "retry",
      "Thử lại GET",
      { method: "GET", path: "/retry", retries: 2, expect: 200 },
    ],
  ]),
};
