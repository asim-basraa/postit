"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useState, type ReactNode } from "react";
import { Mark } from "@/components/Mark";

/**
 * The space's sidebar: a full-height column at the left on a desk, and a
 * drawer behind a Menu button on a phone, the way a documentation site does it.
 *
 * Client-side only for the drawer's open state. Everything inside it is
 * rendered by the server and passed in as children.
 *
 * The drawer closes itself when the page changes, because the commonest reason
 * to open it is to go somewhere else, and arriving with it still covering the
 * page you asked for is a second tap for nothing.
 */
export function SpaceSidebar({
  home,
  children,
}: {
  home: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const id = useId();

  useEffect(() => setOpen(false), [pathname]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <>
      <div className="space-localnav">
        <button
          type="button"
          className="space-menu-btn"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen((value) => !value)}
        >
          <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
            <path d="M2.5 4h11M2.5 8h11M2.5 12h7" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
          Menu
        </button>
      </div>

      {open ? (
        <div
          className="space-backdrop"
          aria-hidden="true"
          onClick={() => setOpen(false)}
        />
      ) : null}

      <aside id={id} className={open ? "space-sidebar is-open" : "space-sidebar"}>
        <div className="sidebar-brand">
          <Link href={home} className="shell-brand">
            <Mark size={22} />
            Post-it
          </Link>
        </div>
        {/* The aside is the column; the rail inside it is what scrolls. */}
        <div className="space-rail">{children}</div>
      </aside>
    </>
  );
}
