import claudeLogo from "../assets/logos/claude.svg";
import codexLogo from "../assets/logos/codex.svg";
import geminiLogo from "../assets/logos/gemini-cli.svg";
import cursorMark from "../assets/logos/cursor.svg?raw";
import copilotMark from "../assets/logos/github-copilot.svg?raw";
import openaiMark from "../assets/logos/openai.svg?raw";
import windsurfMark from "../assets/logos/windsurf.svg?raw";

// Each agent gets a lane color for its highlights and its line into the decision.
// Known clients use their own logo and brand color; anything else gets a monogram.
const brands = [
  { test: /claude|anthropic/i, image: claudeLogo, lane: "#d97757" },
  { test: /codex/i, image: codexLogo, lane: "#4c5bf5", bleed: true },
  { test: /gemini/i, image: geminiLogo, lane: "#207cfe", bleed: true },
  { test: /copilot/i, inline: copilotMark, lane: "#8250df" },
  { test: /cursor/i, inline: cursorMark, lane: "#3c4459" },
  { test: /windsurf/i, inline: windsurfMark, lane: "#0b9e8a" },
  { test: /openai|chatgpt|\bgpt\b/i, inline: openaiMark, lane: "#0f8f72" },
];
const fallbackLanes = ["#0e9384", "#c11574", "#b54708", "#3b7c0f", "#6938ef", "#026aa2"];

export const clientPresets = [
  { id: "claude", name: "Claude Code" },
  { id: "codex", name: "Codex" },
  { id: "other", name: "" },
];

const brandFor = (source) => brands.find(({ test }) => test.test(source));

// One color per source, in order. Agents without a brand take the next spare color,
// so two of them on the same board never share one.
export function agentLanes(sources) {
  let spare = 0;
  return sources.map((source) => brandFor(source)?.lane ?? fallbackLanes[spare++ % fallbackLanes.length]);
}

export function agentAvatar(source, lane = fallbackLanes[0]) {
  const brand = brandFor(source);
  const node = document.createElement("span");
  node.className = "avatar";
  node.setAttribute("aria-hidden", "true");
  if (brand?.image) {
    const image = document.createElement("img");
    image.src = brand.image;
    image.alt = "";
    if (brand.bleed) node.classList.add("bleed");
    node.append(image);
  } else if (brand?.inline) {
    node.innerHTML = brand.inline;
  } else {
    node.classList.add("monogram");
    node.style.setProperty("--lane", lane);
    node.textContent = source.trim().slice(0, 1).toUpperCase() || "?";
  }
  return node;
}
