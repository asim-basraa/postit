import Link from "next/link";
import type { ReactNode } from "react";
import { signOut } from "@/app/(auth)/actions";
import { Mark } from "@/components/Mark";
import { HeaderLink } from "@/components/HeaderLink";
import { handle } from "@/lib/people";

/**
 * The bar across the top of every signed-in page.
 *
 * Laid out the way a documentation site's top bar is: the brand at the left
 * (or, inside a space, in the sidebar above the tree, with the bar starting
 * where the sidebar ends), search next to it, and the places you can go at the
 * right, the one you are in marked in the accent colour.
 *
 * One component because there were three copies of it and they had already
 * drifted. Anything a particular page needs goes in as children, between the
 * search and the places.
 *
 * The address is the account's label on purpose. In a product whose whole
 * subject is who can see what, "which of my accounts is this?" is a question
 * people ask constantly. Shortened to the part before the @, because everybody
 * here shares a domain; the whole address is on the tooltip.
 */
export function AppHeader({
  email,
  className,
  admin = false,
  search,
  children,
}: {
  email?: string | null;
  className?: string;
  /** Whether to offer the way in to the people screen. */
  admin?: boolean;
  /** A search box, placed next to the brand. */
  search?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className={className ? `shell-header ${className}` : "shell-header"}>
      <div className="shell-bar">
        <Link href={email ? "/spaces" : "/"} className="shell-brand">
          <Mark size={22} />
          Post-it
        </Link>

        {search ? <div className="shell-search">{search}</div> : null}

        {children ? <div className="shell-extra">{children}</div> : null}

        {/* One group, pushed right, so a page that slots something in the
            middle does not rearrange where the account and sign-out live. */}
        <div className="shell-actions">
          {email ? (
            <>
              {/* Spaces first, because it is where the work is. Teams next,
                  shown to everybody signed in: somebody looking for their
                  teams is usually somebody who cannot find them. */}
              <nav className="shell-menu" aria-label="Main">
                <HeaderLink href="/spaces" match={["/spaces", "/s"]}>
                  Spaces
                </HeaderLink>
                <HeaderLink href="/teams">Teams</HeaderLink>
                {admin ? <HeaderLink href="/admin">People</HeaderLink> : null}
              </nav>
              <span className="shell-divider" aria-hidden="true" />
              <HeaderLink
                href="/account"
                className="shell-account"
                title={`${email} · your account`}
              >
                <span className="shell-avatar" aria-hidden="true">
                  {handle(email).slice(0, 1).toUpperCase()}
                </span>
                {handle(email)}
              </HeaderLink>
              <form action={signOut}>
                <button className="btn btn-secondary btn-small" type="submit">
                  Sign out
                </button>
              </form>
            </>
          ) : (
            <Link href="/login" className="btn btn-small">
              Sign in
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
