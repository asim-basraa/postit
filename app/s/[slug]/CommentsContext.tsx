"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  buildThreads,
  type Comment,
  type CommentAnchor,
  type CommentStatus,
  type CommentThread,
} from "@/lib/comment-threads";

/**
 * One page's conversation, shared by everything that shows a part of it: the
 * panel under the page, and the margin beside a document's text. Both read and
 * change the same list, so a reply typed in the margin appears in the panel
 * without either asking the server twice.
 */
type CommentsState = {
  nodeId: string;
  viewerId: string;
  canModerate: boolean;
  /** Whether the viewer is the page's author, which decides what status they may set. */
  isAuthor: boolean;
  contentVersion: number | null;
  comments: Comment[];
  threads: CommentThread[];
  busy: boolean;
  error: string | null;
  setError: (error: string | null) => void;
  /** The comment being looked at, in the margin and the text alike. */
  activeId: string | null;
  setActiveId: (id: string | null) => void;
  post: (text: string, parentId: string | null, anchor?: CommentAnchor | null) => Promise<boolean>;
  remove: (id: string) => Promise<void>;
  setStatus: (id: string, status: CommentStatus, note?: string | null) => Promise<boolean>;
};

const Ctx = createContext<CommentsState | null>(null);

export function useComments(): CommentsState {
  const value = useContext(Ctx);
  if (!value) throw new Error("useComments outside CommentsProvider");
  return value;
}

export function CommentsProvider({
  nodeId,
  viewerId,
  canModerate,
  isAuthor,
  contentVersion,
  initialComments,
  children,
}: {
  nodeId: string;
  viewerId: string;
  canModerate: boolean;
  isAuthor: boolean;
  contentVersion: number | null;
  initialComments: Comment[];
  children: ReactNode;
}) {
  const [comments, setComments] = useState(initialComments);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);

  const reload = useCallback(async () => {
    const res = await fetch(`/api/v1/nodes/${nodeId}/comments`, { cache: "no-store" });
    if (res.ok) setComments((await res.json()).comments ?? []);
  }, [nodeId]);

  // A conversation is the one thing on a page that is worth being current.
  // The server renders what it saw when it built the page; this asks again on
  // arrival, so somebody who opens a page a minute after it was rendered, or
  // whose browser served them a copy of it, sees what was actually said.
  useEffect(() => {
    void reload();
  }, [reload]);

  const post = useCallback(
    async (text: string, parentId: string | null, anchor: CommentAnchor | null = null) => {
      if (!text.trim()) return false;
      setBusy(true);
      setError(null);

      const res = await fetch(`/api/v1/nodes/${nodeId}/comments`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          body: text,
          parent_id: parentId,
          anchor,
          content_version: anchor ? contentVersion : null,
        }),
      });
      const payload = await res.json().catch(() => ({}));
      setBusy(false);

      if (!res.ok) {
        setError(payload.error ?? `Could not post that (${res.status})`);
        return false;
      }
      setComments(payload.comments ?? []);
      return true;
    },
    [nodeId, contentVersion],
  );

  const remove = useCallback(
    async (id: string) => {
      setBusy(true);
      setError(null);
      const res = await fetch(`/api/v1/comments/${id}`, { method: "DELETE" });
      setBusy(false);
      if (!res.ok) {
        setError("Could not remove that comment.");
        return;
      }
      await reload();
    },
    [reload],
  );

  const setStatus = useCallback(
    async (id: string, status: CommentStatus, note: string | null = null) => {
      setBusy(true);
      setError(null);
      const res = await fetch(`/api/v1/comments/${id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status, note, version: contentVersion }),
      });
      const payload = await res.json().catch(() => ({}));
      setBusy(false);
      if (!res.ok) {
        // The database's refusals are written to be read; pass them on.
        setError(payload.error ?? `Could not change that (${res.status})`);
        return false;
      }
      await reload();
      return true;
    },
    [contentVersion, reload],
  );

  const value = useMemo<CommentsState>(
    () => ({
      nodeId,
      viewerId,
      canModerate,
      isAuthor,
      contentVersion,
      comments,
      threads: buildThreads(comments),
      busy,
      error,
      setError,
      activeId,
      setActiveId,
      post,
      remove,
      setStatus,
    }),
    [nodeId, viewerId, canModerate, isAuthor, contentVersion, comments, busy, error, activeId, post, remove, setStatus],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** Open and addressed comments are still being talked about; the others are settled. */
export function isLive(thread: CommentThread): boolean {
  return !thread.deleted && (thread.status == null || thread.status === "open" || thread.status === "addressed");
}
