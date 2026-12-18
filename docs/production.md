# Phát hành

## Vercel Services

Trong Vercel Import Project chọn **Root Directory `.`** (gốc repository). Để lệnh cài đặt, build, framework và output ở cấp project theo mặc định. [vercel.json](../vercel.json) khai báo từng thành phần. Dùng Node 22 và pnpm 10 theo lockfile.

| Thành phần | Điểm vào | Phạm vi |
| --- | --- | --- |
| app | Next.js trong apps/web | Nhận mọi đường dẫn công khai qua `/(.*)`, gồm `/api/v1` và `/fixtures/*`. |
| worker | Node trong apps/worker/server.ts | Nội bộ. Xử lý GET /ready và POST /hook/{public_id} có chữ ký. Cả hai đường dẫn đều không có rewrite công khai. |
| queue | Stage queue của apps/worker/Dockerfile | Daemon không mở cổng. Mặc định 0 instance ở Singapore (sin1). |

Chỉ `app` có [binding](https://vercel.com/docs/services/bindings) đến `worker`. Khi bật worker, Route Handler kiểm tra heartbeat qua GET /ready sau khi giao dịch DB kết thúc. Nếu đích không trả lời, Browser Runner vẫn dùng được. Không khai báo WORKER_URL thủ công hoặc tạo biến NEXT_PUBLIC_ cho nó. Trình duyệt không cần biết hostname nội bộ. PostgreSQL giữ hàng đợi và trạng thái. CLI và fixture độc lập chạy cục bộ.

### Biến cần nhập khi phát hành

Ở [Vercel → Settings → Environment Variables](https://vercel.com/docs/environment-variables), chọn Production. Khuyến nghị 4 biến.

| Biến | Giá trị |
| --- | --- |
| DATABASE_URL | Bắt buộc để dùng DB. Dùng URL Neon **pooled** có `-pooler`, TLS và role ứng dụng được cấp quyền dữ liệu. |
| APP_ORIGIN | Origin HTTPS của trang, ví dụ `https://ten-du-an.vercel.app`. API bỏ dấu `/` cuối nếu có. Không thêm đường dẫn, query hoặc fragment. Nếu bỏ trống, API lấy origin của request. |
| DB_TARGET | `production` để ghi rõ môi trường. Web không dùng biến này để tự chạy migration. |
| WORKER_ENABLED | `false`. Mặc định tắt khi không khai báo. |

Ở GitHub → Settings → Environments → `production`, thêm 3 mục cho [job migration](../.github/workflows/migrate-production.yml). Tên Environment phải là `production`. Workflow tự đặt biến `DB_TARGET=production` cho job.

| Loại | Tên | Giá trị |
| --- | --- | --- |
| Secret | DATABASE_URL_DIRECT | URL Neon **direct** của role DDL trên đúng branch và DB. Chỉ cấp cho job migration. |
| Variable | EXPECTED_DB_HOST | Hostname direct do người vận hành đối chiếu độc lập, không gồm giao thức, port hoặc `-pooler`. |
| Variable | EXPECTED_DB_NAME | `FlowPilot`, đúng chữ hoa và chữ thường. |

Đổi mật khẩu đã chia sẻ trước khi cấp URL mới. Không sao chép .env.local lên Vercel. Dùng DB riêng cho Preview và bỏ trống APP_ORIGIN nếu địa chỉ preview thay đổi. Biến mới có hiệu lực ở lần deploy tiếp theo. Xem thêm [quy tắc kết nối Neon](https://neon.com/docs/connect/connection-pooling).

### Thử tại máy

Sau khi thiết lập PostgreSQL và .env.local theo README, dừng server đang giữ cổng 3000 nếu có. Chạy `pnpm dlx vercel@69.5.0 dev --local --listen 127.0.0.1:3000` từ gốc, mở http://localhost:3000 và chạy `pnpm e2e` ở terminal khác. Kiểm tra fixture trả 200 ở /fixtures/mock/insurance/dev/health và /ready cùng /hook/example1 trả 404 qua cổng công khai. Vercel CLI cấp binding. [Vercel dev không chạy daemon](https://vercel.com/docs/daemons). Để kiểm tra heartbeat với DB thử nghiệm, đặt WORKER_ENABLED=true cho cả hai tiến trình, chạy riêng `pnpm exec tsx apps/worker/index.ts --queue-only` rồi tải lại UI. Không khởi chạy queue với DB sản xuất khi thử máy.

## Phát hành Neon và Vercel

1. Tách project hoặc branch PostgreSQL cho development, test, preview, production. Kiểm thử SQL trên PostgreSQL tạm bằng CI. Xác nhận SHA đã được duyệt, có điểm khôi phục và đã thử phục hồi ra bản sao riêng. Không đưa secret production vào pull request hoặc preview.
2. Dùng role DDL riêng. Trong GitHub Environment `production`, lưu URL **direct** vào secret DATABASE_URL_DIRECT. Thiết lập EXPECTED_DB_HOST không có -pooler và EXPECTED_DB_NAME bằng biến được đối chiếu độc lập trong Neon. Dùng TLS verify-full và channel binding. Bảo vệ nhánh main, giới hạn environment vào main và đặt người duyệt.
3. Chạy [Migrate FlowPilot](../.github/workflows/migrate-production.yml) bằng workflow_dispatch từ main. Job ghi SHA, kiểm tra trạng thái, áp dụng migration đã có rồi kiểm tra lại. Nếu target, hash hoặc schema sai, dừng phát hành. Không dùng schema push, reset hoặc sửa SQL đã áp dụng. Chỉ phát hành khi pending bằng 0 và kiểm tra constraint, cột, index đạt.
4. Dùng cấu hình project và biến Production ở trên. Pool tối đa 4 kết nối mỗi instance. Không cấp URL direct cho web. Không chạy migration trong build hoặc khi khởi động web.
5. Tắt tự động promote production nếu schema chưa tương thích. Chạy thử trên staging và sau promotion bằng phiên mới với ba ca giả, lưu, tải lại, mở lịch sử và kiểm tra cách ly phiên. Theo dõi 4xx/5xx của API quản lý riêng với lỗi fixture có chủ đích.
6. Phát hành theo thứ tự mở rộng schema, backfill có kiểm soát, chuyển ứng dụng, sau đó thu hẹp ở bản phát hành khác. Có thể quay lại bản app trước nếu schema còn tương thích. Với sự cố dữ liệu, dùng migration sửa tiếp hoặc khôi phục bản sao đã xác minh và đổi đích sau đối soát. Rollback ứng dụng không tự hoàn tác SQL.

### Cấp quyền lần đầu trên Neon

1. Dùng role quản trị cấp `CONNECT` trên database `"FlowPilot"` và `USAGE, CREATE` trên schema `public` cho role đăng nhập `flowpilot_migrator`. Lưu URL direct của role này vào GitHub. Chạy **Migrate FlowPilot** từ `main`. Đợi job thành công và `pending = 0`.
2. Tạo role đăng nhập giới hạn quyền `flowpilot_runtime` theo [hướng dẫn Neon](https://neon.com/docs/manage/roles). Cấp `CONNECT` trên `"FlowPilot"` và `USAGE` trên schema `public`. Dùng role sở hữu bảng `flowpilot_migrator` chạy [runtime-grants.sql](../packages/db/scripts/runtime-grants.sql) trên cùng branch và database. Script có thể chạy lại và dừng trước khi cấp quyền nếu thiếu schema. Khi nâng cấp bản có nút xóa bộ sưu tập, chạy lại script để cấp quyền `DELETE` trên `public.integrations`. Khi thêm bảng hoặc thao tác mới, cập nhật quyền tương ứng.
3. Dùng URL pooled của `flowpilot_runtime` cho `DATABASE_URL` trên Vercel. Role này chỉ đọc webhook và không quản lý lịch sử migration. Chạy tác vụ dọn dữ liệu cũ bằng role bảo trì có quyền xóa trên `executions` và `usage_counters`.

Nếu Neon báo `42P01` khi cấp quyền, bấm **ROLLBACK** trong tab có giao dịch lỗi. Kiểm tra lại kết quả job và chạy câu sau trên đúng branch. Cả hai tên bảng phải có giá trị trước khi cấp quyền.

```sql
SELECT current_database(), current_user,
       to_regclass('public.flowpilot_migrations') AS journal,
       to_regclass('public.assertion_results') AS assertions;
```

## Worker tùy chọn

Mặc định WORKER_ENABLED=false. Chỉ bật sau khi kiểm duyệt graph, biến và đích. Trên Vercel, tăng số instance queue từ 0 lên 1 khi đã sẵn sàng chạy liên tục và chấp nhận chi phí. Daemon chỉ chạy ở production, tách biệt với request web. Các service trong project dùng chung cấu hình môi trường, nên cân nhắc chạy worker độc lập nếu cần cách ly secret hoàn toàn. Nên dùng firewall egress và giới hạn tài nguyên. Không cho phép dữ liệu thật trong workspace ẩn danh.

- Chốt version, sao chép UUID ở Lịch sử. Đặt WORKER_ENABLED=true và WORKER_VERSIONS là danh sách UUID phân cách dấu phẩy ở web và worker. Chỉ cấp UUID do chủ hệ thống duyệt.
- Tại worker, đặt WORKER_ALLOWED_ORIGINS bằng danh sách origin HTTPS cho phép, bao gồm port không chuẩn. Đặt `FP_TARGET_<UUID thay dấu gạch ngang bằng gạch dưới>` đúng bằng base URL đầy đủ cho version đó. Cấp secret cần thiết dưới dạng FP_SECRET_NAME. Không cho phép IP cục bộ, metadata, URL fixture hoặc redirect. Worker xác minh IP và dùng chính địa chỉ đã kiểm tra để mở kết nối.
- Chạy `pnpm worker` với .env.local trên máy chủ, hoặc đặt .env.worker.local và chạy `docker compose --profile worker up -d --build` cho cụm cục bộ Docker. Mở **Browser → Worker** khi có heartbeat để thêm cron và timezone IANA. Ví dụ `0 8 * * *` theo Asia/Ho_Chi_Minh. SKIP LOCKED và dedupe theo lịch cùng thời điểm. Lease 45 giây, gia hạn 10 giây. Mất lease chuyển interrupted, kiểm tra đích trước khi chủ động chạy lại.
- Chủ hệ thống cấp bản ghi webhook_triggers với project_id, workflow_version_id, environment_id cùng project, public_id ngẫu nhiên, enabled và signing_secret_ref chỉ là tên. Đặt FP_HOOK_NAME trong môi trường worker. Vercel giữ hook nội bộ. Chỉ với bản tự host, qua reverse proxy TLS có giới hạn tần suất, chuyển POST /hook/{public_id} tới loopback 8099. Gửi X-Timestamp tính theo giây và X-Signature là hex HMAC-SHA256 của timestamp + dấu chấm + raw body UTF-8. Giới hạn 32 KiB, lệch 300 giây. Chữ ký trùng bị từ chối. Webhook kích hoạt snapshot có sẵn, không truyền payload sang đích.
- Node notification chỉ gửi số bước và ca qua đích do chủ hệ thống đặt. Dùng TELEGRAM_TOKEN và TELEGRAM_CHAT, hoặc SMTP_URL, MAIL_FROM và MAIL_TO. Không đặt đích trong graph. Kiểm thử dùng adapter giả.

Tài liệu tham khảo [Neon pooling](https://neon.com/docs/connect/connection-pooling), [Drizzle migrations](https://orm.drizzle.team/docs/migrations), [khóa PostgreSQL](https://www.postgresql.org/docs/current/sql-select.html).
