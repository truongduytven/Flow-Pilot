# Phạm vi nghiệm thu

## Đã kiểm tra trên máy

- [x] PostgreSQL 17 riêng cho ứng dụng và test. Migration từ DB trống, hai migrator đồng thời, lần chạy thứ hai, nâng cấp giả, rollback DDL lỗi, kiểm tra sai đích, seed lặp, cleanup dry-run.
- [x] Quyền workspace, khóa ngoại chéo project, revision, idempotency key, event trùng, retention, sao lưu và nhập thành dự án độc lập.
- [x] Graph theo cổng, If, Parallel, Merge, Loop lồng nhau, fallback, phép biến đổi, abort, deadline, header theo đích và lọc marker thử nghiệm.
- [x] HTTP thực cho 5 ca bảo hiểm, CRUD khách hàng vừa tạo, đăng nhập giả, phân trang, retry. CLI validate, dry-run, chạy ba ca và xuất JUnit hợp lệ.
- [x] Playwright trên Chrome ở 360, 768, 1280, 1440 px. Chạy riêng ca sai, theme tối, version, replay, xung đột hai tab, kéo node, nhân bản, undo, reload, Debug và Step.
- [x] Worker tắt mặc định. Kiểm tra tranh chấp hàng đợi, mất lease, chống trùng lịch, webhook phát lại, IP không được phép và notification qua adapter giả.
- [x] Kiểm tra định dạng MockForge theo mã nguồn local và mẫu tổng hợp. Import OpenAPI đơn giản, vòng xuất và nhập Postman, Bruno cơ bản.
- [x] Kiểm tra Neon bằng truy vấn chỉ đọc. Chưa áp dụng schema trên Neon.

## Giới hạn và phần cần kiểm chứng trước khi vận hành

- [ ] Máy phát triển dùng PostgreSQL cài sẵn. Chưa chạy Docker Compose, Dockerfile worker, GitHub Actions hay deploy Vercel. Chưa kiểm tra failover DB, worker trên mạng cloud, gửi email hoặc Telegram thật.
- [ ] Chưa có file archive MockForge thật và chưa gọi dịch vụ bên ngoài. Nhập file chỉ bổ sung mục mới vào thư viện và thêm các bước được chọn vào workflow đang mở. Import OpenAPI, Postman và Bruno hỗ trợ tập con. Mẫu cURL, fetch, Axios cần điền biến, query và scenario. Bruno nhiều request dùng các block nối tiếp. Dùng FlowPilot JSON và CLI để giữ đủ logic.
- [ ] File node đọc hàng dataset đã nhập. Report node tổng hợp trong phiên, xuất file thủ công. Schedule và Webhook cấu hình ở cấp version. Nhóm trên canvas hiện dùng nhãn nhóm. Chưa kiểm tra toàn bộ thao tác mapping bằng kéo thả, XLSX và multipart với tệp thật.
- [ ] Lịch sử DB chỉ có metadata và phép kiểm tra đã lọc, không lưu trích đoạn body. Xem và so sánh body chỉ trong phiên. Không phục hồi phần bị che nếu chưa nhập lại. Không có dịch vụ chạy trực tiếp từ xa trên máy người dùng.
- [ ] Fixture customers lưu tạm trong bộ nhớ tiến trình, TTL 5 phút. Dùng một instance hoặc fixture cục bộ khi chạy CRUD. Không dựa vào bộ nhớ dùng chung giữa các instance serverless.
- [ ] Chưa đánh giá tải, đầy đủ biến đổi dẫn xuất từ dữ liệu nhạy cảm và các file đầu vào bất thường. Dùng dữ liệu giả, nhập bí mật ở vùng riêng. Xem xét quyền DB, giới hạn tài nguyên và kiểm tra riêng tư trước khi mở công khai.
