# PostgreSQL

`pnpm db:up` ưu tiên Compose với volume fpdata ở loopback cổng 55432. Khi thiếu Docker, script tạo cluster bằng initdb trong .local/postgres. Dừng bằng `pg_ctl -D "$PWD/.local/postgres" stop` hoặc `docker compose stop postgres` tùy cách chạy.

DATABASE_URL dành cho ứng dụng, DATABASE_URL_DIRECT cho quản trị. EXPECTED_DB_HOST và EXPECTED_DB_NAME phải trùng đích direct. Dùng DB riêng cho development, test, preview, production. TEST_DATABASE_URL phải là DB local có hậu tố _test và khác tên DB runtime. Tài khoản test cần CREATEDB để tạo và dọn DB ngẫu nhiên của bài migration. MOCK, DEV, UAT chỉ chọn đích HTTP.

## Migration

Schema nằm ở [src/schema](../packages/db/src/schema/index.ts), SQL ở [drizzle](../packages/db/drizzle/0000_rare_christian_walker.sql). Sau khi đổi schema, chạy `pnpm db:generate`. Đọc SQL và snapshot trước khi đưa vào Git. Giữ nguyên file đã áp dụng. Chỉ dùng DDL cho phép chạy trong transaction với runner này.

- `pnpm db:check` kiểm tra metadata, sinh thử trên bản tạm để tìm thay đổi thiếu migration, áp dụng trên DB test và kiểm tra bảng, cột, index, constraint.
- `pnpm db:status` chỉ đọc đích và so hash trong public.flowpilot_migrations với journal Drizzle.
- `pnpm db:migrate` dùng một pg.Client, khóa advisory theo phiên, transaction riêng từng migration, ghi hash trong cùng transaction, mở khóa trong finally. Dừng nếu sai lịch sử hoặc sai đích.
- `pnpm db:seed` chèn template vào workspace phát triển không gắn token, dùng ON CONFLICT để tránh ghi đè. Nút demo sao chép template tĩnh.
- `pnpm db:cleanup --dry-run` rollback sau khi đếm. Dùng `pnpm db:cleanup --apply` để đánh dấu Browser Runner mất heartbeat trên 2 phút, dọn bộ đếm và xóa run đã kết thúc quá 30 ngày hoặc ngoài 100 run mới nhất mỗi workflow. Gỡ liên kết đến bản ghi cha đã xóa và giữ version. Lập lịch cleanup riêng.

## Quan hệ

```mermaid
erDiagram
  workspaces ||--o{ workspace_sessions : sessions
  workspaces ||--o{ projects : owns
  projects ||--o{ environments : targets
  projects ||--o{ workflows : workflows
  projects ||--o{ integrations : sources
  environments ||--o{ integrations : selects
  integrations o|--o{ request_templates : supplies
  projects ||--o{ datasets : data
  datasets ||--o{ dataset_rows : rows
  workflows ||--o{ workflow_versions : versions
  workflow_versions ||--o{ executions : snapshots
  environments ||--o{ executions : environment
  executions o|--o{ executions : rerun
  executions ||--o{ execution_cases : cases
  execution_cases ||--o{ execution_steps : attempts
  execution_steps ||--o{ assertion_results : checks
  executions ||--o{ execution_events : events
  executions ||--o{ runner_jobs : jobs
  workflow_versions ||--o{ schedules : schedules
  workflow_versions ||--o{ webhook_triggers : webhooks
  usage_counters {
    text scope_key PK
    timestamptz bucket_start PK
    integer count
  }
```

Khóa ngoại ghép cố định project. Graph JSONB chứa node, dây, nhóm và cấu hình. Lưu nháp kiểm tra revision. Chốt phiên bản khóa hàng workflow. Bảng event dùng cặp execution_id, seq và đối chiếu payload khi gửi lại. Mỗi batch cập nhật projection trong transaction ngắn. Thời gian DB là timestamptz, hiển thị theo máy người dùng.
