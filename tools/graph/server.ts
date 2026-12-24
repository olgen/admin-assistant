// The graph page and its data, for this computer only. The data is private, so:
// it listens on 127.0.0.1, answers only requests addressed to that host (no other
// website can reach it through a renamed address), and changes need a header that
// a foreign page can't send.

import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { inside } from "../server/src/local.ts";
import { build, type BuildOptions } from "./build.ts";
import { QUERIES, details, gaps, graph, overview, related, search, sql, withDb } from "./queries.ts";
import { answerRelation } from "./relations.ts";

async function body(req: IncomingMessage): Promise<any> {
  let text = "";
  for await (const chunk of req) {
    text += chunk;
    if (text.length > 100_000) throw new Error("Request too large.");
  }
  return JSON.parse(text || "{}");
}

export async function serve(opts: BuildOptions, { port = 4747, demo = false } = {}) {
  const open = (file: string) => {
    const path = inside(opts.root, file);
    // Only opened when it is a plain document; anything else is shown in the Finder.
    const args = /\.pdf$/i.test(path) ? ["-a", "Preview", path] : /\.(md|png|jpe?g|csv|txt)$/i.test(path) ? [path] : ["-R", path];
    return new Promise<void>((done, fail) => execFile("open", args, (e) => (e ? fail(new Error(`Can't open ${file}.`)) : done())));
  };
  const db = <T>(fn: Parameters<typeof withDb<T>>[1]) => withDb(opts.db, fn);

  const get: Record<string, (q: URLSearchParams) => unknown> = {
    "/api/overview": () => ({ ...db(overview), demo, queries: QUERIES }),
    "/api/graph": () => db(graph),
    "/api/node": (q) => db((d) => details(d, q.get("id") ?? "")),
    "/api/search": (q) => db((d) => search(d, q.get("q") ?? "")),
    "/api/related": (q) => db((d) => related(d, q.get("q") ?? "", Number(q.get("depth")) || 2)),
    "/api/gaps": () => db((d) => gaps(d)),
    "/api/unnoted": (q) => db((d) => d.prepare("select id, name, date from documents where noted = 'no' and folder = ? order by name").all(q.get("folder") ?? "").map((r) => ({ ...r }))),
    "/api/relations": () => db((d) => d.prepare(`select * from relations where origin in ('proposal', 'front matter') order by status <> 'proposed', "to", "from"`).all().map((r) => ({ ...r }))),
  };
  const post: Record<string, (b: any) => unknown> = {
    "/api/sql": (b) => db((d) => sql(d, String(b.sql ?? ""))),
    "/api/build": () => build(opts),
    "/api/open": async (b) => {
      const path = db((d) => d.prepare("select path from nodes where id = ?").get(String(b.id))?.path);
      if (!path) throw new Error("There is no file for this.");
      await open(String(path));
      return { opened: path };
    },
    "/api/review": (b) => {
      const [note, type, to] = JSON.parse(String(b.ref));
      answerRelation(opts, { in: note, type, to }, b.status);
      return build(opts);
    },
  };

  // Cookies of every other project on localhost come along; Node's default limit is too small for them.
  const server = createServer({ maxHeaderSize: 256 * 1024 }, async (req, res) => {
    const send = (status: number, content: unknown, type = "application/json") => {
      res.writeHead(status, {
        "content-type": `${type}; charset=utf-8`,
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
        "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; img-src data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
      });
      res.end(typeof content === "string" ? content : JSON.stringify(content));
    };
    try {
      const { port: own } = server.address() as AddressInfo;
      if (![`127.0.0.1:${own}`, `localhost:${own}`].includes(req.headers.host ?? "")) return send(403, { error: "Wrong host." });
      const url = new URL(req.url ?? "/", "http://localhost");
      if (req.method === "GET" && url.pathname === "/") return send(200, readFileSync(join(import.meta.dirname, "ui.html"), "utf8"), "text/html");
      if (req.method === "GET" && Object.hasOwn(get, url.pathname)) return send(200, get[url.pathname](url.searchParams));
      if (req.method === "POST" && Object.hasOwn(post, url.pathname)) {
        if (req.headers["x-graph"] !== "1") return send(403, { error: "Not from the graph page." });
        return send(200, await post[url.pathname](await body(req)));
      }
      send(404, { error: "Not found." });
    } catch (e) {
      send(400, { error: (e as Error).message });
    }
  });
  await new Promise<void>((done, fail) => server.once("error", fail).listen(port, "127.0.0.1", done));
  return { server, url: `http://localhost:${(server.address() as AddressInfo).port}` };
}
