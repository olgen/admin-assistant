// Reporting problems and ideas to the developer: GitHub issues on olgen/admin-assistant,
// filed with the GitHub CLI (`gh`) on this Mac, logged in as the user.
//
// The app that starts this server often has a short PATH (no Homebrew), so `gh`
// and `brew` are looked up in the usual places too. Without `gh`, or not logged
// in, the report falls back to a prefilled "new issue" link the user opens.

import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { delimiter, join } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

export const REPO = "olgen/admin-assistant";
const ISSUES_NEW = `https://github.com/${REPO}/issues/new`;

function findBinary(name: string): string | null {
  const dirs = [...(process.env.PATH ?? "").split(delimiter), "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin"];
  for (const d of dirs) {
    if (d && existsSync(join(d, name))) return join(d, name);
  }
  return null;
}

export interface GithubCliStatus {
  installed: boolean;
  loggedIn: boolean;
  login: string | null;
  homebrew: boolean;
  path: string | null;
  setup?: string;
}

/** Whether `gh` is installed and logged in to github.com (and whether Homebrew is there to install it). */
export async function githubCliStatus(): Promise<GithubCliStatus> {
  const gh = findBinary("gh");
  const homebrew = !!findBinary("brew");
  const status: GithubCliStatus = { installed: !!gh, loggedIn: false, login: null, homebrew, path: gh };
  if (gh) {
    try {
      const { stdout } = await run(gh, ["api", "user", "--jq", ".login"], { timeout: 8_000 });
      status.login = stdout.trim() || null;
      status.loggedIn = !!status.login;
    } catch {
      // not logged in, or offline
    }
  }
  if (!status.loggedIn) status.setup = "setup-check skill: 'GitHub CLI' step";
  return status;
}

export interface IssueReport {
  title: string;
  body: string;
  version: string;
  app?: string;
}

function fullBody(r: IssueReport): string {
  const footer = [`Seen in: ${r.version}`, r.app ? `App: ${r.app}` : null].filter(Boolean).join(" · ");
  return `${r.body.trim()}\n\n---\n${footer}\n_Filed from the admin assistant (report-problem)._`;
}

/** A github.com link that opens the "new issue" page with title and text filled in. */
export function prefilledIssueUrl(r: IssueReport): string {
  const url = `${ISSUES_NEW}?${new URLSearchParams({ title: r.title, body: fullBody(r) })}`;
  // Browsers and GitHub cut very long links; keep the text short in that case.
  return url.length <= 7500 ? url : `${ISSUES_NEW}?${new URLSearchParams({ title: r.title, body: fullBody({ ...r, body: r.body.slice(0, 4000) + "\n…" }) })}`;
}

/** File the issue with `gh issue create`. Returns its URL, or a prefilled link when `gh` can't be used. */
export async function fileIssue(r: IssueReport): Promise<{ status: "filed"; url: string; as: string | null } | { status: "not filed"; reason: string; openThisLink: string }> {
  const cli = await githubCliStatus();
  if (!cli.installed || !cli.loggedIn || !cli.path) {
    return {
      status: "not filed",
      reason: !cli.installed ? "The GitHub CLI (gh) isn't installed." : "The GitHub CLI (gh) isn't logged in.",
      openThisLink: prefilledIssueUrl(r),
    };
  }
  const { stdout } = await run(cli.path, ["issue", "create", "-R", REPO, "--title", r.title, "--body", fullBody(r)], { timeout: 30_000 });
  return { status: "filed", url: stdout.trim().split("\n").pop() ?? "", as: cli.login };
}
