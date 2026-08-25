// Reply categories that are kept out of the Inbox list.
//
// A bounce that the sending server generated, a do-not-contact and a flat "not
// interested" are all outcomes rather than conversations: nobody is going to reply to
// them, and they are the bulk of what arrives — better than half of every thread on the
// account. Left in the list they bury the replies that do need answering, and the client
// portal shows the same list, so the client reads a page of rejections.
//
// They are hidden from the list, NOT dropped: each one still counts in its own category,
// and picking that category from the views filter shows them. Hiding is about what the
// Inbox opens on, not about what is kept.
export const HIDDEN_INBOX_CATEGORIES = [
  "Sender Originated Bounce",
  "Do Not Contact",
  "Not Interested",
];

// Matched on the whole value so a category merely containing one of these words — say
// "Not Interested In Q3, Retry Later" — keeps its place in the inbox. Spacing, hyphens
// and case vary between where a category was set, so those are allowed to.
export const HIDDEN_CATEGORY_PATTERN =
  "^\\s*(sender[\\s_-]*originated[\\s_-]*bounce|do[\\s_-]*not[\\s_-]*contact|dnc|not[\\s_-]*interested)\\s*$";

const RE = new RegExp(HIDDEN_CATEGORY_PATTERN, "i");

export function isHiddenCategory(value: string | null | undefined): boolean {
  return !!value && RE.test(String(value));
}

/** A Mongo clause for use inside `$nor`. */
export const HIDDEN_CATEGORY_CLAUSE = { category: { $regex: HIDDEN_CATEGORY_PATTERN, $options: "i" } };

/**
 * Whether the hidden categories should be hidden for this request.
 *
 * Asking for one of them by name is the way to see them, so an explicit category filter
 * turns the hiding off — otherwise the views filter would offer a category that returns
 * nothing, which is worse than not offering it.
 */
export function shouldHideCategories(selected: string[]): boolean {
  return selected.length === 0;
}
