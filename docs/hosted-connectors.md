# Connect from Claude chat or ChatGPT

## Claude chat

Claude Pro and Max can use a personal connector with a Diffy agent token. Use a dedicated token so claims show their source and you can revoke that connector independently. Fixed credentials on Claude Team and Enterprise can be shared across the organization. Use the following steps for a personal connector. [Claude custom connectors](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp)

1. Sign in to [Diffy](https://memory-diff.vercel.app/) and select **Connect an agent**. Enter **Claude chat**, then select **Generate or replace token**.
2. In the **Claude Code** example Diffy generates, copy the server URL and the value after `Authorization: Bearer ` separately. Leave out the trailing quote from the token. Keep the token private.
3. In Claude, open **Customize → Connectors → Add custom connector** and enter the server URL. Choose **API key** as the sign-in method, paste the token into the credential field, and select **Authorization: Bearer** under **Send as**.
4. Enable the connector in a Claude conversation. Try “Use Diffy to remember that the demo is on Thursday, under the topic `demo-date`.” Verify the claim appears under **Claude chat** in Diffy. Publish it and ask Claude to recall `demo-date`.
5. To disconnect, remove the connector in Claude and revoke the **Claude chat** token in Diffy.

These steps match Claude’s published connector settings and Diffy’s current bearer-token interface. The Claude web sign-in and tool calls still need a live account test.

## ChatGPT

ChatGPT supports private custom MCP servers with OAuth. A Diffy agent token cannot be entered as a custom authorization header in ChatGPT. The current deployment requires a Diffy bearer token and does not yet have a ChatGPT OAuth connection. [ChatGPT custom MCP servers](https://developers.openai.com/api/docs/guides/custom-mcp-server)

The staged OAuth resource uses `/functions/v1/memory-mcp/oauth` alongside the existing CLI endpoint. Its default is disabled. Register a dedicated ChatGPT client for the callback URL shown in ChatGPT and keep registration closed for the first test. The dedicated consent page at `/oauth/consent.html` verifies the user's dashboard session and identifies three Diffy actions for approval. These are **find topics**, **read published decisions**, and **submit claims for review**. [Supabase OAuth setup](https://supabase.com/docs/guides/auth/oauth-server/getting-started)

Before enabling it in production, verify that Supabase binds the ChatGPT client’s authorization and token requests to the exact MCP resource URL, that issued tokens carry the resource as their audience, and that consent withdrawal and refresh work. ChatGPT sends the `resource` parameter and expects resource-bound tokens. Without resource binding or customization, Supabase’s default OAuth JWT audience is `authenticated`. A token hook can set a fixed audience for a particular registered client. That alone does not validate the requested resource. Confirm the full exchange and check that mismatched resource requests are rejected in staging. [ChatGPT OAuth requirements](https://developers.openai.com/plugins/build/auth) · [Supabase token security](https://supabase.com/docs/guides/auth/oauth-server/token-security)

The migration in this repository denies OAuth clients direct dashboard reads and writes and prevents them from managing agent tokens. The staged resource checks the issuer, expiration, audience, and registered client before calling narrowly scoped database operations. It derives the workspace from the authenticated subject and attributes claims to the registered client. Its client allowlist starts empty.

### Hosted staging result

On December 10, 2026, a dedicated Supabase staging project issued an authorization code for a public PKCE client. Both the matching-resource and mismatched-resource token requests returned HTTP 200. The matching request issued an access token with audience `authenticated`. The deployed Diffy resource advertised its exact identifier and rejected that access token with HTTP 401. Refresh worked before grant withdrawal and stopped after withdrawal. ChatGPT activation requires an authorization server that enforces resource binding through the token exchange and issues the required audience.

### Enable in staging

1. Use a separate Supabase project and an HTTPS staging deployment. Apply the migration and enable Supabase Auth's OAuth 2.1 server. Set **Site URL** to the staging origin and **Authorization Path** to `/oauth/consent.html`. Leave dynamic client registration off. Use the exact ChatGPT callback URL from its custom server setup when registering the client.
2. Enable the staging GitHub provider if using the consent page's GitHub sign-in. Add `https://<staging-host>/oauth/consent.html\?authorization_id=*` to Supabase's **Redirect URLs**. The backslash matches the literal question mark in Supabase's URL pattern. This keeps the pending authorization ID on the GitHub round trip. Sign-in through the normal dashboard uses the same browser session. [Supabase redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls)
3. Build the staging frontend with `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_DIFFY_CHATGPT_CONSENT_ENABLED=true`, `VITE_DIFFY_CHATGPT_CLIENT_ID`, and `VITE_DIFFY_CHATGPT_CALLBACK_URL`. Use the staging Supabase project's public URL and key, and the registered client ID and exact ChatGPT callback. The page accepts either ChatGPT's stable callback or its callback-ID-specific path. Use only the Supabase `openid` and `email` identity scopes if needed. The page identifies email sharing when requested.
4. In the staging database, add the registered client ID, canonical Auth issuer, exact MCP resource URL, and `ChatGPT` as the source in `private.oauth_mcp_clients`. In the staging Edge Function, use that same client ID in `DIFFY_MCP_OAUTH_CLIENT_ID`, issuer in `DIFFY_MCP_OAUTH_ISSUER`, and resource URL in `DIFFY_MCP_OAUTH_RESOURCE`. Set `DIFFY_MCP_OAUTH_ENABLED=true` for staging.

Verify the grant and resource-bound token exchange with MCP Inspector and then in ChatGPT. Check the signed-out GitHub return, approval, denial, and reconnect after an existing grant. Confirm two workspaces remain isolated, OAuth clients cannot publish claims, mint tokens, or change Supabase account settings, and measure how quickly an existing access token stops working after consent withdrawal. The page and resource are both disabled by default. A live ChatGPT connection still needs verification.

## Bring in existing memory

Export or review the memory in the assistant first. Share only project decisions you want in Diffy. Submit each selected decision as a pending claim with `remember`, then approve it in Diffy. Claude provides a memory export. For ChatGPT, review saved memory in its settings and share selected entries manually. [Claude memory export](https://support.claude.com/en/articles/12123587-import-and-export-your-memory-from-claude) · [ChatGPT memory](https://help.openai.com/en/articles/8590148-memory-in-chatgpt)

The connector handles tool calls during a conversation. Diffy has no independent access to native chat history or saved memory, and connecting it does not start a background sync. A future import should let the user preview and select entries before submitting them for review.

## WorkOS standalone staging

WorkOS can issue a resource-bound token while Diffy authenticates the user in Supabase. Set the WorkOS external sign-in URI to the staging dashboard's `/oauth/workos.html` and register the exact staging MCP URL ending in `/functions/v1/memory-mcp/oauth` as a resource indicator. Register or allowlist the intended ChatGPT client in the WorkOS staging environment, and use its exact ID.

Set the staging Supabase Edge Function settings `DIFFY_MCP_WORKOS_ENABLED=true`, `DIFFY_WORKOS_ISSUER` (the exact HTTPS AuthKit origin), `DIFFY_WORKOS_CLIENT_ID`, `DIFFY_MCP_OAUTH_RESOURCE`, `DIFFY_WORKOS_APP_ORIGIN` (the exact HTTPS staging dashboard origin), and `WORKOS_API_KEY` (the server-side staging key). The staging build uses only the Supabase publishable key plus `VITE_DIFFY_WORKOS_ENABLED=true` and `VITE_DIFFY_WORKOS_ISSUER`. Start ChatGPT OAuth with `openid`. When the bridge asks for sign-in, open the staging dashboard, sign in, and return to the connection tab.

The bridge sends the verified Supabase user ID and confirmed email to WorkOS. The MCP endpoint verifies the resource-bound token and uses its signed subject to access that user's memory through a server-only database function. WorkOS tokens cannot call the dashboard database functions. Verify the wrong-resource failure, workspace isolation, and grant withdrawal in staging before enabling the connector for real users. Confirm how long existing access tokens remain valid after consent withdrawal or use WorkOS introspection if immediate revocation is required.
