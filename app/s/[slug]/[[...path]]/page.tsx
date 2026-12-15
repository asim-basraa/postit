import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { renderMarkdownCached } from "@postit/renderer";
import { nodeCapabilities, listChildren, pageContent } from "@/lib/nodes";
import { listBacklinks } from "@/lib/links";
import { listComments } from "@/lib/comments";
import { nodeReview } from "@/lib/review";
import { currentUser } from "@/lib/supabase/server";
import { Share } from "../Share";
import { Mermaid } from "../Mermaid";
import { Comments } from "../Comments";
import { CommentsProvider } from "../CommentsContext";
import { DocComments } from "../DocComments";
import type { Comment } from "@/lib/comment-threads";
import { History } from "../History";
import { PrintPdf } from "../PrintPdf";
import { NewChild } from "../NewChild";
import { Toc } from "../Toc";
import { HtmlView } from "../HtmlView";
import { JsonView } from "../JsonView";
import { FileMark } from "../FileMark";
import { Review } from "../Review";
import { PrototypeLinks } from "../PrototypeLinks";
import { CatalogueView, FlowOverview, FlowToggle, ProjectToggle, TokenInventory } from "@wave/react";
import { PostitWave } from "@/lib/wave-ui";
import { catalogueOverview, flowOverview } from "@wave/server";
import { adoptInlineHtml, postitWave } from "@/lib/wave-host";
import { parseTokens } from "@wave/spec";
import { createClient } from "@/lib/supabase/server";
import {
  getSpaceBySlug,
  getNodeByPath,
  buildSpaceContext,
  INDEX_PATH,
} from "@/lib/spaces";
import { Editor } from "../Editor";
import { fileNameOf } from "@/lib/content-types";
import "katex/dist/katex.min.css";

export const dynamic = "force-dynamic";

type Params = { slug: string; path?: string[] };
type Search = { edit?: string };

export default async function NodePage({
  params,
  searchParams,
}: {
  params: Promise<Params>;
  searchParams: Promise<Search>;
}) {
  const { slug, path } = await params;
  const { edit } = await searchParams;
  const nodePath = path?.length ? path.join("/") : INDEX_PATH;

  // Every not-found below is a real 404, including the case where the node
  // exists but this viewer cannot read it. RLS has already removed those rows,
  // so we cannot tell the difference here either, which is the design: a 403
  // would confirm that restricted content exists at this address.
  // The layout asks for the same space, and both are memoized for the
  // request, so this is the layout's answer rather than a second query. The
  // user comes from middleware, which has already asked.
  const [space, user] = await Promise.all([getSpaceBySlug(slug), currentUser()]);
  if (!space) notFound();

  const node = await getNodeByPath(space.id, nodePath);
  if (!node) notFound();

  // Asked of the predicates, not inferred from ownership, so a grantee with
  // editor or admin gets the matching affordances. Presentation only: the
  // database refuses the write regardless of what is rendered.
  //
  // Started now and awaited with whatever else the page needs: nothing below
  // depends on another query's answer, only on the node.
  const capabilities = nodeCapabilities(node.id);
  const markdown = node.content_type === "article" || node.content_type === "skill";
  const loadPageData = () =>
    Promise.all([
        markdown ? buildSpaceContext(space.id, space.slug) : null,
        listBacklinks(space.slug, node.id),
        // Comments require an account, even on a published page. An anonymous
        // visitor gets the document and no conversation.
        user ? listComments(node.id) : [],
        // Nor is a review state anything to show the internet: it names the
        // person who approved something. Null for everybody else, and null for
        // the great majority of pages, which nobody has ever asked to have
        // reviewed.
        user ? nodeReview(node.id) : null,
      ]);
  // Not for a folder, and not for the editor, which needs none of it.
  const pageData = node.kind !== "folder" && !edit ? loadPageData() : null;

  const { canEdit, canAdmin } = await capabilities;
  const viewHref = `/s/${space.slug}/${node.path}`;

  // A space's front page is not the space, and the sharing dialog is where
  // that distinction was doing damage. Its folders sit beside it rather than
  // inside it, so a grant on this page reaches this page.
  const spaceHome =
    node.parent_id === null && node.path === INDEX_PATH
      ? {
          spaceId: space.id,
          spaceName: space.name,
          spaceSlug: space.slug,
          canAddMembers: !!user && space.owner_id === user.id,
        }
      : undefined;

  // History is offered to anyone who can read the page, not only to editors.
  // "What did this say last week" is a reader's question at least as often as
  // a writer's, and the revisions are already exactly as readable as the page.
  const actions =
    node.kind === "file" || canEdit || canAdmin ? (
      <div className="page-actions">
        {node.kind === "file" && markdown && user ? (
          // The page's source as a .md file, read under the reader's own
          // access. Signed in only, as the download route is.
          <a
            className="btn btn-secondary btn-small"
            href={`/api/v1/nodes/${node.id}/file`}
            download={fileNameOf(node.name, node.content_type ?? "article")}
          >
            Download .md
          </a>
        ) : null}
        {node.kind === "file" && markdown ? <PrintPdf /> : null}
        {node.kind === "file" ? (
          <History
            nodeId={node.id}
            nodeName={node.name}
            canEdit={canEdit}
            currentContent={node.content ?? ""}
          />
        ) : null}
        {canAdmin ? (
          <Share
            nodeId={node.id}
            nodeName={node.name}
            spaceHome={spaceHome}
          />
        ) : null}
        {canEdit ? (
          <Link
            className="btn btn-secondary btn-small"
            href={`${viewHref}?edit=1`}
          >
            Edit
          </Link>
        ) : null}
      </div>
    ) : null;

  if (node.kind === "folder") {
    // A folder is somewhere you can stand now that the tree links to one, so
    // it shows what is in it. Only what this viewer can read reaches here: RLS
    // removed the rest before we saw the list.
    const children = await listChildren(node.id);

    // A flow shows what its screens add up to, and a project its catalogue.
    // Only to somebody signed in: they name who approved what, and they are
    // working material, not a document. Both read every screen's file, which
    // takes a while, so the folder is sent at once and they follow when ready.
    const wave = !!user && (node.is_flow || node.is_project);
    const reviewHref = (id: string, pid?: string | null) =>
      `/review/${id}${pid ? `?node=${encodeURIComponent(pid)}` : ""}`;
    const resourceHref = (path: string) => `/s/${space.slug}/${path}`;

    return (
      <>
        {actions}
        <article className={`prose ${wave ? "prose-wide" : ""}`}>
          <h1>
            {node.name}
            {node.is_flow ? <span className="tree-badge flow-badge">feature</span> : null}
            {node.is_project ? <span className="tree-badge flow-badge">project</span> : null}
          </h1>

          <PostitWave>
            {canEdit && !node.is_project ? <FlowToggle flowId={node.id} isFlow={node.is_flow} /> : null}
            {canEdit && !node.is_flow ? <ProjectToggle folderId={node.id} isProject={node.is_project} /> : null}

            {wave ? (
              <Suspense
                fallback={
                  <p className="empty">
                    {node.is_project ? "Loading the catalogue…" : "Loading the screens…"}
                  </p>
                }
              >
                <WaveFolder
                  nodeId={node.id}
                  isFlow={node.is_flow}
                  isProject={node.is_project}
                  canEdit={canEdit}
                  reviewHref={reviewHref}
                  resourceHref={resourceHref}
                />
              </Suspense>
            ) : null}
          </PostitWave>

          {wave ? <h2>Everything in this folder</h2> : null}

          {canEdit ? (
            <NewChild
              spaceId={space.id}
              spaceSlug={space.slug}
              parentId={node.id}
            />
          ) : null}

          {children.length === 0 ? (
            <p className="empty">This folder is empty.</p>
          ) : (
            <ul className="folder-contents">
              {children.map((child) => (
                <li key={child.id}>
                  <Link href={`/s/${space.slug}/${child.path}`}>
                    <FileMark type={child.content_type} folder={child.kind === "folder"} />
                    {child.name}
                  </Link>
                  {child.review_status === "in_review" ? (
                    <span className="tree-badge tree-badge-review">review</span>
                  ) : null}
                  {child.kind === "folder" ? (
                    <span className="tree-badge">folder</span>
                  ) : child.content_type === "skill" ? (
                    // What it is for. What it is is the chip before the name,
                    // and a skill is Markdown like an article, so repeating the
                    // format here would say nothing.
                    <span className="tree-badge">skill</span>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </article>
      </>
    );
  }

  if (edit && canEdit) {
    // An HTML page's text is a file rather than a column, and the editor needs
    // the text. Everything else is already in hand.
    const source = await pageContent(node);

    return (
      <Editor
        nodeId={node.id}
        nodeName={node.name}
        initialContent={source ?? ""}
        initialVersion={node.content_version}
        initialContentType={node.content_type ?? "article"}
        viewHref={viewHref}
      />
    );
  }

  // Only Markdown goes through the Markdown pipeline. An HTML file is already
  // a document and a JSON file is data, so each gets the viewer it deserves and
  // everything around them — the title, history, sharing, backlinks, the
  // conversation — stays exactly the same.
  // An HTML page whose bytes were written straight into the database becomes a
  // file the first time somebody who may edit it looks at it.
  if (node.content_type === "html" && !node.artifact_key && canEdit) {
    const db = await createClient();
    await adoptInlineHtml(await postitWave(db), db, node);
  }

  // Asked to edit without the right to: the page is shown instead.
  const [context, backlinks, comments, review] = await (pageData ?? loadPageData());

  const rendered = context ? await renderMarkdownCached(node.content ?? "", context) : null;

  return (
    // Two columns on a wide screen: the page, and the sections of it. The
    // reading column keeps a measure of its own rather than running the whole
    // width of a workspace pane, because a line the eye loses its place on
    // halfway across is the one thing that actually makes reading harder.
    <MaybeComments
      user={user}
      nodeId={node.id}
      canModerate={canAdmin}
      isAuthor={review?.may_ask === true}
      contentVersion={node.content_version ?? null}
      comments={comments}
    >
    <div className="page-grid">
      <div className="page-col">
        {actions}

        {review ? <Review nodeId={node.id} review={review} /> : null}

        {rendered && user ? (
          // Signed in, a document's words can be commented on: highlights in
          // the text, the conversation in the margin beside it.
          <DocComments html={`<h1>${escapeHtml(node.name)}</h1>` + rendered.html} />
        ) : rendered ? (
          <article
            className="prose"
            // Safe: renderMarkdown sanitizes author HTML before KaTeX and Shiki
            // add their own trusted markup. See packages/renderer/src/sanitize.ts.
            // The title is prepended here rather than written into the document,
            // so renaming a page renames what the page calls itself. It is escaped
            // because a node name is not Markdown and has not been through the
            // sanitizer.
            dangerouslySetInnerHTML={{
              __html: `<h1>${escapeHtml(node.name)}</h1>` + rendered.html,
            }}
          />
        ) : (
          <article className="prose">
            <h1>{node.name}</h1>
            {node.content_type === "html" ? (
              node.artifact_token ? (
                <HtmlView
                  token={node.artifact_token}
                  name={node.name}
                  // Whoever may change the page may hand out its address.
                  // Reading it is not publishing it.
                  canShare={canEdit}
                  reviewHref={user ? `/review/${node.id}` : undefined}
                />
              ) : (
                <p className="msg msg-warn">
                  This page has no file behind it. Upload it again, or edit it
                  and save.
                </p>
              )
            ) : node.content_type === "feature" ? (
              <>
                <p>
                  <a className="btn btn-secondary btn-small" href={`/api/v1/nodes/${node.id}/file`} download>
                    Download {fileNameOf(node.name, "feature")}
                  </a>
                </p>
                <pre className="feature-file">
                  <code>{node.content ?? ""}</code>
                </pre>
              </>
            ) : (
              <JsonOrTokens source={node.content ?? ""} />
            )}
          </article>
        )}

        {/* Hydrates any ```mermaid blocks the document contains. Renders
            nothing itself, and loads mermaid only if a diagram is present. */}
        {rendered ? <Mermaid /> : null}

        {backlinks.length > 0 ? (
          // Only what this viewer can read reaches here: the policy on `links`
          // requires both ends to be readable, so the panel cannot become the
          // place that admits a restricted page exists. It is therefore absent
          // rather than empty when nothing readable links here, which is the
          // same thing a page with no backlinks at all shows.
          <nav className="backlinks" aria-label="Pages that link here">
            <h2>Linked from</h2>
            <ul>
              {backlinks.map((link) => (
                <li key={link.id}>
                  <Link href={link.href}>{link.name}</Link>
                </li>
              ))}
            </ul>
          </nav>
        ) : null}

        {user ? <Comments /> : null}
      </div>

      {rendered ? <Toc headings={rendered.headings} /> : null}
    </div>
    </MaybeComments>
  );
}

/** The page's conversation, for whoever is signed in; nothing for anybody else. */
function MaybeComments({
  user,
  nodeId,
  canModerate,
  isAuthor,
  contentVersion,
  comments,
  children,
}: {
  user: { id: string } | null;
  nodeId: string;
  canModerate: boolean;
  isAuthor: boolean;
  contentVersion: number | null;
  comments: Comment[];
  children: React.ReactNode;
}) {
  if (!user) return <>{children}</>;
  return (
    <CommentsProvider
      nodeId={nodeId}
      viewerId={user.id}
      canModerate={canModerate}
      isAuthor={isAuthor}
      contentVersion={contentVersion}
      initialComments={comments}
    >
      {children}
    </CommentsProvider>
  );
}

/** A feature's overview or a project's catalogue: the slow part of a folder. */
async function WaveFolder({
  nodeId,
  isFlow,
  isProject,
  canEdit,
  reviewHref,
  resourceHref,
}: {
  nodeId: string;
  isFlow: boolean;
  isProject: boolean;
  canEdit: boolean;
  reviewHref: (id: string, pid?: string | null) => string;
  resourceHref: (path: string) => string;
}) {
  const host = await postitWave();
  const [overview, catalogue] = await Promise.all([
    isFlow ? flowOverview(host, nodeId) : null,
    isProject ? catalogueOverview(host, nodeId) : null,
  ]);

  return (
    <>
      {catalogue ? (
        <p>
          <Link href={`/prototype/${nodeId}`}>Master prototype</Link>: every feature&apos;s screens together, each at its
          latest approved version.
        </p>
      ) : null}
      {catalogue ? (
        <CatalogueView overview={catalogue} Link={Link} reviewHref={reviewHref} resourceHref={resourceHref} />
      ) : null}

      {overview ? (
        <>
          <FlowOverview
            overview={overview}
            canEdit={canEdit}
            Link={Link}
            reviewHref={reviewHref}
            resourceHref={resourceHref}
            prototypeHref={`/prototype/${nodeId}`}
          />
          {canEdit ? <PrototypeLinks flowId={nodeId} /> : null}
          <Mermaid />
        </>
      ) : null}
    </>
  );
}

/** A node name is plain text; this is what makes it safe to place in markup. */
function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** A DTCG token file reads as its design system; any other JSON as a tree. */
function JsonOrTokens({ source }: { source: string }) {
  const tokens = parseTokens(source);
  if (!tokens) return <JsonView source={source} />;
  return (
    <>
      <TokenInventory set={tokens} />
      <details className="json-source">
        <summary>As a JSON tree</summary>
        <JsonView source={source} />
      </details>
    </>
  );
}
