export const HIDDEN_INBOX_CATEGORIES = [
  "Sender Originated Bounce",
  "Do Not Contact",
  "Not Interested",
];

export const HIDDEN_CATEGORY_PATTERN =
  "^\\s*(sender[\\s_-]*originated[\\s_-]*bounce|do[\\s_-]*not[\\s_-]*contact|dnc|not[\\s_-]*interested)\\s*$";

const RE = new RegExp(HIDDEN_CATEGORY_PATTERN, "i");

export function isHiddenCategory(value: string | null | undefined): boolean {
  return !!value && RE.test(String(value));
}

export const HIDDEN_CATEGORY_CLAUSE = { category: { $regex: HIDDEN_CATEGORY_PATTERN, $options: "i" } };

export function shouldHideCategories(selected: string[]): boolean {
  return selected.length === 0;
}
