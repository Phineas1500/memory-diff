import { createClient } from "@supabase/supabase-js";
import { button, compareClaims, element, latestBySource } from "./model.js";
import "./style.css";

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
const supabase = url && key ? createClient(url, key) : null;
const topicPattern = /^[a-z0-9][a-z0-9-]{0,79}$/;
const demoClaims = [
  { source: "Claude Code", claim: "Ship Friday.", topic: "ship-date" },
  { source: "Codex", claim: "Ship Monday.", topic: "ship-date" },
];
const workspace = document.querySelector("#workspace");
const topActions = document.querySelector("#top-actions");
const feedback = document.querySelector("#feedback");
const dialog = document.querySelector("#dialog");

let user = null;
let channel;
let topic = "ship-date";
let claims = demoClaims;
let dismissedClaims = [];
let resolutions = [];
let requestId = 0;

function status(message = "") {
  feedback.textContent = message;
}

function showDialog(title, build) {
  dialog.replaceChildren(
    button("Close", "quiet dialog-close", () => dialog.close()),
    element("h2", "", title),
  );
  build(dialog);
  dialog.showModal();
}

function field(label, type, placeholder) {
  const wrapper = element("label", "field");
  const input = element(type === "textarea" ? "textarea" : "input");
  if (type !== "textarea") input.type = type;
  input.placeholder = placeholder;
  input.required = true;
  wrapper.append(element("span", "", label), input);
  return { wrapper, input };
}

function form(container, fields, label, onSubmit) {
  const node = element("form");
  const submit = element("button", "primary", label);
  const message = element("p", "feedback");
  message.setAttribute("role", "status");
  node.append(...fields.map(({ wrapper }) => wrapper), submit, message);
  node.addEventListener("submit", async (event) => {
    event.preventDefault();
    submit.disabled = true;
    message.textContent = "";
    try {
      message.textContent = await onSubmit() ?? "";
    } catch (error) {
      message.textContent = error.message;
    } finally {
      submit.disabled = false;
    }
  });
  container.append(node);
}

async function githubSignIn(container) {
  let settings;
  try {
    const response = await fetch(new URL("/auth/v1/settings", url), { headers: { apikey: key } });
    if (!response.ok) return;
    settings = await response.json();
  } catch {
    return;
  }
  if (settings.external?.github !== true) return;

  const message = element("p", "feedback");
  message.setAttribute("role", "status");
  const signInButton = button("Continue with GitHub", "primary", async () => {
    signInButton.disabled = true;
    message.textContent = "";
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "github",
        options: { redirectTo: location.origin },
      });
      if (error) throw error;
    } catch {
      message.textContent = "Could not start GitHub sign-in. Try again.";
      signInButton.disabled = false;
    }
  });
  container.append(signInButton, message, element("p", "auth-divider", "Or use email"));
}

function signIn(createAccount = false) {
  if (dialog.open) dialog.close();
  showDialog(createAccount ? "Create your workspace" : "Sign in", (container) => {
    const social = element("div", "social-sign-in");
    container.append(social);
    void githubSignIn(social);
    const email = field("Email", "email", "you@example.com");
    const password = field("Password", "password", "At least 8 characters");
    password.input.autocomplete = createAccount ? "new-password" : "current-password";
    if (createAccount) password.input.minLength = 8;
    form(container, [email, password], createAccount ? "Create account" : "Sign in", async () => {
      const credentials = { email: email.input.value.trim(), password: password.input.value };
      const { error, data } = createAccount
        ? await supabase.auth.signUp({ ...credentials, options: { emailRedirectTo: location.origin } })
        : await supabase.auth.signInWithPassword(credentials);
      if (error) throw error;
      if (!data.session) return "Check your email to confirm your account, then sign in.";
      dialog.close();
    });
    container.append(button(createAccount ? "Already have an account?" : "Create an account", "quiet", () => signIn(!createAccount)));
  });
}

function connectAgents() {
  showDialog("Connect an agent", (container) => {
    container.append(element("p", "", "Give each client its own token so its claims appear under the right name."));
    const source = field("Agent name", "text", "Claude Code or Codex");
    source.input.maxLength = 60;
    const output = element("div", "token-output");
    form(container, [source], "Generate or replace token", async () => {
      const name = source.input.value.trim();
      if (!name) throw new Error("Enter an agent name.");
      output.replaceChildren();
      const { data: token, error } = await supabase.rpc("issue_agent_token", { p_source: name });
      if (error) throw error;
      const endpoint = `${url}/functions/v1/memory-mcp`;
      const codex = `[mcp_servers.memory-diff]\nurl = "${endpoint}"\nhttp_headers = { Authorization = "Bearer ${token}" }`;
      const claude = `claude mcp add --transport http memory-diff ${endpoint} --header "Authorization: Bearer ${token}"`;
      const setupOptions = [
        { label: "Claude Code", text: claude, copyLabel: "Copy Claude Code command" },
        {
          label: "Codex",
          text: codex,
          copyLabel: "Copy Codex configuration",
          help: "Add this block to your private ~/.codex/config.toml, replacing an existing memory-diff block if present. Then open a new Codex session.",
        },
      ];

      for (const { label, text, copyLabel, help } of setupOptions) {
        output.append(element("h3", "", label));
        if (help) output.append(element("p", "", help));
        output.append(element("pre", "", text),
          button(copyLabel, "quiet", async (event) => {
            try {
              await navigator.clipboard.writeText(text);
              event.target.textContent = "Copied";
            } catch {
              event.target.textContent = "Select and copy the text above";
            }
          }));
      }
      return "Copy the setup for your client now. Generating another token for this name revokes the previous one.";
    });
    const revokeStatus = element("p", "feedback");
    revokeStatus.setAttribute("role", "status");
    container.append(button("Revoke token for this name", "quiet", async (event) => {
      const name = source.input.value.trim();
      if (!name) {
        source.input.reportValidity();
        return;
      }
      event.target.disabled = true;
      try {
        const { error } = await supabase.rpc("revoke_agent_token", { p_source: name });
        if (error) throw error;
        output.replaceChildren();
        revokeStatus.textContent = "Token revoked.";
      } catch (error) {
        revokeStatus.textContent = error.message;
      } finally {
        event.target.disabled = false;
      }
    }), revokeStatus, output);
    dialog.addEventListener("close", () => output.replaceChildren(), { once: true });
  });
}

function renderHeader() {
  document.querySelector("#workspace-label").textContent = user ? "Your workspace" : "Interactive demo";
  topActions.replaceChildren();
  if (user) {
    topActions.append(button("Connect an agent", "secondary", connectAgents),
      button("Sign out", "quiet", async () => {
        const { error } = await supabase.auth.signOut();
        if (error) status(error.message);
      }));
  } else if (supabase) {
    topActions.append(button("Sign in", "secondary", () => signIn()));
  }
}

function editor(initial) {
  const activeTopic = topic;
  const owner = user?.id;
  showDialog("Publish a decision", (container) => {
    const decision = field("Decision for " + activeTopic, "textarea", "What should both agents use?");
    decision.input.maxLength = 2000;
    decision.input.rows = 4;
    decision.input.value = initial;
    form(container, [decision], "Publish decision", async () => {
      const value = decision.input.value.trim();
      if (!value) throw new Error("Enter the decision you want to publish.");
      const resolution = { topic: activeTopic, decision: value, published_at: new Date().toISOString(), unpublished_at: null };
      if (owner) {
        const { data, error } = await supabase.rpc("publish_decision", { p_topic: activeTopic, p_decision: value });
        if (error) throw error;
        resolution.published_at = data;
      }
      if (user?.id !== owner) return;
      resolutions = [...resolutions.filter((row) => row.topic !== activeTopic), resolution];
      dialog.close();
      renderWorkspace();
      status(user ? "Published. Connected agents can recall this decision." : "Published in this demo. Both agents now recall the same decision.");
    });
  });
}

function openTopic() {
  showDialog("Open a topic", (container) => {
    const fieldTopic = field("Topic key", "text", "ship-date");
    fieldTopic.input.maxLength = 80;
    form(container, [fieldTopic], "Open topic", () => {
      const value = fieldTopic.input.value.trim();
      if (!topicPattern.test(value)) throw new Error("Use lowercase letters, numbers, and hyphens.");
      topic = value;
      dialog.close();
      status();
      renderWorkspace();
    });
  });
}

async function reviewAction(control, procedure, args, success, unavailable) {
  const owner = user?.id;
  if (!owner) return;
  control.disabled = true;
  try {
    const { data, error } = await supabase.rpc(procedure, args);
    if (user?.id !== owner) return;
    if (error) throw error;
    status(data ? success : unavailable);
    await refresh(owner);
  } catch (error) {
    if (user?.id === owner) status(error.message);
  } finally {
    control.disabled = false;
  }
}

function dismissalButton(row, dismissed) {
  return button(dismissed ? "Dismiss claim" : "Restore claim", "quiet", (event) => reviewAction(
    event.currentTarget,
    "set_observation_dismissed",
    { p_observation_id: row.id, p_dismissed: dismissed },
    dismissed ? "Claim dismissed." : "Claim restored.",
    "That claim is no longer available.",
  ));
}

const comparisonCopy = {
  waiting: ["", "Waiting for comparison"],
  match: ["=", "Claims match"],
  different: ["≈", "Different wording"],
  conflict: ["≠", "Likely conflict"],
};

function renderWorkspace() {
  const latest = latestBySource(claims.filter((row) => row.topic === topic && !row.dismissed_at));
  const archived = dismissedClaims.filter((row) => row.topic === topic);
  const decisionRecord = resolutions.find((row) => row.topic === topic);
  const approval = decisionRecord && !decisionRecord.unpublished_at;
  const comparison = compareClaims(latest);
  const [symbol, comparisonLabel] = comparisonCopy[comparison];
  const toolbar = element("div", "comparison-heading");
  const heading = element("div", "topic-heading");
  const topicLabel = element("h2", "", topic === "ship-date" ? "Ship date" : topic.replaceAll("-", " "));
  heading.append(topicLabel, element("span", "topic-key", topic));
  toolbar.append(heading);
  if (user) {
    const picker = element("select");
    picker.setAttribute("aria-label", "Switch topic");
    const keys = [...new Set([topic, ...claims.map((row) => row.topic), ...dismissedClaims.map((row) => row.topic), ...resolutions.map((row) => row.topic)])].sort();
    for (const value of keys) {
      const option = element("option", "", value);
      option.value = value;
      option.selected = value === topic;
      picker.append(option);
    }
    picker.addEventListener("change", () => {
      topic = picker.value;
      status();
      renderWorkspace();
    });
    toolbar.append(picker, button("Open topic", "quiet", openTopic));
  } else {
    toolbar.append(button("Reset demo", "quiet", () => {
      resolutions = [];
      status();
      renderWorkspace();
    }));
  }
  const board = element("section", "board");
  const strip = element("div", `comparison-status ${comparison === "conflict" ? "mismatch" : ""}`);
  if (symbol) {
    const indicator = element("span", "indicator", symbol);
    indicator.setAttribute("aria-hidden", "true");
    strip.append(indicator);
  }
  strip.append(element("strong", "", comparisonLabel),
    element("span", "claim-count", `${latest.length} agent ${latest.length === 1 ? "report" : "reports"}`));
  board.append(strip);

  const grid = element("div", "claims");
  for (const [index, row] of latest.entries()) {
    const card = element("article", "claim");
    const name = element("div", "agent");
    name.append(element("span", index % 2 ? "agent-icon indigo" : "agent-icon coral", row.source.slice(0, 1).toUpperCase()),
      element("h3", "", row.source));
    const actions = element("div", "claim-actions");
    actions.append(button("Use this claim", "claim-button", () => editor(row.claim)));
    if (user) actions.append(dismissalButton(row, true));
    card.append(name, element("p", "quote", row.claim), actions);
    grid.append(card);
  }
  if (latest.length < 2) {
    const empty = element("div", "empty");
    empty.append(element("h3", "", latest.length ? "Waiting for another claim" : "Waiting for agent claims"),
      element("p", "", "Ask each agent what it remembers about this topic, then have it call remember with the topic key above."));
    grid.append(empty);
  }
  board.append(grid);

  const decision = element("section", `decision ${approval ? "published" : ""}`);
  const detail = element("div", "decision-content");
  const decisionTitle = approval ? "Published decision" : decisionRecord ? "Unpublished decision" : "Shared decision";
  detail.append(element("h3", "", decisionTitle),
    element("p", "", decisionRecord?.decision ?? "Choose a claim or write the decision yourself."));
  const actions = element("div", "decision-actions");
  const editLabel = approval ? "Edit decision" : decisionRecord ? "Publish again" : "Write a decision";
  actions.append(button(editLabel, "primary", () => editor(decisionRecord?.decision ?? "")));
  if (user && approval) {
    actions.append(button("Unpublish", "quiet", (event) => reviewAction(
      event.currentTarget,
      "unpublish_decision",
      { p_topic: decisionRecord.topic, p_published_at: decisionRecord.published_at },
      "Decision unpublished. Connected agents can no longer recall it.",
      "The decision changed. Review the latest version before unpublishing.",
    )));
  }
  decision.append(element("span", "decision-icon", approval ? "✓" : "↳"), detail, actions);

  const previousArchive = workspace.querySelector(".dismissed-claims");
  workspace.replaceChildren(toolbar, board, decision);
  if (archived.length) {
    const archive = element("details", "dismissed-claims");
    archive.dataset.topic = topic;
    archive.open = previousArchive?.dataset.topic === topic && previousArchive.open;
    archive.append(element("summary", "", `Dismissed claims (${archived.length})`));
    for (const row of archived) {
      const report = element("div", "dismissed-claim");
      report.append(element("strong", "", row.source), element("p", "", row.claim), dismissalButton(row, false));
      archive.append(report);
    }
    workspace.append(archive);
  }
}

async function refresh(owner) {
  const currentRequest = ++requestId;
  const [reports, dismissed, approved] = await Promise.all([
    supabase.from("latest_observations").select("id,topic,source,claim,dismissed_at").eq("owner_id", owner).order("id", { ascending: false }),
    supabase.from("observations").select("id,topic,source,claim").eq("owner_id", owner).not("dismissed_at", "is", null).order("id", { ascending: false }),
    supabase.from("resolutions").select("topic,decision,published_at,unpublished_at").eq("owner_id", owner),
  ]);
  if (currentRequest !== requestId || user?.id !== owner) return;
  const error = reports.error ?? dismissed.error ?? approved.error;
  if (error) {
    status(error.message);
    return;
  }
  claims = reports.data;
  dismissedClaims = dismissed.data;
  resolutions = approved.data;
  renderWorkspace();
}

async function changeSession(nextUser) {
  if (user?.id === nextUser?.id) return;
  requestId++;
  user = nextUser;
  if (dialog.open) dialog.close();
  if (channel) {
    void supabase.removeChannel(channel);
    channel = null;
  }
  topic = "ship-date";
  claims = user ? [] : demoClaims;
  dismissedClaims = [];
  resolutions = [];
  status();
  renderHeader();
  renderWorkspace();
  if (!user) return;
  const owner = user.id;
  const filter = `owner_id=eq.${owner}`;
  channel = supabase.channel(`memory-diff-${owner}`)
    .on("postgres_changes", { event: "*", schema: "public", table: "observations", filter }, () => void refresh(owner))
    .on("postgres_changes", { event: "*", schema: "public", table: "resolutions", filter }, () => void refresh(owner))
    .subscribe((state) => {
      if (state === "SUBSCRIBED") void refresh(owner);
      if (user?.id === owner && (state === "CHANNEL_ERROR" || state === "TIMED_OUT")) {
        status("Live updates are reconnecting. Reload the page to refresh immediately.");
      }
    });
  await refresh(owner);
}

renderHeader();
renderWorkspace();
const callbackUrl = new URL(location.href);
const callbackParams = new URLSearchParams(callbackUrl.hash.slice(1));
for (const params of [callbackUrl.searchParams, callbackParams]) {
  if (!params.has("error_code")) continue;
  for (const field of ["error", "error_code", "error_description"]) params.delete(field);
  callbackUrl.hash = callbackParams.toString();
  history.replaceState(history.state, "", callbackUrl);
  status("Sign-in didn’t finish. Try signing in again.");
}
supabase?.auth.onAuthStateChange((_event, session) => {
  setTimeout(() => void changeSession(session?.user ?? null), 0);
});
