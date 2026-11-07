import fs from "node:fs";
const theme = fs.readFileSync(process.argv[2], "utf8");
const orig = {};
for (const m of theme.matchAll(/--color-([a-z]+)-(\d+):\s*([^;]+);/g)) (orig[m[1]] ??= {})[m[2]] = m[3].trim();
const D = "html[data-theme=\"dark\"]";
const SURFACE = "#16181d";
const PAGE = "#0f1114";
const NEUTRAL = { 50: "#1b1e24", 100: "#22252c", 200: "#2b2f37", 300: "#3a3f49", 400: "#6e7683", 500: "#959cab", 600: "#b1b7c3", 700: "#c9ced8", 800: "#dfe2e8", 900: "#eceef2", 950: "#f6f7f9" };
const NEUTRALS = ["slate", "gray", "zinc", "neutral", "stone"];
const HUES = ["red", "orange", "amber", "yellow", "lime", "green", "emerald", "teal", "cyan", "sky", "blue", "indigo", "violet", "purple", "fuchsia", "pink", "rose"];
const esc = (c) => c.replace(/([\[\]#\/:.%])/g, "\\$1");
const out = [];
const vars = [];
for (const n of NEUTRALS) for (const [k, v] of Object.entries(NEUTRAL)) vars.push(`--color-${n}-${k}: ${v};`);
const mix = (h, p) => `color-mix(in oklab, ${orig[h]["500"]} ${p}%, ${SURFACE})`;
for (const h of HUES) {
  vars.push(`--color-${h}-50: ${mix(h, 13)};`, `--color-${h}-100: ${mix(h, 20)};`, `--color-${h}-200: ${mix(h, 32)};`, `--color-${h}-300: ${mix(h, 50)};`);
}
out.push(`${D} {\n  color-scheme: dark;\n  --background: ${PAGE};\n  --foreground: #eceef2;\n  --surface: ${SURFACE};\n  --surface-hover: #1b1e24;\n  --border: #2b2f37;\n  --border-subtle: #22252c;\n  --primary-light: color-mix(in oklab, #C94C1E 16%, ${SURFACE});\n  --secondary-light: color-mix(in oklab, #FF6B00 16%, ${SURFACE});\n  --color-white: ${SURFACE};\n  ${vars.join("\n  ")}\n}`);
const restore = [];
for (const n of NEUTRALS) for (const k of Object.keys(NEUTRAL)) restore.push(`--color-${n}-${k}: ${orig[n][k]};`);
out.push(`${D} .theme-static {\n  color-scheme: dark;\n  --color-white: #fff;\n  ${restore.join("\n  ")}\n}`);
const rules = [];
const rule = (sel, decl) => rules.push(`${sel} { ${decl} }`);
const W = `:where(${D} *):where(:not(.theme-static, .theme-static *))`;
const variants = (cls, decl) => {
  rule(`.${esc(cls)}${W}`, decl);
  rule(`.${esc("hover:" + cls)}:hover${W}`, decl);
};
const textMap = { 600: "400", 700: "300", 800: "200", 900: "100" };
for (const h of HUES) for (const [k, to] of Object.entries(textMap)) variants(`text-${h}-${k}`, `color: ${orig[h][to]};`);
rule(`.text-white${W}, .hover\\:text-white:hover${W}, .group:hover .group-hover\\:text-white${W}`, `color: #fff;`);
for (const o of ["20", "30", "35", "40", "45", "50", "55", "60", "70", "75", "80", "85", "90"]) rule(`.${esc(`text-white/${o}`)}${W}`, `color: rgb(255 255 255 / ${o}%);`);
for (const o of ["5", "20", "30", "40", "45", "50"]) for (const n of ["slate", "gray", "neutral"]) for (const k of ["900", "950"])
  rule(`.${esc(`bg-${n}-${k}/${o}`)}${W}`, `background-color: rgb(0 0 0 / ${Math.min(80, Number(o) * 1.5)}%);`);
const tint = (p) => `color-mix(in oklab, #C94C1E ${p}%, ${SURFACE})`;
const hex = {
  bg: { "#FEF3EE": tint(16), "#FFFAF7": tint(8), "#FBF8F3": "#1b1e24", "#FBEEE7": tint(16), "#FEF6F1": tint(12), "#FFF8F4": tint(10), "#F6F1E8": "#22252c", "#FBE7DB": tint(22), "#F8E2D6": tint(22), "#FDDECB": tint(26), "#F8FAFC": "#1b1e24", "#F1F5F9": "#22252c", "#1A1714": "#eceef2" },
  text: { "#C94C1E": "#EC7A45", "#A93D18": "#F08A55", "#832F13": "#F4A57F", "#8A7E70": "#a39a8f", "#1A1714": "#eceef2", "#0f172a": "#eceef2", "#0F172A": "#eceef2", "#4A433C": "#c9ced8", "#CFC4B4": "#5f5850" },
  border: { "#E6DBCB": "#2b2f37", "#EFE6D8": "#2b2f37", "#E2E8F0": "#2b2f37", "#e2e8f0": "#2b2f37", "#FDDECB": tint(38), "#F0C9B5": tint(42), "#F3C3AE": tint(42), "#F6D3C4": tint(38), "#F3B79B": tint(48), "#FBBA93": tint(48), "#1A1714": "#eceef2" },
};
const prop = { bg: "background-color", text: "color", border: "border-color" };
for (const [kind, m] of Object.entries(hex)) for (const [h, v] of Object.entries(m)) variants(`${kind}-[${h}]`, `${prop[kind]}: ${v};`);
const darkBg = ["bg-slate-700", "bg-slate-800", "bg-slate-900", "bg-slate-950", "bg-gray-800", "bg-gray-900", "bg-neutral-800", "bg-neutral-900", "bg-[#1A1714]"].map((c) => "." + esc(c)).join(", ");
rule(`${D} :is(${darkBg}):not(.theme-static *).text-white, ${D} :is(${darkBg}):not(.theme-static *) .text-white:not(:is(${darkBg}) :is(.bg-\\[\\#C94C1E\\], [class*=\"bg-orange-\"], [class*=\"bg-emerald-\"]) *)`, `color: #0f1114;`);
rule(`${D} :is(${darkBg}):not(.theme-static *) [class*="text-white/"]`, `color: rgb(15 17 20 / 70%);`);
out.push(`@layer utilities {\n${rules.join("\n")}\n}`);
out.push(`${D} * { scrollbar-color: #3a3f49 transparent; }\n${D} *::-webkit-scrollbar-thumb { background-color: #3a3f49; }\n${D} *::-webkit-scrollbar-thumb:hover { background-color: #6e7683; }\n${D} .skln { background: linear-gradient(90deg, #1b1e24 25%, #262a31 37%, #1b1e24 63%); background-size: 200% 100%; }\n${D} .tpl-body-editor:empty::before { color: #6e7683; }\n${D} .reply-editor a { color: #EC7A45; }`);
process.stdout.write(out.join("\n\n") + "\n");
