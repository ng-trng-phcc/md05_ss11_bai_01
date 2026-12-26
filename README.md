# Nginx Reverse Proxy: Port 80 → `localhost:3000`

**Rikkei DevOps · Module 05 / Session 11 / Exercise 01** · Repository: `md05_ss11_bai_01`

## 1. Mục tiêu bài tập

Cấu hình Nginx lắng nghe HTTP trên cổng 80 và chuyển tiếp **mọi đường dẫn** tới ứng dụng frontend nội bộ lắng nghe trên `localhost:3000`; chứng minh client truy cập được frontend mà không cần gõ `:3000`; tái hiện `HTTP 502 Bad Gateway` khi ứng dụng upstream dừng; và xác nhận phục hồi `HTTP 200` sau khi khởi động lại frontend.

## 2. Môi trường thực hiện thực tế

openSUSE Tumbleweed + Hyprland, **rootless Docker Engine** (`/run/user/1000/docker.sock`), Compose project `rikkei-ss11-bai01`, `nginx:1.30.9-alpine` (Nginx 1.30.9). Đây là **phòng thí nghiệm cô lập tại máy trạm**, không phải VPS công khai. Cổng 80 và 3000 trên host trống trong preflight; Grafana, các dịch vụ giám sát, VM `rikkei-staging` và firewall không bị thay đổi.

Truy cập phòng thí nghiệm từ host: **http://127.0.0.1:18080/** (ánh xạ loopback-only tới cổng 80 của Nginx).

## 3. Kiến trúc

```mermaid
flowchart TD
    C["HTTP Client (browser / curl)"] -->|"HTTP :80"| N["Nginx :80 (reverse proxy)"]
    N -->|"proxy_pass http://127.0.0.1:3000<br/>cùng network namespace"| F["React frontend 127.0.0.1:3000"]
    subgraph NS["Isolated network namespace — rikkei-ss11-bai01"]
        N
        F
    end
    H["Physical host: 127.0.0.1:18080 → 80 (loopback-only)"] -.-> N
```

Frontend và Nginx **dùng chung network namespace** (`network_mode: "service:nginx"`), nên `localhost:3000` là địa chỉ thật của frontend đối với Nginx. Frontend không publish cổng 3000 ra host.

## 4. Nguồn gốc frontend (minh bạch)

Không có ứng dụng E-commerce React sẵn phù hợp trong các bài trước/bản sao lưu (có thể khởi động độc lập, không database, không credentials). Bài này dùng **fixture React tối giản do tự tạo** trong `frontend/`: tiêu đề E-commerce, 3 sản phẩm, route `/health`, hiển thị path/query và log từng request kèm header chuyển tiếp. **Đây không phải ứng dụng E-commerce production**; không có đăng nhập, thanh toán hay database.

## 5. Cấu hình Nginx đầy đủ (`nginx/default.conf`)

```nginx
server {
    listen 80 default_server;
    server_name _;

    location / {
        proxy_pass http://127.0.0.1:3000;

        proxy_http_version 1.1;

        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

Bản mẫu cài đặt cho Ubuntu VPS: `nginx/sites-available/default`.

## 6. `proxy_pass` hoạt động như thế nào?

`proxy_pass http://127.0.0.1:3000;` bảo Nginx chuyển tiếp các request khớp `location /` tới máy chủ HTTP trên cổng 3000 của **cùng network namespace**:

1. Nginx nhận request từ client trên cổng 80.
2. Nginx mở kết nối tới `127.0.0.1:3000`.
3. Nginx gửi request (giữ nguyên URI, path và query string vì không có URI suffix trong `proxy_pass`) tới frontend.
4. Nginx nhận phản hồi từ frontend.
5. Nginx trả phản hồi đó lại cho client.

`127.0.0.1` là dạng IPv4 tường minh của `localhost`, tránh nhập nhằng khi `localhost` phân giải cả `::1` lẫn `127.0.0.1` trong khi frontend chỉ bind IPv4 loopback — vẫn thỏa mãn yêu cầu `localhost:3000`.

## 7. Header chuyển tiếp

| Chỉ thị | Mục đích |
|---|---|
| `Host $host` | Giữ tên host mà client gọi Nginx |
| `X-Real-IP $remote_addr` | Truyền IP peer mà Nginx thấy trực tiếp |
| `X-Forwarded-For $proxy_add_x_forwarded_for` | Nối thêm client IP vào chuỗi proxy |
| `X-Forwarded-Proto $scheme` | Báo `http`/`https` của request phía client |
| `proxy_http_version 1.1` | Chọn HTTP/1.1 cho kết nối upstream |

Các header này chỉ là thông tin, **không xác thực hay mã hóa**; ứng dụng chỉ nên tin khi request đến từ reverse proxy đáng tin cậy.

## 8. Reverse proxy ≠ HTTP redirect

Với `proxy_pass`, client **không** nhận `301/302` hay `Location: ...:3000`; client tiếp tục nói chuyện với Nginx trên cổng 80, còn `localhost:3000` hoàn toàn ở phía server. Đã kiểm chứng: mọi request kiểm tra đều trả `200`, không có 3xx.

## 9. Giải thích cổng 80 và 3000

- **Cổng 80 (bên trong namespace)**: Nginx `listen 80 default_server;` — cổng HTTP chuẩn mà client gọi tới.
- **Cổng 3000 (bên trong namespace)**: frontend `listen 127.0.0.1:3000` — chỉ tồn tại nội bộ, không bị lộ ra host.
- **Cổng 18080 (host)**: ánh xạ `127.0.0.1:18080->80/tcp` chỉ để mở trình duyệt trong lab; **không đại diện cho cổng public của VPS**.

## 10. Chạy lại bằng Docker Compose

```bash
export DOCKER_HOST=unix:///run/user/1000/docker.sock   # nếu dùng rootless Docker
cd md05_ss11_bai_01
cp .env.example .env
docker compose -p rikkei-ss11-bai01 config -q
docker compose -p rikkei-ss11-bai01 up -d --build
docker compose -p rikkei-ss11-bai01 exec -T nginx nginx -t
curl -i http://127.0.0.1:18080/
```

Dừng/dọn tài nguyên tạm: `docker compose -p rikkei-ss11-bai01 down`.

## 11. Tái tạo trên Ubuntu VPS thật (tài liệu, chưa thực thi)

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

Ubuntu dùng `/etc/nginx/sites-available/default` → `/etc/nginx/sites-enabled/default`; official Nginx Docker image dùng `/etc/nginx/conf.d/default.conf`. Không nhầm lẫn hai bố cục này. Trên VPS thật cần chạy frontend React tại `127.0.0.1:3000`.

## 12. Kết quả xác nhận HTTP 200

- Trực tiếp upstream trong namespace: `curl -i http://127.0.0.1:3000/` → `HTTP/1.1 200 OK` (441 B).
- Qua Nginx trong namespace: `curl -i http://127.0.0.1:80/` → `HTTP/1.1 200 OK`, `Server: nginx/1.30.9`.
- Từ host loopback: `curl -i http://127.0.0.1:18080/` → `HTTP/1.1 200 OK`.
- SHA-256 body giống hệt cả ba: `19c956e61e3709b6d78cf8eab89e541d7ea91612a42b4f6ec65cbfabb580bb65`.
- `/health`, `/?category=electronics&page=1`, `/assets/index-aVvpxc8c.js`, `/products` đều `200 OK`; log upstream xác nhận đường dẫn, query string và các header được bảo toàn.

## 13. Đáp án câu hỏi bẫy: HTTP 502 Bad Gateway

Khi frontend dừng và không còn socket lắng nghe trên `localhost:3000`, Nginx không kết nối được tới upstream (`connect() failed (111: Connection refused)`), nên trả **502 Bad Gateway**. Đây là lỗi thật phát sinh từ upstream, không phải trang tĩnh giả lập.

## 14. 502 khác 504 thế nào?

| Mã | Ý nghĩa |
|---|---|
| `502 Bad Gateway` | Không thiết lập được phản hồi hợp lệ từ upstream (kết nối bị từ chối khi ứng dụng dừng, hoặc phản hồi không hợp lệ) |
| `504 Gateway Timeout` | Upstream nhận kết nối nhưng không phản hồi trong `proxy_read_timeout` / `proxy_connect_timeout` (mặc định 60s) |

Ứng dụng còn chạy nhưng treo có thể cho **504**; ứng dụng bị dừng hẳn cho **502**.

## 15. Bằng chứng sự cố upstream

Sau `docker compose -p rikkei-ss11-bai01 stop frontend`: Nginx vẫn `running`, `ss -ltnp` trong namespace chỉ còn `0.0.0.0:80`, và:

```text
HTTP/1.1 502 Bad Gateway
Server: nginx/1.30.9
Content-Length: 157
2026/12/26 11:45:53 [error] 21#21: *70 connect() failed (111: Connection refused) while connecting to upstream, client: 172.19.0.1, server: _, request: "GET / HTTP/1.1", upstream: "http://127.0.0.1:3000/", host: "127.0.0.1:18080"
```

## 16. Bằng chứng phục hồi

`docker compose -p rikkei-ss11-bai01 start frontend` → `HTTP/1.1 200 OK` (441 B). Container ID Nginx `a822cce01dc3a4fde7e026a55fcdf38a49bb32ae936a86f584c03bf64aa0a487` không đổi trước/sau sự cố: **không cần sửa cấu hình hay restart Nginx**.

Chu trình: `Frontend chạy → 200` · `Frontend dừng → 502` · `Frontend khôi phục → 200`.

## 17. Ảnh bằng chứng (chụp thật trên Hyprland workspace riêng)

| # | Ảnh | Nội dung |
|---|---|---|
| A | ![01 Nginx configuration](homework/session_11/exercise_01/01_nginx_reverse_proxy_configuration.png) | `nginx/default.conf`: `listen 80`, `location /`, `proxy_pass`, header |
| B | ![02 nginx -t](homework/session_11/exercise_01/02_nginx_configuration_valid.png) | `nginx -t` thành công trong container |
| C | ![03 Ports](homework/session_11/exercise_01/03_nginx_frontend_ports.png) | Cổng `0.0.0.0:80`, `127.0.0.1:3000`, network namespace dùng chung |
| D | ![04 HTTP 200](homework/session_11/exercise_01/04_reverse_proxy_http_200.png) | `curl -i` qua Nginx trả `HTTP/1.1 200 OK` |
| E | ![05 Browser](homework/session_11/exercise_01/05_frontend_browser_access.png) | Frontend React hiển thị qua `http://127.0.0.1:18080/` |
| F | ![06 Frontend stopped](homework/session_11/exercise_01/06_frontend_stopped.png) | Frontend dừng, Nginx vẫn chạy, chỉ còn cổng 80 |
| G | ![07 HTTP 502](homework/session_11/exercise_01/07_http_502_bad_gateway.png) | `HTTP/1.1 502 Bad Gateway` thực tế |
| H | ![08 Nginx error](homework/session_11/exercise_01/08_nginx_upstream_connection_error.png) | Log `connect() failed (111: Connection refused)` |
| I | ![09 Recovery](homework/session_11/exercise_01/09_reverse_proxy_recovery.png) | `HTTP/1.1 200 OK` sau khởi động lại frontend |
| J | ![10 Verification summary](homework/session_11/exercise_01/10_reverse_proxy_verification_summary.png) | Tổng kết script xác thực `Overall verification: PASS` |

Bảng hash SHA-256: `homework/session_11/exercise_01/screenshots.sha256`.

## 18. Script xác thực

```bash
./scripts/verify-proxy.sh
```

Script tự kiểm tra `nginx -t`, availability ban đầu, `HTTP 200`, dừng đúng container frontend, bắt buộc `HTTP 502`, khôi phục frontend, readiness có giới hạn và `HTTP 200` cuối; có `trap` đảm bảo frontend được khởi động lại nếu kiểm tra lỗi giữa chừng.

## 19. Tài liệu chi tiết

- [Ghi chú nghiên cứu tài liệu chính thức](docs/research-notes.md)
- [Báo cáo reverse proxy (tiếng Việt)](docs/reverse-proxy-report.md)
- [Bảng kết quả xác thực thực tế](docs/verification-results.md)
- [Lệnh đã thực thi](homework/session_11/exercise_01/linux_commands.txt)
