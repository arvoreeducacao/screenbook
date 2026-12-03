export const CODE_LANGS = ["plain", "javascript", "typescript", "python", "sql", "json", "html", "css", "bash", "elixir", "ruby", "go", "java", "kotlin", "swift", "rust", "php", "c", "cpp", "csharp", "yaml", "markdown", "graphql"];

export const CODE_LANG_NAMES = {
  plain: "Plain text",
  javascript: "JavaScript",
  typescript: "TypeScript",
  python: "Python",
  sql: "SQL",
  json: "JSON",
  html: "HTML",
  css: "CSS",
  bash: "Bash",
  elixir: "Elixir",
  ruby: "Ruby",
  go: "Go",
  java: "Java",
  kotlin: "Kotlin",
  swift: "Swift",
  rust: "Rust",
  php: "PHP",
  c: "C",
  cpp: "C++",
  csharp: "C#",
  yaml: "YAML",
  markdown: "Markdown",
  graphql: "GraphQL",
};

const ALIASES = {
  "": "plain",
  text: "plain",
  txt: "plain",
  plaintext: "plain",
  js: "javascript",
  jsx: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  node: "javascript",
  ts: "typescript",
  tsx: "typescript",
  py: "python",
  python3: "python",
  sh: "bash",
  shell: "bash",
  zsh: "bash",
  console: "bash",
  ex: "elixir",
  exs: "elixir",
  rb: "ruby",
  golang: "go",
  kt: "kotlin",
  rs: "rust",
  "c++": "cpp",
  cc: "cpp",
  hpp: "cpp",
  "c#": "csharp",
  cs: "csharp",
  yml: "yaml",
  md: "markdown",
  gql: "graphql",
  htm: "html",
  xml: "html",
  svg: "html",
  vue: "html",
  postgres: "sql",
  postgresql: "sql",
  mysql: "sql",
  jsonc: "json",
  scss: "css",
  less: "css",
};

export function codeLang(value) {
  const key = String(value ?? "").trim().toLowerCase();
  if (CODE_LANGS.includes(key)) return key;
  return ALIASES[key] ?? "plain";
}

export const CODE_HEAD = 34;
export const CODE_PAD = 14;
export const CODE_LINE = 20;
export const CODE_CHAR = 7.83;
export const CODE_SIDE = 16;

export function codeHeight(text, width = 480) {
  const room = Math.max(CODE_CHAR * 8, width - 2 * CODE_SIDE);
  const perLine = Math.max(8, Math.floor(room / CODE_CHAR));
  const rows = String(text ?? "")
    .replace(/\t/g, "  ")
    .split("\n")
    .reduce((total, line) => total + Math.max(1, Math.ceil(line.length / perLine)), 0);
  return Math.min(20000, CODE_HEAD + 2 * CODE_PAD + rows * CODE_LINE);
}

const words = (list) => new Set(list.split(" "));

const C_LIKE = "if else for while do switch case break continue return default goto";
const KEYWORDS = {
  javascript: words(`${C_LIKE} var let const function class extends new this super import export from as async await yield try catch finally throw typeof instanceof in of delete void static get set with debugger`),
  typescript: words(`${C_LIKE} var let const function class extends implements new this super import export from as async await yield try catch finally throw typeof instanceof in of delete void static get set type interface enum namespace declare abstract readonly private public protected keyof infer satisfies is`),
  python: words("if elif else for while break continue return def class import from as try except finally raise with lambda yield pass global nonlocal assert del in is not and or async await match case print self"),
  sql: words("select from where and or not in is null as join inner left right full outer cross on group by order having limit offset insert into values update set delete create table alter drop index view primary key foreign references distinct union all case when then else end exists between like ilike count sum avg min max with returning default unique constraint cascade asc desc"),
  bash: words("if then else elif fi for while until do done case esac in function return local export source echo exit set unset readonly shift cd"),
  elixir: words("def defp defmodule defmacro defstruct defimpl defprotocol do end fn if else unless cond case when with for receive after try catch rescue raise import alias use require in not and or quote unquote"),
  ruby: words("def end class module if elsif else unless while until for in do return yield begin rescue ensure raise then case when self super and or not require include extend attr_accessor attr_reader private protected public lambda proc new"),
  go: words(`${C_LIKE} func package import var const type struct interface map chan go defer select range fallthrough`),
  java: words(`${C_LIKE} class interface enum extends implements new this super import package public private protected static final abstract void try catch finally throw throws instanceof synchronized var record`),
  kotlin: words("if else for while do when break continue return fun val var class object interface enum data sealed open override private public protected internal import package this super try catch finally throw is as in out by companion init suspend lateinit"),
  swift: words(`${C_LIKE} func let var class struct enum protocol extension import guard defer in self super init deinit throws throw try catch public private internal fileprivate static override mutating where as is async await some any`),
  rust: words("if else for while loop match break continue return fn let mut const static struct enum trait impl pub use mod crate self super as where move ref async await dyn type unsafe extern in"),
  php: words(`${C_LIKE} function class extends implements new echo print public private protected static return use namespace require include try catch finally throw foreach as array fn match`),
  c: words(`${C_LIKE} int char float double long short unsigned signed void struct union enum typedef static const extern sizeof include define ifdef ifndef endif auto register volatile`),
  cpp: words(`${C_LIKE} int char float double long short unsigned signed void struct union enum typedef static const extern sizeof include define class public private protected virtual override template typename namespace using new delete this try catch throw auto constexpr`),
  csharp: words(`${C_LIKE} class interface enum struct namespace using public private protected internal static readonly const void var new this base override virtual abstract async await try catch finally throw is as in out ref record get set`),
  graphql: words("query mutation subscription fragment on type input enum interface union scalar schema extend implements directive"),
};
const LITERALS = words("true false null nil None True False undefined NaN Infinity");
const TYPED = new Set(["javascript", "typescript", "python", "go", "java", "kotlin", "swift", "rust", "php", "c", "cpp", "csharp", "elixir", "ruby", "graphql"]);
const SLASH_COMMENTS = new Set(["javascript", "typescript", "go", "java", "kotlin", "swift", "rust", "php", "c", "cpp", "csharp", "css"]);
const HASH_COMMENTS = new Set(["python", "bash", "elixir", "ruby", "yaml", "php", "graphql"]);

const rule = (pattern, kind) => ({ re: new RegExp(pattern.source, `${pattern.flags.replace("y", "")}y`), kind });

function rulesFor(lang) {
  const rules = [];
  if (lang === "html") {
    rules.push(rule(/<!--[\s\S]*?(?:-->|$)/, "c"), rule(/<\/?[A-Za-z][\w:-]*/, "g"), rule(/\/?>/, "g"), rule(/[A-Za-z_:][\w:.-]*(?==)/, "p"), rule(/"[^"]*"|'[^']*'/, "s"));
    return rules;
  }
  if (lang === "markdown") {
    rules.push(rule(/^#{1,6} .*$/m, "k"), rule(/`[^`\n]*`/, "s"), rule(/\*\*[^*\n]+\*\*/, "f"), rule(/\[[^\]\n]*\]\([^)\n]*\)/, "p"), rule(/^\s*(?:[-*+]|\d+\.)\s/m, "n"));
    return rules;
  }
  if (SLASH_COMMENTS.has(lang)) rules.push(rule(/\/\*[\s\S]*?(?:\*\/|$)/, "c"));
  if (SLASH_COMMENTS.has(lang) && lang !== "css") rules.push(rule(/\/\/.*/, "c"));
  if (HASH_COMMENTS.has(lang)) rules.push(rule(/#.*/, "c"));
  if (lang === "sql") rules.push(rule(/--.*/, "c"), rule(/\/\*[\s\S]*?(?:\*\/|$)/, "c"));
  if (lang === "python" || lang === "elixir") rules.push(rule(/"""[\s\S]*?(?:"""|$)|'''[\s\S]*?(?:'''|$)/, "s"));
  if (lang === "json") rules.push(rule(/"(?:[^"\\\n]|\\.)*"(?=\s*:)/, "p"));
  if (lang === "yaml") rules.push(rule(/^[ \t-]*[\w.-]+(?=\s*:)/m, "p"));
  if (lang === "css") rules.push(rule(/[\w-]+(?=\s*:[^:{;]*;)/, "p"), rule(/#[\da-fA-F]{3,8}\b/, "n"), rule(/@[\w-]+/, "k"));
  rules.push(rule(/"(?:[^"\\\n]|\\.)*"?/, "s"), rule(/'(?:[^'\\\n]|\\.)*'?/, "s"));
  if (lang === "javascript" || lang === "typescript" || lang === "go" || lang === "bash") rules.push(rule(/`(?:[^`\\]|\\.)*`?/, "s"));
  if (lang === "bash" || lang === "php") rules.push(rule(/\$\{?[\w@#?*!-]+\}?/, "v"));
  if (lang === "elixir" || lang === "ruby") rules.push(rule(/:[A-Za-z_]\w*[?!]?/, "l"), rule(/@[A-Za-z_]\w*/, "v"));
  if (lang === "python" || lang === "java" || lang === "kotlin" || lang === "typescript" || lang === "swift") rules.push(rule(/@[A-Za-z_][\w.]*/, "v"));
  rules.push(rule(/\b(?:0x[\da-fA-F_]+|\d[\d_]*(?:\.\d+)?(?:[eE][+-]?\d+)?)\b/, "n"));
  return rules;
}

const IDENT = /[A-Za-z_$][\w$]*[?!]?/y;

const escapeCode = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function codeTokens(text, lang = "plain") {
  const source = String(text ?? "").replace(/\t/g, "  ");
  const kind = codeLang(lang);
  if (kind === "plain") return [{ text: source, kind: "" }];
  const rules = rulesFor(kind);
  const keywords = KEYWORDS[kind];
  const caseless = kind === "sql";
  const tokens = [];
  let plain = "";
  const push = (piece, type) => {
    if (!type) {
      plain += piece;
      return;
    }
    if (plain) tokens.push({ text: plain, kind: "" });
    plain = "";
    tokens.push({ text: piece, kind: type });
  };
  let at = 0;
  while (at < source.length) {
    let matched = null;
    for (const { re, kind: type } of rules) {
      re.lastIndex = at;
      const found = re.exec(source);
      if (found && found[0].length) {
        matched = [found[0], type];
        break;
      }
    }
    if (!matched && kind !== "json" && kind !== "yaml") {
      IDENT.lastIndex = at;
      const found = IDENT.exec(source);
      if (found && (at === 0 || !/[\w$]/.test(source[at - 1]))) {
        const word = found[0];
        const key = caseless ? word.toLowerCase() : word;
        let type = "";
        if (keywords?.has(key)) type = "k";
        else if (LITERALS.has(word)) type = "l";
        else if (/^\s*\(/.test(source.slice(at + word.length, at + word.length + 8)) && kind !== "sql" && kind !== "css") type = "f";
        else if (TYPED.has(kind) && /^[A-Z][a-z]/.test(word)) type = "t";
        matched = [word, type];
      }
    }
    if (!matched && (kind === "json" || kind === "yaml")) {
      IDENT.lastIndex = at;
      const found = IDENT.exec(source);
      if (found && (at === 0 || !/[\w$]/.test(source[at - 1]))) matched = [found[0], LITERALS.has(found[0]) || /^(?:true|false|null|yes|no|on|off)$/.test(found[0]) ? "l" : ""];
    }
    if (!matched) matched = [source[at], ""];
    push(...matched);
    at += matched[0].length;
  }
  if (plain) tokens.push({ text: plain, kind: "" });
  return tokens;
}

export function highlightCode(text, lang) {
  return codeTokens(text, lang)
    .map((token) => (token.kind ? `<span class="tk-${token.kind}">${escapeCode(token.text)}</span>` : escapeCode(token.text)))
    .join("");
}
