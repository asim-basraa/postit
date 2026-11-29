import type { ReactNode } from "react";
import Link from "next/link";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { currentUser } from "@/lib/supabase/server";
import { getSpaceBySlug, listNodeEntries, INDEX_PATH } from "@/lib/spaces";
import {
  buildTree,
  listNodeRights,
  canStartInSpace,
  type NodeRights,
} from "@/lib/nodes";
import { Tree } from "./Tree";
import { Search } from "./Search";
import { SpaceName } from "./SpaceName";
import { Skillset } from "./Skillset";
import { SpaceSidebar } from "./SpaceSidebar";
import { AppHeader } from "@/components/AppHeader";
import { HeaderLink } from "@/components/HeaderLink";

export const dynamic = "force-dynamic";

export default async function SpaceLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;

  const [space, user] = await Promise.all([getSpaceBySlug(slug), currentUser()]);
  // A space nobody can read is filtered out by RLS and looks exactly like a
  // space that does not exist, which is the intent.
  if (!space) notFound();

  // What the sidebar offers used to come from one question — do you own this
  // space — which meant somebody with editor on half of it saw no controls at
  // all, including on the folders that were theirs to work in. Rights are per
  // item now, as the policies are.
  //
  // Presentation only, still: every one of these is asked again by the database
  // when the write arrives, and that is the answer that counts.
  //
  // Together, not one after another: none of them needs another's answer, and
  // middleware has already refreshed the session, so no request here races
  // another to rotate the refresh token.
  const [nodes, [rights, canStart]] = await Promise.all([
    listNodeEntries(space.id),
    user
      ? Promise.all([listNodeRights(space.id), canStartInSpace(space.id)])
      : Promise.resolve([new Map<string, NodeRights>(), false] as const),
  ]);

  // The space's front page is the space, not a file in it. Listing it among
  // the files put a page called "Marketing" inside a tree of folders as though
  // it were one of them, and offered to rename it, which changes its address
  // and takes /s/<slug> with it. It gets its own link instead.
  const home = nodes.find(
    (node) => node.parent_id === null && node.path === INDEX_PATH,
  );
  const tree = buildTree(nodes.filter((node) => node.id !== home?.id));

  const owner = !!user && space.owner_id === user.id;

  // From the request rather than from configuration, as the Connect page does
  // it and for the same reason: the address in an install snippet has to be
  // the one you reached this page on, or it hands somebody a command pointing
  // at a different Post-it.
  const requestHeaders = await headers();
  const host = requestHeaders.get("host");
  const proto = requestHeaders.get("x-forwarded-proto") ?? "https";
  const base = host
    ? `${proto}://${host}`
    : (process.env.NEXT_PUBLIC_SITE_URL ?? "");

  return (
    // The space id is in the markup because the tree's client actions need it
    // to create nodes, and tests read it rather than guessing at a UUID.
    <div className="space-shell" data-space-id={space.id}>
      <AppHeader
        email={user?.email}
        className="space-header"
        search={<Search spaceId={space.id} />}
      >
        {owner ? (
          // Who is in the space, which is the decision a space owner makes.
          // Teams are administered once, from the header, and not here.
          <>
            <Link
              href={`/spaces/${space.slug}/members`}
              className="btn btn-secondary btn-small"
            >
              Members
            </Link>
            <Skillset
              spaceId={space.id}
              spaceSlug={space.slug}
              spaceName={space.name}
              isSkillset={space.is_skillset}
              base={base}
            />
          </>
        ) : null}
      </AppHeader>

      <SpaceSidebar home={user ? "/spaces" : "/"}>
        {/* The space is the sidebar's first section heading, the way a
            documentation site names the section a page belongs to. */}
        <div className="sidebar-group">
          <SpaceName spaceId={space.id} name={space.name} canRename={owner} />
          {home ? (
            <HeaderLink href={`/s/${space.slug}`} className="space-home" exact>
              {home.name}
            </HeaderLink>
          ) : null}
        </div>
        <Tree
          spaceSlug={space.slug}
          spaceId={space.id}
          tree={tree}
          rights={rights}
          canStart={owner || canStart}
        />
      </SpaceSidebar>

      <div className="space-content">{children}</div>
    </div>
  );
}
