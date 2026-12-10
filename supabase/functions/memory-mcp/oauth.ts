import { createRemoteJWKSet, jwtVerify } from "npm:jose@6.3.1";

type OAuthConfig = {
  issuer: string;
  resource: string;
  clientId: string;
};

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function canonicalHttpsUrl(value: string): URL {
  const url = new URL(value);
  if (url.protocol !== "https:" || url.username || url.password ||
      url.search || url.hash || url.pathname.endsWith("/") || url.href !== value) {
    throw new Error("Expected a canonical HTTPS OAuth endpoint");
  }
  return url;
}

export function oauthConfigFromEnv(read: (key: string) => string | undefined) {
  if (read("DIFFY_MCP_OAUTH_ENABLED") !== "true") return null;

  const issuer = read("DIFFY_MCP_OAUTH_ISSUER") ?? "";
  const resource = read("DIFFY_MCP_OAUTH_RESOURCE") ?? "";
  const clientId = read("DIFFY_MCP_OAUTH_CLIENT_ID") ?? "";
  const issuerURL = canonicalHttpsUrl(issuer);
  const resourceURL = canonicalHttpsUrl(resource);

  if (issuerURL.pathname !== "/auth/v1" ||
      resourceURL.pathname !== "/functions/v1/memory-mcp/oauth" ||
      !uuid.test(clientId)) {
    throw new Error("Diffy OAuth MCP requires a Supabase issuer, resource URL, and registered client ID");
  }
  return { issuer, resource, clientId };
}

export function isOAuthPath(pathname: string) {
  return pathname === "/memory-mcp/oauth" ||
    pathname.startsWith("/memory-mcp/oauth/") ||
    pathname === "/functions/v1/memory-mcp/oauth" ||
    pathname.startsWith("/functions/v1/memory-mcp/oauth/");
}

export function createOAuthRoute(
  config: OAuthConfig,
  handle: (request: Request, token: string) => Promise<Response>,
  // Used by offline tests to supply a local key set.
  jwks: Parameters<typeof jwtVerify>[1] = createRemoteJWKSet(
    new URL(`${config.issuer}/.well-known/jwks.json`),
  ),
) {
  const metadataUrl = `${config.resource}/oauth-protected-resource`;
  const challenge = { "WWW-Authenticate": `Bearer resource_metadata="${metadataUrl}"` };
  return async (request: Request) => {
    const path = new URL(request.url).pathname;
    if (!isOAuthPath(path)) return new Response("Not found", { status: 404 });

    if (path.endsWith("/oauth/oauth-protected-resource")) {
      const headers = {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, OPTIONS",
      };
      if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
      if (request.method !== "GET") return new Response("Method not allowed", { status: 405, headers });
      return Response.json({
        resource: config.resource,
        authorization_servers: [config.issuer],
        bearer_methods_supported: ["header"],
      }, { headers });
    }
    if (!path.endsWith("/memory-mcp/oauth")) return new Response("Not found", { status: 404 });
    if (request.headers.has("Origin")) {
      return new Response("Browser origins are unsupported", { status: 403 });
    }

    const token = request.headers.get("Authorization")?.match(/^Bearer (\S+)$/i)?.[1];
    if (!token) return new Response("Connect a Diffy account", { status: 401, headers: challenge });

    try {
      const { payload } = await jwtVerify(token, jwks, {
        algorithms: ["ES256", "RS256"],
        issuer: config.issuer,
        audience: config.resource,
        requiredClaims: ["exp", "sub", "client_id"],
      });
      if (payload.aud !== config.resource || payload.client_id !== config.clientId ||
          payload.role !== "authenticated" || !uuid.test(payload.sub ?? "")) {
        return new Response("OAuth token is not valid for Diffy", { status: 401, headers: challenge });
      }
    } catch {
      return new Response("OAuth token is not valid for Diffy", { status: 401, headers: challenge });
    }

    return handle(request, token);
  };
}
