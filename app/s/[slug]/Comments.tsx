"use client";

import { useState } from "react";
import {
  STATUS_LABELS,
  describeAnchor,
  isQuoteAnchor,
  type Comment,
  type CommentStatus,
  type CommentThread,
} from "@/lib/comment-threads";
import { isLive, useComments } from "./CommentsContext";
import { jumpToQuote } from "./DocComments";

/**
 * The conversation under a page.
 *
 * Comments about the page as a whole live here. On a document, comments about
 * particular words sit beside those words instead (DocComments), and appear
 * here too when there is no room beside the text, or once they are settled.
 */
export function Comments() {
  const { comments, threads, busy, error, post } = useComments();
  const [body, setBody] = useState("");

  const count = comments.filter((c) => !c.deleted && !c.parent_id).length;

  return (
    <section className="comments" aria-label="Comments">
      <h2>
        Comments
        {count > 0 ? <span className="comment-count">{count}</span> : null}
      </h2>

      {error ? (
        <p className="msg msg-error" role="alert">
          {error}
        </p>
      ) : null}

      {threads.length === 0 ? (
        <p className="empty">Nothing yet. Start the conversation, or select text in the page to comment on it.</p>
      ) : (
        <ul className="comment-list">
          {threads.map((thread) => {
            const inline = isQuoteAnchor(thread.anchor);
            // Live comments on words are in the margin when there is one; the
            // stylesheet hides their copy here then (see .comment-thread-inline-live).
            const cls = inline
              ? `comment-thread comment-thread-inline${isLive(thread) ? " comment-thread-inline-live" : ""}`
              : "comment-thread";
            return (
              <li key={thread.id} id={`comment-${thread.id}`} className={cls}>
                <ThreadView thread={thread} onJump={inline ? () => jumpToQuote(thread.id) : undefined} />
              </li>
            );
          })}
        </ul>
      )}

      <form
        className="comment-form"
        onSubmit={async (e) => {
          e.preventDefault();
          if (await post(body, null)) setBody("");
        }}
      >
        <label className="field">
          <span className="field-label">Comment on the whole page</span>
          <textarea
            className="input comment-input"
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={3}
            placeholder="What do you think?"
          />
        </label>
        <div className="comment-actions">
          <button className="btn btn-small" type="submit" disabled={busy || !body.trim()}>
            {busy ? "Posting…" : "Post"}
          </button>
        </div>
      </form>
    </section>
  );
}

/**
 * One comment and its replies, with what the viewer may do to it. Used by the
 * panel and by the margin, so both offer exactly the same actions.
 */
export function ThreadView({
  thread,
  compact = false,
  detached = false,
  onJump,
}: {
  thread: CommentThread;
  compact?: boolean;
  /** The words it was about are no longer in the page. */
  detached?: boolean;
  /** Scroll to the words it is about, when they can be found. */
  onJump?: () => void;
}) {
  const { viewerId, canModerate, busy, post, remove } = useComments();
  const [replying, setReplying] = useState(false);
  const [reply, setReply] = useState("");

  const mayRemove = (c: Comment) => !c.deleted && (c.author_id === viewerId || canModerate);
  const anchor = thread.anchor;

  return (
    <>
      {anchor && (!compact || detached) ? (
        <p className={`comment-anchor${detached ? " comment-anchor-gone" : ""}`}>
          {detached ? <span className="comment-anchor-flag">Text changed</span> : null}
          {isQuoteAnchor(anchor) ? (
            onJump && !detached ? (
              <button type="button" className="comment-quote" onClick={onJump}>
                {describeAnchor(anchor)}
              </button>
            ) : (
              <span className="comment-quote">{describeAnchor(anchor)}</span>
            )
          ) : (
            <span className="comment-quote">on {describeAnchor(anchor)}</span>
          )}
        </p>
      ) : null}

      <Body comment={thread} canRemove={mayRemove(thread)} busy={busy} onRemove={() => void remove(thread.id)} />

      {!thread.deleted && thread.status ? <Status thread={thread} /> : null}

      {thread.replies.length > 0 ? (
        <ul className="comment-replies">
          {thread.replies.map((r) => (
            <li key={r.id}>
              <Body comment={r} canRemove={mayRemove(r)} busy={busy} onRemove={() => void remove(r.id)} />
            </li>
          ))}
        </ul>
      ) : null}

      {replying ? (
        <form
          className="comment-form comment-reply-form"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await post(reply, thread.id)) {
              setReply("");
              setReplying(false);
            }
          }}
        >
          <textarea
            className="input comment-input"
            value={reply}
            onChange={(e) => setReply(e.target.value)}
            rows={2}
            aria-label={`Reply to ${thread.author_email}`}
            autoFocus
          />
          <div className="comment-actions">
            <button
              className="btn btn-secondary btn-small"
              type="button"
              onClick={() => {
                setReplying(false);
                setReply("");
              }}
            >
              Cancel
            </button>
            <button className="btn btn-small" type="submit" disabled={busy || !reply.trim()}>
              Reply
            </button>
          </div>
        </form>
      ) : (
        // No reply affordance on a tombstone: there is nothing there to answer.
        !thread.deleted && (
          <button
            className="comment-reply-link"
            type="button"
            onClick={() => setReplying(true)}
            aria-label={`Reply to ${thread.author_email}`}
          >
            Reply
          </button>
        )
      )}
    </>
  );
}

/**
 * Where a comment has got to, and the moves open to this viewer.
 *
 * The rules are the database's (set_comment_status); this only offers what it
 * would accept. The page's author marks a comment addressed, with a note;
 * anybody else confirms it resolved or reopens it; either may say it won't be
 * fixed, with a reason.
 */
function Status({ thread }: { thread: CommentThread }) {
  const { isAuthor, busy, setStatus } = useComments();
  const [asking, setAsking] = useState<CommentStatus | null>(null);
  const [note, setNote] = useState("");
  const status = thread.status as CommentStatus;

  const moves: { to: CommentStatus; label: string; note?: string }[] = [];
  if (isAuthor) {
    if (status === "open") {
      moves.push({ to: "addressed", label: "Mark addressed", note: "What changed?" });
      moves.push({ to: "wont_fix", label: "Won't fix", note: "Why not?" });
    }
  } else {
    if (status === "open" || status === "addressed") moves.push({ to: "resolved", label: "Resolve" });
    if (status === "addressed" || status === "resolved" || status === "wont_fix") {
      moves.push({ to: "open", label: "Reopen" });
    }
    if (status === "open") moves.push({ to: "wont_fix", label: "Won't fix", note: "Why not?" });
  }

  const asked = moves.find((m) => m.to === asking);

  return (
    <div className="comment-status">
      <span className={`comment-status-chip comment-status-${status}`}>{STATUS_LABELS[status]}</span>
      {thread.status_note && status !== "open" ? (
        <span className="comment-status-note">
          {thread.status_note}
          {thread.status_by_email ? ` (${thread.status_by_email})` : ""}
        </span>
      ) : null}

      {asked?.note ? (
        <form
          className="comment-status-form"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await setStatus(thread.id, asked.to, note)) {
              setAsking(null);
              setNote("");
            }
          }}
        >
          <input
            className="input"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={asked.note}
            aria-label={asked.note}
            autoFocus
          />
          <div className="comment-actions">
            <button className="btn btn-secondary btn-small" type="button" onClick={() => setAsking(null)}>
              Cancel
            </button>
            <button className="btn btn-small" type="submit" disabled={busy || !note.trim()}>
              {asked.label}
            </button>
          </div>
        </form>
      ) : moves.length > 0 ? (
        <span className="comment-status-moves">
          {moves.map((m) => (
            <button
              key={m.to}
              type="button"
              className="comment-reply-link"
              disabled={busy}
              onClick={() => (m.note ? setAsking(m.to) : void setStatus(thread.id, m.to))}
            >
              {m.label}
            </button>
          ))}
        </span>
      ) : null}
    </div>
  );
}

function Body({
  comment,
  canRemove,
  busy,
  onRemove,
}: {
  comment: Comment | CommentThread;
  canRemove: boolean;
  busy: boolean;
  onRemove: () => void;
}) {
  if (comment.deleted) {
    // A tombstone, kept only because replies hang off it. Removing it outright
    // would orphan answers that make no sense on their own.
    return <p className="comment-deleted">This comment was withdrawn.</p>;
  }

  return (
    <div className="comment">
      <div className="comment-head">
        <span className="comment-author">{comment.author_email}</span>
        <time className="comment-when" dateTime={comment.created_at}>
          {new Date(comment.created_at).toLocaleString()}
        </time>
        {canRemove ? (
          <button
            className="comment-remove"
            type="button"
            onClick={onRemove}
            disabled={busy}
            aria-label={`Delete the comment by ${comment.author_email}`}
          >
            Delete
          </button>
        ) : null}
      </div>
      {/* Rendered as text, never as Markdown or HTML: a comment is somebody
          else's input on a page other people read. */}
      <p className="comment-body">{comment.body}</p>
    </div>
  );
}
