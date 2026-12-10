import assert from "node:assert/strict";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "npm:jose@6.3.1";
import { createOAuthRoute, oauthConfigFromEnv } from "./oauth.ts";

const config = {
  issuer: "https://project.example/auth/v1",
  resource: "https://project.example/functions/v1/memory-mcp/oauth",
  clientId: "a77e32d1-de40-4cdc-8ca0-95426e973c6b",
};

Deno.test("OAuth is disabled by default and requires canonical settings", () => {
  const values: Record<string, string> = {
    DIFFY_MCP_OAUTH_ISSUER: config.issuer,
    DIFFY_MCP_OAUTH_RESOURCE: config.resource,
    DIFFY_MCP_OAUTH_CLIENT_ID: config.clientId,
  };
  const get = (key: string) => values[key];
  assert.equal(oauthConfigFromEnv(get), null);
  values.DIFFY_MCP_OAUTH_ENABLED = "true";
  assert.deepEqual(oauthConfigFromEnv(get), config);
  values.DIFFY_MCP_OAUTH_RESOURCE = "https://project.example/functions/v1/memory-mcp/oauth?unsafe=1";
  assert.throws(() => oauthConfigFromEnv(get));
});

Deno.test("metadata and challenge identify only the configured resource", async () => {
  const route = createOAuthRoute(config, async () => new Response("should not reach tools"));
  const metadata = await route(new Request(`${config.resource}/oauth-protected-resource`));
  assert.equal(metadata.status, 200);
  assert.deepEqual(await metadata.json(), {
    resource: config.resource,
    authorization_servers: [config.issuer],
    bearer_methods_supported: ["header"],
  });
  const unknown = await route(new Request(`${config.resource}/unknown`));
  assert.equal(unknown.status, 404);
  const denied = await route(new Request(config.resource));
  assert.equal(denied.status, 401);
  assert.equal(denied.headers.get("WWW-Authenticate"),
    `Bearer resource_metadata="${config.resource}/oauth-protected-resource"`);
});

Deno.test("only a live token for the registered client and resource reaches tools", async () => {
  const keys = await generateKeyPair("ES256");
  const unrelatedKey = await generateKeyPair("ES256");
  const jwks = createLocalJWKSet({ keys: [await exportJWK(keys.publicKey)] });
  const now = Math.floor(Date.now() / 1000);
  function makeToken({
    issuer = config.issuer,
    audience = config.resource,
    clientId = config.clientId,
    role = "authenticated",
    expiresAt = now + 300,
    signingKey = keys.privateKey,
  } = {}) {
    return new SignJWT({ client_id: clientId || undefined, role })
      .setProtectedHeader({ alg: "ES256" })
      .setIssuer(issuer)
      .setAudience(audience)
      .setSubject("4d975aac-26fa-4c8d-85cc-40a94187376a")
      .setExpirationTime(expiresAt)
      .sign(signingKey);
  }

  let calls = 0;
  const goodToken = await makeToken();
  const route = createOAuthRoute(config, (_request, token) => {
    calls += 1;
    assert.equal(token, goodToken);
    return Promise.resolve(new Response("tools"));
  }, jwks);

  for (const token of [
    await makeToken({ issuer: "https://other.example/auth/v1" }),
    await makeToken({ audience: "authenticated" }),
    await makeToken({ clientId: "c44e5784-436f-45c7-9c19-dbbe8e85148d" }),
    await makeToken({ clientId: "" }),
    await makeToken({ role: "service_role" }),
    await makeToken({ expiresAt: now - 1 }),
    await makeToken({ signingKey: unrelatedKey.privateKey }),
  ]) {
    const denied = await route(new Request(config.resource, {
      headers: { Authorization: `Bearer ${token}` },
    }));
    assert.equal(denied.status, 401);
    assert.ok(denied.headers.get("WWW-Authenticate"));
  }
  assert.equal(calls, 0);
  const browser = await route(new Request(config.resource, {
    headers: { Authorization: `Bearer ${goodToken}`, Origin: "https://untrusted.example" },
  }));
  assert.equal(browser.status, 403);
  const accepted = await route(new Request(config.resource, {
    headers: { Authorization: `Bearer ${goodToken}` },
  }));
  assert.equal(await accepted.text(), "tools");
  assert.equal(calls, 1);
});
