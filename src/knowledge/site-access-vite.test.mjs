import { test, expect } from "bun:test";
import { createServer } from "vite";
import { privateSitePreview } from "../../scripts/private-site-vite.mjs";

// Exercise the real Node HTTP adapter and Vite file serving, not just the gate.
test("Vite gates HTML and files, admits the owner and preserves logout cookies", async () => {
  const previous = {
    KNOWLEDGE_OWNER_EMAIL: process.env.KNOWLEDGE_OWNER_EMAIL,
    KNOWLEDGE_OWNER_PASSWORD: process.env.KNOWLEDGE_OWNER_PASSWORD,
  };
  const fixture = {
    email: "owner@example.test",
    password: "fixture-only-not-a-production-password",
  };
  let server;
  try {
    process.env.KNOWLEDGE_OWNER_EMAIL = fixture.email;
    process.env.KNOWLEDGE_OWNER_PASSWORD = fixture.password;
    server = await createServer({
      configFile: false,
      plugins: [privateSitePreview()],
      server: { host: "127.0.0.1", port: 0 },
      logLevel: "silent",
    });
    // The plugin snapshots configuration before restoring the process environment.
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    await server.listen();
    const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
    const get = (path, options = {}) =>
      fetch(origin + path, { redirect: "manual", ...options });
    const anonymous = await get("/knowledge/settings", {
      headers: { accept: "text/html" },
    });
    expect(anonymous.status).toBe(303);
    expect(anonymous.headers.get("location")).toBe(
      "/login?next=%2Fknowledge%2Fsettings",
    );
    for (const path of [
      "/src/main.tsx",
      "/knowledge-sw.js",
      "/api/knowledge-brain/status",
    ]) {
      expect((await get(path)).status).toBe(401);
    }
    const loginPage = await get("/login?lang=fr");
    expect(loginPage.status).toBe(200);
    expect(await loginPage.text()).toContain("Connexion du propriétaire");
    const loggedIn = await get("/login", {
      method: "POST",
      headers: { origin, "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ ...fixture, next: "/knowledge/settings" }),
    });
    expect(loggedIn.status).toBe(303);
    const cookie = loggedIn.headers.getSetCookie()[0].split(";")[0];
    for (const path of [
      "/knowledge/settings",
      "/src/main.tsx",
      "/knowledge-sw.js",
    ]) {
      const result = await get(path, { headers: { cookie } });
      expect(result.status).toBe(200);
      expect(result.headers.get("cache-control")).toContain("no-store");
      expect(result.headers.get("netlify-cdn-cache-control")).toBe("no-store");
      expect((await result.text()).length).toBeGreaterThan(20);
    }
    const logout = await get("/logout", {
      method: "POST",
      headers: { origin, cookie },
    });
    expect(logout.status).toBe(303);
    expect(logout.headers.getSetCookie()).toHaveLength(2);
    expect(
      logout.headers
        .getSetCookie()
        .every((value) => value.includes("Max-Age=0")),
    ).toBe(true);
    expect(logout.headers.get("clear-site-data")).toBe('"cache"');
    expect((await get("/knowledge/settings")).status).toBe(401);
  } finally {
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    await server?.close();
  }
});
