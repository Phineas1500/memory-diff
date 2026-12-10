import { createClient } from "@supabase/supabase-js";
import { button, claimsDisagree, element, latestBySource } from "./model.js";
import { agentAvatar, agentLanes, clientPresets } from "./ui/agents.js";
import { emptyArt } from "./ui/art.js";
import { diffClaims } from "./ui/diff.js";
import { glyph, icon, iconButton, withIcon } from "./ui/icons.js";
import { drawRail } from "./ui/rail.js";
import { groupTopics, topicPrefix, topicTitle, topicWords } from "./ui/topics.js";
import githubMark from "./assets/logos/github.svg?raw";
import mcpMark from "./assets/logos/mcp.svg?raw";
import "./style.css";

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
const supabase = url && key ? createClient(url, key) : null;
const topicPattern = /^[a-z0-9][a-z0-9-]{0,79}$/;
const demoClaims = [
  { source: "Claude Code", claim: "Ship Friday.", topic: "ship-date" },
  { source: "Codex", claim: "Ship Monday.", topic: "ship-date" },
  { source: "Claude Code", claim: "Style with Tailwind CSS. No CSS-in-JS.", topic: "styling" },
  { source: "Codex", claim: "Style with Tailwind CSS. No CSS-in-JS.", topic: "styling" },
  { source: "Claude Code", claim: "Run unit tests with Vitest and end-to-end tests with Playwright.", topic: "test-runner" },
  { source: "Codex", claim: "Run unit tests with Jest and end-to-end tests with Playwright.", topic: "test-runner" },
  { source: "Codex", claim: "Store embeddings in pgvector on Supabase.", topic: "vector-store" },
];
const stateLabels = {
  differ: "Agents disagree",
  match: "Agents agree",
  published: "Decision published",
  waiting: "Waiting for claims",
};
const workspace = document.querySelector("#workspace");
const topActions = document.querySelector("#top-actions");
const introActions = document.querySelector("#intro-actions");
const feedback = document.querySelector("#feedback");
const dialog = document.querySelector("#dialog");
const relative = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

let user = null;
let channel;
let topic = "ship-date";
let claims = demoClaims;
let resolutions = [];
let requestId = 0;
let toastTimer;
let fresh = null;
let pinned = false;
let loading = false;
let arrivals = new Set();

function status(message = "", kind = "info") {
  clearTimeout(toastTimer);
  feedback.replaceChildren();
  if (!message) return;
  const toast = element("div", `toast ${kind}`);
  toast.append(kind === "success" ? glyph("published", 18) : icon(kind === "error" ? "alert" : "info", 18),
    element("p", "", message), iconButton("Dismiss", "close", "toast-close", () => status()));
  feedback.append(toast);
  if (kind !== "error") toastTimer = setTimeout(() => status(), 7000);
}

function timeAgo(value) {
  const elapsed = (Date.now() - new Date(value).getTime()) / 1000;
  if (!Number.isFinite(elapsed)) return "";
  if (elapsed < 45) return "just now";
  if (elapsed < 3600) return relative.format(-Math.round(elapsed / 60), "minute");
  if (elapsed < 86400) return relative.format(-Math.round(elapsed / 3600), "hour");
  if (elapsed < 86400 * 30) return relative.format(-Math.round(elapsed / 86400), "day");
  return new Date(value).toLocaleDateString("en", { month: "short", day: "numeric", year: "numeric" });
}

function copyButton(getText, label) {
  const node = button(label, "secondary copy", async () => {
    try {
      await navigator.clipboard.writeText(getText());
      node.replaceChildren(icon("check"), "Copied");
    } catch {
      node.replaceChildren("Select the text and copy it");
    }
  });
  return withIcon(node, "copy");
}

function showDialog(title, build) {
  const head = element("header", "dialog-head");
  head.append(element("h2", "", title), iconButton("Close", "close", "icon-button dialog-close", () => dialog.close()));
  dialog.replaceChildren(head);
  build(dialog);
  dialog.showModal();
}

function field(label, type, placeholder, hint) {
  const wrapper = element("label", "field");
  const input = element(type === "textarea" ? "textarea" : "input");
  if (type !== "textarea") input.type = type;
  input.placeholder = placeholder;
  input.required = true;
  wrapper.append(element("span", "", label), input);
  if (hint) wrapper.append(element("small", "field-hint", hint));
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
    delete message.dataset.kind;
    try {
      message.textContent = await onSubmit() ?? "";
    } catch (error) {
      message.dataset.kind = "error";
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
      message.dataset.kind = "error";
      message.textContent = "Could not start GitHub sign-in. Try again.";
      signInButton.disabled = false;
    }
  });
  const logo = element("span", "button-logo");
  logo.setAttribute("aria-hidden", "true");
  logo.innerHTML = githubMark;
  signInButton.prepend(logo);
  container.append(signInButton, message, element("p", "auth-divider", "Or use email"));
}

function signIn(createAccount = false) {
  if (dialog.open) dialog.close();
  showDialog(createAccount ? "Create your workspace" : "Sign in", (container) => {
    container.append(element("p", "dialog-lead", createAccount
      ? "A private place to compare what your own agents remember."
      : "Open your workspace to compare claims from your own agents."));
    const social = element("div", "social-sign-in");
    container.append(social);
    void githubSignIn(social);
    const email = field("Email", "email", "you@example.com");
    email.input.autocomplete = "email";
    const password = field("Password", "password", createAccount ? "At least 8 characters" : "");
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
    container.append(button(createAccount ? "Already have an account?" : "Create an account", "quiet switch", () => signIn(!createAccount)));
  });
}

function commandTabs(commands, selected) {
  const labels = { claude: "Claude Code", codex: "Codex", other: "Another client" };
  const node = element("div", "commands");
  const tabs = element("div", "tabs");
  tabs.setAttribute("role", "tablist");
  tabs.setAttribute("aria-label", "Client");
  const panel = element("div", "command");
  panel.setAttribute("role", "tabpanel");
  const show = (id) => {
    for (const tab of tabs.children) tab.setAttribute("aria-selected", String(tab.dataset.id === id));
    panel.replaceChildren(element("pre", "", commands[id]),
      copyButton(() => commands[id], id === "other" ? "Copy details" : "Copy command"));
  };
  for (const [id, label] of Object.entries(labels)) {
    const tab = button(label, "tab", () => show(id));
    tab.dataset.id = id;
    tab.setAttribute("role", "tab");
    tabs.append(tab);
  }
  show(selected);
  node.append(tabs, panel);
  return node;
}

function connectAgents() {
  showDialog("Connect an agent", (container) => {
    container.append(element("p", "dialog-lead", "Give each client its own token so its claims appear under the right name."));
    const source = field("Agent name", "text", "Claude Code or Codex", "Claims saved with this token appear under this name.");
    source.input.maxLength = 60;
    let client = clientPresets[0];
    source.input.value = client.name;
    const picker = element("div", "client-picker");
    picker.setAttribute("role", "radiogroup");
    picker.setAttribute("aria-label", "Client");
    for (const preset of clientPresets) {
      const option = element("label", "client-option");
      const radio = element("input");
      radio.type = "radio";
      radio.name = "client";
      radio.checked = preset === client;
      radio.addEventListener("change", () => {
        client = preset;
        source.input.value = preset.name;
        if (!preset.name) source.input.focus();
      });
      let avatar;
      if (preset.name) avatar = agentAvatar(preset.name);
      else {
        avatar = element("span", "avatar");
        avatar.setAttribute("aria-hidden", "true");
        avatar.innerHTML = mcpMark;
      }
      option.append(radio, avatar, element("span", "", preset.name || "Another client"));
      picker.append(option);
    }
    const output = element("div", "token-output");
    form(container, [{ wrapper: picker }, source], "Generate or replace token", async () => {
      const name = source.input.value.trim();
      if (!name) throw new Error("Enter an agent name.");
      output.replaceChildren();
      const { data: token, error } = await supabase.rpc("issue_agent_token", { p_source: name });
      if (error) throw error;
      const endpoint = `${url}/functions/v1/memory-mcp`;
      output.append(commandTabs({
        claude: `claude mcp add --transport http memory-diff ${endpoint} --header "Authorization: Bearer ${token}"`,
        codex: `export MEMORY_DIFF_TOKEN=${token}\ncodex mcp add memory-diff --url ${endpoint} --bearer-token-env-var MEMORY_DIFF_TOKEN`,
        other: `URL: ${endpoint}\nHeader: Authorization: Bearer ${token}`,
      }, client.id));
      return "Copy the command now. Generating another token for this name revokes the previous one.";
    });
    const revokeStatus = element("p", "feedback");
    revokeStatus.setAttribute("role", "status");
    const revoke = button("Revoke token for this name", "quiet danger", async () => {
      const name = source.input.value.trim();
      if (!name) {
        source.input.reportValidity();
        return;
      }
      revoke.disabled = true;
      delete revokeStatus.dataset.kind;
      try {
        const { error } = await supabase.rpc("revoke_agent_token", { p_source: name });
        if (error) throw error;
        output.replaceChildren();
        revokeStatus.textContent = "Token revoked.";
      } catch (error) {
        revokeStatus.dataset.kind = "error";
        revokeStatus.textContent = error.message;
      } finally {
        revoke.disabled = false;
      }
    });
    const foot = element("div", "dialog-foot");
    foot.append(revoke, revokeStatus);
    container.append(output, foot);
    dialog.addEventListener("close", () => output.replaceChildren(), { once: true });
  });
}

function accountMenu() {
  const wrapper = element("div", "account");
  const toggle = element("button", "account-toggle", (user.email ?? "?").slice(0, 1).toUpperCase());
  toggle.type = "button";
  toggle.title = "Account";
  toggle.setAttribute("aria-label", "Account");
  toggle.setAttribute("aria-expanded", "false");
  const menu = element("div", "account-menu");
  menu.hidden = true;
  const setOpen = (open) => {
    menu.hidden = !open;
    toggle.setAttribute("aria-expanded", String(open));
  };
  toggle.addEventListener("click", () => setOpen(menu.hidden));
  wrapper.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || menu.hidden) return;
    setOpen(false);
    toggle.focus();
  });
  wrapper.addEventListener("focusout", (event) => {
    if (!wrapper.contains(event.relatedTarget)) setOpen(false);
  });
  menu.append(element("p", "account-label", "Signed in as"), element("p", "account-email", user.email ?? "Your account"),
    withIcon(button("Sign out", "quiet", async () => {
      const { error } = await supabase.auth.signOut();
      if (error) status(error.message, "error");
    }), "signOut"));
  wrapper.append(toggle, menu);
  return wrapper;
}

function renderHeader() {
  document.body.dataset.mode = user ? "workspace" : "demo";
  const label = document.querySelector("#workspace-label");
  label.textContent = user ? "Your workspace" : "Sample workspace";
  label.title = user ? "Claims appear here as your agents report them" : "";
  topActions.replaceChildren();
  introActions.replaceChildren();
  if (user) {
    topActions.append(withIcon(button("Connect an agent", "secondary", connectAgents), "plug"), accountMenu());
  } else if (supabase) {
    topActions.append(button("Sign in", "secondary", () => signIn()));
    introActions.append(button("Create a workspace", "primary", () => signIn(true)));
  }
}

function editor(initial) {
  const activeTopic = topic;
  const owner = user?.id;
  showDialog("Publish a decision", (container) => {
    const lead = element("p", "dialog-lead");
    lead.append("Agents that call recall for ", element("code", "", activeTopic), " get this answer.");
    const decision = field("Decision", "textarea", "What should every agent use?");
    decision.input.maxLength = 2000;
    decision.input.rows = 4;
    decision.input.value = initial;
    const picks = element("div", "picks");
    const reported = latestBySource(claims.filter((row) => row.topic === activeTopic));
    if (reported.length) picks.append(element("span", "picks-label", "Start from"));
    const colors = agentLanes(reported.map((row) => row.source));
    for (const [index, row] of reported.entries()) {
      const pick = button(row.source, "pick", () => {
        decision.input.value = row.claim;
        decision.input.focus();
      });
      pick.prepend(agentAvatar(row.source, colors[index]));
      picks.append(pick);
    }
    container.append(lead);
    form(container, [decision, { wrapper: picks }], "Publish decision", async () => {
      const value = decision.input.value.trim();
      if (!value) throw new Error("Enter the decision you want to publish.");
      const resolution = { topic: activeTopic, decision: value, published_at: new Date().toISOString() };
      if (owner) {
        const { data, error } = await supabase.rpc("publish_decision", { p_topic: activeTopic, p_decision: value });
        if (error) throw error;
        resolution.published_at = data;
      }
      if (user?.id !== owner) return;
      resolutions = [...resolutions.filter((row) => row.topic !== activeTopic), resolution];
      dialog.close();
      fresh = activeTopic;
      renderWorkspace();
      fresh = null;
      workspace.querySelector(".decision button")?.focus({ preventScroll: true });
      status(user ? "Published. Connected agents can recall this decision." : "Published in this demo. Both agents now recall the same decision.", "success");
    });
  });
}

function openTopic() {
  showDialog("Open a topic", (container) => {
    container.append(element("p", "dialog-lead", "Agents save and recall claims under a topic key. Open one to compare what they reported."));
    const fieldTopic = field("Topic key", "text", "ship-date", "Lowercase letters, numbers, and hyphens.");
    fieldTopic.input.maxLength = 80;
    fieldTopic.input.autocapitalize = "none";
    fieldTopic.input.spellcheck = false;
    form(container, [fieldTopic], "Open topic", () => {
      const value = fieldTopic.input.value.trim();
      if (!topicPattern.test(value)) throw new Error("Use lowercase letters, numbers, and hyphens.");
      topic = value;
      pinned = true;
      dialog.close();
      status();
      renderWorkspace();
    });
  });
}

const sameClaim = (a, b) => !claimsDisagree([{ claim: a }, { claim: b }]);
const topicKeys = () => [...new Set([topic, ...claims.map((row) => row.topic), ...resolutions.map((row) => row.topic)])].sort();
const quoteSize = ({ length }) => length <= 28 ? "xl" : length <= 90 ? "lg" : length <= 240 ? "md" : "sm";

function topicState(value) {
  if (resolutions.some((row) => row.topic === value)) return "published";
  const latest = latestBySource(claims.filter((row) => row.topic === value));
  if (latest.length < 2) return "waiting";
  return claimsDisagree(latest) ? "differ" : "match";
}

function topicList(keys) {
  const side = element("nav", "topics");
  side.setAttribute("aria-label", "Topics");
  const head = element("div", "topics-head");
  head.append(element("h2", "", "Topics"));
  if (user) head.append(iconButton("Open a topic", "plus", "icon-button", openTopic));
  const list = element("ul", "topic-list");
  for (const [prefix, group] of groupTopics(keys)) {
    if (prefix) {
      const label = element("li", "topic-group", prefix.slice(0, -1));
      label.title = `Topics that start with ${prefix}`;
      list.append(label);
    }
    for (const value of group) {
      const state = topicState(value);
      const item = button("", "topic-item", () => {
        topic = value;
        pinned = true;
        status();
        renderWorkspace();
        workspace.querySelector(".topic-item[aria-current]")?.focus({ preventScroll: true });
      });
      if (value === topic) item.setAttribute("aria-current", "true");
      else if (claims.some((row) => row.topic === value && arrivals.has(row.id))) item.classList.add("arrived");
      item.title = `${value}: ${stateLabels[state].toLowerCase()}`;
      const stack = element("span", "avatar-stack");
      const sources = latestBySource(claims.filter((row) => row.topic === value)).map((row) => row.source);
      const colors = agentLanes(sources);
      sources.slice(0, 3).forEach((source, index) => stack.append(agentAvatar(source, colors[index])));
      item.append(glyph(state), element("span", "topic-name", topicTitle(value, prefix)),
        element("span", "visually-hidden", `. ${stateLabels[state]}`), stack);
      const entry = element("li");
      entry.append(item);
      list.append(entry);
    }
  }
  side.append(head, list);
  if (!user) {
    side.append(withIcon(button("Reset sample", "quiet reset", () => {
      resolutions = [];
      status();
      renderWorkspace();
    }), "reset"));
  }
  return side;
}

function promptBox() {
  const subject = topicWords(topic, topicPrefix(topic, topicKeys()));
  const text = `What do you remember about ${subject}? Save your answer with the memory-diff remember tool under the topic "${topic}".`;
  const box = element("div", "prompt");
  box.append(element("p", "", text), copyButton(() => text, "Copy prompt"));
  return box;
}

function claimCard(row, segments, lane, approval) {
  const card = element("article", arrivals.has(row.id) ? "claim arrived" : "claim");
  card.style.setProperty("--lane", lane);
  const head = element("header", "claim-head");
  head.append(agentAvatar(row.source, lane), element("h3", "", row.source));
  const same = approval ? sameClaim(row.claim, approval.decision) : false;
  if (approval) {
    const verdict = element("span", same ? "verdict same" : "verdict");
    if (same) verdict.append(icon("check", 14));
    verdict.append(same ? "Matches the decision" : "Differs from the decision");
    head.append(verdict);
  }
  const quote = element("p", `quote ${quoteSize(row.claim)}`);
  for (const segment of segments) quote.append(segment.changed ? element("mark", "", segment.text) : segment.text);
  card.append(head, quote);
  if (!same) card.append(button("Use this claim", "claim-button", () => editor(row.claim)));
  return card;
}

function placeholderCard(count) {
  const card = element("div", count ? "claim placeholder" : "claim placeholder empty");
  if (!count) card.append(emptyArt());
  card.append(element("h3", "", count ? "Waiting for a second agent" : "No claims for this topic yet"),
    element("p", "", count
      ? "Ask another agent the same question to see where the answers differ."
      : "Ask each agent what it remembers. Their answers appear here side by side."),
    promptBox());
  if (!count && user) card.append(withIcon(button("Connect an agent", "secondary", connectAgents), "plug"));
  return card;
}

function decisionPanel(approval, latest, state) {
  const panel = element("section", approval ? "decision published" : "decision");
  panel.setAttribute("aria-label", "Shared decision");
  if (!approval) {
    const body = element("div", "decision-body");
    body.append(element("h3", "", "Shared decision"), element("p", "", {
      differ: "Nothing published yet. Use one of the claims above, or write the decision yourself.",
      match: "Your agents agree. Publish their answer so every agent recalls it.",
      waiting: "Nothing published yet. You can write the decision yourself at any time.",
    }[state]));
    panel.append(body, state === "match"
      ? button("Publish their answer", "primary", () => editor(latest[0].claim))
      : button("Write a decision", "primary", () => editor("")));
    return panel;
  }
  const meta = element("div", "decision-meta");
  const when = element("time", "", `Published ${timeAgo(approval.published_at)}`);
  when.dateTime = approval.published_at;
  when.title = new Date(approval.published_at).toLocaleString();
  meta.append(glyph("published", 18), element("h3", "", "Published decision"), when);
  const recall = element("p", "recall");
  recall.append("Any connected agent that calls ", element("code", "", "recall"), " for ", element("code", "", topic), " gets this answer.");
  const foot = element("div", "decision-foot");
  foot.append(recall, withIcon(button("Edit decision", "secondary on-ink", () => editor(approval.decision)), "pencil"));
  panel.append(meta, element("p", "decision-text", approval.decision), foot);
  return panel;
}

function loadingBoard() {
  const side = element("nav", "topics");
  side.setAttribute("aria-label", "Topics");
  const head = element("div", "topics-head");
  head.append(element("h2", "", "Topics"));
  side.append(head, element("div", "skeleton row"), element("div", "skeleton row"), element("div", "skeleton row"));
  const board = element("section", "board");
  board.setAttribute("aria-busy", "true");
  const grid = element("div", "claims");
  grid.dataset.cols = 2;
  grid.append(element("div", "skeleton sheet"), element("div", "skeleton sheet"));
  board.append(element("p", "visually-hidden", "Loading your workspace"), element("div", "skeleton title"), grid);
  const bench = element("div", "bench");
  bench.append(side, board);
  workspace.replaceChildren(bench);
}

function renderWorkspace() {
  if (loading) {
    loadingBoard();
    return;
  }
  const latest = latestBySource(claims.filter((row) => row.topic === topic));
  const approval = resolutions.find((row) => row.topic === topic);
  const disagree = claimsDisagree(latest);
  const state = topicState(topic);
  const count = latest.length;
  const keys = topicKeys();
  const name = topicTitle(topic, topicPrefix(topic, keys));

  const head = element("header", "board-head");
  const title = element("div", "board-title");
  title.append(element("h2", "", name), element("code", "topic-key", topic));
  const pill = element("p", `state ${state}`);
  pill.append(glyph(state), {
    differ: `${count} agents disagree`,
    match: `${count} agents agree`,
    published: "Decision published",
    waiting: count ? "Waiting for a second agent" : "No claims yet",
  }[state]);
  head.append(title, pill);

  const grid = element("div", "claims");
  const segments = disagree
    ? diffClaims(latest.map((row) => row.claim))
    : latest.map((row) => [{ text: row.claim, changed: false }]);
  const colors = agentLanes(latest.map((row) => row.source));
  const lanes = latest.map((row, index) => {
    const color = colors[index];
    grid.append(claimCard(row, segments[index], color, approval));
    if (approval) return { color, state: sameClaim(row.claim, approval.decision) ? "chosen" : "passed" };
    return { color, state: count > 1 && !disagree ? "chosen" : "open" };
  });
  if (count < 2) {
    grid.append(placeholderCard(count));
    lanes.push({ state: "pending" });
  }
  grid.dataset.cols = Math.min(lanes.length, 3);

  const rail = element("div", "rail");
  const board = element("section", fresh === topic ? "board fresh" : "board");
  board.setAttribute("aria-label", `${name} comparison`);
  board.append(head, grid, rail, decisionPanel(approval, latest, state));
  const bench = element("div", "bench");
  bench.append(topicList(keys), board);
  workspace.replaceChildren(bench);
  // On narrow screens the topics scroll sideways; keep the open one in view.
  const strip = bench.firstElementChild;
  const current = strip.querySelector("[aria-current]");
  if (current && strip.scrollWidth > strip.clientWidth) {
    strip.scrollLeft = current.getBoundingClientRect().left - strip.getBoundingClientRect().left - 48;
  }
  drawRail(rail, grid, lanes, state);
}

async function refresh(owner) {
  const currentRequest = ++requestId;
  const [reports, approved] = await Promise.all([
    supabase.from("latest_observations").select("id,topic,source,claim").eq("owner_id", owner).order("id", { ascending: false }),
    supabase.from("resolutions").select("topic,decision,published_at").eq("owner_id", owner),
  ]);
  if (currentRequest !== requestId || user?.id !== owner) return;
  const error = reports.error ?? approved.error;
  if (error) {
    status(error.message, "error");
    if (loading) {
      loading = false;
      renderWorkspace();
    }
    return;
  }
  // Claims that show up after the first load get a brief highlight.
  const known = new Set(claims.map((row) => row.id));
  arrivals = new Set(loading ? [] : reports.data.filter((row) => !known.has(row.id)).map((row) => row.id));
  loading = false;
  claims = reports.data;
  resolutions = approved.data;
  // Until the user picks a topic, open one that has something to compare.
  const active = [...claims, ...resolutions].map((row) => row.topic);
  if (!pinned && active.length && !active.includes(topic)) {
    topic = active.find((value) => topicState(value) === "differ") ?? [...active].sort()[0];
  }
  renderWorkspace();
  arrivals = new Set();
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
  delete document.body.dataset.live;
  loading = Boolean(user);
  topic = "ship-date";
  pinned = false;
  claims = user ? [] : demoClaims;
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
      if (user?.id === owner) document.body.dataset.live = String(state === "SUBSCRIBED");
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
  status("Sign-in didn’t finish. Try signing in again.", "error");
}
supabase?.auth.onAuthStateChange((_event, session) => {
  setTimeout(() => void changeSession(session?.user ?? null), 0);
});
