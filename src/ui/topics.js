// Agents namespace topic keys by project, such as "memory-diff-ship-date".
// When several keys share a prefix, show the project once and each topic by its own name.
export function topicPrefix(value, keys) {
  const parts = value.split("-");
  let best = "";
  let bestCount = 2;
  for (let size = 1; size < parts.length; size++) {
    const prefix = `${parts.slice(0, size).join("-")}-`;
    const count = keys.filter((other) => other.startsWith(prefix)).length;
    if (count >= bestCount) {
      best = prefix;
      bestCount = count;
    }
  }
  return best;
}

const acronyms = new Set(["ai", "api", "ci", "cd", "cli", "css", "db", "html", "id", "llm", "mcp", "qa", "rls", "sdk", "sql", "sso", "ui", "url", "ux"]);

export function topicWords(value, prefix = "") {
  return (value.slice(prefix.length) || value).split("-")
    .map((word) => acronyms.has(word) ? word.toUpperCase() : word).join(" ");
}

export function topicTitle(value, prefix = "") {
  const name = topicWords(value, prefix);
  return name.charAt(0).toUpperCase() + name.slice(1);
}

export function groupTopics(keys) {
  const groups = new Map();
  for (const value of keys) {
    const prefix = topicPrefix(value, keys);
    if (!groups.has(prefix)) groups.set(prefix, []);
    groups.get(prefix).push(value);
  }
  return [...groups].sort(([a], [b]) => a.localeCompare(b));
}
