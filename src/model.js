export function latestBySource(observations) {
  const latest = new Map();
  for (const observation of observations) {
    if (!latest.has(observation.source)) latest.set(observation.source, observation);
  }
  return [...latest.values()].sort((a, b) => a.source.localeCompare(b.source));
}

const weekdays = new Map(
  ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]
    .flatMap((day) => [[day, day], [day.slice(0, 3), day]]),
);

function normalizedClaim(claim) {
  return claim.normalize("NFKC").trim().toLowerCase()
    .replaceAll("’", "'").replace(/\s+/g, " ").replace(/[.!]+$/, "");
}

function scheduleFor(claim) {
  const match = /^(ship|release|deploy) (?:on )?([a-z]+)$/.exec(claim);
  const day = weekdays.get(match?.[2]);
  return day ? { action: match[1], day } : null;
}

function negatedAction(claim) {
  return /^(?:don't|do not) ((?:allow|deploy|enable|include|publish|release|require|ship|support|use) .+)$/
    .exec(claim)?.[1];
}

export function compareClaims(claims) {
  if (claims.length < 2) return "waiting";
  const wording = new Set(claims.map(({ claim }) => normalizedClaim(claim)));
  if (wording.size === 1) return "match";

  const schedules = new Map();
  let scheduleCount = 0;
  for (const claim of wording) {
    if (!claim.endsWith("?") && wording.has(negatedAction(claim))) return "conflict";

    const schedule = scheduleFor(claim);
    if (!schedule) continue;
    scheduleCount++;
    const day = schedules.get(schedule.action);
    if (day && day !== schedule.day) return "conflict";
    schedules.set(schedule.action, schedule.day);
  }
  if (scheduleCount === wording.size && schedules.size === 1) return "match";
  return "different";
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
