"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  anchorForBlock,
  anchorFromRange,
  clearHighlights,
  highlight,
  locateQuote,
  textNodes,
  type QuoteAnchor,
} from "@/lib/doc-anchor";
import { isQuoteAnchor, type CommentThread } from "@/lib/comment-threads";
import { isLive, useComments } from "./CommentsContext";
import { ThreadView } from "./Comments";

const GAP = 8;
const BLOCKS = "p, li, h1, h2, h3, h4, h5, h6, blockquote, td, th, dt, dd";

/** Scrolls to the words a comment is about, and marks them as the ones being looked at. */
export function jumpToQuote(id: string) {
  const mark = document.querySelector<HTMLElement>(`mark.doc-hl[data-cid="${CSS.escape(id)}"]`);
  mark?.scrollIntoView({ behavior: "smooth", block: "center" });
}

/**
 * A Markdown page with comments on its words.
 *
 * The article is the server's HTML, untouched by React after the first render;
 * highlights are laid over it directly, and taken off and put back whenever
 * the conversation changes. Each live comment sits in the margin beside its
 * words. When the words cannot be found any more, the comment stays, flagged,
 * at the top of the margin with the words it was about.
 *
 * Whether there is a margin is the stylesheet's decision (a container query on
 * the page column). Without one, the comments are in the panel below and the
 * highlights lead there.
 */
export function DocComments({ html }: { html: string }) {
  const { threads, activeId, setActiveId, post, busy, error, setError } = useComments();
  const wrapRef = useRef<HTMLDivElement>(null);
  const articleRef = useRef<HTMLElement>(null);
  const marginRef = useRef<HTMLElement>(null);

  const [detached, setDetached] = useState<Set<string>>(new Set());
  const [tops, setTops] = useState<Record<string, number>>({});
  const [selection, setSelection] = useState<{ range: Range; top: number; left: number } | null>(null);
  const [block, setBlock] = useState<{ el: HTMLElement; top: number } | null>(null);
  const [draft, setDraft] = useState<{ anchor: QuoteAnchor; top: number; below: number; wide: boolean } | null>(null);
  const [draftBody, setDraftBody] = useState("");
  const [layoutTick, setLayoutTick] = useState(0);
  // One object for as long as the HTML is the same. React sets innerHTML again
  // whenever this object is a new one, which would throw away the highlights
  // (and every reference to the article's elements) on each re-render.
  const inner = useMemo(() => ({ __html: html }), [html]);

  const live = threads.filter((t) => isQuoteAnchor(t.anchor) && isLive(t));
  const liveKey = live.map((t) => t.id).join(",");

  const marginShown = () => !!marginRef.current && getComputedStyle(marginRef.current).display !== "none";

  // Highlights: off, then on again for every live comment and the draft.
  useLayoutEffect(() => {
    const article = articleRef.current;
    const wrap = wrapRef.current;
    if (!article || !wrap) return;

    clearHighlights(article);
    const gone = new Set<string>();
    const found: Record<string, number> = {};
    const base = wrap.getBoundingClientRect().top;

    for (const thread of live) {
      const anchor = thread.anchor as QuoteAnchor;
      const at = locateQuote(textNodes(article).text, anchor);
      if (!at) {
        gone.add(thread.id);
        continue;
      }
      const marks = highlight(article, at.start, at.end, thread.id, thread.status === "addressed" ? "doc-hl-addressed" : "");
      if (marks.length === 0) gone.add(thread.id);
      else found[thread.id] = marks[0].getBoundingClientRect().top - base;
    }

    if (draft) {
      const at = locateQuote(textNodes(article).text, draft.anchor);
      if (at) highlight(article, at.start, at.end, "draft", "doc-hl-draft");
    }

    setDetached(gone);
    setTops(found);
    // liveKey and the statuses stand for the threads; the rest are read fresh.
  }, [liveKey, live.map((t) => t.status).join(","), draft, html, layoutTick]);

  // Positions change when anything above a comment changes height: a diagram
  // rendering, an image loading, the window narrowing.
  useEffect(() => {
    const article = articleRef.current;
    if (!article) return;
    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setLayoutTick((n) => n + 1));
    });
    observer.observe(article);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, []);

  // Cards as near their words as they fit, in order, never overlapping. The
  // one being looked at goes exactly beside its words when there is room
  // above it, and the cards before it move up to make that room.
  useLayoutEffect(() => {
    const margin = marginRef.current;
    if (!margin) return;
    const cards = Array.from(margin.querySelectorAll<HTMLElement>("[data-card]"));
    const want = (el: HTMLElement) => {
      const id = el.dataset.card!;
      if (id === "draft") return draft?.top ?? 0;
      return el.dataset.detached ? -1 : (tops[id] ?? 0);
    };
    cards.sort((x, y) => want(x) - want(y));
    const place = (el: HTMLElement, top: number) => {
      el.style.top = `${Math.max(0, top)}px`;
    };

    const focus = draft ? "draft" : activeId;
    const i = cards.findIndex((c) => c.dataset.card === focus && !c.dataset.detached);

    if (i > 0) {
      const tops: number[] = [];
      let ceiling = Math.max(0, want(cards[i]));
      for (let j = i - 1; j >= 0; j--) {
        const top = Math.min(Math.max(0, want(cards[j])), ceiling - GAP - cards[j].offsetHeight);
        tops[j] = top;
        ceiling = top;
      }
      if (ceiling >= 0) {
        for (let j = 0; j < i; j++) place(cards[j], tops[j]);
        let floor = 0;
        for (let j = i; j < cards.length; j++) {
          const top = Math.max(want(cards[j]), floor);
          place(cards[j], top);
          floor = top + cards[j].offsetHeight + GAP;
        }
        // The margin is as tall as its cards, so the last ones never run
        // over whatever comes after the page.
        margin.style.minHeight = `${floor}px`;
        return;
      }
    }

    let floor = 0;
    for (const card of cards) {
      const top = Math.max(want(card), floor);
      place(card, top);
      floor = Math.max(0, top) + card.offsetHeight + GAP;
    }
    margin.style.minHeight = `${floor}px`;
  });

  // Selecting text offers a comment on it.
  const readSelection = useCallback(() => {
    const article = articleRef.current;
    const wrap = wrapRef.current;
    const sel = window.getSelection();
    if (!article || !wrap || !sel || sel.rangeCount === 0 || sel.isCollapsed) {
      setSelection(null);
      return;
    }
    const range = sel.getRangeAt(0);
    if (!article.contains(range.commonAncestorContainer)) {
      setSelection(null);
      return;
    }
    const rects = range.getClientRects();
    const last = rects[rects.length - 1] ?? range.getBoundingClientRect();
    const base = wrap.getBoundingClientRect();
    setSelection({
      range: range.cloneRange(),
      top: last.bottom - base.top + 6,
      left: Math.max(0, Math.min(last.right - base.left - 40, article.clientWidth - 110)),
    });
  }, []);

  useEffect(() => {
    let timer = 0;
    const onChange = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(readSelection, 150);
    };
    document.addEventListener("selectionchange", onChange);
    return () => {
      document.removeEventListener("selectionchange", onChange);
      window.clearTimeout(timer);
    };
  }, [readSelection]);

  function startDraft(result: ReturnType<typeof anchorFromRange>, rect: DOMRect) {
    const wrap = wrapRef.current;
    if (!result || !wrap) return;
    if ("error" in result) {
      setError(result.error);
      return;
    }
    const base = wrap.getBoundingClientRect().top;
    setError(null);
    setDraft({ anchor: result, top: rect.top - base, below: rect.bottom - base + GAP, wide: marginShown() });
    setDraftBody("");
    setSelection(null);
    setBlock(null);
    window.getSelection()?.removeAllRanges();
  }

  function commentOnSelection() {
    if (!selection || !articleRef.current) return;
    startDraft(anchorFromRange(articleRef.current, selection.range), selection.range.getBoundingClientRect());
  }

  function commentOnBlock() {
    if (!block || !articleRef.current) return;
    startDraft(anchorForBlock(articleRef.current, block.el), block.el.getBoundingClientRect());
  }

  async function submitDraft() {
    if (!draft) return;
    if (await post(draftBody, null, draft.anchor)) {
      setDraft(null);
      setDraftBody("");
    }
  }

  // Hovering a paragraph or heading offers a comment on the whole of it.
  function onMouseMove(e: React.MouseEvent) {
    const article = articleRef.current;
    const wrap = wrapRef.current;
    if (!article || !wrap || draft) return;
    const el = (e.target as HTMLElement).closest<HTMLElement>(BLOCKS);
    if (!el || !article.contains(el) || el.closest("pre.mermaid, .doc-skip")) return;
    if (block?.el === el) return;
    setBlock({ el, top: el.getBoundingClientRect().top - wrap.getBoundingClientRect().top });
  }

  // Clicking highlighted words opens their comment.
  function onClick(e: React.MouseEvent) {
    const mark = (e.target as HTMLElement).closest<HTMLElement>("mark.doc-hl");
    const id = mark?.dataset.cid;
    if (!id || id === "draft") return;
    if (window.getSelection()?.isCollapsed === false) return;
    setActiveId(id);
    if (!marginShown()) {
      document.getElementById(`comment-${id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }

  // The highlight of the comment being looked at stands out from the rest.
  useEffect(() => {
    const article = articleRef.current;
    if (!article) return;
    for (const m of Array.from(article.querySelectorAll<HTMLElement>("mark.doc-hl"))) {
      m.classList.toggle("doc-hl-active", m.dataset.cid === activeId);
    }
  });

  const composer = draft ? (
        <form
          data-card="draft"
          className={`doc-card doc-card-active doc-composer${draft.wide ? "" : " doc-composer-below"}`}
          // In the margin, the layout pass places it; without one, it goes
          // under the words.
          style={draft.wide ? undefined : { top: draft.below }}
          onSubmit={(e) => {
            e.preventDefault();
            void submitDraft();
          }}
        >
          <p className="comment-anchor">
            <span className="comment-quote">
              &ldquo;{draft.anchor.quote.length > 120 ? `${draft.anchor.quote.slice(0, 120)}…` : draft.anchor.quote}&rdquo;
            </span>
          </p>
          {error ? (
            <p className="msg msg-error" role="alert">
              {error}
            </p>
          ) : null}
          <textarea
            className="input comment-input"
            value={draftBody}
            onChange={(e) => setDraftBody(e.target.value)}
            rows={3}
            placeholder="Comment on this…"
            aria-label="Your comment"
            autoFocus
            onKeyDown={(e) => {
              if (e.key === "Escape") setDraft(null);
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void submitDraft();
            }}
          />
          <div className="comment-actions">
            <button className="btn btn-secondary btn-small" type="button" onClick={() => setDraft(null)}>
              Cancel
            </button>
            <button className="btn btn-small" type="submit" disabled={busy || !draftBody.trim()}>
              {busy ? "Posting…" : "Comment"}
            </button>
          </div>
        </form>
  ) : null;

  const ordered: { thread: CommentThread; gone: boolean }[] = live.map((t) => ({ thread: t, gone: detached.has(t.id) }));

  return (
    <div
      className="doc-wrap"
      ref={wrapRef}
      onMouseLeave={() => setBlock(null)}
    >
      <article
        ref={articleRef}
        className="prose"
        onMouseMove={onMouseMove}
        onClick={onClick}
        // Safe: renderMarkdown sanitizes author HTML before KaTeX and Shiki
        // add their own trusted markup. See packages/renderer/src/sanitize.ts.
        dangerouslySetInnerHTML={inner}
      />

      {selection && !draft ? (
        <button
          type="button"
          className="btn btn-small doc-select-btn"
          style={{ top: selection.top, left: selection.left }}
          // Keep the selection: a mousedown here would otherwise clear it.
          onMouseDown={(e) => e.preventDefault()}
          onClick={commentOnSelection}
        >
          Comment
        </button>
      ) : null}

      <aside className="doc-margin" ref={marginRef} aria-label="Comments on the text">
        {block && !draft && !selection ? (
          <button
            type="button"
            className="doc-block-btn"
            style={{ top: block.top }}
            onClick={commentOnBlock}
            aria-label="Comment on this paragraph"
            title="Comment on this paragraph"
          >
            +
          </button>
        ) : null}

        {draft?.wide ? composer : null}

        {ordered.map(({ thread, gone }) => (
          <div
            key={thread.id}
            data-card={thread.id}
            data-detached={gone ? "1" : undefined}
            className={`doc-card${thread.id === activeId ? " doc-card-active" : ""}${gone ? " doc-card-gone" : ""}`}
            onClick={() => setActiveId(thread.id)}
          >
            <ThreadView thread={thread} compact detached={gone} />
          </div>
        ))}
      </aside>

      {draft && !draft.wide ? composer : null}
    </div>
  );
}
