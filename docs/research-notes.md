# Official Documentation Research Notes — Nginx Reverse Proxy

Exercise: `md05_ss11_bai_01` (Module 05 / Session 11 / Exercise 01)
Research date: 2026-12-26

## Official references consulted

| Source | URL | Key topics |
|---|---|---|
| Nginx Beginner's Guide | https://nginx.org/en/docs/beginners_guide.html | Configuration structure (`main`, `events`, `http`, `server`, `location`), simple proxy server setup, `nginx -s reload`, logs |
| `ngx_http_proxy_module` | https://nginx.org/en/docs/http/ngx_http_proxy_module.html | `proxy_pass`, URI preservation, `proxy_http_version`, `proxy_set_header`, `proxy_connect_timeout`, `proxy_read_timeout`, `proxy_next_upstream` |
| `ngx_http_core_module` | https://nginx.org/en/docs/http/ngx_http_core_module.html | `listen`, `default_server`, `server_name`, `location` prefix matching, `error_page` |
| NGINX Admin Guide — Reverse Proxy | https://docs.nginx.com/nginx/admin-guide/web-server/reverse-proxy/ | Reverse proxy definition, 3-step proxying flow, passing request headers, default `Host` / `Connection` rewriting |
| Docker Compose — Services | https://docs.docker.com/reference/compose-file/services/ | `container_name`, `build`, `depends_on`, bind mounts, service lifecycle |
| Docker Hub — Official `nginx` image | https://hub.docker.com/_/nginx | Verified tags, `/etc/nginx/conf.d/default.conf` layout, entrypoint behavior |

## Findings

### 1. Purpose of a reverse proxy and difference from a forward proxy

From the NGINX Admin Guide: proxying means receiving a request, sending it to a proxied server, fetching the response, and returning it to the client. A **reverse proxy** terminates client-facing requests on behalf of backend/application servers (the client is unaware of the internal upstream address). A **forward proxy** acts on behalf of clients to reach arbitrary external destinations (typically requiring client configuration). In this exercise Nginx is the reverse proxy for an internal frontend on `localhost:3000`.

### 2. Configuration structure (`server` block)

Per the Beginner's Guide, `server` lives inside `http`, and `location` lives inside `server`. Nginx selects a `server` by listening address/port and `server_name`, then matches the normalized request URI against `location` prefixes (longest prefix wins). A `server` block thus defines a virtual host.

### 3. `listen`

`listen 80 default_server;` instructs Nginx to accept HTTP connections on TCP port 80 on all interfaces and to be the default server for that address/port pair. Per `ngx_http_core_module`, if `listen` were omitted Nginx would use `*:80` when running privileged (or `*:8000` otherwise). `default_server` guarantees this block handles requests whose `Host` header matches no other server name.

### 4. `server_name`

`server_name _;` is the conventional catch-all, non-domain server name used with `default_server`. Because there is only one server block in this assignment, every HTTP request arriving on port 80 selects it regardless of the `Host` header.

### 5. `location /`

`location /` is the shortest prefix location, so it matches every request URI not claimed by a more specific location. Since no other `location` blocks exist, all paths (`/`, `/health`, `/products`, `/assets/*`) and their query strings are forwarded to the upstream.

### 6. `proxy_pass`, URI preservation and IPv4 loopback

`proxy_pass http://127.0.0.1:3000;` specifies the HTTP protocol and upstream address, **without a URI suffix**. Per `ngx_http_proxy_module`, when `proxy_pass` has no URI component, the full normalized request URI (including path and query string) is passed to the upstream unchanged. There is no rewrite and no trailing-slash replacement.

`127.0.0.1` is the explicit IPv4 loopback form of `localhost`. Using it avoids ambiguity when `localhost` resolves to both `::1` (IPv6) and `127.0.0.1` (IPv4) while the frontend binds only to IPv4 loopback. It satisfies the assignment's `localhost:3000` requirement because both refer to the same loopback interface inside the shared network namespace.

### 7. Reverse proxying is not an HTTP redirect

A redirect (`301`/`302` with a `Location` header) tells the client to contact a different address. `proxy_pass` performs server-side forwarding: the client keeps talking to Nginx on port 80, never receives a redirect to port 3000, and the internal upstream address remains hidden. `proxy_redirect` only rewrites `Location`/`Refresh` headers if the upstream itself emits a redirect.

### 8. Forwarded HTTP headers

Per the Admin Guide, by default Nginx rewrites `Host` to `$proxy_host` and sets `Connection: close` on proxied requests. Using `proxy_set_header` restores intended client information:

| Directive | Purpose |
|---|---|
| `proxy_http_version 1.1` | Uses HTTP/1.1 for upstream communication (keepalive-compatible; default became 1.1 in Nginx 1.29.7, explicit for clarity and older versions) |
| `Host $host` | Preserves the client-facing host name for the upstream |
| `X-Real-IP $remote_addr` | Passes the immediate peer IP observed by Nginx |
| `X-Forwarded-For $proxy_add_x_forwarded_for` | Appends the client IP to any existing forwarding chain |
| `X-Forwarded-Proto $scheme` | Indicates `http` or `https` used by the client-facing request |

Forwarded headers are informational metadata, **not authentication or encryption**. An application must only trust them when the request arrives through an appropriately configured, trusted reverse proxy (otherwise a client could spoof them).

### 9. How Nginx reports an unavailable upstream

When the upstream listening socket is absent, `connect()` fails with `ECONNREFUSED` (errno 111). Nginx logs at `error` level:

```text
connect() failed (111: Connection refused) while connecting to upstream, ...
```

and returns **HTTP 502 Bad Gateway** to the client. No custom `error_page` is used; the status comes directly from the genuine upstream connection failure.

### 10. HTTP 502 vs HTTP 504

| Status | Meaning in this architecture |
|---|---|
| `502 Bad Gateway` | Nginx cannot obtain a valid response from the upstream — e.g. connection refused when the app is stopped, or invalid/empty response (`proxy_next_upstream error`, `invalid_header`) |
| `504 Gateway Timeout` | The upstream accepted the connection but did not respond within `proxy_read_timeout` (default 60s) or `proxy_connect_timeout` (default 60s) |

A stopped application with a closed listening socket produces 502; an unresponsive or hung application can produce 504. Not every upstream failure yields 502.

### 11. Validating Nginx configuration (`nginx -t`)

`nginx -t` parses the main configuration and all included files, checks directive syntax and referenced files, then reports:

```text
nginx: the configuration file /etc/nginx/nginx.conf syntax is ok
nginx: configuration file /etc/nginx/nginx.conf test is successful
```

Configuration changes only take effect on reload (`nginx -s reload` / `systemctl reload nginx`) or restart; validation is always performed before reload. `nginx -T` additionally prints the effective parsed configuration, useful for auditing the active `server` block.

### 12. Deployment layout differences

- **Ubuntu/Debian native Nginx packages**: main file `/etc/nginx/nginx.conf` includes `/etc/nginx/sites-enabled/*`; the default virtual host is typically `/etc/nginx/sites-available/default` symlinked into `/etc/nginx/sites-enabled/default`.
- **Official Nginx Docker image**: `/etc/nginx/nginx.conf` includes `/etc/nginx/conf.d/*.conf`; mounting the server block at `/etc/nginx/conf.d/default.conf` replaces the image's default site.

These two paths are not interchangeable. This exercise supplies `nginx/default.conf` for the container and `nginx/sites-available/default` as an installation-ready Ubuntu VPS example.
