import { test, expect } from "@playwright/test";
for (const width of [360, 768, 1280, 1440])
  test("Hồ sơ " + width, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 840 });
    const calls: string[] = [];
    page.on("request", (r) => {
      if (r.url().includes("/fixtures/"))
        calls.push(r.headers()["x-mock-scenario"] || "-");
    });
    await page.goto("/");
    await page.getByText("Chạy thử hồ sơ bảo hiểm").click();
    await page.getByRole("button", { name: "Chạy 3 ca" }).click();
    await expect(page.getByText("3 đạt", { exact: true })).toBeVisible();
    expect(calls).toEqual(["success", "-", "server-error"]);
    await expect(page.getByRole("button", { name: "Chạy 3 ca" })).toBeEnabled();
    if (width >= 1100) {
      await expect(page.locator(".react-flow__node").first()).toBeVisible();
      await expect(page.locator(".react-flow__edge")).toHaveCount(3);
    }
    await page.screenshot({ path: testInfo.outputPath("demo.png") });
    expect(
      await page.evaluate(() => document.body.scrollWidth),
    ).toBeLessThanOrEqual(width);
    await page.getByLabel(/Kỳ vọng TC03/).fill("200");
    await page.getByTitle(/Chạy riêng TC03/).click();
    await expect(page.locator(".toast")).toContainText(
      "Mong đợi HTTP 200, nhận HTTP 500",
    );
    await expect(page.locator(".inspector")).toContainText("Kiểm tra phản hồi");
    await page.getByTitle("Giao diện").click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await page.screenshot({ path: testInfo.outputPath("dark.png") });
    if (width < 1100) return;
    await page.locator(".toast").locator("button").last().click();
    await page.getByTitle("Lưu phiên bản").click();
    await expect(page.getByText("Đã lưu")).toBeVisible();
    await page.reload();
    await expect(page.getByLabel(/Kỳ vọng TC03/)).toHaveValue("200");
    await page.getByTitle("Lịch sử", { exact: true }).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: /v1 .*Đạt/ })
      .first()
      .click();
    await expect(page.getByText("Về bản nháp")).toBeVisible();
    expect(calls.length).toBe(4);
    await page.getByText("Về bản nháp").click();
    await page.keyboard.press("Control+k");
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
  });
test("Hai tab giữ nháp khi xung đột", async ({ page, context }) => {
  await page.goto("/");
  await page.getByText("Chạy thử hồ sơ bảo hiểm").click();
  await page.getByLabel(/Kỳ vọng TC03/).waitFor();
  const other = await context.newPage();
  await other.goto("/");
  await other.getByLabel(/Kỳ vọng TC03/).fill("203");
  await page.getByLabel(/Kỳ vọng TC03/).fill("204");
  const writes: Record<string, unknown>[] = [];
  page.on("request", (req) => {
    if (req.url().endsWith("/api/v1") && req.method() === "POST")
      writes.push(req.postDataJSON());
  });
  await page.getByTitle("Lưu bản nháp").click();
  await expect(page.getByText("Đã lưu")).toBeVisible();
  expect(writes.map((r) => r.action)).toEqual(["updateDraft"]);
  expect(writes[0]).not.toHaveProperty("graph");
  expect(writes[0].changes).toEqual([
    {
      section: "cases",
      index: 2,
      fields: { expected: expect.objectContaining({ status: 204 }) },
    },
  ]);
  await other.getByTitle("Lưu bản nháp").click();
  await expect(other.locator(".toast")).toContainText("tab khác");
  await expect(other.getByLabel(/Kỳ vọng TC03/)).toHaveValue("203");
});
test("API tách workspace và kiểm tra Origin", async ({ playwright }) => {
  const origin = "http://localhost:3000",
    post = async () => {
      const c = await playwright.request.newContext({ baseURL: origin });
      return (data: any, o = origin) =>
        c.post("/api/v1", { data, headers: { origin: o } });
    };
  const a = await post(),
    b = await post();
  const { p } = await (await a({ action: "init" })).json();
  await b({ action: "init" });
  expect((await b({ p, action: "list" })).status()).toBe(404);
  expect(
    (await a({ action: "list", p }, "https://other.invalid")).status(),
  ).toBe(403);
});
test("Sửa node, nhân bản, hoàn tác, lưu và tải lại", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await page.getByText("Chạy thử hồ sơ bảo hiểm").click();
  const nodes = page.locator(".react-flow__node");
  await expect(nodes).toHaveCount(4);
  await page.getByTitle("Nhân bản").click();
  await expect(nodes).toHaveCount(5);
  await page.getByTitle("Hoàn tác").click();
  await expect(nodes).toHaveCount(4);
  const node = nodes.nth(1),
    box = await node.boundingBox();
  if (!box) throw Error("Không thấy bước");
  await page.mouse.move(box.x + 30, box.y + 20);
  await page.mouse.down();
  await page.mouse.move(box.x + 40, box.y + 100, { steps: 12 });
  await page.mouse.up();
  await expect
    .poll(async () => Math.round((await node.boundingBox())!.y - box.y))
    .toBeGreaterThan(35);
  await page.getByTitle("Lưu bản nháp").click();
  await expect(page.getByText("Đã lưu")).toBeVisible();
  await page.reload();
  await expect(nodes).toHaveCount(4);
  await expect
    .poll(async () =>
      Math.round(
        (await nodes.nth(1).boundingBox())!.y -
          (await nodes.first().boundingBox())!.y,
      ),
    )
    .toBeGreaterThan(35);
});
test("Debug, step và tiếp tục chỉ gửi một lần mỗi ca", async ({ page }) => {
  let count = 0;
  page.on("request", (r) => {
    if (r.url().endsWith("/claims")) count++;
  });
  await page.goto("/");
  await page.getByText("Chạy thử hồ sơ bảo hiểm").click();
  await page.getByTitle("Debug").click();
  await page.getByTitle("Chạy một bước").click();
  await expect(page.getByText("Tạm dừng · Biến trong phiên")).toBeVisible();
  expect(count).toBe(0);
  await page.getByRole("button", { name: "Tiếp", exact: true }).click();
  await expect(page.getByText("3 đạt", { exact: true })).toBeVisible();
  expect(count).toBe(3);
});

test("Vercel chỉ công khai Next.js, giữ worker và webhook riêng", async ({
  request,
}) => {
  const origin = "http://localhost:3000";
  const health = await request.get("/fixtures/mock/insurance/dev/health");
  expect(health.status()).toBe(200);
  expect((await request.get("/ready")).status()).toBe(404);
  expect((await request.post("/hook/flowpilot-test")).status()).toBe(404);
  const response = await request.post("/api/v1", {
    headers: { origin },
    data: { action: "init" },
  });
  expect(response.status()).toBe(200);
  const state = await response.json();
  expect(typeof state.worker).toBe("boolean");
  expect(state.envs[0].base).toBe(origin + "/fixtures/mock/insurance/dev");
  expect(JSON.stringify(state)).not.toContain("WORKER_URL");
});

test("Hộp thoại đổi tên, hủy và xác nhận lồng trong quản lý dự án", async ({
  page,
}) => {
  const native: string[] = [];
  page.on("dialog", async (d) => {
    native.push(d.type());
    await d.dismiss();
  });
  await page.goto("/");
  await page.getByText("Chạy thử hồ sơ bảo hiểm").click();
  const name = page.locator("header").getByTitle("Hồ sơ bảo hiểm");
  await name.click();
  const field = page.getByRole("textbox", { name: "Tên workflow" });
  await expect(field).toBeFocused();
  await field.fill("Tên tạm");
  await page.keyboard.press("Escape");
  await expect(name).toBeVisible();
  await name.click();
  await field.fill("Hồ sơ mới");
  await field.press("Enter");
  await expect(page.locator("header").getByTitle("Hồ sơ mới")).toBeVisible();
  await page.getByTitle("Quản lý dự án").click();
  await page.getByRole("button", { name: "Lưu trữ workflow" }).click();
  const archive = page.getByRole("dialog", { name: "Lưu trữ workflow?" });
  await expect(archive.getByRole("button", { name: "Hủy" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(archive).toHaveCount(0);
  const project = page.getByRole("dialog", { name: "Dự án", exact: true });
  await project.getByRole("button", { name: "Dự án mới" }).click();
  await page.getByRole("textbox", { name: "Tên dự án" }).fill("Demo");
  await page.getByRole("button", { name: "Tạo dự án", exact: true }).click();
  await page
    .getByRole("dialog", { name: "Bỏ thay đổi chưa lưu?" })
    .getByRole("button", { name: "Hủy" })
    .click();
  await expect(project).toBeVisible();
  await project.getByRole("button", { name: "Đóng" }).click();
  await expect(page.locator("header").getByTitle("Hồ sơ mới")).toBeVisible();
  expect(native).toEqual([]);
});

test("Hủy xác nhận chạy không gửi request", async ({ page }) => {
  const sent: string[] = [];
  await page.route("https://example.org/**", (route) => route.abort());
  page.on("request", (req) => {
    if (
      req.url().startsWith("https://example.org/") ||
      (req.url().endsWith("/api/v1") && req.postDataJSON()?.action === "run")
    )
      sent.push(req.url());
  });
  await page.goto("/");
  await page.getByText("Chạy thử hồ sơ bảo hiểm").click();
  await page.getByRole("button", { name: "Dữ liệu mẫu", exact: true }).click();
  await page.getByLabel("Base URL").fill("https://example.org/mock/demo/dev");
  await page.getByRole("button", { name: "Thêm môi trường" }).click();
  await page.getByRole("button", { name: "Chạy 3 ca" }).click();
  const approval = page.getByRole("dialog", {
    name: "Gửi yêu cầu đến máy chủ?",
  });
  await expect(approval).toContainText("https://example.org");
  await approval.getByRole("button", { name: "Hủy" }).click();
  await expect(approval).toHaveCount(0);
  expect(sent).toEqual([]);
});

test("Nhập lại không thay endpoint, ca, bước và workflow chưa lưu", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByText("Chạy thử hồ sơ bảo hiểm").click();
  const status = page.getByLabel(/Kỳ vọng TC03/);
  await status.fill("202");
  const library = page.locator("nav .collections");
  async function upload(doc: object) {
    await page.getByTitle("Nhập API").click();
    const dialog = page.getByRole("dialog", { name: "Nhập và xuất" });
    await dialog
      .locator('input[type="file"]')
      .setInputFiles({
        name: "input.json",
        mimeType: "application/json",
        buffer: Buffer.from(JSON.stringify(doc)),
      });
    await dialog.getByRole("button", { name: "Xác nhận nhập" }).click();
    await expect(dialog).toHaveCount(0);
  }
  const api = (paths: object) => ({
    openapi: "3.0.0",
    info: { title: "demo" },
    paths,
  });
  await upload(
    api({ "/original": { get: { operationId: "a" } }, "/kept": { get: {} } }),
  );
  await expect(library.getByText("/kept")).toBeVisible();
  await upload(
    api({ "/changed": { get: { operationId: "a" } }, "/new": { get: {} } }),
  );
  await expect(library.getByText("/new")).toBeVisible();
  await expect(library.getByText("/original")).toBeVisible();
  await expect(library.getByText("/kept")).toBeVisible();
  await expect(library.getByText("/changed")).toHaveCount(0);
  await upload([{ label: "Ca mới", input: { amount: 5 } }]);
  await expect(page.getByLabel("Kỳ vọng Ca mới")).toBeVisible();
  await expect(status).toHaveValue("202");
  await upload({
    schemaVersion: 1,
    name: "Workflow nhập thêm",
    nodes: [],
    edges: [],
  });
  await expect(
    page.locator("nav").getByText("Workflow nhập thêm"),
  ).toBeVisible();
  await expect(status).toHaveValue("202");
  const actions = page.getByTitle("Thao tác bộ sưu tập openapi/demo");
  const action = async (name: string) => {
    await actions.click();
    await page.getByRole("menuitem", { name, exact: true }).click();
  };
  await action("Thu gọn");
  await expect(library.getByText("/kept")).toHaveCount(0);
  await action("Mở rộng");
  await expect(library.getByText("/kept")).toBeVisible();
  await action("Xóa bộ sưu tập");
  await page.getByRole("button", { name: "Hủy", exact: true }).click();
  await expect(library.getByText("/kept")).toBeVisible();
  await action("Xóa bộ sưu tập");
  await page
    .getByRole("button", { name: "Xóa bộ sưu tập", exact: true })
    .click();
  await expect(library).toHaveCount(0);
  await page.getByTitle("Lưu bản nháp").click();
  await expect(page.getByText("Đã lưu", { exact: true })).toBeVisible();
  await page.reload();
  await expect(status).toHaveValue("202");
  await expect(page.getByLabel("Kỳ vọng Ca mới")).toBeVisible();
  await expect(page.locator(".react-flow__node")).toHaveCount(7);
  await expect(library).toHaveCount(0);
});

test("Xóa workflow trong thanh bên giữ bản nháp khác và xử lý workflow cuối", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByText("Chạy thử hồ sơ bảo hiểm").click();
  const actions = (name: string) =>
    page.getByRole("button", { name: "Thao tác workflow " + name, exact: true });
  const remove = async (name: string) => {
    await actions(name).click();
    await page.getByRole("menuitem", { name: "Xóa workflow" }).click();
  };
  const confirm = page.getByRole("dialog", { name: "Xóa workflow?" });
  const accept = confirm.getByRole("button", {
    name: "Xóa workflow",
    exact: true,
  });
  const create = async () => {
    await page.getByTitle("Tạo workflow").click();
    await page
      .getByRole("button", { name: "Workflow mới", exact: true })
      .click();
    await expect(actions("Workflow mới")).toBeVisible();
  };
  await create();
  await remove("Workflow mới");
  await expect(confirm.getByRole("button", { name: "Hủy" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(actions("Workflow mới")).toBeVisible();
  await remove("Workflow mới");
  await accept.click();
  const status = page.getByLabel(/Kỳ vọng TC03/);
  await expect(status).toBeVisible();
  await create();
  await page
    .locator("nav")
    .getByTitle("Hồ sơ bảo hiểm", { exact: true })
    .click();
  await status.fill("202");
  await remove("Workflow mới");
  await accept.click();
  await expect(actions("Workflow mới")).toHaveCount(0);
  await expect(status).toHaveValue("202");
  await remove("Hồ sơ bảo hiểm");
  await expect(confirm).toContainText("Thay đổi chưa lưu");
  await accept.click();
  await expect(page.getByText("Bắt đầu với FlowPilot")).toBeVisible();
  await page.reload();
  await expect(page.getByText("Bắt đầu với FlowPilot")).toBeVisible();
  await expect(page.locator(".workflows .rowActions")).toHaveCount(0);
});

test("Đổi tên và nhân bản từ menu giữ nội dung chưa lưu", async ({ page }) => {
  await page.goto("/");
  await page.getByText("Chạy thử hồ sơ bảo hiểm").click();
  const status = page.getByLabel(/Kỳ vọng TC03/);
  await status.fill("202");
  const actions = (name: string) => page.getByTitle("Thao tác workflow " + name);
  await actions("Hồ sơ bảo hiểm").focus();
  await page.keyboard.press("Enter");
  await page.getByRole("menuitem", { name: "Đổi tên" }).click();
  const field = page.getByRole("textbox", { name: "Tên workflow" });
  await field.fill("Đơn mẫu");
  await field.press("Enter");
  await expect(actions("Đơn mẫu")).toBeVisible();
  await expect(status).toHaveValue("202");
  await expect(page.getByText("Chưa lưu", { exact: true })).toBeVisible();
  await actions("Đơn mẫu").click();
  await page.getByRole("menuitem", { name: "Nhân bản" }).click();
  await field.fill("Bản thử");
  await field.press("Enter");
  await expect(actions("Bản thử")).toBeVisible();
  await expect(status).toHaveValue("202");
  await page.getByTitle("Lưu bản nháp").click();
  await expect(page.getByText("Đã lưu", { exact: true })).toBeVisible();
  await page.reload();
  await expect(actions("Đơn mẫu")).toBeVisible();
  await page.locator("nav").getByTitle("Bản thử", { exact: true }).click();
  await expect(page.locator("header").getByTitle("Bản thử")).toBeVisible();
  await expect(status).toHaveValue("202");
});
