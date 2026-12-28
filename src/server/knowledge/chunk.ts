export const CHUNK_TARGET_CHARS = 1500;
export const CHUNK_MAX_CHARS = 2000;
export const CHUNK_OVERLAP_CHARS = 200;
const CHUNK_MIN_CHARS = 400;

export type Chunk = {
  heading: string | null;
  content: string;
  page: number;
  overlap: number;
};

type Unit = { text: string; heading: boolean; page: number };

export function cleanText(text: string) {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function isHeading(line: string): boolean {
  const text = line.trim();
  if (text.length < 3 || text.length > 80) return false;
  if (/[.,;!?।]$/.test(text)) return false;
  if (!/^[\p{L}\p{N}]/u.test(text)) return false;
  const words = text.split(/\s+/);
  if (words.length > 10) return false;

  if (/^(\d+(\.\d+)*\.?|[A-Z]\.|[IVX]+\.)\s+\p{L}/u.test(text)) return true;
  if (text.endsWith(":")) return true;
  const letters = text.replace(/[^\p{L}]/gu, "");
  if (letters.length >= 3 && letters === letters.toUpperCase()) {
    // Only scripts with case: "SHIPPING" yes, Hindi text no.
    return letters !== letters.toLowerCase();
  }
  const capitalised = words.filter((w) => /^\p{Lu}/u.test(w)).length;
  const small = words.filter((w) =>
    /^(a|an|and|the|of|for|to|in|on|or|with|at|by|&)$/i.test(w),
  ).length;
  return words.length >= 1 && capitalised >= Math.max(1, words.length - small);
}

function sentences(text: string): string[] {
  return text.match(/[^.!?।]+(?:[.!?।]+["')\]]*|$)\s*/g) ?? [text];
}

function splitLong(text: string, max: number): string[] {
  if (text.length <= max) return [text];
  const parts: string[] = [];
  let current = "";
  for (const sentence of sentences(text)) {
    if (current && current.length + sentence.length > max) {
      parts.push(current.trim());
      current = "";
    }
    if (sentence.length > max) {
      // One enormous "sentence" (a table, a list without full stops).
      let rest = sentence;
      while (rest.length > max) {
        const cut = rest.lastIndexOf(" ", max);
        const at = cut > max / 2 ? cut : max;
        parts.push(rest.slice(0, at).trim());
        rest = rest.slice(at);
      }
      current = rest;
    } else {
      current += sentence;
    }
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

function unitsOf(pages: string[]): Unit[] {
  const units: Unit[] = [];
  pages.forEach((raw, index) => {
    const page = index + 1;
    for (const paragraph of cleanText(raw).split(/\n{2,}/)) {
      let lines: string[] = [];
      const flush = () => {
        const text = lines.join("\n").trim();
        lines = [];
        if (!text) return;
        for (const part of splitLong(text, CHUNK_TARGET_CHARS)) {
          units.push({ text: part, heading: false, page });
        }
      };
      for (const line of paragraph.split("\n")) {
        if (isHeading(line)) {
          flush();
          units.push({ text: line.trim(), heading: true, page });
        } else {
          lines.push(line);
        }
      }
      flush();
    }
  });
  return units;
}

function joinUnits(units: Unit[]): string {
  return units
    .map(
      (u, i) => (i === 0 ? "" : units[i - 1]!.heading ? "\n" : "\n\n") + u.text,
    )
    .join("");
}

function tailOf(text: string): string {
  const parts = sentences(text);
  let tail = "";
  for (let i = parts.length - 1; i >= 0; i--) {
    const next = parts[i]! + tail;
    if (next.trim().length > CHUNK_OVERLAP_CHARS) break;
    tail = next;
  }
  if (tail.trim()) return tail.trim();
  // The last sentence alone is too long: take its last words.
  const end = text.slice(-CHUNK_OVERLAP_CHARS);
  const space = end.indexOf(" ");
  return (space === -1 ? end : end.slice(space + 1)).trim();
}

export function chunkDocument(pages: string[]): Chunk[] {
  const units = unitsOf(pages);
  if (units.length === 0) return [];
  const whole = joinUnits(units);
  if (whole.length <= CHUNK_MAX_CHARS) {
    const first = units.find((u) => u.heading);
    return [
      {
        heading: units[0]?.heading ? (first?.text ?? null) : null,
        content: whole,
        page: units[0]!.page,
        overlap: 0,
      },
    ];
  }

  const chunks: Chunk[] = [];
  let heading: string | null = null;
  let current: Unit[] = [];
  let overlapText = "";
  let chunkHeading: string | null = null;

  const length = () =>
    (overlapText ? overlapText.length + 2 : 0) + joinUnits(current).length;

  const flush = (continues: boolean) => {
    if (current.length === 0) return;
    const body = joinUnits(current);
    const content = overlapText ? `${overlapText}\n\n${body}` : body;
    chunks.push({
      heading: chunkHeading,
      content,
      page: current[0]!.page,
      overlap: overlapText ? overlapText.length + 2 : 0,
    });
    overlapText = continues ? tailOf(body) : "";
    current = [];
  };

  for (const unit of units) {
    if (unit.heading) {
      if (length() >= CHUNK_MIN_CHARS) flush(false);
      heading = unit.text;
      if (current.length === 0) overlapText = "";
      if (current.every((u) => u.heading)) chunkHeading = heading;
      current.push(unit);
      continue;
    }
    if (
      current.length > 0 &&
      length() + 2 + unit.text.length > CHUNK_TARGET_CHARS
    ) {
      flush(true);
    }
    if (current.length === 0) chunkHeading = heading;
    current.push(unit);
  }
  flush(false);
  return chunks;
}

export function joinChunks(chunks: { content: string; overlap: number }[]) {
  return chunks.map((c) => c.content.slice(c.overlap)).join("\n\n");
}
