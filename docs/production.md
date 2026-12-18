# Phát hành

## Neon và Vercel

1. Tách project hoặc branch PostgreSQL cho development, test, preview, production. Kiểm thử SQL trên PostgreSQL tạm bằng CI. Xác nhận SHA đã được duyệt, có điểm khôi phục và đã thử phục hồi ra bản sao riêng. Không đưa secret production vào pull request hoặc preview.
2. Dùng role DDL riêng. Trong GitHub Environment `production`, lưu URL **direct** vào secret DATABASE_URL_DIRECT. Thiết lập EXPECTED_DB_HOST không có -pooler và EXPECTED_DB_NAME bằng biến được đối chiếu độc lập trong Neon. Dùng TLS verify-full và channel binding. Bảo vệ nhánh main, giới hạn environment vào main và đặt người duyệt.
3. Chạy [Migrate FlowPilot](../.github/workflows/migrate-production.yml) bằng workflow_dispatch từ main. Job ghi SHA, kiểm tra trạng thái, áp dụng migration đã có rồi kiểm tra lại. Nếu target, hash hoặc schema sai, dừng phát hành. Không dùng schema push, reset hoặc sửa SQL đã áp dụng. Chỉ phát hành khi pending bằng 0 và kiểm tra constraint, cột, index đạt.
4. Trong Vercel chọn Next.js với Root Directory `apps/web`, cho phép file bên ngoài thư mục đó. Cài workspace bằng pnpm từ lockfile. Lệnh build từ thư mục web là `cd ../.. && pnpm build`. Output mặc định của ứng dụng là .next trong apps/web. Điền APP_ORIGIN chính xác, không có dấu / cuối, DB_TARGET=production, DATABASE_URL **pooled** của cùng DB qua role chỉ có quyền DML cần thiết. Pool tối đa 4 kết nối mỗi instance. Không cấp direct, DDL hoặc secret worker cho web. Không dùng tiền tố NEXT_PUBLIC_ với secret. DB không được migrate trong build hoặc khởi động web.
5. Tắt tự động promote production nếu schema chưa tương thích. Chạy thử trên staging và sau promotion bằng phiên mới với ba ca giả, lưu, tải lại, mở lịch sử và kiểm tra cách ly phiên. Theo dõi 4xx/5xx của API quản lý riêng với lỗi fixture có chủ đích.
6. Phát hành theo thứ tự mở rộng schema, backfill có kiểm soát, chuyển ứng dụng, sau đó thu hẹp ở bản phát hành khác. Có thể quay lại bản app trước nếu schema còn tương thích. Với sự cố dữ liệu, dùng migration sửa tiếp hoặc khôi phục bản sao đã xác minh và đổi đích sau đối soát. Rollback ứng dụng không tự hoàn tác SQL.

## Worker tùy chọn

Mặc định WORKER_ENABLED=false. Chỉ bật sau khi kiểm duyệt graph, biến và đích. Worker dùng server riêng với kết nối PostgreSQL, không chạy trong request web. Nên dùng firewall egress và giới hạn tài nguyên. Không cho phép dữ liệu thật trong workspace ẩn danh.

- Chốt version, sao chép UUID ở Lịch sử. Đặt WORKER_ENABLED=true và WORKER_VERSIONS là danh sách UUID phân cách dấu phẩy ở web và worker. Chỉ cấp UUID do chủ hệ thống duyệt.
- Tại worker, đặt WORKER_ALLOWED_ORIGINS bằng danh sách origin HTTPS cho phép, bao gồm port không chuẩn. Đặt `FP_TARGET_<UUID thay dấu gạch ngang bằng gạch dưới>` đúng bằng base URL đầy đủ cho version đó. Cấp secret cần thiết dưới dạng FP_SECRET_NAME. Không cho phép IP cục bộ, metadata, URL fixture hoặc redirect. Worker xác minh IP và dùng chính địa chỉ đã kiểm tra để mở kết nối.
- Chạy `pnpm worker` với .env.local trên máy chủ, hoặc đặt .env.worker.local và chạy `docker compose --profile worker up -d --build` cho cụm cục bộ Docker. Mở **Browser → Worker** khi có heartbeat để thêm cron và timezone IANA. Ví dụ `0 8 * * *` theo Asia/Ho_Chi_Minh. SKIP LOCKED và dedupe theo lịch cùng thời điểm. Lease 45 giây, gia hạn 10 giây. Mất lease chuyển interrupted, kiểm tra đích trước khi chủ động chạy lại.
- Chủ hệ thống cấp bản ghi webhook_triggers với project_id, workflow_version_id, environment_id cùng project, public_id ngẫu nhiên, enabled và signing_secret_ref chỉ là tên. Đặt FP_HOOK_NAME trong môi trường worker. Qua reverse proxy TLS có giới hạn tần suất, chuyển POST /hook/{public_id} tới loopback 8099. Gửi X-Timestamp tính theo giây và X-Signature là hex HMAC-SHA256 của timestamp + dấu chấm + raw body UTF-8. Giới hạn 32 KiB, lệch 300 giây. Chữ ký trùng bị từ chối. Webhook kích hoạt snapshot có sẵn, không truyền payload sang đích.
- Node notification chỉ gửi số bước và ca qua đích do chủ hệ thống đặt. Dùng TELEGRAM_TOKEN và TELEGRAM_CHAT, hoặc SMTP_URL, MAIL_FROM và MAIL_TO. Không đặt đích trong graph. Kiểm thử dùng adapter giả.

Tài liệu tham khảo [Neon pooling](https://neon.com/docs/connect/connection-pooling), [Drizzle migrations](https://orm.drizzle.team/docs/migrations), [khóa PostgreSQL](https://www.postgresql.org/docs/current/sql-select.html).
