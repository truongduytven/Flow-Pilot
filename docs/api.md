# API và workflow v1

Mọi thao tác quản lý dùng POST /api/v1 với Content-Type application/json, Origin khớp APP_ORIGIN và cookie HttpOnly do init cấp. Ví dụ cục bộ sau tạo phiên mới và giữ cookie trong file tạm của người dùng.

```sh
umask 077
jar=$(mktemp)
curl -sS -c "$jar" -H 'Origin: http://localhost:3000' -H 'Content-Type: application/json' -d '{"action":"init"}' http://localhost:3000/api/v1
curl -sS -b "$jar" -H 'Origin: http://localhost:3000' -H 'Content-Type: application/json' -d '{"action":"list"}' http://localhost:3000/api/v1
unlink "$jar"
```

ID p, w, e, v, run tương ứng với project, workflow, environment, version và execution. Luôn lấy ID từ phản hồi của phiên. Lỗi có trường error và code dạng FP_409. Khi xung đột lưu bản sao trước khi tải lại dữ liệu.

| Nhóm | action và dữ liệu |
| --- | --- |
| Phiên | init, list nhận p tùy chọn. project nhận name. rename và archiveProject dùng p. backup trả cấu hình, importBackup nhận backup và tạo bản sao trong cùng phiên. |
| Đích | environment nhận p, env và e khi cập nhật. archiveEnv nhận p, e. |
| Graph | save nhận p, graph, thêm w và revision khi cập nhật. open và archive nhận p, w. validate nhận p, e, graph. freeze nhận p, w, e, graph. versions, version và restore đọc theo w và v, restore cần revision. |
| Run | run nhận p, w, e, graph, key UUID chống trùng và parent tùy chọn. Browser chỉ gọi đích sau khi kiểm tra snapshot. heartbeat, cancel, batch và finish nhận p, run. batch nhận events tối đa 100 event liên tiếp. finish thêm status, duration và cases. |
| Lịch sử | history nhận p, w và cursor là UUID cuối trang trước, tối đa 30 hàng. replay nhận p, run, cursor là seq đã nhận, trả snapshot và event đã lọc. |
| Dataset, nguồn | dataset nhận p, name, cases. datasetRows nhận p, dataset. preview nhận p, source, items. integrate thêm e, hash, previous từ preview. |
| Worker | list trả worker, jobs và schedules. schedule nhận p, e, v, cron, timezone. toggle nhận p, v, schedule. |

Nút **Xóa workflow** gọi `archive` với `p`, `w` và `revision` lấy từ `draft_revision`. Khi gửi `revision`, máy chủ trả 409 nếu bản nháp đã thay đổi. Workflow được gỡ khỏi danh sách và lịch chạy bị tắt. Worker bỏ qua webhook của workflow đã lưu trữ, giữ nguyên cấu hình webhook. Các phiên bản và lịch sử đã lưu vẫn được giữ theo thời hạn lưu trữ.

## Nhập dữ liệu

- `preview` trả `skipped` gồm các khóa endpoint đã tồn tại trong dự án. `integrate` chỉ chèn khóa mới, trả `added` và giữ nguyên các mục trùng hoặc vắng mặt trong file. Hãy gửi lại `hash` và `previous` từ lần xem trước. Khi gặp 409, xem trước lại dữ liệu.
- `removeCollection` nhận `p`, `collection` (ID bộ sưu tập) và `previous` (giá trị `source_hash` từ danh sách). Chỉ xóa bộ sưu tập và các mẫu gắn đúng ID đó. Các bước đã thêm vào workflow vẫn dùng cấu hình riêng.
- `importWorkflow` nhận `p` và `pack` gồm `schemaVersion`, `graph`, `environments`. Tạo workflow và môi trường mới trong cùng một giao dịch. Nếu đang sửa bản nháp chưa lưu, giao diện giữ bản nháp đang mở.
- Khi nhập dataset, các ca mới được thêm vào cuối workflow đang mở. Nếu tổng vượt 500 ca, thao tác dừng và các ca cũ vẫn còn. Khi chưa mở workflow, giao diện lưu dataset riêng.

## Cập nhật từng phần

Giao diện dùng các action sau trên `POST /api/v1`. Khi tạo mới hoặc sao chép, giao diện vẫn gửi toàn bộ graph bằng `save`. Nếu bản nháp chưa đổi, nút lưu không gửi yêu cầu ghi.

- `updateDraft` nhận `p`, `w`, `revision` và mảng `changes`. Một lần lưu tăng revision một lần và trả `id`, `name`, `draft_revision`, `updated_at`.
- `freezeDraft` nhận `p`, `w`, `revision` để tạo phiên bản từ bản nháp đã lưu. Phản hồi gồm `id` và `version_no`.
- `updateEnvironment` nhận `p`, `e`, `revision` và `fields` chứa các trường thay đổi. Lấy revision môi trường từ `init` hoặc `list`. Phản hồi gồm `id` và `revision`.

Ví dụ `changes` cho một lần đổi tên workflow, đổi path HTTP và tắt ca thứ ba.

```json
[
  {"section":"settings","fields":{"name":"Hồ sơ mới"}},
  {"section":"nodes","index":1,"fields":{"config":{"path":"/claims"}}},
  {"section":"cases","index":2,"fields":{"enabled":false}}
]
```

Các mục được áp dụng theo thứ tự trong một transaction. `nodes`, `edges` và `cases` dùng index từ 0. `fields` thay từng trường, riêng `config` của node gộp theo khóa cấp đầu. Để chèn, xóa hoặc thay nguyên phần tử, dùng `index`, `remove` (số mục cần xóa) và `insert` (mảng mục mới) thay cho `fields`. Nếu revision cũ, server trả 409 và giữ nguyên dữ liệu.

## Tạo graph

Xem [workflow chạy được](../examples/claims.flowpilot.json). Key phân biệt tên hiển thị. Chọn Cấu hình JSON trong inspector. Ví dụ cấu hình node transform sau nhận dữ liệu từ input.

```json
{
  "source":"{{input}}",
  "mapping":[
    {"from":"customer.full_name","to":"customerName","op":"trim"},
    {"from":"customer.dob","to":"birthDate","op":"date"},
    {"from":"premium","to":"premium","op":"number"}
  ]
}
```

Mảng nguồn được ánh xạ theo phần tử. Dùng children cho mảng lồng. Placeholder đơn giữ kiểu JSON, ví dụ `{{claim.status}}`. Giá trị mặc định theo cú pháp `{{claim.body.x ?? null}}`. Không đánh giá mã người dùng.

- HTTP dùng method, path tương đối bắt đầu bằng /, query, headers, format, body, timeoutMs, retries và expect. Chỉ dùng secret trong header. Retry ghi cần idempotent=true và xác nhận đích hỗ trợ Idempotency-Key. Tránh thử lại giao dịch không rõ kết quả.
- Assertion dùng left, op, right hoặc response là key HTTP và expected là object theo đường dẫn. Operators gồm eq, neq, gt, lt, gte, lte, contains, type, exists, null và empty. If dùng cùng cấu trúc với and hoặc or lồng nhau, cổng true và false. Switch dùng rules có port và nhánh default.
- Parallel dùng branches là danh sách tên, merge là ID node đích và mode là all, allSettled hoặc fail-fast. Output Merge theo tên nhánh. Loop dùng items và parallel, cổng body dẫn vào nhánh lặp, next tới bước tiếp. Nhánh body kết thúc ở End riêng hoặc hội tụ vào bước tiếp, không nối vòng tự do.
- Set dùng name, value và op tùy chọn. Extract trả value. Filter nhận items, rule và loop.item. Delay dùng ms. Start hỗ trợ defaults và schema. File dùng các hàng dataset do người dùng chọn, Report cung cấp tổng kết bước và xuất qua hộp Nhập và xuất. Schedule và webhook gắn ở phiên bản do worker duyệt.
- Giới hạn mặc định 5 request đồng thời, 100 phần tử mỗi vòng, 1.000 bước, 5 phút ngoài pause. Response tối đa 2 MiB, graph 150 node, 400 dây, 500 ca, cấu hình 700.000 byte. Gói backup cũng dùng giới hạn này. JSON Schema không hỗ trợ tham chiếu, regex, format và uniqueItems.
