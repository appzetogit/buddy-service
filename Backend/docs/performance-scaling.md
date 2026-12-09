# Performance & scaling (Food + Quick Commerce + Taxi)

Why: the JMeter test of 2026-12-05 (`Backend/loadtest/Buddy-JMeter-Load-Test-Report.pdf`) showed one Node process (one CPU core) was the bottleneck: ~245 req/s ceiling, p95 7 s at 1000 users, MongoDB almost idle.

## What changed (2026-12-05)

| # | Change | Where | Effect |
|---|---|---|---|
| 1 | **API pool**: `Buddy-service-api`, pm2 *cluster*, 3 instances on port 9100, `API_ONLY=true` | `server.js` (`startApiOnly`), `ecosystem.config.cjs` | 3 more cores for public reads. API-only = no Socket.IO, no Taxi dispatch/surge loops, no watchdogs/queues, so it can be scaled without running background jobs twice. |
| 2 | **nginx routing**: only idempotent public GETs go to the pool, everything else (login, orders, payments, Socket.IO, Taxi, rider apps) stays on the main process (9000) | `ops/nginx/buddy-perf.conf` (`map $buddy_upstream`) | Zero risk for stateful flows. |
| 3 | **nginx keep-alive** to Node (`keepalive`, `Connection ""`) | `ops/nginx/*.conf` | Before, nginx opened a new TCP connection to Node for every request. |
| 4 | **gzip in nginx** (`gzip_types application/json ...`) + `NODE_COMPRESSION=false` | `ops/nginx/buddy-perf.conf`, `src/app.js` | JSON was compressed inside the single Node thread; now C code in nginx does it. |
| 5 | **Quiet logging**: in production only failed (>=400) / slow (>=1 s) requests are logged (`LOG_ALL_REQUESTS=true` restores everything) | `src/app.js` (morgan), `middleware/responseTimeLogger.js` | There were 2-3 synchronous log lines per request (92 MB pm2 log). |
| 6 | **Quick Commerce public catalog cache** (bootstrap, home, categories, products, product detail, stores, store detail, business-categories, delivery-options, offers, hero/experience, zones, billing, tips): Redis, 30-300 s, `qc_*` keys | `quick-commerce/routes/quick-commerce.routes.js` | QC had no server cache - each user hit MongoDB. |
| 7 | **Cache key rounds lat/lng to 3 decimals (~110 m)** for QC and the Food restaurants / public-foods lists | `middleware/cache.js` (`roundCoords`) | GPS jitter no longer makes every request a cache miss. Distances in a cached answer can be off by up to ~100 m. |
| 8 | **Cache hit sends the stored JSON text as-is** (no `JSON.parse` + `JSON.stringify`) | `middleware/cache.js` | A hit on a 100 KB list was dominated by parse+stringify. |
| 9 | **Auto-invalidation**: any successful POST/PUT/PATCH/DELETE under `/quick-commerce/admin` or `/seller` clears `qc_*` (debounced 3 s) | `invalidateCacheOnWrite` in `routes/index.js` | Admin edits (cards, prices, categories) show up immediately instead of after the TTL. Stock changes from orders can be up to 30 s stale; the order itself re-checks stock. |
| 11 | Cache single-flight (concurrent misses share one computation), Mongo pool 10→50, no autoIndex on the API pool, 10 s auth active-status cache, socket location throttle-first + 60 s assignment cache, no morgan in production | `cache.js`, `db.js`, `auth.middleware.js`, `socket.js`, `app.js` | Less DB and CPU per request; deactivated accounts are locked out within ~10 s. |
| 10 | nginx: `worker_connections 4096`, `worker_rlimit_nofile 30000`, `/assets/` cached 30 d `immutable` | `/etc/nginx/nginx.conf`, site conf | Headroom for several thousand connections, faster repeat page loads. |

Taxi public reads (`/taxi/users/bootstrap|app-modules|vehicle-types|landing-content|banners|goods-types|intercity-packages|cancellation-reasons|legal-content|zones|service-locations`, `/taxi/user-home-management`) also use the pool. Taxi **realtime** (booking, dispatch, driver sockets, surge) is deliberately NOT scaled out - see "Not scaled yet".

## How to operate
```bash
pm2 ls                                   # Buddy-service-api x3, Buddy-service-backend, workers
pm2 reload Buddy-service-api             # zero-downtime restart of the pool after a deploy
pm2 scale Buddy-service-api 3            # change pool size (use CPU cores - 1)
nginx -t && systemctl reload nginx       # after editing the nginx files
```
Deploy checklist: `git pull` -> `cd Frontend && npx vite build` -> copy `dist/` to `/var/www/Buddy-service` -> `pm2 reload Buddy-service-api` -> `pm2 restart Buddy-service-backend`.

nginx files live in `Backend/ops/nginx/` (copy to `/etc/nginx/conf.d/buddy-perf.conf` and `/etc/nginx/sites-enabled/Buddy-service.conf`). Backups of the old config: `/root/nginx-backup-<timestamp>/` (the latest name is in `/root/nginx-backup-latest`).

**Rollback** (any time): `cp /root/nginx-backup-<ts>/Buddy-service.conf /etc/nginx/sites-enabled/ && rm /etc/nginx/conf.d/buddy-perf.conf && nginx -t && systemctl reload nginx` (all traffic goes back to port 9000), then optionally `pm2 stop Buddy-service-api`.

## Rate limit note
`express-rate-limit` keeps its counters in each process's memory, so with the pool the effective per-IP limit is the configured value per instance. Default 2500 / 15 min / IP is low for mobile carriers (many users behind one IP) - raise `RATE_LIMIT_MAX` or key the limiter on the user/device.

## Not scaled yet (needs code changes, not just config)
* **Main process is still single**: login/OTP, orders, payments, wallet, rider/restaurant live APIs. To cluster it: (a) confirm Socket.IO uses the Redis adapter + sticky sessions, (b) move the `setInterval` jobs in `server.js` (offer expiry, FSSAI, scheduled alerts, stuck-order watchdog) behind a Redis lock or into a worker, (c) make nginx `ip_hash`/sticky for `/socket.io/`.
* **Taxi dispatch** keeps `activeDispatches` and timers in process memory (`dispatchService.js`), the surge engine and scheduled-ride reminders are per-process loops. They must stay on ONE process until the dispatch state is moved to Redis/Mongo.
* Food menu/restaurant data is cached by exact URL for 120-600 s; very personalised endpoints (`/food/user/*`, orders, cart) are intentionally not cached.

## Update 2026-12-09 (scale pass 2)
* **nginx**: HTTP/2 on (`listen 443 ssl http2`); rider-app poll GETs (`food/delivery/orders/(available|active)`, `taxi/delivery/rides/(available|current|scheduled)`, `quick-commerce/delivery/orders/(available|current)`) now go to the API pool (pure Mongo reads). They were the biggest traffic in the access log.
* **Redis**: left on `noeviction` (BullMQ requires it; a `volatile-lru` trial was reverted because BullMQ logs a warning on every connect). Only ~4 MB is used, all cache keys have a TTL.
* **sysctl** (`/etc/sysctl.d/99-buddy-perf.conf`): `tcp_max_syn_backlog=8192`, `netdev_max_backlog=5000`, `swappiness=10`, `tcp_tw_reuse=1`.
* **Mongo indexes** for the rider poll, watchdogs, restaurant list, COD sweeps (Food/QC/Taxi).
* **Watchdog re-entrancy guard** (`server.js`), **duplicate-order guard** (`middleware/orderDedupe.js`, 5 s, Redis), rate limit public floor 10000 / 15 min / IP, rider presence writes throttled to 25 s.
* **Frontend**: slower safety-net polls, gentler socket reconnects (2-30 s jittered), vendor chunks (react/firebase/maps/motion), 44 big PNGs recompressed in place (same names, same size in pixels).
* Backups of the old server config: `/root/opt-backup-1796808914/` (nginx site, buddy-perf.conf, redis.conf).
* Still single: the main process (writes, sockets, Taxi dispatch). Clustering it needs Redis locks on the `server.js` watchdogs and Taxi dispatch state moved off process memory.

## Update 2026-12-09 (pass 3)
* Taxi driver location tick: ride access is re-checked in Mongo at most every 15 s per socket+ride; the Redis rate-limit is one round trip (`MULTI INCR / PEXPIRE NX / PTTL`).
* `server.js` timer jobs run under a Redis lock (`utils/redisLock.js`) so the same job cannot run twice if the main process is ever cloned.
* Dispatch reads the online riders once per 3 s and shares it between orders placed in that window (`loadOnlineRiders`).
* Frontend `apiClient`: identical concurrent GETs share one request; after a 429, GETs wait out a jittered cool-down (max 15 s).
* nginx pool also serves `quick-commerce/delivery/returns/(available|current)`.
* Known issue seen in the logs: Google *Directions* (legacy) API returns REQUEST_DENIED for the key, so road distance falls back; enable Directions/Routes API for the key in Google Cloud.
