# Diffy

Compare the answers your AI assistants give independently. Publish one decision for both to recall.

[Try the live demo](https://memory-diff.vercel.app/). It opens with a sample disagreement you can resolve without signing in.

## Run the dashboard

1. Run `npm ci`.
2. Copy `.env.example` to `.env.local` and enter the Supabase project URL and publishable key. The sample comparison also works without credentials.
3. Run `npm run dev`. A production dashboard build is available via `npm run build` in `dist/`.

## Try a real handoff

1. Sign in to the dashboard with GitHub or email. Confirm your email when creating an email account.
2. Open **Connect an agent** and generate a separate token for each client. Run the Claude Code command from the project where you want Diffy. For Codex, paste the configuration block into your private `~/.codex/config.toml` and open a new session. Keep the tokens private and keep this block out of your repository. To revoke one, enter the same agent name.
3. In separate sessions, ask each client for its current answer about the same topic. Ask it to call `remember` with the answer as `claim` and the same `topic` key, such as `ship-date`.
4. Open that topic on the dashboard. Choose or edit a claim and publish it. Ask each client to call `recall` with the topic key.

The public sample runs in the browser and resets on reload. Real comparisons are private to the signed-in user. Claims are what each client reports, with the source assigned by its token. The dashboard highlights likely conflicts for straightforward cases, such as different ship days, and marks other wording differences for review. You can dismiss an agent’s latest claim and restore it from **Dismissed claims**. Unpublishing withdraws a decision from recall and keeps its text available to publish again.

In a fresh Claude Code or Codex session opened in this repository with the `memory-diff` MCP connection, you can say something like “We’re launching with GitHub sign-in first.” The [project instructions](AGENTS.md) tell the agent to submit durable decisions from ordinary conversation. It checks existing topic names before choosing a key. Your client may ask permission to run a tool. The claim still waits for your review in the dashboard.

See [hosted chat connections](docs/hosted-connectors.md) for Claude chat setup, ChatGPT status, and how to bring in selected memories.

## Supabase setup

The migrations create private per-user observations and published decisions, enable Realtime, and store agent tokens by hash. With the Supabase CLI linked to a fresh project, run `supabase db push` and `supabase functions deploy memory-mcp`. The function uses its default Supabase URL and anonymous key and authenticates memory operations through the per-agent bearer token. Configure the dashboard URL in Supabase Auth for confirmation links. For public sign-ups, configure a custom SMTP sender.

To turn on **Continue with GitHub**, register a GitHub OAuth app with `https://<project-ref>.supabase.co/auth/v1/callback` as its callback URL. Enter the client ID and secret in Supabase Auth under **Sign In / Providers → GitHub**. Diffy shows the button when the provider is enabled.

## Design assets

The interface is set in [Funnel Display and Funnel Sans](https://github.com/Dicotype/Funnel) and [Commit Mono](https://commitmono.com), all under the SIL Open Font License. The license texts are in `src/assets/fonts`. The logos in `src/assets/logos` identify the products Diffy connects to and belong to their owners. They come from [Lobe Icons](https://github.com/lobehub/lobe-icons) and the Supabase repository.
