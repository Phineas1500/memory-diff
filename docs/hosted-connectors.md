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

The staged OAuth resource uses `/functions/v1/memory-mcp/oauth` alongside the existing CLI endpoint. Its default is disabled. Register a dedicated ChatGPT client for the callback URL shown in ChatGPT and keep registration closed for the first test. Add a Diffy consent page that shows the client and requested actions before approval. The supported actions should be **find topics**, **read published decisions**, and **submit claims for review**. [Supabase OAuth setup](https://supabase.com/docs/guides/auth/oauth-server/getting-started)

Before enabling it, verify that Supabase binds the ChatGPT client’s authorization and token requests to the exact MCP resource URL, that issued tokens carry the resource as their audience, and that consent withdrawal and refresh work. ChatGPT sends the `resource` parameter and expects resource-bound tokens. Supabase’s default OAuth JWT audience is `authenticated`. A token hook can set a fixed audience for a particular registered client. That alone does not validate the requested resource. Confirm the full exchange and check that mismatched resource requests are rejected in staging. [ChatGPT OAuth requirements](https://developers.openai.com/plugins/build/auth) · [Supabase token security](https://supabase.com/docs/guides/auth/oauth-server/token-security)

The migration in this repository denies OAuth clients direct dashboard reads and writes and prevents them from managing agent tokens. The staged resource checks the issuer, expiration, audience, and registered client before calling narrowly scoped database operations. It derives the workspace from the authenticated subject and attributes claims to the registered client. Its client allowlist starts empty.

After the consent page and resource-bound token exchange have been verified in staging, enter the registered client ID, canonical Auth issuer, exact MCP resource URL, and display source in that project's `private.oauth_mcp_clients` table. Configure the Edge Function with the same client ID in `DIFFY_MCP_OAUTH_CLIENT_ID`, issuer in `DIFFY_MCP_OAUTH_ISSUER`, and resource URL in `DIFFY_MCP_OAUTH_RESOURCE`. Set `DIFFY_MCP_OAUTH_ENABLED=true` only for that staging rollout. Verify the flow with MCP Inspector and then in ChatGPT. Test that two workspaces remain isolated, that OAuth clients cannot publish claims, mint tokens, or change Supabase account settings, and how quickly an existing access token stops working after consent withdrawal. No ChatGPT connection has been verified yet.

## Bring in existing memory

Export or review the memory in the assistant first. Share only project decisions you want in Diffy. Submit each selected decision as a pending claim with `remember`, then approve it in Diffy. Claude provides a memory export. For ChatGPT, review saved memory in its settings and share selected entries manually. [Claude memory export](https://support.claude.com/en/articles/12123587-import-and-export-your-memory-from-claude) · [ChatGPT memory](https://help.openai.com/en/articles/8590148-memory-in-chatgpt)

The connector handles tool calls during a conversation. Diffy has no independent access to native chat history or saved memory, and connecting it does not start a background sync. A future import should let the user preview and select entries before submitting them for review.
