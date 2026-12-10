// Two blank sheets waiting to be compared, drawn in the same language as the board.
const sheets = `
<svg viewBox="0 0 264 132" width="264" height="132" fill="none">
  <g class="art-sheet">
    <rect x="1" y="1" width="118" height="74" rx="11"/>
    <rect x="145" y="1" width="118" height="74" rx="11"/>
  </g>
  <g class="art-dash">
    <path d="M60 75V86Q60 96 70 96H194Q204 96 204 86V75M132 96V111"/>
    <circle cx="132" cy="121" r="9.5"/>
  </g>
  <g class="art-bar">
    <rect x="16" y="16" width="18" height="18" rx="5"/>
    <rect x="42" y="21" width="44" height="8" rx="4"/>
    <rect x="16" y="46" width="30" height="10" rx="5"/>
    <rect x="160" y="16" width="18" height="18" rx="5"/>
    <rect x="186" y="21" width="36" height="8" rx="4"/>
    <rect x="160" y="46" width="30" height="10" rx="5"/>
  </g>
  <rect class="art-warm" x="52" y="46" width="42" height="10" rx="5"/>
  <rect class="art-cool" x="196" y="46" width="50" height="10" rx="5"/>
</svg>`;

export function emptyArt() {
  const node = document.createElement("div");
  node.className = "art";
  node.setAttribute("aria-hidden", "true");
  node.innerHTML = sheets;
  return node;
}
