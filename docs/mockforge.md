# MockForge

Mở **Dữ liệu mẫu**, chọn loại MockForge và nhập base URL như `https://mock.example.com/mock/insurance/dev`. Đặt biến công khai, chọn X-Mock-Key nếu cần, nhập MOCK_KEY ở vùng secret tạm. Xác thực nghiệp vụ là header riêng, ví dụ `{"Authorization":"Bearer {{secret.TOKEN}}"}`. Chỉ gửi dữ liệu giả đến workspace dùng chung. Không dùng token production, hợp đồng hay hồ sơ khách hàng thật.

Chọn **Theo cấu hình máy chủ** để bỏ X-Mock-Scenario hoặc nhập slug cho node. TC01 yêu cầu success, TC02 bỏ header, TC03 yêu cầu server-error, TC04 và TC05 bỏ header. Cần có POST /claims và bật override phía server. Xem request và response thực tế trong Kết quả. Slug yêu cầu chưa chứng minh rule đã khớp. DEV và UAT bỏ cả hai header mock. FlowPilot không chỉnh pin hay project bên kia.

Chọn path GET vô hại do chủ hệ thống cung cấp, chỉ bấm **Thử GET** khi được phép. Cho phép đúng Origin của FlowPilot, OPTIONS cho preflight, các method cần thiết và Content-Type, X-Mock-Scenario, X-Mock-Key, Authorization hoặc Idempotency-Key khi có dùng. Xem Network khi DNS, TLS, CORS hoặc redirect lỗi. CLI chạy trực tiếp từ máy với allowlist riêng.

## Import

Trong **Nhập và xuất**, chọn JSON v1. Mỗi archive chứa một project. Chọn môi trường, xem endpoint và preview, đánh dấu node cần thêm. Đồng bộ bằng nhập lại file. Nguồn được xác định qua slug project, slug môi trường và ID route. Giữ key, vị trí, dây, mapping và assertion của endpoint trùng. Endpoint biến mất bị đánh dấu lỗi khi đồng bộ workflow đang mở. Đổi slug tạo nguồn mới.

Đã đối chiếu bản local của [Mock-Forge-API](https://github.com/truongduytven/Mock-Forge-API) tại commit `caf822bbcdf6221db66afb2405d0bb342d3822b0`. Hàm archive trong src/lib/transfer.ts ghi schemaVersion và project. Model định nghĩa envs, routes, sample, configs theo ID môi trường và cases với slug, status, min, max, body, template. Template phản hồi chỉ để xem. Kiểm thử bằng dữ liệu tổng hợp theo exporter và fixture cục bộ. Chưa chạy lên MockForge bên ngoài hoặc đối chiếu file export thật.
