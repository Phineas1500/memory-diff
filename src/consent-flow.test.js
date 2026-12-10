import assert from "node:assert/strict";
import test from "node:test";
import { createClient } from "@supabase/supabase-js";
import { authorizationId, consentConfig, decideConsent, githubSignInRedirect, loadConsent } from "./consent-flow.js";

const authId = "sYJUF6FBPLNXHvlv1gD-PQ";
const browserOrigin = "https://diffy-staging.example";
const env = {
  VITE_DIFFY_CHATGPT_CONSENT_ENABLED: "true",
  VITE_DIFFY_CHATGPT_CLIENT_ID: "bf1732c6-5e89-4be1-83d0-5ffbc21144fb",
  VITE_DIFFY_CHATGPT_CALLBACK_URL: "https://chatgpt.com/connector/oauth/callback_123",
  VITE_SUPABASE_URL: "https://example.supabase.co",
  VITE_SUPABASE_PUBLISHABLE_KEY: "publishable-test-key",
};
const config = consentConfig(env);
const user = { id: "4a89a6fa-7f90-451a-a40a-ba72a51cedd0" };
const details = {
  authorization_id: authId,
  user,
  client: { id: config.clientId },
  redirect_uri: config.callback.href,
  scope: "openid email",
};
const approved = () => ({ data: { redirect_url: `${config.callback.href}?code=valid&state=opaque` } });
const denied = () => ({ data: { redirect_url: `${config.callback.href}?error=access_denied&state=opaque` } });

function authFor(result = { data: details }) {
  return {
    getUser: async () => ({ data: { user } }),
    getClaims: async () => ({ data: { claims: { sub: user.id } } }),
    oauth: {
      getAuthorizationDetails: async (id) => {
        assert.equal(id, authId);
        return result;
      },
      approveAuthorization: async (id, options) => {
        assert.equal(id, authId);
        assert.deepEqual(options, { skipBrowserRedirect: true });
        return approved();
      },
      denyAuthorization: async (id, options) => {
        assert.equal(id, authId);
        assert.deepEqual(options, { skipBrowserRedirect: true });
        return denied();
      },
    },
  };
}

test("consent is opt-in and requires the exact kind of ChatGPT callback", () => {
  assert.equal(consentConfig({ ...env, VITE_DIFFY_CHATGPT_CONSENT_ENABLED: "false" }), null);
  for (const callback of [
    "https://chatgpt.com.attacker.example/connector/oauth/callback_123",
    "https://chatgpt.com/other-path",
    "https://chatgpt.com/connector/oauth/callback_123?redirect=1",
    "https://user@chatgpt.com/connector/oauth/callback_123",
  ]) {
    assert.equal(consentConfig({ ...env, VITE_DIFFY_CHATGPT_CALLBACK_URL: callback }), null);
  }
  assert.ok(consentConfig({
    ...env, VITE_DIFFY_CHATGPT_CALLBACK_URL: "https://chatgpt.com/connector_platform_oauth_redirect",
  }));
});

test("authorization IDs have a single safe value", () => {
  assert.equal(authorizationId(`?authorization_id=${authId}`), authId);
  for (const search of ["", "?authorization_id=%2E%2E%2Ftoken",
    `?authorization_id=${authId}&authorization_id=${authId}`,
    `?authorization_id=${"x".repeat(300)}`]) {
    assert.equal(authorizationId(search), null);
  }
});

test("consent requires a direct verified dashboard session", async () => {
  const auth = authFor();
  auth.oauth.getAuthorizationDetails = () => assert.fail("Read details for an unauthorized session");
  auth.getUser = async () => ({ error: { name: "AuthSessionMissingError" } });
  assert.deepEqual(await loadConsent(auth, authId, config), { kind: "sign-in" });
  auth.getUser = async () => ({ data: { user } });
  auth.getClaims = async () => ({ data: { claims: { sub: user.id, client_id: config.clientId } } });
  await assert.rejects(loadConsent(auth, authId, config), /direct Diffy sign-in/);
});

test("account, request, registered client, callback, and identity permissions must match", async () => {
  assert.deepEqual(await loadConsent(authFor(), authId, config), {
    kind: "consent", userId: user.id, emailScope: true,
  });
  for (const data of [
    { ...details, authorization_id: "another-authorize-id" },
    { ...details, user: { id: "someone-else" } },
    { ...details, client: { id: "another-client" } },
    { ...details, redirect_uri: "https://chatgpt.com/connector/oauth/another_callback" },
    { ...details, scope: "email profile" },
  ]) {
    await assert.rejects(loadConsent(authFor({ data }), authId, config));
  }
});

test("prior consent redirects only to the expected callback with an authorization code", async () => {
  assert.deepEqual(await loadConsent(authFor(approved()), authId, config), {
    kind: "redirect", redirect: approved().data.redirect_url,
  });
  for (const redirect_url of [
    "https://attacker.example/connector/oauth/callback_123?code=valid",
    "https://chatgpt.com/connector/oauth/another_callback?code=valid",
    `${config.callback.href}?code=valid&code=other`,
    `${config.callback.href}?code=valid&next=https://attacker.example`,
    `${config.callback.href}?code=valid&iss=https://attacker.example`,
    `${config.callback.href}?code=valid#fragment`,
  ]) {
    await assert.rejects(loadConsent(authFor({ data: { redirect_url } }), authId, config), /unexpected ChatGPT callback/);
  }
});

test("sign-in URL is bound to Supabase, GitHub, and the original request", async () => {
  const auth = authFor();
  const returnUrl = `${browserOrigin}/oauth/consent.html?authorization_id=${authId}`;
  const login = `${config.issuer}/authorize?provider=github&redirect_to=${encodeURIComponent(returnUrl)}`;
  auth.signInWithOAuth = async (options) => {
    assert.deepEqual(options, {
      provider: "github", options: { redirectTo: returnUrl, skipBrowserRedirect: true },
    });
    return { data: { url: login } };
  };
  assert.equal(await githubSignInRedirect(auth, authId, config, browserOrigin), login);
  for (const url of [
    login.replace("example.supabase.co", "attacker.example"),
    login.replace("provider=github", "provider=other"),
    `${login}&redirect_to=https://attacker.example`,
    login.replace(encodeURIComponent(returnUrl), encodeURIComponent("https://attacker.example/")),
  ]) {
    auth.signInWithOAuth = async () => ({ data: { url } });
    await assert.rejects(githubSignInRedirect(auth, authId, config, browserOrigin), /unexpected sign-in URL/);
  }
});

test("the installed Supabase SDK generates a matching PKCE sign-in URL", async () => {
  const { auth } = createClient(config.supabaseUrl, config.key, {
    auth: { flowType: "pkce", autoRefreshToken: false, persistSession: false },
  });
  const target = new URL(await githubSignInRedirect(auth, authId, config, browserOrigin));
  assert.ok(target.searchParams.get("code_challenge"));
  assert.equal(target.searchParams.get("code_challenge_method")?.toLowerCase(), "s256");
});

test("approve and deny opt out of SDK navigation and recheck account and target", async () => {
  const auth = authFor();
  assert.equal(await decideConsent(auth, authId, config, user.id, "approve"), approved().data.redirect_url);
  assert.equal(await decideConsent(auth, authId, config, user.id, "deny"), denied().data.redirect_url);
  auth.oauth.approveAuthorization = async () => ({ data: { redirect_url: "https://attacker.example/?code=valid" } });
  await assert.rejects(decideConsent(auth, authId, config, user.id, "approve"), /unexpected ChatGPT callback/);
  auth.oauth.approveAuthorization = () => assert.fail("Should not approve for a different account");
  await assert.rejects(decideConsent(auth, authId, config, "another-user", "approve"), /session changed/);
});
