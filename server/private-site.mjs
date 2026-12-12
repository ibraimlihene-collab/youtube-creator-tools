// Server-only access control, shared by Netlify Edge and Vite. Never import into the SPA.
export const COOKIE = "__Host-uko_site";
export const SESSION_MS = 8 * 60 * 60 * 1000;
const encoder = new TextEncoder();
const languages = {
  ar: {
    brand: "كون المعرفة",
    language: "لغة الدخول",
    private: "مساحة شخصية خاصة",
    title: "تسجيل دخول المالك",
    intro: "هذه المساحة محمية. سجّل الدخول للوصول إلى محتواها.",
    email: "البريد الإلكتروني",
    password: "كلمة المرور",
    submit: "دخول آمن",
    invalid: "تعذّر تسجيل الدخول. تحقّق من بياناتك.",
    limited: "محاولات كثيرة. حاول مجددًا بعد 15 دقيقة.",
    unavailable: "الوصول مغلق مؤقتًا",
    setup: "لم يكتمل إعداد الدخول الآمن. تبقى محتويات المساحة محجوبة.",
    logout: "قفل المساحة وتسجيل الخروج",
    logoutHelp: "ستبقى ملاحظاتك ونسختك المحلية محفوظة في هذا المتصفح.",
    return: "العودة إلى المساحة",
  },
  fr: {
    brand: "Univers du savoir",
    language: "Langue de connexion",
    private: "Espace personnel privé",
    title: "Connexion du propriétaire",
    intro: "Cet espace est protégé. Connectez-vous pour accéder à son contenu.",
    email: "Adresse e-mail",
    password: "Mot de passe",
    submit: "Se connecter",
    invalid: "Connexion impossible. Vérifiez vos identifiants.",
    limited: "Trop de tentatives. Réessayez dans 15 minutes.",
    unavailable: "Accès temporairement fermé",
    setup:
      "La connexion sécurisée doit être configurée. Le contenu reste inaccessible.",
    logout: "Verrouiller et se déconnecter",
    logoutHelp:
      "Vos notes et vos données locales restent enregistrées dans ce navigateur.",
    return: "Retour à mon espace",
  },
};
const escape = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const b64 = (bytes) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
const un64 = (text) =>
  Uint8Array.from(
    atob(
      text.replace(/-/g, "+").replace(/_/g, "/") +
        "=".repeat((4 - (text.length % 4)) % 4),
    ),
    (c) => c.charCodeAt(0),
  );
export function configured(env) {
  return (
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(env.KNOWLEDGE_OWNER_EMAIL || "") &&
    typeof env.KNOWLEDGE_OWNER_PASSWORD === "string" &&
    env.KNOWLEDGE_OWNER_PASSWORD.length >= 20
  );
}
export function privateHeaders(initial) {
  const headers = new Headers(initial);
  headers.set("Cache-Control", "private, no-store, max-age=0");
  headers.set("CDN-Cache-Control", "no-store");
  headers.set("Netlify-CDN-Cache-Control", "no-store");
  headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("X-Frame-Options", "DENY");
  headers.set("Referrer-Policy", "no-referrer");
  headers.append("Vary", "Cookie");
  return headers;
}
async function key(env) {
  return crypto.subtle.importKey(
    "raw",
    encoder.encode(env.KNOWLEDGE_OWNER_PASSWORD),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}
const sessionMessage = (expiry, env) =>
  encoder.encode(
    `uko-site:v1:${env.KNOWLEDGE_OWNER_EMAIL.toLowerCase()}:${expiry}`,
  );
export async function ownerCookie(env, now = Date.now()) {
  if (!configured(env)) throw new Error("Owner access is not configured");
  const expiry = String(now + SESSION_MS),
    mac = await crypto.subtle.sign(
      "HMAC",
      await key(env),
      sessionMessage(expiry, env),
    );
  return `${COOKIE}=v1.${expiry}.${b64(mac)}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${SESSION_MS / 1000}`;
}
export async function authenticated(request, env, now = Date.now()) {
  if (!configured(env)) return false;
  const matches = (request.headers.get("cookie") || "")
    .split(";")
    .map((s) => s.trim())
    .filter((s) => s.startsWith(COOKIE + "="));
  if (matches.length !== 1) return false;
  const token = matches[0].slice(COOKIE.length + 1),
    match = /^v1\.(\d{13})\.([A-Za-z0-9_-]{43})$/.exec(token);
  if (!match || Number(match[1]) <= now || Number(match[1]) > now + SESSION_MS)
    return false;
  try {
    return await crypto.subtle.verify(
      "HMAC",
      await key(env),
      un64(match[2]),
      sessionMessage(match[1], env),
    );
  } catch {
    return false;
  }
}
export function safeNext(value) {
  if (
    typeof value !== "string" ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    /[\\\u0000-\u0020]/.test(value) ||
    value.length > 2000
  )
    return "/knowledge";
  try {
    const url = new URL(value, "https://local.invalid");
    return url.origin === "https://local.invalid" &&
      !["/login", "/logout"].includes(url.pathname)
      ? url.pathname + url.search
      : "/knowledge";
  } catch {
    return "/knowledge";
  }
}
function page(
  url,
  { status = 200, error = "", unavailable = false, logout = false } = {},
) {
  const lang = url.searchParams.get("lang") === "fr" ? "fr" : "ar",
    t = languages[lang],
    next = safeNext(url.searchParams.get("next"));
  const nonce = b64(crypto.getRandomValues(new Uint8Array(18)));
  const headers = privateHeaders({
    "Content-Type": "text/html; charset=utf-8",
  });
  headers.set(
    "Content-Security-Policy",
    `default-src 'none'; style-src 'nonce-${nonce}'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`,
  );
  const link = (language) => {
    const u = new URL(url);
    u.searchParams.set("lang", language);
    return escape(u.pathname + u.search);
  };
  const content = unavailable
    ? `<p role="status">${t.setup}</p>`
    : logout
      ? `<p>${t.logoutHelp}</p><form method="post" action="/logout"><button>${t.logout}</button></form><a href="/knowledge">${t.return}</a>`
      : `<p>${t.intro}</p>${error ? `<p class="error" role="alert">${t[error]}</p>` : ""}<form method="post" action="/login?lang=${lang}" data-testid="owner-login-form"><input type="hidden" name="next" value="${escape(next)}"><label for="email">${t.email}</label><input id="email" name="email" type="email" autocomplete="username" maxlength="254" required dir="ltr"><label for="password">${t.password}</label><input id="password" name="password" type="password" autocomplete="current-password" maxlength="1000" required><button type="submit">${t.submit}</button></form>`;
  return new Response(
    `<!doctype html><html lang="${lang}" dir="${lang === "ar" ? "rtl" : "ltr"}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${unavailable ? t.unavailable : logout ? t.logout : t.title} · ${t.brand}</title><style nonce="${nonce}">*{box-sizing:border-box}body{margin:0;min-height:100dvh;display:grid;place-items:center;padding:24px;background:#f6f8f3;color:#25483d;font:16px/1.7 system-ui,sans-serif}main{width:100%;max-width:440px;padding:32px;background:white;border:1px solid #dce5d9;border-radius:18px;box-shadow:0 14px 60px #25483d0a}.brand{font-weight:700;font-size:20px}nav{display:flex;gap:16px;margin:24px 0}a{color:#356251}h1{font-size:25px;line-height:1.5;margin:8px 0}p{color:#60726c}label{display:block;margin-top:16px}input,button{font:inherit;width:100%;padding:11px 14px;border-radius:8px;border:1px solid #bccdc2}input{background:#fff;color:#183a2e}button{background:#356251;color:#fff;cursor:pointer;margin:24px 0 8px}a:focus-visible,input:focus-visible,button:focus-visible{outline:3px solid #bc9438;outline-offset:3px}.error{padding:10px;background:#fff0ec;color:#9a3527;border-radius:8px}</style></head><body><main data-testid="owner-access"><div class="brand">${t.brand}</div><nav aria-label="${t.language}"><a href="${link("ar")}" lang="ar">العربية</a><a href="${link("fr")}" lang="fr">Français</a></nav><p>${t.private}</p><h1>${unavailable ? t.unavailable : logout ? t.logout : t.title}</h1>${content}</main></body></html>`,
    { status, headers },
  );
}
function redirect(path, cookie) {
  const headers = privateHeaders({ Location: path });
  if (cookie) headers.set("Set-Cookie", cookie);
  return new Response(null, { status: 303, headers });
}
async function fields(request) {
  if (
    !(request.headers.get("content-type") || "").startsWith(
      "application/x-www-form-urlencoded",
    )
  )
    throw new Error("invalid");
  if (Number(request.headers.get("content-length")) > 8192)
    throw new Error("invalid");
  const reader = request.body?.getReader(),
    chunks = [];
  let length = 0;
  try {
    if (reader)
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        length += value.length;
        if (length > 8192) throw new Error("invalid");
        chunks.push(value);
      }
  } finally {
    if (reader) await reader.cancel().catch(() => {});
  }
  const bytes = new Uint8Array(length);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.length;
  }
  return new URLSearchParams(new TextDecoder().decode(bytes));
}
async function equal(a, b) {
  const [x, y] = await Promise.all(
    [a, b].map((s) => crypto.subtle.digest("SHA-256", encoder.encode(s))),
  );
  return (
    new Uint8Array(x).reduce(
      (difference, byte, i) => difference | (byte ^ new Uint8Array(y)[i]),
      0,
    ) === 0
  );
}
async function signedJob(request, env, now) {
  if (
    new URL(request.url).pathname !==
      "/.netlify/functions/knowledge-brain-job-background" ||
    request.method !== "POST"
  )
    return false;
  const stamp = request.headers.get("x-uko-job-at") || "",
    signature = request.headers.get("x-uko-job-signature") || "";
  if (
    !/^\d{13}$/.test(stamp) ||
    Math.abs(now - Number(stamp)) > 300000 ||
    !/^\w{64}$/.test(signature) ||
    !/^[a-f0-9]+$/.test(signature)
  )
    return false;
  const bytes = Uint8Array.from(signature.match(/../g), (s) => parseInt(s, 16));
  return crypto.subtle.verify(
    "HMAC",
    await key(env),
    bytes,
    encoder.encode("uko-background-job:" + stamp),
  );
}
export function createSiteGate() {
  const failures = new Map();
  return async function gate(
    request,
    env,
    { now = Date.now(), clientIp = "unknown" } = {},
  ) {
    const url = new URL(request.url),
      path = url.pathname;
    if (!configured(env)) return page(url, { status: 503, unavailable: true });
    if (await signedJob(request, env, now)) return null;
    const loggedIn = await authenticated(request, env, now);
    if (path === "/login") {
      if (request.method === "GET" || request.method === "HEAD")
        return loggedIn
          ? redirect(safeNext(url.searchParams.get("next")))
          : page(url);
      if (request.method !== "POST")
        return new Response(null, {
          status: 405,
          headers: privateHeaders({ Allow: "GET, HEAD, POST" }),
        });
      if (request.headers.get("origin") !== url.origin)
        return new Response(null, { status: 403, headers: privateHeaders() });
      for (const [ip, item] of failures)
        if (now - item.at >= 900000) failures.delete(ip);
      const bucket = failures.get(clientIp) || { count: 0, at: now };
      if (bucket.count >= 5 || failures.size >= 10000) {
        const response = page(url, { status: 429, error: "limited" });
        response.headers.set("Retry-After", "900");
        return response;
      }
      let form;
      try {
        form = await fields(request);
      } catch {
        return new Response(null, { status: 400, headers: privateHeaders() });
      }
      const email = form.get("email") || "",
        password = form.get("password") || "";
      const validEmail = await equal(
        email.trim().toLowerCase(),
        env.KNOWLEDGE_OWNER_EMAIL.toLowerCase(),
      );
      const validPassword = await equal(password, env.KNOWLEDGE_OWNER_PASSWORD);
      if (
        email.length > 254 ||
        password.length > 1000 ||
        form.getAll("email").length !== 1 ||
        form.getAll("password").length !== 1 ||
        !validEmail ||
        !validPassword
      ) {
        bucket.count++;
        failures.set(clientIp, bucket);
        return page(url, { status: 401, error: "invalid" });
      }
      failures.delete(clientIp);
      return redirect(safeNext(form.get("next")), await ownerCookie(env, now));
    }
    if (!loggedIn) {
      if (
        ["GET", "HEAD"].includes(request.method) &&
        (request.headers.get("accept") || "").includes("text/html")
      )
        return redirect(
          "/login?next=" + encodeURIComponent(url.pathname + url.search),
        );
      return new Response(null, { status: 401, headers: privateHeaders() });
    }
    if (path === "/logout") {
      if (request.method === "GET") return page(url, { logout: true });
      if (request.method !== "POST")
        return new Response(null, {
          status: 405,
          headers: privateHeaders({ Allow: "GET, POST" }),
        });
      if (request.headers.get("origin") !== url.origin)
        return new Response(null, { status: 403, headers: privateHeaders() });
      const response = redirect(
        "/login",
        `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`,
      );
      response.headers.append(
        "Set-Cookie",
        "uko_brain=; Path=/api/knowledge-brain; HttpOnly; Secure; SameSite=Strict; Max-Age=0",
      );
      response.headers.set("Clear-Site-Data", '"cache"');
      return response;
    }
    return null;
  };
}
