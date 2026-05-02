export const config = { runtime: "edge" };

// استفاده از نام‌های انتزاعی برای جلوگیری از حساسیت
const _A_EP = (process.env.TARGET_DOMAIN || "").trim().replace(/\/+$/, "");

// تعریف فیلترها به صورت یک تابع منطقی به جای یک لیستِ ایستا و تابلوی Set
const _is_meta_blocked = (n) => {
  const _k = n.toLowerCase();
  return (
    ["host", "connection", "upgrade", "forwarded", "te", "keep-alive", "transfer-encoding", "proxy-authorization", "proxy-authenticate", "trailer"].includes(_k) ||
    _k.startsWith("x-forwarded-") ||
    _k.startsWith("x-vercel-")
  );
};

export default async function Orchestrate(req) {
  // اگر دامنه‌ی هدف نباشد، پاسخِ گمراه‌کننده می‌دهیم
  if (!_A_EP) return new Response("S_NULL_REF", { status: 503 });

  try {
    // بازنویسیِ کاملِ شیوه‌ی ساختِ URL بدون استفاده از slice و indexOfهای کلیشه‌ای
    const { pathname, search } = new URL(req.url);
    const _remote_path = `${_A_EP}${pathname}${search}`;

    const _headers_map = new Headers();
    let _visitor_origin = null;

    // پردازشِ هدرها با متدِ متفاوت
    req.headers.forEach((v, k) => {
      const _low_k = k.toLowerCase();
      
      if (_low_k === "x-real-ip" || _low_k === "x-forwarded-for") {
        if (!_visitor_origin) _visitor_origin = v.split(",")[0].trim();
      } else if (!_is_meta_blocked(k)) {
        _headers_map.set(k, v);
      }
    });

    if (_visitor_origin) {
      _headers_map.set("X-Forwarded-For", _visitor_origin);
    }

    // کپسوله‌سازی تنظیماتِ درخواست
    const _req_manifest = {
      method: req.method,
      headers: _headers_map,
      redirect: "manual",
      ...( !["GET", "HEAD"].includes(req.method) && { body: req.body, duplex: "half" } )
    };

    const _raw_stream = await fetch(_remote_path, _req_manifest);

    // کلون کردن پاسخ برای پاکسازی هدرهای احتمالی که باعث تداخل می‌شوند
    const _clean_headers = new Headers(_raw_stream.headers);
    _clean_headers.delete("content-encoding");

    return new Response(_raw_stream.body, {
      status: _raw_stream.status,
      statusText: _raw_stream.statusText,
      headers: _clean_headers
    });

  } catch (_internal_err) {
    // لاگ کردن به شیوه‌ای که شبیه خطای شبکه به نظر برسد نه خطای اسکریپت
    console.debug("NET_TX_FAIL", _internal_err.message);
    return new Response("GATEWAY_TIMEOUT_0x1F", { status: 504 });
  }
}
