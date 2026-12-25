// A filed document must also be recorded: named in its matter's log or note, or in an
// index (docs/design-indexing.md, section 4).
// PostToolUse: note which documents this session files, with our tools or with cp and mv.
// Stop: if one of them is named nowhere, tell the assistant, once per document.
// Only this session's own documents count, so no session is bothered with another one's.
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";

const DOCUMENT = /\.(pdf|docx?|jpe?g|png|heic|xlsx?|eml)$/i;
const nfc = (s) => s.normalize("NFC");
const dir = join(process.env.ADMIN_ASSISTANT_STATE_DIR ?? join(homedir(), ".admin-assistant"), "filed");

let raw = "";
process.stdin.on("data", (chunk) => (raw += chunk));
process.stdin.on("end", () => {
  try {
    const input = JSON.parse(raw);
    const session = String(input.session_id ?? "").replace(/[^\w-]/g, "");
    if (!session) return;
    const file = join(dir, `${session}.json`);
    if (input.hook_event_name === "PostToolUse") note(file, input);
    else if (input.hook_event_name === "Stop" && !input.stop_hook_active) remind(file);
  } catch {
    // Never get in the way of the session.
  }
});

/** filed: path below the assistant folder → whether the assistant was reminded. */
const read = (file) => (existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {});

function note(file, input) {
  const paths = /(^|__)(drive_file|drive_upload)$/.test(input.tool_name) ? fromTool(input.tool_response) : input.tool_name === "Bash" ? fromShell(String(input.tool_input?.command ?? "")) : [];
  const documents = paths.map(nfc).filter((p) => p.startsWith("Entities/") && DOCUMENT.test(p));
  if (!documents.length) return;
  const filed = read(file);
  for (const p of documents) filed[p] ??= false;
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  writeFileSync(file, JSON.stringify(filed), { mode: 0o600 });
  for (const old of readdirSync(dir)) if (Date.now() - statSync(join(dir, old)).mtimeMs > 14 * 86_400_000) unlinkSync(join(dir, old));
}

/** Our tools answer with JSON text; where in the response it is depends on the client. */
function fromTool(response) {
  const out = [];
  const visit = (v) => {
    if (typeof v === "string") {
      if (/^\s*[[{]/.test(v)) {
        try {
          visit(JSON.parse(v));
        } catch {}
      }
    } else if (Array.isArray(v)) v.forEach(visit);
    else if (v && typeof v === "object") {
      if (v.ok !== false && typeof v.folder === "string" && typeof v.title === "string") out.push(`${v.folder.replace(/\/+$/, "")}/${v.title}`);
      else if (typeof v.path === "string" && v.path.startsWith("Entities/")) out.push(v.path);
      Object.values(v).forEach(visit);
    }
  };
  visit(response);
  return out;
}

/** Targets of cp and mv below "Admin Assistant". Loops and other tricks are not followed. */
function fromShell(command) {
  if (!/Admin\\? Assistant/.test(command)) return [];
  const out = [];
  const vars = {};
  for (const part of split(command)) {
    const words = part.map((w) => w.replace(/\$\{?(\w+)\}?/g, (all, name) => vars[name] ?? all));
    while (/^\w+=/.test(words[0] ?? "")) {
      const [name, ...value] = words.shift().split("=");
      vars[name] = value.join("=");
    }
    if (!["cp", "mv"].includes(basename(words[0] ?? ""))) continue;
    const args = words.slice(1).filter((w) => !w.startsWith("-"));
    const target = args.pop();
    const below = target?.split("Admin Assistant/")[1];
    if (!below) continue;
    if (DOCUMENT.test(below)) out.push(below);
    else for (const a of args) out.push(`${below.replace(/\/+$/, "")}/${basename(a)}`);
  }
  return out;
}

/** Commands of a shell line as lists of words, quotes and backslashes resolved. */
function split(command) {
  const commands = [[]];
  let word = null;
  let quote = "";
  const end = () => {
    if (word !== null) commands.at(-1).push(word);
    word = null;
  };
  for (let i = 0; i < command.length; i++) {
    const c = command[i];
    if (quote) {
      if (c === quote) quote = "";
      else if (c === "\\" && quote === '"' && /["\\$`]/.test(command[i + 1] ?? "")) word += command[++i];
      else word += c;
    } else if (c === '"' || c === "'") {
      quote = c;
      word ??= "";
    } else if (c === "\\") {
      if (command[++i] !== "\n") word = (word ?? "") + (command[i] ?? "");
    } else if (/[;&|\n]/.test(c)) {
      end();
      if (commands.at(-1).length) commands.push([]);
    } else if (/\s/.test(c)) end();
    else word = (word ?? "") + c;
  }
  end();
  return commands;
}

/** The assistant folders on this Mac: where the user chose, else in a synced Google Drive. */
function roots() {
  const env = process.env.ADMIN_ASSISTANT_LOCAL_DRIVE;
  if (env) return env === "off" ? [] : [join(env, "Admin Assistant")];
  const places = join(process.env.ADMIN_ASSISTANT_STATE_DIR ?? join(homedir(), ".admin-assistant"), "places.json");
  const chosen = existsSync(places) && JSON.parse(readFileSync(places, "utf8")).knowledge?.root;
  if (chosen) return [join(chosen, "Admin Assistant")].filter((p) => existsSync(p));
  const base = join(homedir(), "Library", "CloudStorage");
  return readdirSync(base)
    .filter((n) => n.startsWith("GoogleDrive-"))
    .flatMap((n) => readdirSync(join(base, n)).map((d) => join(base, n, d, "Admin Assistant")))
    .filter((p) => existsSync(p));
}

/** Is the file named in a note next to it or in a folder above, up to its entity? */
function recorded(root, path) {
  const name = nfc(basename(path));
  for (let folder = dirname(path); folder.split("/").length >= 2; folder = dirname(folder)) {
    const abs = join(root, folder);
    for (const f of readdirSync(abs)) {
      if (!f.endsWith(".md")) continue;
      const text = nfc(readFileSync(join(abs, f), "utf8"));
      if (text.includes(name) || nfc(text.replace(/(?:%[0-9A-F]{2})+/gi, (m) => { try { return decodeURIComponent(m); } catch { return m; } })).includes(name)) return true;
    }
  }
  return false;
}

function remind(file) {
  const filed = read(file);
  const open = Object.keys(filed).filter((p) => !filed[p]);
  if (!open.length) return;
  const all = roots();
  const missing = open.filter((p) => {
    const root = all.find((r) => existsSync(join(r, p)));
    return root && !recorded(root, p); // moved on or renamed since: its new path counts
  });
  if (!missing.length) return;
  for (const p of missing) filed[p] = true;
  writeFileSync(file, JSON.stringify(filed), { mode: 0o600 });
  process.stdout.write(
    JSON.stringify({
      decision: "block",
      reason:
        `scaryletters: ${missing.length === 1 ? "this document was" : "these documents were"} filed in this session, but no note or log names ${missing.length === 1 ? "it" : "them"}:\n` +
        missing.slice(0, 20).map((p) => `- ${p}`).join("\n") +
        (missing.length > 20 ? `\n- … and ${missing.length - 20} more` : "") +
        "\nRecord each one: in a matter with matter_update (documents, with a log text), a company's invoice in its Expenses index. " +
        "If the user doesn't want one recorded, or its matter isn't clear, say so in one line instead. You are told this once per document.",
    }),
  );
}
