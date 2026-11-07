export const THEME_STORE_KEY = "harvin-theme";

export const THEME_BOOT = `(function(){try{var m=localStorage.getItem("${THEME_STORE_KEY}");var d=m==="dark"||(m==="system"&&window.matchMedia("(prefers-color-scheme: dark)").matches);if(d)document.documentElement.setAttribute("data-theme","dark");}catch(e){}})();`;
