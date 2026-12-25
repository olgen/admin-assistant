// Google Drive side of the assistant: its own folder (entities, their matters and notes), the
// scan inbox, and moving files between them. Everything goes through Google's
// Drive MCP server.

import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, extname, join, sep } from "node:path";
import { call, driveMedia } from "./google.ts";
import * as local from "./local.ts";
import { ASSISTANT, documentsPath, onlyOnDisk, serviceOf } from "./places.ts";
import { FILES_DIR, readConfig, updateConfig } from "./store.ts";
import * as texts from "./text-store.ts";

export const ASSISTANT_FOLDER = ASSISTANT;
export const ENTITIES_FOLDER = "Entities";
export const DEFAULT_SCAN_FOLDER = "Document Scans";
/** In the scan folder: scans whose copy was filed in another place than this Drive. */
export const FILED_FOLDER = "Filed";
const FOLDER_MIME = "application/vnd.google-apps.folder";

export type DriveFile = {
  id: string;
  title: string;
  mimeType: string;
  createdTime?: string;
  modifiedTime?: string;
  fileSize?: string;
  viewUrl?: string;
  parentId?: string;
};

const MIME_BY_EXT: Record<string, string> = {
  ".pdf": "application/pdf",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".txt": "text/plain",
  ".md": "text/markdown",
  ".html": "text/html",
  ".csv": "text/csv",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".zip": "application/zip",
  ".ics": "text/calendar",
};

export function mimeFor(path: string): string {
  return MIME_BY_EXT[extname(path).toLowerCase()] ?? "application/octet-stream";
}

function q(s: string) {
  return `'${s.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
}

function slim(f: any): DriveFile {
  return {
    id: f.id,
    title: f.title,
    mimeType: f.mimeType,
    createdTime: f.createdTime,
    modifiedTime: f.modifiedTime,
    fileSize: f.fileSize,
    viewUrl: f.viewUrl,
    parentId: f.parentId ?? f.parents?.[0],
  };
}

/**
 * Search Drive. Drive answers in pages (about 50 files, whatever pageSize asks
 * for), so this follows nextPageToken until `max` files are collected.
 */
export async function search(query: string, max = 50, orderBy?: string): Promise<DriveFile[]> {
  const files: DriveFile[] = [];
  let pageToken: string | undefined;
  do {
    const res = await call("drive", "search_files", {
      query,
      pageSize: Math.min(100, max - files.length),
      excludeContentSnippets: true,
      ...(orderBy ? { orderBy } : {}),
      ...(pageToken ? { pageToken } : {}),
    });
    files.push(...((res?.files ?? []) as any[]).map(slim));
    pageToken = res?.nextPageToken;
  } while (pageToken && files.length < max);
  return files.slice(0, max);
}

export async function listFolder(folderId: string, max = 500): Promise<DriveFile[]> {
  return search(`parentId = ${q(folderId)}`, max);
}

async function findChild(parentId: string, title: string, folder?: boolean): Promise<DriveFile | undefined> {
  const mime = folder === undefined ? "" : folder ? ` and mimeType = ${q(FOLDER_MIME)}` : ` and mimeType != ${q(FOLDER_MIME)}`;
  const hits = await search(`parentId = ${q(parentId)} and title = ${q(title)}${mime}`, 10);
  return hits.find((f) => f.title === title);
}

async function ensureFolder(parentId: string, title: string): Promise<DriveFile> {
  const existing = await findChild(parentId, title, true);
  if (existing) return existing;
  return slim(await call("drive", "create_file", { title, mimeType: FOLDER_MIME, parentId }));
}

/** Find or create the assistant's folder and find the scan folder; remembers their ids. */
export async function setupDrive(scanFolderName = DEFAULT_SCAN_FOLDER) {
  // Notes kept elsewhere (iCloud, another account): this Drive only delivers the scans.
  const elsewhere = onlyOnDisk();
  const root = elsewhere ? undefined : await ensureFolder("root", ASSISTANT_FOLDER);
  const entities = root && (await ensureFolder(root.id, ENTITIES_FOLDER));
  const scanHits = (await search(`title = ${q(scanFolderName)} and mimeType = ${q(FOLDER_MIME)}`, 10)).filter(
    (f) => f.title === scanFolderName,
  );
  const scan = scanHits[0];
  // Not found under that name: offer folders that look like scan folders ("Scan Documents", "Scans", "Scanned").
  const similar = scan
    ? []
    : (await search(`title contains 'scan' and mimeType = ${q(FOLDER_MIME)} and trashed = false`, 20)).filter(
        (f) => f.id !== root?.id,
      );
  const config = updateConfig({
    ...(root && entities ? { assistantFolderId: root.id, entitiesFolderId: entities.id } : {}),
    scanFolderId: scan?.id,
    scanFolderName: scan ? scanFolderName : undefined,
  });
  return {
    assistantFolder: root ? { id: root.id, title: root.title, viewUrl: root.viewUrl } : { path: join(elsewhere!.root, ASSISTANT), note: "Chosen by the user; nothing was created in Drive." },
    ...(entities ? { entitiesFolder: { id: entities.id } } : {}),
    scanFolder: scan ? { id: scan.id, title: scan.title, viewUrl: scan.viewUrl } : null,
    scanFolderCandidates: scanHits.length > 1 ? scanHits.map((f) => ({ id: f.id, title: f.title })) : undefined,
    similarScanFolders: similar.length
      ? {
          note: `No folder called "${scanFolderName}". These look like scan folders: ask the user which one their scanning app saves to, then call assistant_setup again with that scanFolderName.`,
          folders: similar.map((f) => ({ id: f.id, title: f.title, viewUrl: f.viewUrl })),
        }
      : undefined,
    config,
  };
}

function assistantRoot(): string {
  // Everything that goes through the Drive connector starts here. If the notes live elsewhere, stop.
  const elsewhere = onlyOnDisk();
  if (elsewhere)
    throw new Error(
      local.localDriveProblem() ??
        `The assistant's folder ${join(elsewhere.root, ASSISTANT)} (${serviceOf(elsewhere.root).name}) can't be found on this Mac. Is its cloud app running and signed in? Nothing was read or written. The user can choose another place with storage_setup.`,
    );
  const id = readConfig().assistantFolderId;
  if (!id) throw new Error("The assistant's Drive folder isn't set up yet. Call assistant_setup first.");
  return id;
}

/** Split "Entities/Anna Muster/Matters/AOK/notes.md" into safe path segments. */
function segments(path: string): string[] {
  const parts = path.split("/").map((s) => s.trim()).filter(Boolean);
  if (!parts.length || parts.some((p) => p === "." || p === "..")) throw new Error(`Invalid path: ${path}`);
  return parts;
}

/** Resolve a folder path under the assistant folder, creating folders if asked. */
export async function resolveFolder(path: string, create: boolean): Promise<string> {
  let id = assistantRoot();
  if (!path || path === "/") return id;
  for (const s of segments(path)) {
    const next = create ? await ensureFolder(id, s) : await findChild(id, s, true);
    if (!next) throw new Error(`Folder not found in the assistant folder: ${path}`);
    id = next.id;
  }
  return id;
}

/** For results: written on this Mac, and who syncs it. */
function localSource(path: string): string {
  const { service, name } = serviceOf(path);
  if (service === "google_drive") return "local (Google Drive for desktop syncs it)";
  return service === "local" ? "local" : `local (${name} syncs it)`;
}

// ---- Notes (the assistant's memory): plain markdown files ----

export async function notesList(path = "") {
  const ld = local.localDrive();
  if (ld) {
    const dir = path ? local.inside(ld.assistant, ...segments(path)) : ld.assistant;
    const hit = local.tryLocal(() => (existsSync(dir) ? local.listDir(dir).map((f) => ({ ...f, source: "local" })) : undefined));
    if (hit) return hit;
    if (onlyOnDisk() && !local.localDriveProblem()) throw new Error(`Folder not found in the assistant folder: ${path}`);
  }
  const folderId = await resolveFolder(path, false);
  const files = await listFolder(folderId);
  return files
    .map((f) => ({ name: f.title, kind: f.mimeType === FOLDER_MIME ? "folder" : "file", modified: f.modifiedTime, id: f.id }))
    .sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === "folder" ? -1 : 1));
}

async function noteFile(path: string, createFolders: boolean) {
  const parts = segments(path);
  const name = parts.pop()!;
  const folderId = await resolveFolder(parts.join("/"), createFolders);
  return { folderId, name, file: await findChild(folderId, name, false) };
}

export async function notesRead(path: string) {
  const ld = local.localDrive();
  if (ld) {
    const p = local.inside(ld.assistant, ...segments(path));
    const hit = local.tryLocal(() => (existsSync(p) ? { path, ...local.readText(p), source: "local" } : undefined));
    if (hit) return hit;
    if (onlyOnDisk() && !local.localDriveProblem()) throw new Error(`No note at ${path}.`);
  }
  const { file } = await noteFile(path, false);
  if (!file) throw new Error(`No note at ${path}.`);
  return { path, modified: file.modifiedTime, content: await downloadText(file.id) };
}

export async function notesWrite(path: string, content: string) {
  const ld = local.localDrive();
  if (ld) {
    const p = local.inside(ld.assistant, ...segments(path));
    const status = local.tryLocal(() => local.writeText(p, content));
    if (status) return { path, status, source: localSource(p) };
  }
  const { folderId, name, file } = await noteFile(path, true);
  if (file) {
    await call("drive", "upload_file_revision", { fileId: file.id, textContent: content, contentMimeType: "text/markdown" });
    return { path, status: "updated", id: file.id };
  }
  const created = await call("drive", "create_file", {
    title: name,
    parentId: folderId,
    textContent: content,
    contentMimeType: "text/markdown",
    disableConversionToGoogleType: true,
  });
  return { path, status: "created", id: created.id };
}

// ---- Files ----

async function downloadBytes(fileId: string): Promise<{ bytes: Buffer; title: string; mimeType: string }> {
  const res = await call("drive", "download_file_content", { fileId });
  if (!res?.content) throw new Error(`Drive returned no content for ${fileId}.`);
  return { bytes: Buffer.from(res.content, "base64"), title: res.title ?? fileId, mimeType: res.mimeType };
}

async function downloadText(fileId: string): Promise<string> {
  return (await downloadBytes(fileId)).bytes.toString("utf8");
}

/** Save a Drive file to the local files folder and return its path. */
export async function downloadFile(fileId: string) {
  const known = local.localPathOf(fileId);
  if (known) {
    const name = basename(known.abs).replace(/[/\\:]/g, "-");
    const dir = join(FILES_DIR, "drive");
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const path = join(dir, `${fileId.slice(0, 8)}-${name}`);
    copyFileSync(known.abs, path);
    return { path, title: name, mimeType: mimeFor(name), bytes: statSync(path).size, source: "local" };
  }
  const meta = await call("drive", "get_file_metadata", { fileId });
  const mimeType: string = meta?.mimeType ?? "application/octet-stream";
  let bytes: Buffer;
  if (Number(meta?.fileSize ?? 0) > 9.5 * 1024 * 1024) {
    bytes = await driveMedia(fileId); // over the Drive MCP server's 10 MB limit
  } else {
    bytes = (await downloadBytes(fileId)).bytes;
  }
  let name = String(meta?.title ?? fileId).replace(/[/\\:]/g, "-");
  if (!extname(name) && mimeType === "application/pdf") name += ".pdf";
  const dir = join(FILES_DIR, "drive");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const path = join(dir, `${fileId.slice(0, 8)}-${name}`);
  writeFileSync(path, bytes, { mode: 0o600 });
  return { path, title: meta?.title, mimeType, bytes: bytes.length };
}

/** Google's own text extraction, including OCR for scans. */
async function fetchText(fileId: string): Promise<string> {
  const res = await call("drive", "read_file_content", { fileId });
  return String(res?.fileContent ?? res ?? "");
}

/** Where the text store gets text and the version Drive has. */
export const textSource: texts.Source = {
  async text(fileId) {
    const res = await call("drive", "read_file_content", { fileId });
    // Anything else is a message, not the document's text: never store it.
    if (res && typeof res === "object" && typeof (res.fileContent ?? "") === "string") return res.fileContent ?? "";
    throw new Error(`Drive returned no text: ${String(res).slice(0, 200)}`);
  },
  async meta(fileId) {
    const m = await call("drive", "get_file_metadata", { fileId });
    return { size: Number(m?.fileSize), modified: Date.parse(m?.modifiedTime) };
  },
};

/** Text of a Drive file: the stored one if the file is unchanged, else Google's, which is then stored. */
export async function readFileText(fileId: string, maxChars = 20000, fromChar = 0) {
  const store = texts.liveStore();
  const stored = store ? texts.storedText(store, fileId) : undefined;
  const text = stored ?? (await fetchText(fileId));
  // In the background: storing downloads the file once, and a failure must not cost the caller the text.
  if (store && stored === undefined) void texts.remember(store, fileId, text, textSource).catch(() => {});
  const part = text.slice(fromChar, fromChar + maxChars);
  return {
    fileId,
    chars: text.length,
    fromChar,
    ...(fromChar + maxChars < text.length ? { truncated: true, nextFromChar: fromChar + maxChars } : {}),
    text: part,
  };
}

export async function scansList(opts: { limit?: number; textContains?: string; order?: "newest" | "oldest" } = {}) {
  const id = readConfig().scanFolderId;
  if (!id) throw new Error("No scan folder set up. Call assistant_setup (optionally with the scan folder's name).");
  const limit = opts.limit ?? 20;
  let query = `parentId = ${q(id)} and mimeType != ${q(FOLDER_MIME)}`;
  if (opts.textContains) query += ` and fullText contains ${q(opts.textContains)}`;
  // Drive can only sort by modifiedTime, so collect all matches and sort by
  // when the scan was made.
  const all = await search(query, 2000);
  all.sort((a, b) => String(a.createdTime).localeCompare(String(b.createdTime)));
  if (opts.order !== "oldest") all.reverse();
  const scanName = readConfig().scanFolderName;
  if (scanName && local.localDrive()) local.rememberLocation(all.map((f) => ({ id: f.id, rel: `${scanName}/${f.title}` })));
  return {
    totalMatches: all.length,
    order: opts.order ?? "newest",
    scans: all.slice(0, limit).map((f) => ({ id: f.id, title: f.title, created: f.createdTime, size: f.fileSize })),
  };
}

/** Rename and/or move a Drive file. Folder paths are inside the assistant folder. */
export async function fileDriveItem(
  fileId: string,
  opts: { newTitle?: string; folderPath?: string },
  folderCache?: Map<string, Promise<string>>,
) {
  const args: Record<string, unknown> = { fileId };
  if (opts.newTitle) args.title = opts.newTitle;
  if (opts.folderPath) {
    const path = opts.folderPath;
    let id = folderCache?.get(path);
    if (!id) {
      id = resolveFolder(path, true);
      folderCache?.set(path, id);
    }
    args.parentId = await id;
  }
  if (Object.keys(args).length === 1) throw new Error("Nothing to change: give a new title, a folder, or both.");
  const res = await call("drive", "update_file", args);
  return { id: fileId, title: res?.title ?? opts.newTitle, folder: opts.folderPath, viewUrl: res?.viewUrl };
}

export type FileItem = { fileId: string; newTitle?: string; folderPath?: string };

/** File several Drive items in one go. Each item succeeds or fails on its own. */
export async function fileDriveItems(items: FileItem[]) {
  // Scans that are on this computer are moved there; the Drive app syncs it.
  const localResults: any[] = [];
  const remaining: FileItem[] = [];
  for (const it of items) {
    try {
      const r = fileLocally(it) ?? (await fileElsewhere(it));
      if (r) localResults.push({ ok: true as const, ...r });
      else remaining.push(it);
    } catch (e) {
      localResults.push({ ok: false as const, id: it.fileId, error: (e as Error).message });
    }
  }
  const rest = remaining.length ? await fileDriveItemsRemote(remaining) : { filed: 0, failed: 0, results: [] as any[] };
  const results = [...localResults, ...rest.results];
  return { filed: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length, results };
}

/** Rename/move a known scan on disk. Returns null if it isn't there (then Drive does it). */
function fileLocally(it: FileItem) {
  const ld = local.localDrive();
  const known = local.localPathOf(it.fileId);
  if (!ld || !known) return null;
  const own = it.folderPath ? documentsPath(it.folderPath) : undefined;
  // Moving a file out of its cloud's folder would delete it there: that one is copied (fileElsewhere).
  if (own && !(own + sep).startsWith(ld.myDrive + sep)) return null;
  if (!it.newTitle && !it.folderPath) throw new Error("Nothing to change: give a new title, a folder, or both.");
  const title = (it.newTitle ?? basename(known.abs)).replace(/\//g, "-");
  const destDir = own ?? (it.folderPath ? local.inside(ld.assistant, ...segments(it.folderPath)) : join(known.abs, ".."));
  const dest = join(destDir, title);
  if (dest !== known.abs) local.moveNew(known.abs, dest);
  local.forgetOrMove(it.fileId, dest.slice(ld.myDrive.length + 1));
  return { id: it.fileId, title, folder: it.folderPath, source: "local" };
}

/**
 * File a scan somewhere this Drive doesn't reach (iCloud, another account, the user's own folders):
 * a copy goes there, and the original moves into "Filed" in the scan folder, so it isn't taken for new post.
 * Returns null if the target is in this Drive's assistant folder.
 */
async function fileElsewhere(it: FileItem) {
  if (!it.folderPath) return null;
  const own = documentsPath(it.folderPath);
  if (!own && !onlyOnDisk()) return null;
  const ld = local.localDrive();
  if (!own && !ld) assistantRoot(); // throws and says why
  const destDir = own ?? local.inside(ld!.assistant, ...segments(it.folderPath));
  const file = await downloadFile(it.fileId);
  let title = (it.newTitle ?? file.title ?? basename(file.path)).replace(/\//g, "-");
  if (!extname(title)) title += extname(file.path);
  const dest = join(destDir, title);
  local.copyNew(file.path, dest);
  return { id: it.fileId, title, folder: it.folderPath, path: dest, source: localSource(dest), original: await putAside(it.fileId, title) };
}

/** Failing here must not undo or repeat the filing: the copy is in place. */
async function putAside(fileId: string, title: string): Promise<string> {
  try {
    const { scanFolderId, scanFolderName } = readConfig();
    const meta = slim(await call("drive", "get_file_metadata", { fileId }));
    if (!scanFolderId || meta.parentId !== scanFolderId) return "stays where it was in Drive";
    await call("drive", "update_file", { fileId, title, parentId: (await ensureFolder(scanFolderId, FILED_FOLDER)).id });
    return `moved to "${scanFolderName}/${FILED_FOLDER}" in Drive`;
  } catch (e) {
    return `The copy is filed, but the original could not be moved out of the scan folder (${(e as Error).message}). Don't file it again.`;
  }
}

async function fileDriveItemsRemote(items: FileItem[]) {
  const folderCache = new Map<string, Promise<string>>();
  // Create each target folder once, before moving files in parallel.
  for (const p of new Set(items.map((i) => i.folderPath).filter(Boolean) as string[])) {
    folderCache.set(p, Promise.resolve(await resolveFolder(p, true)));
  }
  const results = [];
  for (let i = 0; i < items.length; i += 5) {
    const chunk = items.slice(i, i + 5);
    results.push(
      ...(await Promise.all(
        chunk.map((it) =>
          fileDriveItem(it.fileId, it, folderCache).then(
            (r) => ({ ok: true as const, ...r }),
            (e) => ({ ok: false as const, id: it.fileId, error: (e as Error).message }),
          ),
        ),
      )),
    );
  }
  return { filed: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length, results };
}

/** Put a local file into a folder inside the assistant folder, or into the user's own structure ("Documents/…"). */
export async function uploadFile(localPath: string, folderPath: string, title?: string) {
  const size = statSync(localPath).size;
  const ld = local.localDrive();
  const own = documentsPath(folderPath);
  if (own || ld) {
    const name = (title ?? basename(localPath)).replace(/\//g, "-");
    const dest = join(own ?? local.inside(ld!.assistant, ...segments(folderPath)), name);
    local.copyNew(localPath, dest);
    return { title: name, folder: folderPath, path: dest, bytes: size, source: localSource(dest) };
  }
  if (onlyOnDisk()) assistantRoot(); // throws and says why
  if (size > 8 * 1024 * 1024) throw new Error("File is larger than about 8 MB, which the Drive connector rejects; copy it into the synced Drive folder instead.");
  const parentId = await resolveFolder(folderPath, true);
  const res = await call("drive", "create_file", {
    title: title ?? basename(localPath),
    parentId,
    base64Content: readFileSync(localPath).toString("base64"),
    contentMimeType: mimeFor(localPath),
    disableConversionToGoogleType: true,
  });
  return { id: res.id, title: res.title, folder: folderPath, viewUrl: res.viewUrl, bytes: size };
}
