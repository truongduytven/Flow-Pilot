# FlowPilot

Thiết kế workflow, gửi HTTP trực tiếp và xem bước lỗi. Giao diện tiếng Việt, không cần tài khoản. Dùng dữ liệu giả. Phiên riêng có hạn 90 ngày. Tải bản sao trong **Nhập và xuất** trước khi xóa cookie, hết phiên hoặc đổi thiết bị.

Trong thanh bên, mở menu **⋯** của workflow để đổi tên, nhân bản hoặc xóa. Đổi tên chỉ lưu tên mới. Nhân bản workflow đang mở sẽ sao chép cả chỉnh sửa chưa lưu. Menu **⋯** của bộ sưu tập API cho phép thu gọn, mở rộng hoặc xóa bộ sưu tập.

## Khởi động

Dùng Node 22.23.2, pnpm 10.34.5, Docker Compose v2 hoặc PostgreSQL 17 trên PATH. Chạy từ thư mục gốc.

```sh
corepack enable
pnpm install --frozen-lockfile
cp -n .env.example .env.local
pnpm db:up
pnpm db:migrate
pnpm db:seed
pnpm dev
```

Mở [localhost:3000](http://localhost:3000). Giữ đúng hostname APP_ORIGIN. Dùng `pnpm build` và `pnpm start` để chạy bản tối ưu thay cho dev.

1. Chọn **Chạy thử hồ sơ bảo hiểm** rồi **Chạy 3 ca**. Fixture trả 201, 422, 500. Chọn cả bộ để thêm 200 và 409.
2. Chọn kết quả ở một hàng để xem request. Đổi kỳ vọng TC03 thành 200 rồi bấm nút chạy ở cuối hàng. Bước kiểm tra phải báo “Mong đợi HTTP 200, nhận HTTP 500”.
3. Lưu nháp, dùng nút v+ tạo phiên bản. Vào Lịch sử để xem báo cáo, diff hoặc khôi phục. Replay đọc metadata đã lọc, không gọi API đích. Body gốc và secret tạm chỉ ở RAM của tab.
4. Đổi đích trong **Dữ liệu mẫu** theo [hướng dẫn MockForge](docs/mockforge.md). Để so sánh, chạy trên môi trường thứ nhất, chọn đích thứ hai, mở lại hộp môi trường rồi chạy cùng snapshot. Ghi cần xác nhận riêng.
5. Cmd/Ctrl+K mở lệnh, Cmd/Ctrl+S lưu, Cmd/Ctrl+Enter chạy. Kéo node từ thư viện hoặc bấm tên. Đổi đích của từng cổng trong Cấu hình. Nhấp đúp dây để xóa. Ctrl/Cmd+C và V sao chép. Stop không thể thu hồi tác động đã tới server.

## Vercel

Chọn Root Directory `.` để Vercel đọc [vercel.json](vercel.json). Chỉ app nhận lưu lượng công khai. Worker dùng binding nội bộ, queue mặc định có 0 instance. Xem [danh sách biến, migration và cách kiểm tra bằng vercel dev](docs/production.md).

## CLI

Dùng web đang mở hoặc chạy `pnpm fixtures` ở terminal khác khi cổng 3000 trống. Fixture độc lập không cần DB. Tham số --env chọn khóa trong environments của file.

```sh
pnpm flowpilot help
pnpm flowpilot validate examples/claims.flowpilot.json
pnpm flowpilot dry-run examples/claims.flowpilot.json --env mock
pnpm --silent flowpilot run examples/claims.flowpilot.json --env mock --report junit > report.xml
```

Mã thoát 0 khi đạt, 1 nếu chạy lỗi, 2 nếu cấu hình sai. Có thể thay junit bằng json, csv, html. Nhập báo cáo JSON qua **Nhập và xuất**. Đặt FLOWPILOT_ORIGINS và FLOWPILOT_METHODS bằng danh sách phân cách dấu phẩy. Ghi ngoài fixture cần `--confirm-write https://host`. Cấp FP_SECRET_NAME từ kho secret của máy hoặc CI, không gõ giá trị trực tiếp trong lệnh.

## Kiểm thử

```sh
pnpm db:check
pnpm test:migrations
pnpm lint
pnpm typecheck
pnpm test
pnpm test:integration
pnpm e2e
pnpm build
```

Playwright local dùng Chrome. CI cài Chromium. Test DB dùng TEST_DATABASE_URL. E2E tạo phiên mới trên web cục bộ, chỉ trỏ web vào DB phát triển riêng. Xem [mẫu GitHub Actions](.github/workflows/ci.yml).

`apps/web` dùng Next.js App Router, React Flow, Zustand, TanStack Query, Base UI, CodeMirror, Motion, Dagre và font tự host. `packages/contracts` khai báo Zod, template và import. `packages/engine` chạy graph, kiểm tra JSON Schema bằng Ajv và tạo báo cáo. `packages/db` chứa Drizzle và truy vấn pg. `apps/fixtures` phục vụ HTTP mẫu, `apps/runner` chạy CLI, `apps/worker` xử lý lịch và webhook được duyệt.

Đọc [workflow và API](docs/api.md), [PostgreSQL](docs/database.md), [phát hành](docs/production.md) và [phạm vi kiểm chứng](docs/checklist.md).
