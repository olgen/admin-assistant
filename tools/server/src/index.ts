// admin-assistant local tool server (MCP over stdio).
//
// Test 1 version: only harmless tools that prove the plumbing works in
// Claude Code and Cowork, and that "send"-type tools stop for approval.
// Nothing here talks to the network.

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, appendFileSync, writeFileSync } from "node:fs";
import { homedir, hostname, platform, release, userInfo } from "node:os";
import { join } from "node:path";
import { signPdf } from "./signing.js";

const VERSION = "0.1.0";

// Where the assistant keeps runtime state on this machine (not the user's
// documents, which will live in Google Drive). Overridable for tests.
const STATE_DIR = process.env.ADMIN_ASSISTANT_STATE_DIR ?? join(homedir(), ".admin-assistant");
const OUTBOX_DIR = join(STATE_DIR, "outbox");
const LOG_FILE = join(STATE_DIR, "actions.log");
const SIGNATURE_FILE = join(STATE_DIR, "signature", "signature.png");

function logAction(entry: Record<string, unknown>) {
  mkdirSync(STATE_DIR, { recursive: true });
  appendFileSync(LOG_FILE, JSON.stringify({ at: new Date().toISOString(), ...entry }) + "\n");
}

function ensureDirs() {
  mkdirSync(OUTBOX_DIR, { recursive: true });
}

function text(value: unknown) {
  const body = typeof value === "string" ? value : JSON.stringify(value, null, 2);
  return { content: [{ type: "text" as const, text: body }] };
}

function canRead(path: string): boolean | string {
  try {
    readdirSync(path);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code ?? "error";
  }
}

const server = new McpServer({ name: "admin-assistant", version: VERSION });

server.registerTool(
  "assistant_diagnostics",
  {
    title: "Assistant diagnostics",
    description:
      "Report where this tool server is running (host, OS, user, Node version) and which local folders it can see. Read-only; use it to check the setup.",
    inputSchema: {},
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  async () => {
    const cloudStorage = join(homedir(), "Library", "CloudStorage");
    return text({
      server: { name: "admin-assistant", version: VERSION },
      host: hostname(),
      platform: platform(),
      osRelease: release(),
      user: userInfo().username,
      home: homedir(),
      node: process.version,
      cwd: process.cwd(),
      pluginRoot: process.env.CLAUDE_PLUGIN_ROOT ?? null,
      stateDir: STATE_DIR,
      canReadHome: canRead(homedir()),
      googleDriveFolders: existsSync(cloudStorage)
        ? readdirSync(cloudStorage).filter((d) => d.startsWith("GoogleDrive-"))
        : canRead(cloudStorage),
    });
  },
);

server.registerTool(
  "outbox_prepare_test",
  {
    title: "Prepare a test outbound message",
    description:
      "TEST ONLY. Save a draft outbound message to the local outbox and return its id and a preview. Nothing is sent.",
    inputSchema: {
      to: z.string().describe("Recipient, free text for the test."),
      subject: z.string(),
      body: z.string(),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  },
  async ({ to, subject, body }) => {
    ensureDirs();
    const id = randomUUID().slice(0, 8);
    const draft = { id, to, subject, body, createdAt: new Date().toISOString() };
    writeFileSync(join(OUTBOX_DIR, `${id}.json`), JSON.stringify(draft, null, 2));
    return text({ status: "draft saved, not sent", draft });
  },
);

server.registerTool(
  "outbox_send_test",
  {
    title: "Send a prepared test message (simulated)",
    description:
      "TEST ONLY. 'Send' a draft from the outbox by id. Nothing leaves the machine: it only marks the draft as sent in the local action log. Exists to check that send-type tools ask the user for approval first.",
    inputSchema: {
      draftId: z.string().describe("Id returned by outbox_prepare_test."),
    },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
  },
  async ({ draftId }) => {
    const path = join(OUTBOX_DIR, `${draftId}.json`);
    if (!existsSync(path)) return text(`No draft with id ${draftId}.`);
    const draft = JSON.parse(readFileSync(path, "utf8"));
    const entry = { at: new Date().toISOString(), action: "send_test", draftId, to: draft.to, subject: draft.subject };
    appendFileSync(LOG_FILE, JSON.stringify(entry) + "\n");
    return text({ status: "simulated send logged", entry, log: LOG_FILE });
  },
);

server.registerTool(
  "sign_pdf",
  {
    title: "Sign a PDF with the user's signature",
    description:
      "Stamp the user's handwritten signature (a stored image) onto a PDF and save a signed copy; the original is never changed. " +
      "This acts on the user's behalf, so the app always asks the user to approve it. Only sign documents the user asked you to sign. " +
      "This tool is the only allowed way to use the signature: never read, copy or embed the signature image file yourself. " +
      "Position in millimetres from the page's top-left corner (A4 is 210 x 297 mm): xMm is where the signature starts on the left, lineYMm is the height of the signature line; the signature is placed sitting on that line. " +
      "Look at the page first to find the signature line (or the space between the closing phrase and the printed name). " +
      "Afterwards, look at the signed page to check the placement.",
    inputSchema: {
      inputPath: z.string().describe("Absolute path of the PDF to sign."),
      outputPath: z.string().optional().describe("Absolute path for the signed copy. Default: '<name>-signed.pdf' next to the original."),
      page: z.number().int().min(1).optional().describe("1-based page number. Default: last page."),
      xMm: z.number().min(0).describe("Left edge of the signature in mm from the page's left edge."),
      lineYMm: z.number().min(0).describe("Signature line position in mm from the page's top edge; the signature sits on it."),
      widthMm: z.number().min(15).max(120).optional().describe("Signature width in mm (height follows proportions). Default 50."),
      reason: z.string().describe("What is being signed and why, in a few words, e.g. 'Kündigung Fitnessstudio'. Written to the action log."),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  },
  async ({ reason, ...req }) => {
    try {
      const result = await signPdf(SIGNATURE_FILE, req);
      logAction({ action: "sign_pdf", reason, input: req.inputPath, ...result });
      return text({ status: "signed copy saved", ...result });
    } catch (err) {
      logAction({ action: "sign_pdf_failed", reason, input: req.inputPath, error: (err as Error).message });
      return { ...text(`Signing failed: ${(err as Error).message}`), isError: true };
    }
  },
);

await server.connect(new StdioServerTransport());
