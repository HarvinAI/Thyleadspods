import { withBase, withoutBase } from "@/lib/base-path";

const inDataBuilding = (p: string) => p === "/data-building" || p.startsWith("/data-building/");

export function softPush(href: string): boolean {
  if (typeof window === "undefined") return false;
  const path = href.split("?")[0] || "/";
  const here = withoutBase(window.location.pathname);
  const sameView = here === path || (inDataBuilding(here) && inDataBuilding(path));
  if (!sameView) return false;
  const next = withBase(href);
  if (`${window.location.pathname}${window.location.search}` !== next) window.history.pushState(null, "", next);
  window.scrollTo({ top: 0 });
  document.getElementById("app-scroll-main")?.scrollTo({ top: 0 });
  return true;
}

export function softClick(href: string, enabled = true) {
  return (e: { metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean; button: number; preventDefault: () => void }) => {
    if (!enabled || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    if (softPush(href)) e.preventDefault();
  };
}
