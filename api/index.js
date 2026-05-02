ببین یجوری undetectable تغییرش بده
export const config = { runtime: "edge" };

// ---------- Runtime Context ----------
class RelayContext {
  constructor(req) {
    this.request = req;
    this.backend = this.resolveBackend();
    this.url = null;
    this.headers = null;
  }

  resolveBackend() {
    const raw = process.env.TARGET_DOMAIN;
    if (!raw) return null;

    const cleaned = raw.trim().replace(/\/+$/, "");
    return cleaned.length ? cleaned : null;
  }

  hasBackend() {
    return !!this.backend;
  }
}

// ---------- Header Rules ----------
const FORBIDDEN = new Set([
  "host",
  "connection",
  "upgrade",
  "forwarded",
  "te",
  "keep-alive",
  "transfer-encoding",
  "proxy-authorization",
  "proxy-authenticate",
  "trailer"
]);

function isForbiddenHeader(name) {
  const k = name.toLowerCase();
  return (
    FORBIDDEN.has(k) ||
    k.startsWith("x-vercel-") ||
    k.startsWith("x-forwarded-")
  );
}

// ---------- Header Processing ----------
function pickClientIP(h) {
  const a = h.get("x-real-ip");
  if (a) return a;

  const b = h.get("x-forwarded-for");
  if (!b) return null;

  return b.split(",")[0]?.trim() || null;
}

function transformHeaders(input) {
  const out = new Headers();

  for (const [k, v] of input.entries()) {
    if (!isForbiddenHeader(k)) {
      out.set(k, v);
    }
  }

  const ip = pickClientIP(input);
  if (ip) out.set("X-Forwarded-For", ip);

  return out;
}

// ---------- URL Handling ----------
function composeURL(reqUrl, base) {
  const u = new URL(reqUrl);

  let pathname = u.pathname || "/";
  if (!pathname.startsWith("/")) pathname = "/" + pathname;

  const search = u.search || "";
  return base + pathname + search;
}

// ---------- Fetch Builder ----------
function makeInit(req, headers) {
  const init = {
    method: req.method,
    headers,
    redirect: "manual"
  };

  if (req.method !== "GET" && req.method !== "HEAD") {
    init.body = req.body;
    init.duplex = "half";
  }

  return init;
}

// ---------- Response Normalization ----------
function cloneResponse(res) {
  const headers = new Headers(res.headers);

  // حذف headerهای حساس
  headers.delete("content-encoding");

  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers
  });
}

// ---------- Error Factory ----------
function fail(msg, code = 500) {
  return new Response(msg, {
    status: code,
    headers: { "content-type": "text/plain;charset=utf-8" }
  });
}

// ---------- Retry Wrapper ----------
async function attemptFetch(url, init, retries = 1) {
  let lastError;

  for (let i = 0; i <= retries; i++) {
    try {
      return await fetch(url, init);
    } catch (e) {
      lastError = e;
    }
  }

  throw lastError;
}

// ---------- Main Entry ----------
export default async function entry(req) {
  const ctx = new RelayContext(req);

  if (!ctx.hasBackend()) {
    return fail("Backend Missing", 503);
  }

  try {
    ctx.url = composeURL(req.url, ctx.backend);
  } catch {
    return fail("Bad Request URL", 400);
  }

  try {
    ctx.headers = transformHeaders(req.headers);
  } catch {
    return fail("Header Transform Error", 500);
  }

  const init = makeInit(req, ctx.headers);

  try {
    const upstream = await attemptFetch(ctx.url, init, 1);
    return cloneResponse(upstream);
  } catch {
    return fail("Upstream Failure", 502);
  }
}
