import { createClient } from "@supabase/supabase-js";
import { button, element } from "./model.js";
import { authorizationId, consentConfig, decideConsent, githubSignInRedirect, loadConsent } from "./consent-flow.js";
import "./style.css";
import "./consent.css";

const view = document.querySelector("#consent-view");
const feedback = document.querySelector("#consent-feedback");
const config = consentConfig(import.meta.env);
const id = authorizationId(location.search);

function show(title, message) {
  view.replaceChildren(element("h1", "", title), element("p", "", message));
  feedback.textContent = "";
}

function showError() {
  show("Could not continue", "Return to ChatGPT and start the connection again.");
}

function actions(...buttons) {
  const row = element("div", "consent-actions");
  row.append(...buttons);
  view.append(row);
}

function showSignIn(auth) {
  show("Sign in to Diffy", "Use the account whose workspace you want to connect.");
  const github = button("Continue with GitHub", "primary", async () => {
    github.disabled = true;
    try {
      location.assign(await githubSignInRedirect(auth, id, config, location.origin));
    } catch {
      feedback.textContent = "GitHub sign-in could not start. Try signing in from the dashboard.";
      github.disabled = false;
    }
  });
  actions(github);
  const dashboard = element("a", "", "Open the dashboard in a new tab");
  dashboard.href = "/";
  dashboard.target = "_blank";
  dashboard.rel = "noopener noreferrer";
  const fallback = element("p", "consent-fallback");
  fallback.append(dashboard, document.createTextNode(" to sign in another way, then refresh this page."));
  view.append(fallback);
}

function showConsent(auth, request) {
  show("Connect ChatGPT to Diffy", "ChatGPT is requesting access to your Diffy workspace.");
  const permissions = element("ul", "consent-permissions");
  permissions.append(
    element("li", "", "Find topics"),
    element("li", "", "Read published decisions"),
    element("li", "", "Submit claims for your review"),
  );
  view.append(permissions);
  if (request.emailScope) {
    view.append(element("p", "consent-fallback", "This sign-in also shares your Diffy email address with ChatGPT."));
  }
  view.append(element("p", "consent-fallback", "You publish decisions from the Diffy dashboard."));
  async function decide(choice) {
    approve.disabled = deny.disabled = true;
    feedback.textContent = "";
    try {
      location.replace(await decideConsent(auth, id, config, request.userId, choice));
    } catch {
      showError();
    }
  }
  const approve = button("Allow access", "primary", () => decide("approve"));
  const deny = button("Deny", "secondary", () => decide("deny"));
  actions(approve, deny);
}

async function init() {
  if (!config) {
    show("Connection unavailable", "ChatGPT sign-in is unavailable on this Diffy site.");
    return;
  }
  if (!id) {
    showError();
    return;
  }
  try {
    const { auth } = createClient(config.supabaseUrl, config.key, { auth: { flowType: "pkce" } });
    const request = await loadConsent(auth, id, config);
    if (request.kind === "redirect") location.replace(request.redirect);
    else if (request.kind === "sign-in") showSignIn(auth);
    else showConsent(auth, request);
  } catch {
    showError();
  }
}
void init();
