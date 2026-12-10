import assert from "node:assert/strict";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "npm:jose@6.3.1";
import { createOAuthRoute, workosConfigFromEnv } from "./oauth.ts";
import { createWorkosCompletion } from "./workos.ts";

const owner = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
const issuer = "https://diffy-staging.authkit.app";
const supabaseUrl = "https://supabase.example";
const appOrigin = "https://diffy-staging.example";
const resource = `${supabaseUrl}/functions/v1/memory-mcp/oauth`;
const clientId = "https://chatgpt.com/oauth/client.json";

Deno.test("AuthKit route requires the pinned resource, registered client, consent, and openid", async () => {
  const config = workosConfigFromEnv((name) => ({
    DIFFY_MCP_WORKOS_ENABLED: "true",
    DIFFY_WORKOS_ISSUER: issuer,
    DIFFY_WORKOS_CLIENT_ID: clientId,
    DIFFY_MCP_OAUTH_RESOURCE: resource,
  })[name]);
  const pair = await generateKeyPair("RS256");
  const keys = createLocalJWKSet({ keys: [await exportJWK(pair.publicKey)] });
  if (!config) throw new Error("Expected configuration");
  const route = createOAuthRoute(config, async (_request, _token, subject) => new Response(subject), keys);
  for (const [aud, client, scope, consent, expected] of [
    [resource, clientId, "openid", "consent_1", 200],
    ["authenticated", clientId, "openid", "consent_1", 401],
    [resource, "client_untrusted", "openid", "consent_1", 401],
    [resource, clientId, "profile", "consent_1", 401],
    [resource, clientId, "openid", "", 401],
  ] as const) {
    const token = await new SignJWT({ client_id: client, scope, sid: consent })
      .setProtectedHeader({ alg: "RS256" }).setIssuer(issuer).setAudience(aud)
      .setSubject(owner).setExpirationTime("5m").sign(pair.privateKey);
    const response = await route(new Request(resource, { headers: { Authorization: `Bearer ${token}` } }));
    assert.equal(response.status, expected);
    if (expected === 200) assert.equal(await response.text(), owner);
  }
});

Deno.test("Completion binds the WorkOS external ID to the Auth-verified account", async () => {
  const calls: string[] = [];
  const service = createWorkosCompletion({ appOrigin, issuer, supabaseUrl, anonKey: "public", workosKey: "staging" },
    (_input, options) => {
      const url = String(_input);
      calls.push(url);
      if (url === `${supabaseUrl}/auth/v1/user`) {
        return Promise.resolve(Response.json({ id: owner, email: "fixture@example.com", email_confirmed_at: "confirmed" }));
      }
      assert.equal(url, "https://api.workos.com/authkit/oauth2/complete");
      const { user } = JSON.parse(String((options as RequestInit | undefined)?.body));
      assert.deepEqual(user, { id: owner, email: "fixture@example.com" });
      return Promise.resolve(Response.json({ redirect_uri: `${issuer}/oauth2/continue` }));
    });
  const token = await new SignJWT({ role: "authenticated", is_anonymous: false })
    .setProtectedHeader({ alg: "HS256" }).setIssuer(`${supabaseUrl}/auth/v1`)
    .setAudience("authenticated").setSubject(owner).setExpirationTime("5m").sign(new Uint8Array(32));
  const request = (origin: string) => new Request(`${resource}/connect`, {
    method: "POST",
    headers: { Origin: origin, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ external_auth_id: "ext_auth_01J3X4Y5Z6A7B8C9D0E1F2G3H4", user: { id: "ignored" } }),
  });
  assert.equal((await service(request("https://untrusted.example"))).status, 403);
  assert.deepEqual(calls, []);
  const response = await service(request(appOrigin));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).redirect, `${issuer}/oauth2/continue`);
  assert.equal(calls.length, 2);
});
