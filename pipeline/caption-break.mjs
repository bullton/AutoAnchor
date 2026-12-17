import { splitTitleIndex } from "./title-break.mjs";

export const CAPTION_PUNCT = /[，,、；;：:。！？!?]/;

/** Split a sentence into punctuation-terminated clauses while preserving single ASCII spaces. */
export function captionClauses(text) {
  const stripped = String(text || "").replace(/[。；;]+$/g, "");
  const clean = stripped
    .replace(/(?<=[A-Za-z0-9])[ \t]+(?=[A-Za-z0-9])/g, "\u0000")
    .replace(/\s+/g, "")
    .replace(/\u0000/g, " ");

  const primary = (clean.match(/[^，,、；;：:。！？!?]*[，,、；;：:。！？!?]?/g) || [])
    .map((part) => part.trim())
    .filter(Boolean);

  const out = [];
  for (const part of primary) {
    if (Array.from(part).length > 16 && part.includes("——")) {
      for (const sub of part.split(/(?<=——)/)) {
        const trimmed = sub.trim();
        if (trimmed) out.push(trimmed);
      }
    } else {
      out.push(part);
    }
  }
  return out;
}

function splitLongClause(clause, soft = 14, hard = 16) {
  const chars = Array.from(String(clause || "").trim());
  const n = chars.length;
  if (!n) return [];
  if (n <= hard) return [chars.join("")];

  // Prefer punctuation near target width first if present inside an over-long clause.
  const parts = Math.ceil(n / soft);
  const target = Math.ceil(n / parts);
  let cut = -1;
  for (let k = Math.max(4, target - 2); k <= Math.min(n - 2, target + 4); k += 1) {
    if (CAPTION_PUNCT.test(chars[k - 1])) {
      cut = k;
      break;
    }
  }

  if (cut < 1 || cut >= n) {
    const idx = splitTitleIndex(chars.join(""));
    if (idx >= 2 && idx <= n - 2) {
      cut = idx;
    } else {
      cut = target;
    }
  }

  if (cut < 1 || cut >= n) return [chars.join("")];
  const left = chars.slice(0, cut).join("").trim();
  const right = chars.slice(cut).join("").trim();
  return [...splitLongClause(left, soft, hard), ...splitLongClause(right, soft, hard)];
}

/** Split narration into short subtitle cues without cutting inside words or numbers. */
export function splitCaption(text, { soft = 14, hard = 16 } = {}) {
  const chunks = [];
  let current = "";
  for (const clause of captionClauses(text)) {
    const pieces = splitLongClause(clause, soft, hard);
    if (pieces.length > 1) {
      if (current) {
        chunks.push(current);
        current = "";
      }
      const tail = pieces.pop();
      chunks.push(...pieces);
      current = tail || "";
      continue;
    }
    const piece = pieces[0] || "";
    if (!piece) continue;
    if (!current) {
      current = piece;
    } else if (Array.from(current).length + Array.from(piece).length <= soft) {
      current += piece;
    } else {
      chunks.push(current);
      current = piece;
    }
  }
  if (current) chunks.push(current);

  if (chunks.length > 1 && Array.from(chunks[chunks.length - 1]).length < 5) {
    const last = chunks.pop();
    const prev = chunks.pop();
    const merged = prev + last;
    const mChars = Array.from(merged);
    if (mChars.length <= soft) {
      chunks.push(merged);
    } else if (mChars.length <= hard + 4) {
      let cut = -1;
      const mid = Math.ceil(mChars.length / 2);
      for (let k = Math.max(4, mid - 2); k <= Math.min(mChars.length - 4, mid + 3); k += 1) {
        if (CAPTION_PUNCT.test(mChars[k - 1])) {
          cut = k;
          break;
        }
      }
      if (cut < 0) {
        const idx = splitTitleIndex(merged);
        if (idx >= 4 && mChars.length - idx >= 4) cut = idx;
      }
      if (cut > 0 && cut <= hard && mChars.length - cut <= hard) {
        chunks.push(mChars.slice(0, cut).join(""), mChars.slice(cut).join(""));
      } else {
        chunks.push(prev, last);
      }
    } else {
      chunks.push(prev, last);
    }
  }

  for (let i = 0; i < chunks.length; i += 1) {
    if (i > 0 && /^[”’」』）]/.test(chunks[i])) {
      chunks[i - 1] += chunks[i][0];
      chunks[i] = chunks[i].slice(1);
    }
    if (i < chunks.length - 1 && /[“‘「『（]$/.test(chunks[i])) {
      chunks[i + 1] = chunks[i].slice(-1) + chunks[i + 1];
      chunks[i] = chunks[i].slice(0, -1);
    }
  }
  return chunks.filter(Boolean);
}

/** Word-safe ASS line wrapping fallback for subtitles exceeding `max` characters. */
export function wrapCaption(text, max = 16) {
  const raw = String(text || "").trim();
  if (Array.from(raw).length <= max) return raw;
  return splitLongClause(raw, Math.max(8, max - 2), max).join("\\N");
}
