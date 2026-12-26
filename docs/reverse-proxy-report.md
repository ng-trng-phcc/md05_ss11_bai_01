# Báo cáo Reverse Proxy Nginx — M05 / SS11 / Bài 01

Repository: `md05_ss11_bai_01` · Ngày thực hiện: 26-12-2026

## 1. Reverse proxy là gì?

Reverse proxy là máy chủ đứng ở phía trước các ứng dụng nội bộ: nó nhận yêu cầu HTTP từ client, chuyển tiếp (proxy) tới ứng dụng đích, nhận phản hồi và trả lại cho client. Client chỉ giao tiếp với reverse proxy và không biết địa chỉ nội bộ của ứng dụng. Ngược lại, **forward proxy** đại diện cho client để truy cập các đích bên ngoài và thường yêu cầu client cấu hình proxy.

Theo [NGINX Admin Guide](https://docs.nginx.com/nginx/admin-guide/web-server/reverse-proxy/), khi Nginx proxy một yêu cầu, Nginx (1) gửi yêu cầu tới máy chủ được chỉ định, (2) lấy phản hồi, (3) trả phản hồi lại cho client.

## 2. Kiến trúc thực tế đã triển khai

Đây là mô hình phòng thí nghiệm cô lập trên máy trạm openSUSE Tumbleweed, **không phải triển khai VPS công khai**.

```text
Physical Host (openSUSE Tumbleweed, rootless Docker Engine)
    |
    | 127.0.0.1:18080  (ánh xạ loopback-only để kiểm tra bằng trình duyệt)
    v
┌──────────────────── Isolated Network Namespace (Compose: rikkei-ss11-bai01) ────────────────────┐
│  Nginx (nginx:1.30.9-alpine)         listen 0.0.0.0:80                                           │
│         │  proxy_pass http://127.0.0.1:3000;  (cùng network namespace)                          │
│         v                                                                                       │
│  Frontend fixture (React)            listen 127.0.0.1:3000                                      │
└─────────────────────────────────────────────────────────────────────────────────────────────────┘
```

- Hai container dùng chung một network namespace thông qua `network_mode: "service:nginx"`; Nhờ đó `localhost:3000` / `127.0.0.1:3000` trong Nginx trỏ đúng tới tiến trình frontend, không cần `proxy_pass http://frontend:3000`.
- Frontend **không publish cổng 3000 ra host** (`Ports=map[]`).
- Host chỉ mở `127.0.0.1:18080->80/tcp`; không có cổng nào mở trên `0.0.0.0`.
- Cổng 80 và 3000 trên máy vật lý đều trống trong preflight; không có Grafana hay dịch vụ giám sát nào bị dừng hay đổi cổng; VM `rikkei-staging` đang tắt và không bị tác động; container không liên quan `mam-flash-mssql` vẫn chạy nguyên vẹn.

### Nguồn gốc frontend (minh bạch)

Đã rà soát các repository bài trước và các bản sao lưu cục bộ, **không tìm thấy ứng dụng E-commerce React hoàn chỉnh có thể khởi động độc lập trên cổng 3000 mà không cần database/credentials**. Do đó bài này dùng một **fixture React tối giản do tự tạo** (`frontend/`), có tiêu đề E-commerce, danh sách 3 sản phẩm, route `/health`, hiển thị đường dẫn/query hiện tại và phản hồi predictable. Fixture này **không phải ứng dụng E-commerce production**, không có database, đăng nhập hay thanh toán; nó tồn tại duy nhất để chứng minh hành vi reverse proxy.

## 3. Cấu hình Nginx đầy đủ (`nginx/default.conf`)

```nginx
# md05_ss11_bai_01 — Nginx reverse proxy to internal frontend on localhost:3000
# Official Nginx Docker images load server blocks from /etc/nginx/conf.d/default.conf
server {
    listen 80 default_server;
    server_name _;

    location / {
        # 127.0.0.1 is the explicit IPv4 loopback address of "localhost".
        # The frontend shares this network namespace and listens on 127.0.0.1:3000.
        proxy_pass http://127.0.0.1:3000;

        proxy_http_version 1.1;

        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

### Giải thích từng chỉ thị

- **`listen 80 default_server;`**: Nginx lắng nghe HTTP trên cổng 80 (mọi interface trong namespace) và là server mặc định cho cặp address:port này. Theo `ngx_http_core_module`, nếu bỏ qua `listen`, Nginx mặc định `*:80` khi chạy có đặc quyền hoặc `*:8000` khi không có đặc quyền.
- **`server_name _;`**: Tên giả dùng để làm catch-all, kết hợp với `default_server` để mọi request tới cổng 80 đều được chọn dù `Host` là gì.
- **`location / { ... }`**: Prefix ngắn nhất nên khớp mọi URI; không có location nào khác, do đó mọi path và query string đều được chuyển tiếp.
- **`proxy_pass http://127.0.0.1:3000;`**: Không có URI phía sau địa chỉ, nên theo `ngx_http_proxy_module` toàn bộ URI gốc (đã chuẩn hóa, kể cả query string) được giữ nguyên khi gửi lên upstream. `127.0.0.1` là dạng IPv4 tường minh của `localhost`, tránh nhập nhằng phân giải `::1` khi frontend chỉ bind IPv4 loopback; về mặt kiến trúc đây vẫn là `localhost:3000` trong cùng network namespace.

## 4. Header chuyển tiếp

| Chỉ thị | Mục đích |
|---|---|
| `proxy_http_version 1.1` | Chọn HTTP/1.1 cho kết nối tới upstream (tương thích keepalive; từ Nginx 1.29.7 là mặc định, ghi rõ để tương thích phiên bản cũ) |
| `Host $host` | Giữ lại tên host mà client dùng khi gọi Nginx (mặc định Nginx ghi đè thành `$proxy_host`) |
| `X-Real-IP $remote_addr` | Truyền IP peer trực tiếp mà Nginx nhìn thấy |
| `X-Forwarded-For $proxy_add_x_forwarded_for` | Nối thêm địa chỉ client vào chuỗi forwarding |
| `X-Forwarded-Proto $scheme` | Báo giao thức `http`/`https` phía client |

Các header này **không phải xác thực cũng không mã hóa**. Ứng dụng chỉ nên tin chúng khi nhận được từ một reverse proxy đáng tin cậy đã được cấu hình đúng; nếu không, client có thể giả mạo.

## 5. Proxy không phải HTTP redirect

`proxy_pass` là chuyển tiếp phía server: client tiếp tục giao tiếp với Nginx trên cổng 80, không nhận `301/302` hay `Location: http://localhost:3000`. Địa chỉ nội bộ `127.0.0.1:3000` chỉ tồn tại trong kiến trúc phía sau Nginx. Đã kiểm chứng bằng mã trạng thái 200 (không có 3xx) trên `/`, `/health`, `/?category=electronics&page=1`, `/assets/...` và `/products`.

## 6. Cổng thực tế và xác nhận cô lập

- Trong namespace dùng chung (`ss -ltnp` qua tiến trình chẩn đoán tạm thời): `0.0.0.0:80` (Nginx) và `127.0.0.1:3000` (frontend).
- `docker inspect`: frontend `NetworkMode=container:a822cce0...`, `Ports=map[]`; Nginx `127.0.0.1:18080->80/tcp`.
- Host `ss -ltnp`: `127.0.0.1:18080` do `rootlesskit` lắng nghe; không có `0.0.0.0:80`, không có `:3000` trên host.

## 7. Kết quả chuyển tiếp thành công

| Yêu cầu | Kết quả thực tế |
|---|---|
| `curl -i http://127.0.0.1:3000/` (trực tiếp upstream trong namespace) | `HTTP/1.1 200 OK`, 441 B, `X-Upstream-App: rikkei-ss11-bai01-frontend` |
| `curl -i http://127.0.0.1:80/` (qua Nginx trong namespace) | `HTTP/1.1 200 OK`, `Server: nginx/1.30.9`, 441 B |
| `curl -i http://127.0.0.1:18080/` (host loopback) | `HTTP/1.1 200 OK`, `Server: nginx/1.30.9`, 441 B |
| SHA-256 body trực tiếp vs qua proxy | Cả ba đều `19c956e61e3709b6d78cf8eab89e541d7ea91612a42b4f6ec65cbfabb580bb65` |
| Trình duyệt `http://127.0.0.1:18080/` | Giao diện React hiển thị đầy đủ (xem `05_frontend_browser_access.png`) |
| `/health`, `/?category=electronics&page=1`, `/assets/index-aVvpxc8c.js`, `/products` | Đều `200 OK`; log upstream ghi nhận đúng đường dẫn, query string và các header chuyển tiếp |

## 8. Lỗi HTTP 502 Bad Gateway khi tắt upstream (câu hỏi bẫy)

**Đáp án: `HTTP 502 Bad Gateway`.**

Sau khi chạy `docker compose -p rikkei-ss11-bai01 stop frontend` (chỉ dừng frontend, không tắt Nginx):

```text
HTTP/1.1 502 Bad Gateway
Server: nginx/1.30.9
Content-Length: 157
```

Nginx vẫn `state=running`, cổng `0.0.0.0:80` vẫn lắng nghe, không còn socket nào trên `127.0.0.1:3000`. Log lỗi thực tế từ `docker compose -p rikkei-ss11-bai01 logs --tail=50 nginx`:

```text
2026/12/26 11:45:53 [error] 21#21: *70 connect() failed (111: Connection refused) while connecting to upstream, client: 172.19.0.1, server: _, request: "GET / HTTP/1.1", upstream: "http://127.0.0.1:3000/", host: "127.0.0.1:18080"
```

Giải thích: socket lắng nghe của ứng dụng biến mất nên `connect()` tới `127.0.0.1:3000` trả `ECONNREFUSED` (errno 111). Vì Nginx đóng vai trò gateway/reverse proxy và không thể thiết lập phản hồi hợp lệ từ upstream, nó trả 502. Không dùng `error_page` hay trang tĩnh giả lập 502; lỗi phát sinh hoàn toàn từ sự cố upstream thật.

### Phân biệt 502 và 504

| Mã | Ý nghĩa trong kiến trúc này |
|---|---|
| `200 OK` | Nginx lấy được phản hồi từ upstream |
| `404 Not Found` | Tài nguyên được yêu cầu không tồn tại |
| `500 Internal Server Error` | Lỗi xử lý nội bộ phía máy chủ |
| `502 Bad Gateway` | Không thiết lập được phản hồi hợp lệ từ upstream (ví dụ connection refused khi ứng dụng đã dừng, hoặc header phản hồi không hợp lệ) |
| `504 Gateway Timeout` | Upstream không phản hồi trong `proxy_read_timeout` / `proxy_connect_timeout` (mặc định 60 giây) |

Không phải mọi sự cố upstream đều cho 502: nếu tiến trình còn lắng nghe nhưng treo không trả lời, Nginx có thể trả **504**. Bài này kỳ vọng 502 vì ứng dụng bị **dừng hẳn** và kết nối bị từ chối.

## 9. Khôi phục

Chạy `docker compose -p rikkei-ss11-bai01 start frontend`, chờ readiness có giới hạn, sau đó `curl -i http://127.0.0.1:18080/` trả `HTTP/1.1 200 OK` với cùng nội dung 441 B. Nginx **không phải khởi động lại, không sửa cấu hình**: container ID trước sự cố và sau khôi phục đều là `a822cce01dc3a4fde7e026a55fcdf38a49bb32ae936a86f584c03bf64aa0a487`.

Chu trình đã chứng minh:

```text
Frontend chạy    → HTTP 200
Frontend dừng    → HTTP 502
Frontend khôi phục → HTTP 200
```

## 10. Hướng dẫn tái tạo trên Ubuntu VPS thật (chỉ là tài liệu, KHÔNG thực thi trên VM giám sát hiện có)

Các lệnh dưới đây là **hướng dẫn tái tạo**, không phải lệnh đã chạy trong bài phòng thí nghiệm này:

```bash
sudo apt update
sudo apt install nginx
sudo cp nginx/sites-available/default /etc/nginx/sites-available/default
sudo ln -sf /etc/nginx/sites-available/default /etc/nginx/sites-enabled/default
sudo nginx -t
sudo systemctl reload nginx
sudo systemctl status nginx
ss -ltnp
curl -i http://localhost/
```

Trên Ubuntu, cấu hình được nạp qua `/etc/nginx/sites-available/default` → `/etc/nginx/sites-enabled/default`; trong **official Nginx Docker image** cấu hình được nạp từ `/etc/nginx/conf.d/default.conf`. Hai bố cục này không trộn lẫn. Trên VPS thật, frontend React cần chạy tại `127.0.0.1:3000` (ví dụ `npm run build` + `serve -l 127.0.0.1:3000` hoặc systemd service).

## 11. Hạn chế của môi trường cô lập

- Cổng host `18080` chỉ là ánh xạ loopback để mở trình duyệt trong phòng thí nghiệm; **bên trong namespace Nginx thực sự lắng nghe cổng 80 và proxy tới `localhost:3000`**. Đây không phải triển khai VPS công khai trên internet.
- Docker chạy ở chế độ rootless (`/run/user/1000/docker.sock`), nên một số lệnh cần `DOCKER_HOST` tương ứng; `scripts/verify-proxy.sh` tự phát hiện socket.
- Tham khảo chi tiết hơn trong `docs/research-notes.md` và `docs/verification-results.md`.
