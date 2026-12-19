// emailbrief.de: prints a PDF letter and posts it via Deutsche Post.
//
// There is no public API documentation; this follows the client Kindergeld.Plus
// uses in production:
//   precheck  POST https://precheck.api.emailbrief.de/upload   (multipart "file")
//   create    POST https://api.emailbrief.de/public_v1/jobs     {filename, numPages, colour, simulate}
//             → { token, uploadUrl (presigned S3, PUT the PDF), estimatedCost, job }
//   status    GET  https://api.emailbrief.de/public_v1/jobs/{token}
// All with HTTP Basic auth (username : API key).
//
// Credentials live in ~/.admin-assistant/emailbrief.json, never in the repository
// or in Drive: { "username": "...", "apiKey": "..." }

import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { STATE_DIR } from "./store.ts";

export const CREDENTIALS_FILE = join(STATE_DIR, "emailbrief.json");
const API = "https://api.emailbrief.de/public_v1";
const PRECHECK = "https://precheck.api.emailbrief.de/upload";

export type Job = {
  token: string;
  filename: string;
  duplex: boolean;
  colour: boolean;
  cost: number;
  currency: string;
  addressFormat: string;
  numPagesPerJob: number;
  envelope: string;
  created: string;
  received: string | null;
  processed: string | null;
  confirmed: string | null;
  queued: string | null;
  dispatched: string | null;
  delivered: string | null;
  formatcheck: boolean;
  einschreiben: boolean;
  destinationCountry: string;
  error: string | null;
  tags: { key: string; value: string | number | boolean }[];
};

export type Precheck = {
  numPages: number;
  encrypted: boolean;
  isValidPdf: boolean;
  formatcheckPassed: boolean;
  addressInfo: string[];
  nonEmbeddedFonts?: string[];
  needsRotation?: boolean;
  needsScaling?: boolean;
  destinationCountry?: string;
};

export function credentials(): { username: string; apiKey: string } {
  const env = { username: process.env.EMAILBRIEF_USERNAME, apiKey: process.env.EMAILBRIEF_API_KEY };
  if (env.username && env.apiKey) return env as { username: string; apiKey: string };
  if (!existsSync(CREDENTIALS_FILE)) {
    throw new Error(
      `emailbrief.de isn't set up: no credentials at ${CREDENTIALS_FILE}. ` +
        'Follow "Setting up emailbrief.de" in the letters skill; the user saves username and API key with the one Terminal command from assistant_diagnostics (letterPosting.saveCredentialsCommand). Never ask for the key in the chat.',
    );
  }
  const c = JSON.parse(readFileSync(CREDENTIALS_FILE, "utf8"));
  if (!c.username || !c.apiKey) throw new Error(`${CREDENTIALS_FILE} needs "username" and "apiKey".`);
  return c;
}

/** The one command the user runs in their own Terminal to save username and key (valid in fish and zsh). */
export function setupCommand(): string | null {
  const here = dirname(fileURLToPath(import.meta.url));
  // Plugin: server/index.mjs next to the script. Repository: tools/server/src → tools/plugin-files/server.
  for (const dir of [here, join(here, "..", "..", "plugin-files", "server")]) {
    const f = join(dir, "emailbrief-setup.sh");
    if (existsSync(f)) return `sh '${f.replace(/'/g, "'\\''")}'`;
  }
  return null;
}

export function isConfigured() {
  try {
    credentials();
    return true;
  } catch {
    return false;
  }
}

function auth() {
  const { username, apiKey } = credentials();
  return `Basic ${Buffer.from(`${username}:${apiKey}`).toString("base64")}`;
}

async function failure(what: string, res: Response) {
  const body = await res.text().catch(() => "");
  return new Error(`emailbrief.de ${what} failed: HTTP ${res.status} ${res.statusText}${body ? `: ${body.slice(0, 500)}` : ""}`);
}

export async function precheck(pdf: Buffer, filename: string): Promise<Precheck> {
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(pdf)], { type: "application/pdf" }), filename);
  const res = await fetch(PRECHECK, { method: "POST", headers: { Authorization: auth() }, body: form, signal: AbortSignal.timeout(120_000) });
  if (!res.ok) throw await failure("format check", res);
  return (await res.json()) as Precheck;
}

export type CreatedJob = { token: string; uploadUrl?: string; estimatedCost: number; currency?: string; simulated?: boolean; job?: Job };

export async function createJob(opts: { filename: string; numPages: number; colour: boolean; simulate: boolean }): Promise<CreatedJob> {
  const res = await fetch(`${API}/jobs`, {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json", Authorization: auth() },
    body: JSON.stringify(opts),
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) throw await failure("job creation", res);
  return (await res.json()) as CreatedJob;
}

export async function upload(uploadUrl: string, pdf: Buffer) {
  const res = await fetch(uploadUrl, { method: "PUT", body: new Uint8Array(pdf), signal: AbortSignal.timeout(300_000) });
  if (!res.ok) throw await failure("upload", res);
}

export async function getJob(token: string): Promise<Job | null> {
  const res = await fetch(`${API}/jobs/${encodeURIComponent(token)}`, {
    headers: { Accept: "application/json", Authorization: auth() },
    signal: AbortSignal.timeout(30_000),
  });
  if (res.status === 404) return null;
  if (!res.ok) throw await failure("status request", res);
  return (await res.json()) as Job;
}

/** Problems that stop a letter from being posted. */
export function precheckProblems(p: Precheck, expectedPages: number): string[] {
  const out: string[] = [];
  if (!p.isValidPdf) out.push("emailbrief.de says the PDF isn't valid.");
  if (p.encrypted) out.push("The PDF is encrypted.");
  if (!p.formatcheckPassed) out.push("emailbrief.de's format check failed (address window or margins).");
  if (p.numPages !== expectedPages) out.push(`emailbrief.de counted ${p.numPages} pages, the PDF has ${expectedPages}.`);
  if (!p.addressInfo?.length) out.push("emailbrief.de found no address in the window.");
  return out;
}

/** A plain summary of where a job stands. */
export function jobState(job: Job) {
  const steps: [keyof Job, string][] = [
    ["delivered", "delivered (expected)"],
    ["dispatched", "handed to Deutsche Post"],
    ["queued", "queued for printing"],
    ["confirmed", "accepted"],
    ["processed", "processed"],
    ["received", "PDF received"],
  ];
  let state = "created, waiting for the PDF";
  if (job.error && job.error !== "waiting_for_s3") state = "error";
  else for (const [k, label] of steps) if (job[k]) { state = label; break; }
  const tag = (k: string) => job.tags?.find((t) => t.key === k)?.value;
  return {
    state,
    error: job.error && job.error !== "waiting_for_s3" ? job.error : null,
    created: job.created,
    accepted: job.confirmed,
    queued: job.queued,
    dispatched: job.dispatched,
    delivered: job.delivered,
    expectedDispatch: tag("expectedDispatch") ?? null,
    expectedDelivery: tag("expectedDelivery") ?? null,
    cost: job.cost,
    currency: job.currency,
    pages: job.numPagesPerJob,
    colour: job.colour,
    duplex: job.duplex,
    registered: job.einschreiben,
  };
}

export function jobFilename(pdfPath: string) {
  return basename(pdfPath);
}
