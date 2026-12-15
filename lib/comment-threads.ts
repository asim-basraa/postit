import type { CommentAnchor as ScreenAnchor, CommentStatus } from "@wave/spec/anchor";
import { describeAnchor as describeScreenAnchor } from "@wave/spec/anchor";
import type { QuoteAnchor } from "@/lib/doc-anchor";

export type { CommentStatus } from "@wave/spec/anchor";
export type { QuoteAnchor } from "@/lib/doc-anchor";
export { STATUS_LABELS } from "@wave/spec/anchor";

/**
 * Where a comment points: somewhere on a mockup (Wave's shapes), or a run of
 * words in a Markdown page (Post-it's own). Null for the page as a whole.
 */
export type CommentAnchor = ScreenAnchor | QuoteAnchor;

/** A short description of where a comment points, for lists. */
export function describeAnchor(anchor: CommentAnchor | null | undefined): string {
  if (anchor?.kind === "quote") {
    const quote = anchor.quote.length > 80 ? `${anchor.quote.slice(0, 80)}…` : anchor.quote;
    return `"${quote}"${anchor.section_title ? ` in ${anchor.section_title}` : ""}`;
  }
  return describeScreenAnchor(anchor);
}

/** Whether a comment is about words in a document. */
export function isQuoteAnchor(anchor: CommentAnchor | null | undefined): anchor is QuoteAnchor {
  return anchor?.kind === "quote";
}

export type Comment = {
  id: string;
  parent_id: string | null;
  author_id: string;
  author_email: string;
  body: string;
  created_at: string;
  deleted: boolean;
  anchor?: CommentAnchor | null;
  content_version?: number | null;
  status?: CommentStatus | null;
  status_note?: string | null;
  status_version?: number | null;
  status_by_email?: string | null;
  status_at?: string | null;
};

/** A comment with the replies that answer it. One level, as the schema enforces. */
export type CommentThread = Comment & { replies: Comment[] };

/**
 * Nests replies under the comments they answer, and drops the deletions that
 * left nothing behind.
 *
 * A withdrawn comment with replies has to stay as a tombstone: removing it
 * would orphan answers that only make sense underneath it. A withdrawn comment
 * with no replies is simply gone, because there is nothing left to explain.
 *
 * Kept apart from the rest of the comment code, and free of any import that
 * reaches the database, so the browser can run it: the panel is a client
 * component and would otherwise drag the server client into the bundle.
 */
export function buildThreads(comments: Comment[]): CommentThread[] {
  const replies = new Map<string, Comment[]>();

  for (const comment of comments) {
    if (!comment.parent_id) continue;
    const existing = replies.get(comment.parent_id) ?? [];
    // A deleted reply leaves nothing worth showing: nothing hangs off it.
    if (!comment.deleted) existing.push(comment);
    replies.set(comment.parent_id, existing);
  }

  return comments
    .filter((comment) => !comment.parent_id)
    .map((comment) => ({
      ...comment,
      replies: replies.get(comment.id) ?? [],
    }))
    .filter((thread) => !thread.deleted || thread.replies.length > 0);
}
