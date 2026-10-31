export const BASE_PATH = "/dashboard";

export function withBase(path: string): string {
  if (!path || !path.startsWith("/") || path.startsWith("//")) return path;
  if (path === BASE_PATH || path.startsWith(`${BASE_PATH}/`) || path.startsWith(`${BASE_PATH}?`)) return path;
  return `${BASE_PATH}${path}`;
}

export function withoutBase(path: string): string {
  if (path === BASE_PATH) return "/";
  return path.startsWith(`${BASE_PATH}/`) ? path.slice(BASE_PATH.length) : path;
}

export const HARVIN_LOGO = withBase("/harvin-logo.png");

export const FETCH_BASE_SHIM = `(function(){var B=${JSON.stringify(BASE_PATH)};if(window.__basePathShim)return;window.__basePathShim=1;var f=window.fetch;function fix(u){return typeof u==="string"&&u.charAt(0)==="/"&&u.charAt(1)!=="/"&&u!==B&&u.indexOf(B+"/")!==0&&u.indexOf(B+"?")!==0?B+u:u}window.fetch=function(i,o){try{if(typeof i==="string")i=fix(i);else if(i instanceof URL&&i.origin===location.origin)i=new URL(fix(i.pathname)+i.search+i.hash,location.origin)}catch(e){}return f.call(this,i,o)}})();`;
