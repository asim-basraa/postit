import { describe, it, expect } from "vitest";
import { locateQuote, plainForMatch, quoteAnchorAt } from "../lib/doc-anchor";
import { describeAnchor } from "../lib/comment-threads";

const at = (text: string, quote: string, from = 0) => {
  const start = text.indexOf(quote, from);
  return quoteAnchorAt(text, start, start + quote.length)!;
};

describe("quoteAnchorAt", () => {
  it("remembers the words and some context either side", () => {
    const text = "Users can sign in with email. Users can reset a password.";
    const a = at(text, "reset a password");
    expect(a).toMatchObject({ kind: "quote", quote: "reset a password", suffix: "." });
    expect(a.prefix.endsWith("Users can ")).toBe(true);
    expect(a.offset).toBe(text.indexOf("reset"));
  });

  it("trims whitespace from the ends of a selection", () => {
    const text = "one\n two three \nfour";
    const a = quoteAnchorAt(text, 3, 16)!;
    expect(a.quote).toBe("two three");
  });

  it("is nothing for a selection of only whitespace", () => {
    expect(quoteAnchorAt("a   b", 1, 4)).toBeNull();
  });
});

describe("locateQuote", () => {
  it("finds the words where they were", () => {
    const text = "The total is shown in the summary.";
    const a = at(text, "shown in the summary");
    expect(locateQuote(text, a)).toEqual({ start: 13, end: 33 });
  });

  it("finds the words after text before them has changed", () => {
    const before = "Intro.\n\nThe button saves the draft.";
    const a = at(before, "saves the draft");
    const after = "A much longer introduction than before.\n\nThe button saves the draft.";
    const found = locateQuote(after, a)!;
    expect(after.slice(found.start, found.end)).toBe("saves the draft");
  });

  it("tells repeated words apart by their context", () => {
    const text = "Admins can delete. Members can delete. Guests can delete.";
    const a = at(text, "can delete", text.indexOf("Members"));
    const found = locateQuote(text, a)!;
    expect(found.start).toBe(text.indexOf("Members can delete") + "Members ".length);
  });

  it("still tells them apart after the page above them moved", () => {
    const text = "Admins can delete. Members can delete. Guests can delete.";
    const a = at(text, "can delete", text.indexOf("Guests"));
    const moved = "New first line.\n" + text;
    const found = locateQuote(moved, a)!;
    expect(found.start).toBe(moved.indexOf("Guests can delete") + "Guests ".length);
  });

  it("allows the whitespace to differ", () => {
    const a = { quote: "sign in\nwith email", prefix: "", suffix: "", offset: null };
    const text = "Users can sign in with   email today.";
    const found = locateQuote(text, a)!;
    expect(text.slice(found.start, found.end)).toBe("sign in with   email");
  });

  it("allows the case to differ, for a quote taken from the source", () => {
    const text = "ACCEPTANCE CRITERIA\nEach order has a total.";
    const found = locateQuote(text, { quote: "Acceptance criteria", prefix: "", suffix: "" })!;
    expect(text.slice(found.start, found.end)).toBe("ACCEPTANCE CRITERIA");
  });

  it("is null when the words are gone", () => {
    const a = at("Ship it on Friday.", "on Friday");
    expect(locateQuote("Ship it next week.", a)).toBeNull();
  });
});

describe("plainForMatch", () => {
  it("matches a plain quote against Markdown with emphasis and links", () => {
    const source = "The **total** is shown in [the summary](/s/x/summary).";
    expect(plainForMatch(source).includes(plainForMatch("total is shown in the summary"))).toBe(true);
  });
});

describe("describeAnchor", () => {
  it("names the words and their section", () => {
    expect(
      describeAnchor({ kind: "quote", quote: "reset a password", prefix: "", suffix: "", section_title: "Scope" }),
    ).toBe('"reset a password" in Scope');
  });

  it("still describes a place on a screen", () => {
    expect(describeAnchor({ kind: "node", pid: "p1", slug: "save" })).toBe("save");
  });
});
