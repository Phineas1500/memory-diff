export function latestBySource(observations) {
  const latest = new Map();
  for (const observation of observations) {
    if (!latest.has(observation.source)) latest.set(observation.source, observation);
  }
  return [...latest.values()].sort((a, b) => a.source.localeCompare(b.source));
}

export function claimsDisagree(claims) {
  const normalize = (claim) => claim.trim().toLowerCase().replace(/[.!?]+$/, "").replace(/\s+/g, " ");
  return new Set(claims.map(({ claim }) => normalize(claim))).size > 1;
}

export function element(tag, className, content) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content !== undefined) node.textContent = content;
  return node;
}

export function button(label, className, onClick) {
  const node = element("button", className, label);
  node.type = "button";
  node.addEventListener("click", onClick);
  return node;
}
