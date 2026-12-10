import { createClient } from "@supabase/supabase-js";
import { button, element } from "./model.js";
import "./style.css";
import "./consent.css";

const view = document.querySelector("#consent-view");
const feedback = document.querySelector("#consent-feedback");
const { VITE_SUPABASE_URL: url, VITE_SUPABASE_PUBLISHABLE_KEY: key,
  VITE_DIFFY_WORKOS_ENABLED: enabled, VITE_DIFFY_WORKOS_ISSUER: issuer } = import.meta.env;
const ids = new URL(location.href).searchParams.getAll("external_auth_id");
const safeId = ids.length === 1 && /^(?:ext_auth_)?[0-9A-HJKMNP-TV-Z]{26}$/i.test(ids[0]);

function show(title, copy) {
  view.replaceChildren(element("h1", "", title), element("p", "", copy));
}

async function start() {
  if (enabled !== "true" || !url || !key || !issuer || !safeId) {
    show("Connection unavailable", "Return to ChatGPT and start the connection again.");
    return;
  }

  const { auth } = createClient(url, key);
  const { data } = await auth.getUser();
  if (!data?.user) {
    show("Sign in to Diffy", "Open your dashboard, sign in, then return and refresh this page.");
    const link = element("a", "", "Open Diffy dashboard");
    link.href = "/";
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    view.append(link);
    return;
  }

  show("Connect ChatGPT to Diffy", "Allow ChatGPT to find topics, read published decisions, and submit claims for your review.");
  const next = button("Continue to consent", "primary", async () => {
    next.disabled = true;
    try {
      const { data: current } = await auth.getSession();
      if (current.session?.user.id !== data.user.id) throw new Error("Your Diffy account has changed");
      const response = await fetch(`${url}/functions/v1/memory-mcp/oauth/connect`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${current.session.access_token}` },
        body: JSON.stringify({ external_auth_id: ids[0] }),
      });
      if (!response.ok) throw new Error("Could not complete the connection");
      const { redirect } = await response.json();
      const target = new URL(redirect);
      if (target.origin !== issuer || target.username || target.password || target.hash) {
        throw new Error("Unexpected consent destination");
      }
      location.replace(target.href);
    } catch {
      feedback.textContent = "Return to ChatGPT and try connecting again.";
      next.disabled = false;
    }
  });
  const actions = element("div", "consent-actions");
  actions.append(next);
  view.append(actions);
}
void start().catch(() => show("Could not connect", "Return to ChatGPT and try again."));
