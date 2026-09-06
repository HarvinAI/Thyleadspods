/**
 * Where an email body's line breaks are decided, checked against the rule a browser uses.
 *
 * htmlToReadableText has now been the source of two separate delivery bugs — copy arriving
 * with lines glued together, and lists arriving double-spaced — because line breaks in HTML
 * follow two rules that interact, and a regex that satisfies one tends to break the other:
 *
 *   a <br> ALWAYS ends the current line
 *   a block boundary ends the line only if that line has content
 *
 * Run: node scripts/check-body-linebreaks.mjs
 */
import fs from "fs";

const src = fs.readFileSync(new URL("../src/lib/templates-helpers.ts", import.meta.url), "utf8");
const grab = (name) => {
  const i = src.indexOf(`export function ${name}`);
  let depth = 0;
  for (let k = src.indexOf("{", i); k < src.length; k++) {
    if (src[k] === "{") depth++;
    else if (src[k] === "}" && --depth === 0) return src.slice(i, k + 1);
  }
  throw new Error(`${name} not found`);
};
const js = grab("htmlToReadableText")
  .replace("export function", "function")
  .replace(/\(html: string\)/, "(html)")
  .replace(/: string(?=\s*\{)/, "")
  .replace(/\(t: string\)/, "(t)")
  .replace(/let m: RegExpExecArray \| null;/, "let m;");
const htmlToReadableText = new Function(`${js}; return htmlToReadableText;`)();

const CASES = [
  ["a line typed before Enter keeps its break",
    "Hello A,<br><br>Body.<br><br>Regards<div>Akash Singh</div>",
    "Hello A,\n\nBody.\n\nRegards\nAkash Singh"],
  ["<br> between blocks is a blank line", "<div>a</div><br><div>b</div>", "a\n\nb"],
  ["<br> before inline text is a blank line", "<div>a</div><br>b", "a\n\nb"],
  ["an empty block is a blank line", "<div>a</div><div><br></div><div>b</div>", "a\n\nb"],
  ["consecutive blocks are consecutive lines", "<div>one</div><div>two</div>", "one\ntwo"],
  ["a bullet stays with its text", "<ul><li><div>Soch uses Pazo</div></li><li><div>Two</div></li></ul>", "• Soch uses Pazo\n• Two"],
  ["list items are not double spaced", "<div>Items:</div><ul><li>one</li><li>two</li></ul>", "Items:\n• one\n• two"],
  ["a hand-typed bullet keeps the author's spacing", "<div>We offer:</div><div><br></div><div>• one</div>", "We offer:\n\n• one"],
  ["a signature block stays tight", "<div>Best,</div><div>%sender-name%</div><div>CEO</div>", "Best,\n%sender-name%\nCEO"],
  ["source indentation is not content", "<div>a</div>\n  <div>b</div>", "a\nb"],
  ["inline tags do not break the line", "<div>Hi <b>there</b> friend</div>", "Hi there friend"],
  ["spacing between inline tags survives", "<div><b>a</b> <b>b</b></div>", "a b"],
  ["nested blocks do not double up", "<div><div>a</div><div>b</div></div>", "a\nb"],
  ["merge tags and spintax pass through", "<div>Hi {{first_name}},</div><div>{a|b}</div>", "Hi {{first_name}},\n{a|b}"],
  ["headings break", "<h2>Title</h2><div>Body</div>", "Title\nBody"],
  ["plain text is untouched", "Just one line", "Just one line"],
];

let failed = 0;
for (const [name, input, want] of CASES) {
  const got = htmlToReadableText(input);
  if (got === want) { console.log(`  ok    ${name}`); continue; }
  failed++;
  console.log(`  FAIL  ${name}`);
  console.log(`        want ${JSON.stringify(want)}`);
  console.log(`        got  ${JSON.stringify(got)}`);
}
console.log(`\n  ${CASES.length - failed}/${CASES.length} passed`);
process.exit(failed ? 1 : 0);
