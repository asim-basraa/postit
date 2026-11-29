"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { Pending } from "@/components/NavLink";

/**
 * A link in the top bar that says when you are in the part of the product it
 * leads to, the way a documentation site's top bar marks the section you are
 * reading. `match` lists the path prefixes that count as being there: Spaces is
 * where you are whether you are looking at the list or inside one of them.
 */
export function HeaderLink({
  href,
  match = [href],
  className = "shell-nav",
  title,
  exact = false,
  children,
}: {
  href: string;
  match?: string[];
  className?: string;
  title?: string;
  /** Only the address itself counts, not the pages under it. */
  exact?: boolean;
  children: ReactNode;
}) {
  const pathname = usePathname() ?? "";
  const here = match.some(
    (prefix) =>
      pathname === prefix || (!exact && pathname.startsWith(`${prefix}/`)),
  );

  return (
    <Link
      href={href}
      className={className}
      title={title}
      aria-current={here ? "page" : undefined}
    >
      {children}
      <Pending />
    </Link>
  );
}
