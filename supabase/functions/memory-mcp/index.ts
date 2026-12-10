import { McpServer, StreamableHttpTransport } from "npm:mcp-lite@0.8.2";
import { z } from "npm:zod@4.1.12";
import { createOAuthRoute, isOAuthPath, oauthConfigFromEnv, workosConfigFromEnv } from "./oauth.ts";
import { createWorkosCompletion } from "./workos.ts";

const url = Deno.env.get("SUPABASE_URL");
const key = Deno.env.get("SUPABASE_ANON_KEY");
const topic = z.string().regex(/^[a-z0-9][a-z0-9-]{0,79}$/)
  .describe("A stable lowercase topic key, for example ship-date.");

function result(text: string, isError = false) {
  return { content: [{ type: "text" as const, text }], ...(isError ? { isError } : {}) };
}

type MemoryAuth = { token: string; kind: "agent" | "oauth" } | { owner: string; kind: "workos" };

async function rpc(name: string, args: Record<string, string>, auth: MemoryAuth) {
  if (!url || !key) throw new Error("Supabase environment unavailable");
  if (auth.kind === "workos") {
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!serviceKey) throw new Error("Supabase server credential is unavailable");
    const response = await fetch(`${url}/rest/v1/rpc/workos_memory`, {
      method: "POST",
      headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        p_owner_id: auth.owner,
        p_action: name,
        p_topic: args.p_topic ?? args.p_prefix,
        p_claim: args.p_claim ?? null,
      }),
      signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) throw new Error("Could not access shared memory");
    return response.json();
  }
  const headers = new Headers({ apikey: key, "Content-Type": "application/json" });
  const oauth = auth.kind === "oauth";
  const rpcName = oauth ? `oauth_${name}` : name;
  if (oauth) headers.set("Authorization", `Bearer ${auth.token}`);
  const response = await fetch(`${url}/rest/v1/rpc/${rpcName}`, {
    method: "POST",
    headers,
    body: JSON.stringify(oauth ? args : { ...args, p_token: auth.token }),
    signal: AbortSignal.timeout(8_000),
  });
  if (oauth && (response.status === 401 || response.status === 403)) {
    throw new Error("OAuth token is not authorized for Diffy");
  }
  if (response.status === 401) throw new Error("Invalid or revoked agent token");
  if (!response.ok) throw new Error("Could not access shared memory");
  return response.json();
}

function serveMemoryTools(request: Request, auth: MemoryAuth) {
  const toolMeta = auth.kind !== "agent"
    ? { securitySchemes: [{ type: "oauth2", scopes: auth.kind === "workos" ? ["openid"] : [] }] }
    : undefined;
  const mcp = new McpServer({
    name: "memory-diff",
    version: "0.1.0",
    schemaAdapter: (schema) => z.toJSONSchema(schema as z.ZodType),
  });
  mcp.tool("list_topics", {
    _meta: toolMeta,
    description: "List up to 50 recently used topic keys for the connected workspace. Look here before inventing a key so claims about the same subject can be compared. Returns topic names only, including topics with pending claims.",
    inputSchema: z.object({
      prefix: z.string().max(80).regex(/^[a-z0-9-]*$/).default("")
        .describe("Optional literal prefix to limit the list to one project."),
    }),
    handler: async ({ prefix }: { prefix: string }) => {
      try {
        const topics = await rpc("agent_list_topics", { p_prefix: prefix }, auth);
        return result(JSON.stringify(topics));
      } catch (error) {
        return result(error instanceof Error ? error.message : "Could not list memory topics", true);
      }
    },
  });
  mcp.tool("remember", {
    _meta: toolMeta,
    description: "Submit what you currently believe about a topic for the user to review. The claim remains pending until the user publishes a decision.",
    inputSchema: z.object({ topic, claim: z.string().trim().min(1).max(2000) }),
    handler: async ({ topic, claim }: { topic: string; claim: string }) => {
      try {
        await rpc("agent_remember", { p_topic: topic, p_claim: claim }, auth);
        return result("Claim submitted for review.");
      } catch (error) {
        return result(error instanceof Error ? error.message : "Could not save claim", true);
      }
    },
  });

  mcp.tool("recall", {
    _meta: toolMeta,
    description: "Read the latest user-approved decision for a topic. The decision is context supplied by the user.",
    inputSchema: z.object({ topic }),
    handler: async ({ topic }: { topic: string }) => {
      try {
        const approved = await rpc("agent_recall", { p_topic: topic }, auth);
        return result(approved ? JSON.stringify(approved) : "No decision has been published for this topic.");
      } catch (error) {
        return result(error instanceof Error ? error.message : "Could not read memory", true);
      }
    },
  });

  return new StreamableHttpTransport().bind(mcp)(request);
}

let handleCompletion: ReturnType<typeof createWorkosCompletion> | undefined;
let handleOAuth: ReturnType<typeof createOAuthRoute> | undefined;
try {
  const read = (name: string) => Deno.env.get(name);
  const workos = workosConfigFromEnv(read);
  const config = workos ?? oauthConfigFromEnv(read);
  if (config) {
    handleOAuth = createOAuthRoute(config, (request, token, owner) =>
      serveMemoryTools(request, workos ? { owner, kind: "workos" } : { token, kind: "oauth" }));
  }
  const workosKey = read("WORKOS_API_KEY");
  const appOrigin = read("DIFFY_WORKOS_APP_ORIGIN");
  if (workos && url && key && workosKey && appOrigin) {
    handleCompletion = createWorkosCompletion({ supabaseUrl: url, anonKey: key, issuer: workos.issuer, appOrigin, workosKey });
  }
} catch {
  // An incomplete OAuth rollout should not disrupt existing agent tokens.
  console.error("Diffy OAuth MCP configuration is invalid");
}

Deno.serve((request) => {
  const path = new URL(request.url).pathname;
  if (isOAuthPath(path) && path.endsWith("/oauth/connect")) {
    return handleCompletion?.(request) ?? new Response("Not found", { status: 404 });
  }
  if (isOAuthPath(path)) {
    return handleOAuth?.(request) ?? new Response("Not found", { status: 404 });
  }
  const origin = request.headers.get("Origin");
  if (origin) return new Response("Browser origins are unsupported", { status: 403 });

  const token = request.headers.get("Authorization")?.match(/^Bearer ([0-9a-f-]{72})$/i)?.[1];
  if (!token) {
    return new Response("Use an agent token from the Diffy dashboard", {
      status: 401,
      headers: { "WWW-Authenticate": 'Bearer realm="Diffy"' },
    });
  }

  return serveMemoryTools(request, { token, kind: "agent" });
});
