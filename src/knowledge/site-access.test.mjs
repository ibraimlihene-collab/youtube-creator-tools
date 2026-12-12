import { describe, test, expect } from "bun:test";
import { createHmac } from "node:crypto";
import {
  createSiteGate,
  ownerCookie,
  authenticated,
  safeNext,
  COOKIE,
  SESSION_MS,
} from "../../server/private-site.mjs";
import edge, { config } from "../../netlify/edge-functions/private-site.js";
const env = {
  KNOWLEDGE_OWNER_EMAIL: "owner@example.test",
  KNOWLEDGE_OWNER_PASSWORD: "fixture-only-not-a-production-password",
};
const now = 1900000000000;
const request = (path = "/", options = {}) =>
  new Request("https://site.example.test" + path, options);
const login = (values = {}, options = {}) =>
  request("/login", {
    method: "POST",
    headers: {
      origin: "https://site.example.test",
      "content-type": "application/x-www-form-urlencoded",
      ...options.headers,
    },
    body: new URLSearchParams({
      email: env.KNOWLEDGE_OWNER_EMAIL,
      password: env.KNOWLEDGE_OWNER_PASSWORD,
      ...values,
    }),
  });
const session = async () => (await ownerCookie(env, now)).split(";")[0];
describe("server-enforced owner-only website", () => {
  test("missing or weak configuration fails closed on pages, assets, APIs and the login page", async () => {
    for (const settings of [
      {},
      { ...env, KNOWLEDGE_OWNER_PASSWORD: "short" },
      { ...env, KNOWLEDGE_OWNER_EMAIL: "invalid" },
    ])
      for (const path of [
        "/",
        "/knowledge",
        "/login",
        "/src/main.tsx",
        "/data/private.json",
        "/.netlify/functions/knowledge-brain/status",
      ]) {
        const response = await createSiteGate()(request(path), settings, {
          now,
        });
        expect(response.status).toBe(503);
        expect(response.headers.get("cache-control")).toContain("no-store");
        expect(await response.text()).not.toContain(
          env.KNOWLEDGE_OWNER_PASSWORD,
        );
      }
  });
  test("anonymous HTML redirects to login preserving the application path", async () => {
    const response = await createSiteGate()(
      request("/knowledge/settings?tab=data", {
        headers: { accept: "text/html" },
      }),
      env,
      { now },
    );
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe(
      "/login?next=%2Fknowledge%2Fsettings%3Ftab%3Ddata",
    );
  });
  test("direct files, APIs, Range, HEAD and spoofed client auth cannot bypass the gate", async () => {
    for (const path of [
      "/assets/main.js",
      "/knowledge/aux-champs/original-fr.txt",
      "/knowledge-sw.js",
      "/api/knowledge-brain/state",
      "/.netlify/functions/knowledge-brain/state",
      "/@fs/etc/passwd",
    ]) {
      for (const method of ["GET", "HEAD"]) {
        const response = await createSiteGate()(
          request(path, {
            method,
            headers: {
              range: "bytes=0-100",
              authorization: "Bearer fake",
              cookie: "uko_brain=forged; isLoggedIn=true",
            },
          }),
          env,
          { now },
        );
        expect(response.status).toBe(401);
        expect(await response.text()).toBe("");
      }
    }
  });
  test("both login languages render locally without app scripts or third-party assets", async () => {
    for (const lang of ["ar", "fr"]) {
      const response = await createSiteGate()(
        request("/login?lang=" + lang),
        env,
        { now },
      );
      const html = await response.text();
      expect(response.status).toBe(200);
      expect(html).toContain(`lang="${lang}"`);
      expect(html).toContain(`dir="${lang === "ar" ? "rtl" : "ltr"}"`);
      expect(html).toContain("owner-login-form");
      expect(html).not.toContain("<script");
      expect(html).not.toContain("src=");
      expect(response.headers.get("content-security-policy")).toContain(
        "form-action 'self'",
      );
      expect(html).not.toContain(env.KNOWLEDGE_OWNER_EMAIL);
    }
  });
  test("only the configured email and password create a secure root-scoped cookie", async () => {
    const gate = createSiteGate();
    expect(
      (await gate(login({ email: "other@example.test" }), env, { now })).status,
    ).toBe(401);
    expect(
      (await gate(login({ password: "incorrect" }), env, { now })).status,
    ).toBe(401);
    const response = await gate(login({ next: "/knowledge/settings" }), env, {
      now,
    });
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("/knowledge/settings");
    const cookie = response.headers.get("set-cookie");
    for (const attribute of [
      COOKIE + "=",
      "HttpOnly",
      "Secure",
      "SameSite=Strict",
      "Path=/",
      "Max-Age=28800",
    ])
      expect(cookie).toContain(attribute);
    expect(cookie).not.toContain(env.KNOWLEDGE_OWNER_PASSWORD);
  });
  test("forged, expired, duplicate and credential-rotated sessions are refused", async () => {
    const cookie = await session(),
      req = request("/", { headers: { cookie } });
    expect(await authenticated(req, env, now)).toBe(true);
    expect(await authenticated(req, env, now + SESSION_MS + 1)).toBe(false);
    expect(
      await authenticated(
        req,
        {
          ...env,
          KNOWLEDGE_OWNER_PASSWORD: env.KNOWLEDGE_OWNER_PASSWORD + "changed",
        },
        now,
      ),
    ).toBe(false);
    expect(
      await authenticated(
        req,
        { ...env, KNOWLEDGE_OWNER_EMAIL: "changed@example.test" },
        now,
      ),
    ).toBe(false);
    expect(
      await authenticated(
        request("/", { headers: { cookie: cookie + "; " + cookie } }),
        env,
        now,
      ),
    ).toBe(false);
    expect(
      await authenticated(
        request("/", { headers: { cookie: cookie.slice(0, -3) + "bad" } }),
        env,
        now,
      ),
    ).toBe(false);
    expect(await createSiteGate()(req, env, { now })).toBeNull();
  });
  test("cross-origin login and logout and unsupported methods are refused", async () => {
    const gate = createSiteGate();
    expect(
      (
        await gate(
          login({}, { headers: { origin: "https://attacker.test" } }),
          env,
          { now },
        )
      ).status,
    ).toBe(403);
    expect(
      (await gate(request("/login", { method: "DELETE" }), env, { now }))
        .status,
    ).toBe(405);
    expect(
      (
        await gate(
          request("/logout", {
            method: "POST",
            headers: {
              origin: "https://attacker.test",
              cookie: await session(),
            },
          }),
          env,
          { now },
        )
      ).status,
    ).toBe(403);
  });
  test("oversized and non-form login bodies are rejected", async () => {
    const gate = createSiteGate();
    expect(
      (await gate(login({ password: "x".repeat(9000) }), env, { now })).status,
    ).toBe(400);
    expect(
      (
        await gate(
          request("/login", {
            method: "POST",
            headers: {
              origin: "https://site.example.test",
              "content-type": "application/json",
            },
            body: "{}",
          }),
          env,
          { now },
        )
      ).status,
    ).toBe(400);
  });
  test("login errors are generic and failed attempts are bounded per worker/IP", async () => {
    const gate = createSiteGate();
    for (let i = 0; i < 5; i++)
      expect(
        (
          await gate(login({ password: "wrong" }), env, {
            now,
            clientIp: "test-ip",
          })
        ).status,
      ).toBe(401);
    const response = await gate(login(), env, { now, clientIp: "test-ip" });
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("900");
    expect(
      (await gate(login(), env, { now: now + 900001, clientIp: "test-ip" }))
        .status,
    ).toBe(303);
  });
  test("next URLs cannot redirect to another host or inject HTML", async () => {
    for (const value of [
      "https://evil.test",
      "//evil.test",
      "/\\evil.test",
      "/\nLocation: evil",
      "/login",
      "/logout",
    ])
      expect(safeNext(value)).toBe("/knowledge");
    const response = await createSiteGate()(
      request(
        "/login?next=" +
          encodeURIComponent('/knowledge/\"><img src=x onerror=alert(1)>'),
      ),
      env,
      { now },
    );
    expect(await response.text()).not.toContain("<img");
    const logged = await createSiteGate()(login({ next: "//evil.test" }), env, {
      now,
    });
    expect(logged.headers.get("location")).toBe("/knowledge");
  });
  test("logout clears site and assistant cookies without deleting browser records", async () => {
    const response = await createSiteGate()(
      request("/logout", {
        method: "POST",
        headers: {
          cookie: await session(),
          origin: "https://site.example.test",
        },
      }),
      env,
      { now },
    );
    expect(response.status).toBe(303);
    expect(response.headers.getSetCookie()).toHaveLength(2);
    expect(response.headers.getSetCookie()[0]).toContain(COOKIE + "=;");
    expect(response.headers.getSetCookie()[1]).toContain("uko_brain=;");
    expect(response.headers.get("clear-site-data")).toBe('"cache"');
  });
  test("signed background dispatch retains its existing five-minute authorization", async () => {
    const headers = {
      "x-uko-job-at": String(now),
      "x-uko-job-signature": createHmac("sha256", env.KNOWLEDGE_OWNER_PASSWORD)
        .update("uko-background-job:" + now)
        .digest("hex"),
    };
    const job = request("/.netlify/functions/knowledge-brain-job-background", {
      method: "POST",
      headers,
    });
    expect(await createSiteGate()(job, env, { now })).toBeNull();
    expect(
      (await createSiteGate()(job, env, { now: now + 300001 })).status,
    ).toBe(401);
    expect(
      (
        await createSiteGate()(
          request("/.netlify/functions/knowledge-brain-job-background", {
            method: "POST",
          }),
          env,
          { now },
        )
      ).status,
    ).toBe(401);
  });
  test("Netlify gates before next, protects every path and prevents CDN caching", async () => {
    const previous = globalThis.Netlify;
    globalThis.Netlify = { env: { get: (name) => env[name] } };
    try {
      let calls = 0;
      const context = {
        ip: "test",
        next: async () => {
          calls++;
          return new Response("owner content", {
            headers: { "Cache-Control": "public, max-age=99999" },
          });
        },
      };
      expect((await edge(request("/private.txt"), context)).status).toBe(401);
      expect(calls).toBe(0);
      const result = await edge(
        request("/private.txt", {
          headers: { cookie: (await ownerCookie(env)).split(";")[0] },
        }),
        context,
      );
      expect(calls).toBe(1);
      expect(await result.text()).toBe("owner content");
      for (const name of [
        "Cache-Control",
        "CDN-Cache-Control",
        "Netlify-CDN-Cache-Control",
      ])
        expect(result.headers.get(name)).toContain("no-store");
      expect(config).toEqual({ path: "/*", onError: "fail" });
    } finally {
      globalThis.Netlify = previous;
    }
  });
});
