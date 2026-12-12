import { createSiteGate, privateHeaders } from "../../server/private-site.mjs";
const gate = createSiteGate();
export default async function privateSite(request, context) {
  const env = {
    KNOWLEDGE_OWNER_EMAIL: globalThis.Netlify?.env.get("KNOWLEDGE_OWNER_EMAIL"),
    KNOWLEDGE_OWNER_PASSWORD: globalThis.Netlify?.env.get(
      "KNOWLEDGE_OWNER_PASSWORD",
    ),
  };
  const denied = await gate(request, env, {
    clientIp: context.ip || "unknown",
  });
  if (denied) return denied;
  const response = await context.next();
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: privateHeaders(response.headers),
  });
}
// Authentication failures must never fall through to public static content.
export const config = { path: "/*", onError: "fail" };
