const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const callbackPath = /^(?:\/connector_platform_oauth_redirect|\/connector\/oauth\/[A-Za-z0-9_-]+)$/;
const callbackParams = new Set(["code", "state", "error", "error_description", "error_uri", "iss"]);

function httpsUrl(value) {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && !url.username && !url.password && !url.hash) return url;
  } catch {
    return null;
  }
  return null;
}

export function consentConfig(env) {
  if (env.VITE_DIFFY_CHATGPT_CONSENT_ENABLED !== "true") return null;
  const clientId = env.VITE_DIFFY_CHATGPT_CLIENT_ID;
  const callback = httpsUrl(env.VITE_DIFFY_CHATGPT_CALLBACK_URL);
  const supabase = httpsUrl(env.VITE_SUPABASE_URL);
  const key = env.VITE_SUPABASE_PUBLISHABLE_KEY;
  if (!uuid.test(clientId ?? "") || !key || !supabase || !callback ||
      supabase.pathname !== "/" || supabase.search || callback.search ||
      callback.href !== env.VITE_DIFFY_CHATGPT_CALLBACK_URL ||
      callback.origin !== "https://chatgpt.com" || !callbackPath.test(callback.pathname)) {
    return null;
  }
  return {
    clientId, callback, key,
    issuer: `${supabase.origin}/auth/v1`,
    supabaseUrl: supabase.origin,
  };
}

export function authorizationId(search) {
  const values = new URLSearchParams(search).getAll("authorization_id");
  return values.length === 1 && /^[A-Za-z\d_-]{16,256}$/.test(values[0]) ? values[0] : null;
}

function chatgptRedirect(value, config, result = "code") {
  const url = httpsUrl(value);
  if (!url || url.origin !== config.callback.origin || url.pathname !== config.callback.pathname ||
      !url.searchParams.get(result) || url.searchParams.has(result === "code" ? "error" : "code")) {
    throw new Error("Auth returned an unexpected ChatGPT callback");
  }
  for (const key of url.searchParams.keys()) {
    if (!callbackParams.has(key) || url.searchParams.getAll(key).length !== 1 ||
        (key === "iss" && url.searchParams.get(key) !== config.issuer)) {
      throw new Error("Auth returned an unexpected ChatGPT callback");
    }
  }
  return url.href;
}

async function dashboardUser(auth) {
  const { data: session, error: userError } = await auth.getUser();
  if (!session?.user && (!userError || userError.name === "AuthSessionMissingError")) {
    return null;
  }
  const user = session?.user;
  if (userError || !user?.id) throw new Error("Could not verify a Diffy session");

  const { data, error } = await auth.getClaims();
  if (error || data?.claims?.sub !== user.id || data.claims.client_id != null || data.claims.is_anonymous) {
    throw new Error("The session is not a direct Diffy sign-in");
  }
  return user;
}

export async function loadConsent(auth, id, config) {
  const user = await dashboardUser(auth);
  if (!user) return { kind: "sign-in" };

  const { data, error } = await auth.oauth.getAuthorizationDetails(id);
  if (error || !data) throw new Error("Consent details are unavailable");
  if (!("authorization_id" in data)) {
    return { kind: "redirect", redirect: chatgptRedirect(data.redirect_url, config) };
  }

  if (data.authorization_id !== id || data.user?.id !== user.id ||
      data.client?.id !== config.clientId || data.redirect_uri !== config.callback.href ||
      typeof data.scope !== "string") {
    throw new Error("Unexpected consent request");
  }
  const scopes = new Set(data.scope.trim().split(/\s+/).filter(Boolean));
  if ([...scopes].some(scope => scope !== "openid" && scope !== "email")) {
    throw new Error("ChatGPT requested unsupported identity permissions");
  }
  return { kind: "consent", userId: user.id, emailScope: scopes.has("email") };
}

export async function decideConsent(auth, id, config, userId, choice) {
  if (choice !== "approve" && choice !== "deny") throw new Error("Unknown consent decision");
  const user = await dashboardUser(auth);
  if (user?.id !== userId) throw new Error("The Diffy session changed");

  const options = { skipBrowserRedirect: true };
  const result = choice === "approve" ? await auth.oauth.approveAuthorization(id, options)
    : await auth.oauth.denyAuthorization(id, options);
  if (result.error || !result.data) throw new Error("Could not save the consent decision");
  return chatgptRedirect(result.data.redirect_url, config, choice === "approve" ? "code" : "error");
}

export async function githubSignInRedirect(auth, id, config, origin) {
  const returnUrl = new URL("/oauth/consent.html", origin);
  returnUrl.searchParams.set("authorization_id", id);
  const { data, error } = await auth.signInWithOAuth({
    provider: "github",
    options: { redirectTo: returnUrl.href, skipBrowserRedirect: true },
  });
  const url = httpsUrl(data?.url);
  if (error || !url || `${url.origin}${url.pathname}` !== `${config.issuer}/authorize` ||
      url.searchParams.getAll("provider").length !== 1 || url.searchParams.get("provider") !== "github" ||
      url.searchParams.getAll("redirect_to").length !== 1 ||
      url.searchParams.get("redirect_to") !== returnUrl.href) {
    throw new Error("Auth returned an unexpected sign-in URL");
  }
  return url.href;
}
