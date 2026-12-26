# Actual Verification Results — md05_ss11_bai_01

Environment: rootless Docker Engine on openSUSE Tumbleweed, Compose project `rikkei-ss11-bai01`,
`nginx:1.30.9-alpine` + React verification fixture on `127.0.0.1:3000` in a shared network namespace.
Host-side loopback access: `http://127.0.0.1:18080/`.

## Summary table

| Verification | Expected | Actual | Status |
|---|---|---|---|
| Nginx configuration validation | Valid | `nginx: the configuration file /etc/nginx/nginx.conf syntax is ok` / `test is successful` (`nginx -t` inside `rikkei-ss11-bai01-nginx`, nginx/1.30.9) | PASS |
| Direct upstream request | 200 | `HTTP/1.1 200 OK` from `curl -i http://127.0.0.1:3000/` inside shared network namespace; body `Content-Length: 441`, `X-Upstream-App: rikkei-ss11-bai01-frontend` | PASS |
| Reverse proxy request | 200 | `HTTP/1.1 200 OK` from `curl -i http://127.0.0.1:80/` (in-namespace) and `curl -i http://127.0.0.1:18080/` (host loopback); `Server: nginx/1.30.9`, body SHA-256 `19c956e61e3709b6d78cf8eab89e541d7ea91612a42b4f6ec65cbfabb580bb65` identical to direct upstream | PASS |
| Path and query forwarding | Preserved | `GET /health` → 200 (79 B JSON); `GET /?category=electronics&page=1` → 200; `GET /assets/index-aVvpxc8c.js` → 200 (225865 B); `GET /products` → 200; upstream log confirmed `[upstream] GET /?category=electronics&page=1 Host=127.0.0.1 X-Real-IP=127.0.0.1 X-Forwarded-For=127.0.0.1 X-Forwarded-Proto=http`; no 3xx redirect observed | PASS |
| Frontend unavailable | 502 | `HTTP/1.1 502 Bad Gateway`, `Server: nginx/1.30.9`, `Content-Length: 157` after `docker compose -p rikkei-ss11-bai01 stop frontend` | PASS |
| Nginx during upstream failure | Running | `rikkei-ss11-bai01-nginx state=running`, `Up 18 minutes`; shared-netns `ss -ltnp` showed only `0.0.0.0:80` (plus `127.0.0.11:45421` Docker DNS), no listener on `127.0.0.1:3000`; frontend `state=exited` | PASS |
| Frontend recovery | 200 | `HTTP/1.1 200 OK` after `docker compose -p rikkei-ss11-bai01 start frontend`; nginx container ID `a822cce01dc3a4fde7e026a55fcdf38a49bb32ae936a86f584c03bf64aa0a487` unchanged before failure and after recovery (no Nginx restart or config change) | PASS |

## Actual Nginx error diagnostic (observed during upstream outage)

```text
2026/12/26 11:45:53 [error] 21#21: *70 connect() failed (111: Connection refused) while connecting to upstream, client: 172.19.0.1, server: _, request: "GET / HTTP/1.1", upstream: "http://127.0.0.1:3000/", host: "127.0.0.1:18080"
```

Earlier occurrence from the same outage window:

```text
2026/12/26 11:29:22 [error] 30#30: *21 connect() failed (111: Connection refused) while connecting to upstream, client: 172.19.0.1, server: _, request: "GET / HTTP/1.1", upstream: "http://127.0.0.1:3000/", host: "127.0.0.1:18080"
```

## Verification script output (observed)

```text
=== md05_ss11_bai_01 — Nginx reverse proxy verification ===
Proxy URL (loopback-only lab access): http://127.0.0.1:18080/

Nginx configuration: PASS
Initial upstream availability: PASS
Initial proxy response: HTTP 200
Stopping assignment-specific frontend...
Upstream failure response: HTTP 502
Restarting assignment-specific frontend...
Frontend recovery response: HTTP 200

Overall verification: PASS
```

## Network isolation observations

- `docker inspect`: `rikkei-ss11-bai01-frontend` has `NetworkMode=container:a822cce01dc3a4fde7e026a55fcdf38a49bb32ae936a86f584c03bf64aa0a487` and `Ports=map[]` — no host port publication for port 3000.
- `rikkei-ss11-bai01-nginx` publishes `127.0.0.1:18080->80/tcp` only (loopback-only); host `ss -ltnp` shows `127.0.0.1:18080` bound by `rootlesskit`.
- Inside the shared namespace: `LISTEN 0.0.0.0:80` and `LISTEN 127.0.0.1:3000`.
- Existing unrelated Docker container `mam-flash-mssql` (`127.0.0.1:18103->1433/tcp`) remained running throughout; preflight host ports 80 and 3000 were free, and existing monitoring VM `rikkei-staging` was shut off and untouched.
