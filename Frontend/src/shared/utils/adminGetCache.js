const MAX_CLIENT_CACHE_ENTRIES = 250;
const clientCache = new Map();
const inflightRequests = new Map();

const SKIP_CACHE_RE =
  /\/(bulk-template|bulk-export|menu-pdf|download-menu-pdf|invoice|bulk-upload|check-phone|check-email|geocode|reverse-geocode|geocode-place|live|ongoing|sos|telemetry|status)(\/|\?|$)/i;
const MASTER_TTL_RE =
  /\/(zones|categories|vehicle-types|settings|commissions|banners|faqs|faq-categories|preferences|goods-types|airports|service-locations|payment-methods|general-settings|delivery-settings|fee-settings|peak-hour-rules|display-order|permissions|admin-management|offer-banners|offer-sections|home-tiles|experience)(\/|\?|$)/i;
const STATS_TTL_RE =
  /\/(dashboard|dashboard-stats|stats|analytics|reports|finance|summary|activity-summary)(\/|\?|$)/i;

function isAdminApiUrl(url = "") {
  const u = String(url || "").toLowerCase();
  return (
    u.includes("/food/admin/") ||
    u.includes("/quick-commerce/admin/") ||
    u.includes("/taxi/admin/") ||
    u.startsWith("/admin/") ||
    u.includes("/admin/")
  );
}

function getModulePrefix(url = "") {
  const u = String(url || "").toLowerCase();
  if (u.includes("/quick-commerce/admin")) return "qc";
  if (u.includes("/taxi/admin")) return "taxi";
  if (u.includes("/food/admin")) return "food";
  return "admin";
}

function stableParamsKey(params) {
  if (!params || typeof params !== "object") return "";
  const keys = Object.keys(params)
    .filter((k) => params[k] !== undefined && params[k] !== null && params[k] !== "")
    .sort();
  if (!keys.length) return "";
  return keys.map((k) => `${k}=${JSON.stringify(params[k])}`).join("&");
}

function getTtlMs(url = "") {
  if (MASTER_TTL_RE.test(url)) return 90_000;
  if (STATS_TTL_RE.test(url)) return 25_000;
  return 15_000;
}

function pruneCache() {
  const now = Date.now();
  for (const [k, entry] of clientCache.entries()) {
    if (!entry || entry.expiresAt <= now) clientCache.delete(k);
  }
  if (clientCache.size <= MAX_CLIENT_CACHE_ENTRIES) return;
  const overflow = clientCache.size - MAX_CLIENT_CACHE_ENTRIES;
  const iter = clientCache.keys();
  for (let i = 0; i < overflow; i += 1) {
    const next = iter.next();
    if (next.done) break;
    clientCache.delete(next.value);
  }
}

export function invalidateAdminClientCache(modulePrefix = "") {
  if (!modulePrefix) {
    clientCache.clear();
    return;
  }
  for (const key of clientCache.keys()) {
    if (key.startsWith(`${modulePrefix}:`) || modulePrefix === "admin") {
      clientCache.delete(key);
    }
  }
}

/**
 * Wraps an Axios instance so Admin GET requests use short-TTL client caching +
 * in-flight deduplication, and any Admin write (POST/PUT/PATCH/DELETE) clears
 * that module's cached GET entries immediately.
 */
export function attachAdminGetCache(axiosInstance) {
  if (!axiosInstance || axiosInstance.__adminCacheAttached) return axiosInstance;
  axiosInstance.__adminCacheAttached = true;

  const rawGet = axiosInstance.get.bind(axiosInstance);
  axiosInstance.get = (url, config = {}) => {
    const urlStr = String(url || "");
    const responseType = String(config?.responseType || "").toLowerCase();
    const noCache =
      Boolean(config?.signal) ||
      config?.noCache === true ||
      config?.params?.nocache === "1" ||
      config?.headers?.["x-no-cache"] === "true" ||
      responseType === "blob" ||
      responseType === "arraybuffer";

    if (noCache || !isAdminApiUrl(urlStr) || SKIP_CACHE_RE.test(urlStr)) {
      return rawGet(url, config);
    }

    const mod = getModulePrefix(urlStr);
    const paramStr = stableParamsKey(config?.params);
    const cacheKey = `${mod}:${urlStr}?${paramStr}`;
    const now = Date.now();

    const hit = clientCache.get(cacheKey);
    if (hit && hit.expiresAt > now) {
      return Promise.resolve(hit.response);
    }

    const pending = inflightRequests.get(cacheKey);
    if (pending) {
      return pending;
    }

    const reqPromise = rawGet(url, config)
      .then((res) => {
        if (res && res.status >= 200 && res.status < 300) {
          pruneCache();
          clientCache.set(cacheKey, {
            response: res,
            expiresAt: Date.now() + getTtlMs(urlStr),
          });
        }
        return res;
      })
      .finally(() => {
        inflightRequests.delete(cacheKey);
      });

    inflightRequests.set(cacheKey, reqPromise);
    return reqPromise;
  };

  for (const method of ["post", "put", "patch", "delete"]) {
    const rawMethod = axiosInstance[method].bind(axiosInstance);
    axiosInstance[method] = (url, ...args) => {
      const urlStr = String(url || "");
      return rawMethod(url, ...args).then((res) => {
        if (isAdminApiUrl(urlStr)) {
          invalidateAdminClientCache(getModulePrefix(urlStr));
        }
        return res;
      });
    };
  }

  return axiosInstance;
}
