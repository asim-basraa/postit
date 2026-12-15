/**
 * Comments on a run of words in a Markdown page.
 *
 * A mockup's comments point at a data-wave-id, which survives a redesign. A
 * document has nothing like that: its words are all there is, and they change
 * whenever somebody edits. So a comment remembers the words it was about, a
 * little of what came before and after them, and roughly where they were, and
 * is found again by looking for those words. If they are still there, moved or
 * not, it reattaches; if they are gone, it says so rather than pointing at
 * whatever now happens to sit in the same place.
 *
 * The string functions here are pure, so they are tested without a browser.
 * The DOM functions work on the rendered article and skip what is not reading
 * text (diagrams, KaTeX's MathML twin, SVG), on capture and on lookup alike, so
 * the two always measure the same text.
 */

export type QuoteAnchor = {
  kind: "quote";
  /** The words, exactly as the reader saw them. */
  quote: string;
  /** Up to CONTEXT characters before and after, to tell repeats apart. */
  prefix: string;
  suffix: string;
  /** Where in the page's text it started when it was made: the last tie-break. */
  offset?: number | null;
  /** The heading it sat under, so a list can say where it is without the page. */
  section?: string | null;
  section_title?: string | null;
};

export const QUOTE_LIMIT = 1000;
export const CONTEXT = 32;

/** Builds an anchor for [start, end) of a page's text, trimming stray whitespace. */
export function quoteAnchorAt(
  text: string,
  start: number,
  end: number,
  section: { id: string | null; title: string | null } = { id: null, title: null },
): QuoteAnchor | null {
  while (start < end && /\s/.test(text[start])) start++;
  while (end > start && /\s/.test(text[end - 1])) end--;
  if (end <= start) return null;

  return {
    kind: "quote",
    quote: text.slice(start, end),
    prefix: text.slice(Math.max(0, start - CONTEXT), start),
    suffix: text.slice(end, end + CONTEXT),
    offset: start,
    section: section.id,
    section_title: section.title,
  };
}

/**
 * Where the anchor's words are in the page's text now, or null when they are
 * not there any more.
 *
 * Every exact occurrence is a candidate, scored by how much of the remembered
 * context still surrounds it, and then by how close it is to where it used to
 * be. Failing an exact match, whitespace is allowed to differ, since an edit
 * that rewraps a paragraph has not changed what it says.
 */
export function locateQuote(
  text: string,
  anchor: Pick<QuoteAnchor, "quote" | "prefix" | "suffix" | "offset">,
): { start: number; end: number } | null {
  if (!anchor.quote) return null;

  const exact = best(text, anchor.quote, anchor, (i) => i, (i) => i + anchor.quote.length);
  if (exact) return exact;

  // The same, with every run of whitespace counted as one space, and then
  // with case ignored too (an agent's quote comes from the source, where a
  // heading may be written in a different case from how it is shown).
  const { collapsed, map } = collapse(text);
  const needle = collapse(anchor.quote).collapsed.trim();
  if (!needle) return null;
  const context = {
    prefix: collapse(anchor.prefix ?? "").collapsed,
    suffix: collapse(anchor.suffix ?? "").collapsed,
    offset: anchor.offset,
  };
  const toStart = (i: number) => map[i];
  const toEnd = (i: number) => map[i + needle.length - 1] + 1;

  const spaced = best(collapsed, needle, context, toStart, toEnd);
  if (spaced) return spaced;

  const lower = collapsed.toLowerCase();
  if (lower.length !== collapsed.length) return null;
  return best(
    lower,
    needle.toLowerCase(),
    { ...context, prefix: context.prefix.toLowerCase(), suffix: context.suffix.toLowerCase() },
    toStart,
    toEnd,
  );
}

function best(
  haystack: string,
  needle: string,
  anchor: Pick<QuoteAnchor, "prefix" | "suffix" | "offset">,
  toStart: (i: number) => number,
  toEnd: (i: number) => number,
): { start: number; end: number } | null {
  let found: { start: number; end: number; score: number; distance: number } | null = null;

  for (let i = haystack.indexOf(needle); i !== -1; i = haystack.indexOf(needle, i + 1)) {
    const before = haystack.slice(Math.max(0, i - CONTEXT), i);
    const after = haystack.slice(i + needle.length, i + needle.length + CONTEXT);
    const score = commonSuffix(before, anchor.prefix ?? "") + commonPrefix(after, anchor.suffix ?? "");
    const start = toStart(i);
    const distance = typeof anchor.offset === "number" ? Math.abs(start - anchor.offset) : 0;

    if (!found || score > found.score || (score === found.score && distance < found.distance)) {
      found = { start, end: toEnd(i), score, distance };
    }
  }

  return found ? { start: found.start, end: found.end } : null;
}

function commonSuffix(a: string, b: string): number {
  let n = 0;
  while (n < a.length && n < b.length && a[a.length - 1 - n] === b[b.length - 1 - n]) n++;
  return n;
}

function commonPrefix(a: string, b: string): number {
  let n = 0;
  while (n < a.length && n < b.length && a[n] === b[n]) n++;
  return n;
}

/** Whitespace runs collapsed to a space, with each kept character's original index. */
function collapse(value: string): { collapsed: string; map: number[] } {
  let collapsed = "";
  const map: number[] = [];
  let space = false;
  for (let i = 0; i < value.length; i++) {
    if (/\s/.test(value[i])) {
      if (space) continue;
      space = true;
      collapsed += " ";
    } else {
      space = false;
      collapsed += value[i];
    }
    map.push(i);
  }
  return { collapsed, map };
}

/**
 * Plain text for comparing an agent's quote with a page's Markdown source:
 * emphasis, code and link marks removed and whitespace collapsed, so "the
 * **total** price" in the source matches "the total price" quoted from it.
 */
export function plainForMatch(value: string): string {
  return value
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[\[([^\]|]*\|)?([^\]]*)\]\]/g, "$2")
    .replace(/[*_`~]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

// The rendered article -------------------------------------------------------

const SKIP = "pre.mermaid, .katex-mathml, svg, script, style, .doc-skip";

/** The article's reading text, with the text node each piece came from. */
export function textNodes(root: HTMLElement): { nodes: Text[]; starts: number[]; text: string } {
  const nodes: Text[] = [];
  const starts: number[] = [];
  let text = "";
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      return node.parentElement?.closest(SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
    },
  });
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    nodes.push(n as Text);
    starts.push(text.length);
    text += (n as Text).data;
  }
  return { nodes, starts, text };
}

/** A DOM boundary point as an offset into textNodes(root).text, or null outside it. */
export function offsetOf(root: HTMLElement, container: Node, offset: number): number | null {
  if (!root.contains(container)) return null;
  const { nodes, starts, text } = textNodes(root);

  if (container.nodeType === Node.TEXT_NODE) {
    const i = nodes.indexOf(container as Text);
    if (i !== -1) return starts[i] + offset;
  }

  // An element boundary, or a skipped text node: the position of the first
  // counted text that follows it.
  const range = root.ownerDocument.createRange();
  range.setStart(container, offset);
  for (let i = 0; i < nodes.length; i++) {
    const r = root.ownerDocument.createRange();
    r.selectNodeContents(nodes[i]);
    if (range.compareBoundaryPoints(Range.START_TO_START, r) <= 0) return starts[i];
  }
  return text.length;
}

/** The anchor for what the reader has selected in the article, or a reason it cannot be one. */
export function anchorFromRange(root: HTMLElement, range: Range): QuoteAnchor | { error: string } | null {
  const start = offsetOf(root, range.startContainer, range.startOffset);
  const end = offsetOf(root, range.endContainer, range.endOffset);
  if (start === null || end === null || end <= start) return null;

  const { text } = textNodes(root);
  const anchor = quoteAnchorAt(text, start, end, sectionBefore(root, range));
  if (!anchor) return null;
  if (anchor.quote.length > QUOTE_LIMIT) {
    return { error: `Select less than ${QUOTE_LIMIT} characters, or comment on the page as a whole.` };
  }
  return anchor;
}

/** The anchor for a whole block (a heading, paragraph or list item). */
export function anchorForBlock(root: HTMLElement, block: HTMLElement): QuoteAnchor | { error: string } | null {
  const range = root.ownerDocument.createRange();
  range.selectNodeContents(block);
  return anchorFromRange(root, range);
}

/** The heading the range sits under, if any. */
function sectionBefore(root: HTMLElement, range: Range): { id: string | null; title: string | null } {
  let found: HTMLElement | null = null;
  for (const h of Array.from(root.querySelectorAll<HTMLElement>("h1, h2, h3, h4, h5, h6"))) {
    const r = root.ownerDocument.createRange();
    r.selectNodeContents(h);
    if (r.compareBoundaryPoints(Range.START_TO_START, range) <= 0) found = h;
    else break;
  }
  if (!found) return { id: null, title: null };
  return { id: found.id || null, title: (found.textContent ?? "").trim().slice(0, 200) || null };
}

/** Removes every highlight, putting the text back as it was. */
export function clearHighlights(root: HTMLElement) {
  for (const mark of Array.from(root.querySelectorAll("mark.doc-hl"))) {
    const parent = mark.parentNode;
    if (!parent) continue;
    while (mark.firstChild) parent.insertBefore(mark.firstChild, mark);
    parent.removeChild(mark);
  }
  root.normalize();
}

/**
 * Wraps [start, end) of the article's text in highlights for one comment,
 * returning the marks (several when the words cross elements).
 */
export function highlight(root: HTMLElement, start: number, end: number, id: string, className = ""): HTMLElement[] {
  const { nodes, starts } = textNodes(root);
  const marks: HTMLElement[] = [];

  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    // Read before splitting: splitText shortens the node it splits.
    const length = node.data.length;
    const from = Math.max(start, starts[i]);
    const to = Math.min(end, starts[i] + length);
    if (from >= to) continue;
    // Whitespace between blocks is not worth a highlight, and a <mark> inside
    // a table row or list would be invalid there.
    if (!node.data.slice(from - starts[i], to - starts[i]).trim()) continue;

    let piece = node;
    if (from > starts[i]) piece = piece.splitText(from - starts[i]);
    if (to < starts[i] + length) piece.splitText(to - from);

    const mark = root.ownerDocument.createElement("mark");
    mark.className = `doc-hl ${className}`.trim();
    mark.dataset.cid = id;
    piece.parentNode!.insertBefore(mark, piece);
    mark.appendChild(piece);
    marks.push(mark);
  }

  return marks;
}
