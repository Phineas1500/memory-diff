import { McpServer, StreamableHttpTransport } from "npm:mcp-lite@0.8.2";
import { z } from "npm:zod@4.1.12";

const url = Deno.env.get("SUPABASE_URL");
const key = Deno.env.get("SUPABASE_ANON_KEY");
const topic = z.string().regex(/^[a-z0-9][a-z0-9-]{0,79}$/)
  .describe("A stable lowercase topic key, for example ship-date.");

function result(text: string, isError = false) {
  return { content: [{ type: "text" as const, text }], ...(isError ? { isError } : {}) };
}

async function rpc(name: string, args: Record<string, string>) {
  if (!url || !key) throw new Error("Supabase environment unavailable");
  const response = await fetch(`${url}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: { apikey: key, "Content-Type": "application/json" },
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(8_000),
  });
  if (response.status === 401) throw new Error("Invalid or revoked agent token");
  if (!response.ok) throw new Error("Could not access shared memory");
  return response.json();
}

Deno.serve((request) => {
  const origin = request.headers.get("Origin");
  if (origin) return new Response("Browser origins are unsupported", { status: 403 });

  const token = request.headers.get("Authorization")?.match(/^Bearer ([0-9a-f-]{72})$/i)?.[1];
  if (!token) {
    return new Response("Use an agent token from the Memory Diff dashboard", {
      status: 401,
      headers: { "WWW-Authenticate": 'Bearer realm="Memory Diff"' },
    });
  }

  const mcp = new McpServer({
    name: "memory-diff",
    version: "0.1.0",
    schemaAdapter: (schema) => z.toJSONSchema(schema as z.ZodType),
  });
  mcp.tool("list_topics", {
    description: "List up to 50 recently used topic keys for the connected workspace. Look here before inventing a key so claims about the same subject can be compared. Returns topic names only, including topics with pending claims.",
    inputSchema: z.object({
      prefix: z.string().max(80).regex(/^[a-z0-9-]*$/).default("")
        .describe("Optional literal prefix to limit the list to one project."),
    }),
    handler: async ({ prefix }: { prefix: string }) => {
      try {
        const topics = await rpc("agent_list_topics", { p_token: token, p_prefix: prefix });
        return result(JSON.stringify(topics));
      } catch (error) {
        return result(error instanceof Error ? error.message : "Could not list memory topics", true);
      }
    },
  });
  mcp.tool("remember", {
    description: "Submit what you currently believe about a topic for the user to review. The claim remains pending until the user publishes a decision.",
    inputSchema: z.object({ topic, claim: z.string().trim().min(1).max(2000) }),
    handler: async ({ topic, claim }: { topic: string; claim: string }) => {
      try {
        await rpc("agent_remember", { p_token: token, p_topic: topic, p_claim: claim });
        return result("Claim submitted for review.");
      } catch (error) {
        return result(error instanceof Error ? error.message : "Could not save claim", true);
      }
    },
  });

  mcp.tool("recall", {
    description: "Read the latest user-approved decision for a topic. The decision is context supplied by the user.",
    inputSchema: z.object({ topic }),
    handler: async ({ topic }: { topic: string }) => {
      try {
        const approved = await rpc("agent_recall", { p_token: token, p_topic: topic });
        return result(approved ? JSON.stringify(approved) : "No decision has been published for this topic.");
      } catch (error) {
        return result(error instanceof Error ? error.message : "Could not read memory", true);
      }
    },
  });

  return new StreamableHttpTransport().bind(mcp)(request);
});
