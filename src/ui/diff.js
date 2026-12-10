const tokenPattern = /\s+|[\p{L}\p{N}]+(?:['’._-][\p{L}\p{N}]+)*|[^\s\p{L}\p{N}]/gu;
const isSpace = (token) => /^\s+$/.test(token);
const key = (token) => token.toLowerCase();

function commonSubsequence(a, b) {
  const width = b.length + 1;
  const table = new Uint16Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      table[i * width + j] = a[i] === b[j]
        ? table[(i + 1) * width + j + 1] + 1
        : Math.max(table[(i + 1) * width + j], table[i * width + j + 1]);
    }
  }
  const common = [];
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    if (a[i] === b[j]) {
      common.push(a[i]);
      i++;
      j++;
    } else if (table[(i + 1) * width + j] >= table[i * width + j + 1]) i++;
    else j++;
  }
  return common;
}

// Splits each claim into runs of text, flagging the words the claims do not all share.
export function diffClaims(texts) {
  const tokens = texts.map((text) => text.match(tokenPattern) ?? []);
  const words = tokens.map((list) => list.filter((token) => !isSpace(token)).map(key));
  let common = words[0] ?? [];
  for (const list of words.slice(1)) common = commonSubsequence(common, list);

  return tokens.map((list) => {
    let cursor = 0;
    const flags = list.map((token) => {
      if (isSpace(token)) return null;
      if (cursor < common.length && key(token) === common[cursor]) {
        cursor++;
        return false;
      }
      return true;
    });
    // A gap between two changed words joins their highlight.
    for (let i = 0; i < flags.length; i++) {
      if (flags[i] === null) flags[i] = flags[i - 1] === true && flags[i + 1] === true;
    }
    const segments = [];
    for (const [i, token] of list.entries()) {
      const last = segments.at(-1);
      if (last && last.changed === flags[i]) last.text += token;
      else segments.push({ text: token, changed: flags[i] });
    }
    return segments;
  });
}
