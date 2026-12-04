import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { VisionImage } from "@/lib/ocr/claudeVision";

const ROOT = path.resolve(process.env.UPLOAD_DIR ?? "./uploads");
const ALLOWED: Record<string, VisionImage["mediaType"]> = {
  "image/jpeg": "image/jpeg", "image/png": "image/png", "image/webp": "image/webp", "application/pdf": "application/pdf",
};
const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf" };
export const MAX_UPLOAD_BYTES = 12 * 1024 * 1024;

/** Saves uploads under UPLOAD_DIR/yyyy-mm/ and returns their served URLs (/api/files/...). Swap for S3 in multi-node deployments. */
export async function saveUploads(files: File[]): Promise<{ urls: string[]; images: VisionImage[] }> {
  if (!files.length) throw new Error("No files uploaded");
  const sub = new Date().toISOString().slice(0, 7);
  await mkdir(path.join(ROOT, sub), { recursive: true });
  const urls: string[] = [];
  const images: VisionImage[] = [];
  for (const f of files) {
    const mt = ALLOWED[f.type];
    if (!mt) throw new Error(`Unsupported file type ${f.type || "unknown"} — use JPG, PNG, WEBP or PDF`);
    if (f.size > MAX_UPLOAD_BYTES) throw new Error(`${f.name} exceeds 12 MB`);
    const buf = Buffer.from(await f.arrayBuffer());
    const name = `${randomUUID()}.${EXT[f.type]}`;
    await writeFile(path.join(ROOT, sub, name), buf);
    urls.push(`/api/files/${sub}/${name}`);
    images.push({ data: buf, mediaType: mt });
  }
  return { urls, images };
}

export async function readUpload(rel: string[]): Promise<{ data: Buffer; type: string }> {
  const p = path.resolve(ROOT, ...rel);
  if (!p.startsWith(ROOT + path.sep)) throw new Error("Invalid path");
  const ext = path.extname(p).slice(1);
  const type = Object.entries(EXT).find(([, e]) => e === ext)?.[0] ?? "application/octet-stream";
  return { data: await readFile(p), type };
}
