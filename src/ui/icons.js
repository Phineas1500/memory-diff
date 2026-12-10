const NS = "http://www.w3.org/2000/svg";

const strokes = {
  plus: "M12 5v14M5 12h14",
  close: "M6 6l12 12M18 6 6 18",
  check: "m5 12.5 4.5 4.5L19 7.5",
  copy: "M10 9h8a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-8a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2zM16 9V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2",
  pencil: "M4 20h4L19.5 8.5a2.1 2.1 0 0 0-3-3L5 17zM14.5 7.5l3 3",
  reset: "M4 12a8 8 0 1 0 2.5-5.8M4 4.5V9h4.5",
  plug: "M9 3v5M15 3v5M7 8h10v3a5 5 0 0 1-10 0zM12 16v5",
  signOut: "M10 5H6.5A1.5 1.5 0 0 0 5 6.5v11A1.5 1.5 0 0 0 6.5 19H10M15 8l4 4-4 4M19 12H9.5",
  alert: "M12 8v5M12 16.5v.01M10.3 4.2 3.2 16.5A2 2 0 0 0 4.9 19.5h14.2a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0z",
  info: "M12 11v5.5M12 7.5v.01M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z",
};

function svg(viewBox, size, className) {
  const node = document.createElementNS(NS, "svg");
  node.setAttribute("viewBox", viewBox);
  node.setAttribute("width", size);
  node.setAttribute("height", size);
  node.setAttribute("class", className);
  node.setAttribute("aria-hidden", "true");
  node.setAttribute("focusable", "false");
  return node;
}

function path(d, className) {
  const node = document.createElementNS(NS, "path");
  node.setAttribute("d", d);
  if (className) node.setAttribute("class", className);
  return node;
}

export function icon(name, size = 16) {
  const node = svg("0 0 24 24", size, "icon");
  node.append(path(strokes[name]));
  return node;
}

// The status glyphs share one idea with the logo: two halves of the same memory.
// Offset halves disagree, aligned halves agree, a solid disc is the published decision.
const halves = {
  differ: ["M7.5 1v11.5a5.75 5.75 0 0 1 0-11.5z", "M8.5 3.5V15a5.75 5.75 0 0 0 0-11.5z"],
  match: ["M7.5 2.25v11.5a5.75 5.75 0 0 1 0-11.5z", "M8.5 2.25v11.5a5.75 5.75 0 0 0 0-11.5z"],
};

export function glyph(state, size = 16) {
  const node = svg("0 0 16 16", size, `glyph glyph-${state}`);
  if (state === "published") {
    const disc = document.createElementNS(NS, "circle");
    disc.setAttribute("cx", 8);
    disc.setAttribute("cy", 8);
    disc.setAttribute("r", 6.75);
    disc.setAttribute("class", "glyph-disc");
    node.append(disc, path("m5 8.3 2 2 4-4.2", "glyph-check"));
  } else if (state === "waiting") {
    node.append(path(halves.match[0], "half-a"), path("M8.75 2.6a5.4 5.4 0 0 1 0 10.8", "half-pending"));
  } else {
    const [left, right] = halves[state] ?? halves.differ;
    node.append(path(left, "half-a"), path(right, "half-b"));
  }
  return node;
}

export function mark(size = 28) {
  const node = svg("0 0 32 32", size, "brand-mark");
  node.append(path("M15 2v23a11.5 11.5 0 0 1 0-23z", "half-a"), path("M17 7v23a11.5 11.5 0 0 0 0-23z", "half-b"));
  return node;
}

export function withIcon(node, name, size) {
  node.prepend(icon(name, size));
  node.classList.add("has-icon");
  return node;
}

export function iconButton(label, name, className, onClick) {
  const node = document.createElement("button");
  node.type = "button";
  node.className = className;
  node.setAttribute("aria-label", label);
  node.title = label;
  node.append(icon(name, 18));
  node.addEventListener("click", onClick);
  return node;
}
