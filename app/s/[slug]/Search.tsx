"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import type { SearchHit } from "@/lib/search";

export function Search({ spaceId }: { spaceId: string }) {
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[] | null>(null);
  const [searching, setSearching] = useState(false);
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);

  // The results are a dropdown under the top bar now, so following one has to
  // put it away: the bar outlives the page, and the list would sit over the
  // page you just asked for.
  const pathname = usePathname();
  useEffect(() => setQuery(""), [pathname]);

  // Ctrl+K (Cmd+K on a Mac) and "/" put you in the box from anywhere on the
  // page, as they do on most documentation sites. "/" only when you are not
  // already typing somewhere, or it could never be typed into a page.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing =
        !!target &&
        (target.isContentEditable ||
          ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));
      if (
        ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") ||
        (event.key === "/" && !typing)
      ) {
        event.preventDefault();
        input.current?.focus();
        input.current?.select();
      }
      if (event.key === "Escape" && target === input.current) {
        setQuery("");
        input.current?.blur();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  // Guards against an older response landing after a newer one and overwriting
  // it, which shows results for a query the reader has already moved on from.
  const latest = useRef(0);

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setHits(null);
      setSearching(false);
      return;
    }

    setSearching(true);
    const attempt = ++latest.current;

    // Debounced, so typing a word does not fire a request per keystroke.
    const timer = setTimeout(async () => {
      const res = await fetch(
        `/api/v1/search?space_id=${encodeURIComponent(spaceId)}&q=${encodeURIComponent(trimmed)}`,
      );
      if (attempt !== latest.current) return;

      const body = await res.json().catch(() => ({ hits: [] }));
      if (attempt !== latest.current) return;

      setHits(body.hits ?? []);
      setSearching(false);
    }, 200);

    return () => clearTimeout(timer);
  }, [query, spaceId]);

  return (
    <div className="search">
      <label className="search-box">
        <span className="visually-hidden">Search</span>
        <svg className="search-icon" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
          <circle cx="7" cy="7" r="4.75" fill="none" stroke="currentColor" strokeWidth="1.5" />
          <path d="m10.5 10.5 3 3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
        <input
          ref={input}
          className="search-input"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search"
          aria-controls={listId}
        />
        <kbd className="search-keys" aria-hidden="true">Ctrl K</kbd>
      </label>

      {hits === null ? null : (
        <div id={listId} className="search-results" aria-live="polite">
          {hits.length === 0 ? (
            <p className="tree-empty">
              {searching ? "Searching…" : "Nothing matched."}
            </p>
          ) : (
            <ul>
              {hits.map((hit) => (
                <li key={hit.id}>
                  <Link href={hit.href} className="search-name">
                    {hit.name}
                  </Link>
                  {hit.snippet.length > 0 ? (
                    <p className="search-snippet">
                      {/* Rendered as text, never as markup: ts_headline does
                          not escape what it is handed, so the snippet is a
                          page's own content coming back. */}
                      {hit.snippet.map((run, i) =>
                        run.match ? (
                          <mark key={i}>{run.text}</mark>
                        ) : (
                          <span key={i}>{run.text}</span>
                        ),
                      )}
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
