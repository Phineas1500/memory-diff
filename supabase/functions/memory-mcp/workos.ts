import { decodeJwt } from "npm:jose@6.3.1";
import { uuid } from "./oauth.ts";

const requestId = /^(?:ext_auth_)?[0-9A-HJKMNP-TV-Z]{26}$/i;

type CompletionConfig = {
  supabaseUrl: string;
  anonKey: string;
  issuer: string;
  appOrigin: string;
  workosKey: string;
};

export function createWorkosCompletion(config: CompletionConfig, send = fetch) {
  const origin = new URL(config.appOrigin);
  if (origin.protocol !== "https:" || origin.origin !== config.appOrigin) {
    throw new Error("Expected the exact HTTPS origin of the Diffy dashboard");
  }
  return async (request: Request) => {
    if (request.headers.get("Origin") !== config.appOrigin) return new Response(null, { status: 403 });
    const headers = {
      "Access-Control-Allow-Origin": config.appOrigin,
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "authorization, content-type",
      "Cache-Control": "no-store",
      "Vary": "Origin",
    };
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    if (request.method !== "POST") return new Response(null, { status: 405, headers });
    const token = request.headers.get("Authorization")?.match(/^Bearer (\S+)$/i)?.[1];
    const timeout = () => AbortSignal.timeout(8_000);
    try {
      if (!token || token.length > 8192) return new Response(null, { status: 401, headers });
      // These claims select a direct-session token. The Auth server validates its signature below.
      const claims = decodeJwt(token);
      if (claims.iss !== `${config.supabaseUrl}/auth/v1` || claims.aud !== "authenticated" ||
          claims.role !== "authenticated" || Object.hasOwn(claims, "client_id") ||
          claims.is_anonymous !== false || typeof claims.sub !== "string" || !uuid.test(claims.sub)) {
        return new Response(null, { status: 401, headers });
      }
      const { external_auth_id: id } = await request.json().catch(() => ({})) ?? {};
      if (typeof id !== "string" || !requestId.test(id)) return new Response(null, { status: 400, headers });
      const identity = await send(`${config.supabaseUrl}/auth/v1/user`, {
        headers: { apikey: config.anonKey, Authorization: `Bearer ${token}` },
        signal: timeout(),
      });
      if (!identity.ok) return new Response(null, { status: 401, headers });
      const user = await identity.json();
      if (user.id !== claims.sub || !user.email_confirmed_at || typeof user.email !== "string" || !user.email) {
        return new Response(null, { status: 403, headers });
      }

      const completed = await send("https://api.workos.com/authkit/oauth2/complete", {
        method: "POST",
        headers: { Authorization: `Bearer ${config.workosKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ external_auth_id: id, user: { id: user.id, email: user.email } }),
        signal: timeout(),
      });
      if (!completed.ok) return new Response(null, { status: completed.status === 400 ? 400 : 502, headers });
      const { redirect_uri } = await completed.json();
      const next = new URL(redirect_uri);
      if (next.origin !== config.issuer || next.username || next.password || next.hash) {
        return new Response(null, { status: 502, headers });
      }
      return Response.json({ redirect: next.href }, { headers });
    } catch {
      return new Response(null, { status: 502, headers });
    }
  };
}
