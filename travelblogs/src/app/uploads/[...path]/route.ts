import { NextResponse, type NextRequest } from "next/server";
import { createReadStream, promises as fs } from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const resolveUploadRoot = () => {
  const configured = process.env.MEDIA_UPLOAD_DIR?.trim();
  if (configured) {
    return configured;
  }
  return path.join(process.cwd(), "public", "uploads");
};

const CONTENT_TYPES: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".heic": "image/heic",
  ".heif": "image/heif",
  ".mp4": "video/mp4",
  ".m4v": "video/mp4",
  ".mov": "video/quicktime",
  ".webm": "video/webm",
};

const getContentType = (filePath: string) =>
  CONTENT_TYPES[path.extname(filePath).toLowerCase()] ??
  "application/octet-stream";

/**
 * Parses a single `bytes=` range. Returns null when the header is absent or
 * unsupported (multiple ranges) so the full file is served, and "invalid" when
 * the range cannot be satisfied.
 */
const parseRange = (
  header: string | null,
  size: number,
): { start: number; end: number } | "invalid" | null => {
  if (!header) {
    return null;
  }
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match) {
    return null;
  }
  const [, rawStart, rawEnd] = match;
  if (rawStart === "" && rawEnd === "") {
    return "invalid";
  }
  let start: number;
  let end: number;
  if (rawStart === "") {
    // Suffix range: the last N bytes.
    const suffix = Number(rawEnd);
    if (suffix === 0) {
      return "invalid";
    }
    start = Math.max(size - suffix, 0);
    end = size - 1;
  } else {
    start = Number(rawStart);
    end = rawEnd === "" ? size - 1 : Math.min(Number(rawEnd), size - 1);
  }
  if (start >= size || start > end) {
    return "invalid";
  }
  return { start, end };
};

const streamFile = (filePath: string, start: number, end: number) =>
  Readable.toWeb(
    createReadStream(filePath, { start, end }),
  ) as ReadableStream<Uint8Array>;

const resolveSafePath = (segments: string[]) => {
  const uploadRoot = resolveUploadRoot();
  const rootResolved = path.resolve(uploadRoot);
  const filePath = path.resolve(uploadRoot, ...segments);
  if (!filePath.startsWith(`${rootResolved}${path.sep}`)) {
    return null;
  }
  return filePath;
};

const notFound = () =>
  NextResponse.json(
    { data: null, error: { code: "NOT_FOUND", message: "File not found." } },
    { status: 404 },
  );

const serve = async (
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
  withBody: boolean,
) => {
  const { path: segments } = await context.params;
  if (segments.length === 0) {
    return notFound();
  }

  const filePath = resolveSafePath(segments);
  if (!filePath) {
    return NextResponse.json(
      { data: null, error: { code: "FORBIDDEN", message: "Invalid file path." } },
      { status: 403 },
    );
  }

  let size: number;
  try {
    const stat = await fs.stat(filePath);
    if (!stat.isFile()) {
      return notFound();
    }
    size = stat.size;
  } catch {
    return notFound();
  }

  const headers: Record<string, string> = {
    "Content-Type": getContentType(filePath),
    "Cache-Control": "public, max-age=0",
    // Safari/iOS only play video when the server honours byte ranges.
    "Accept-Ranges": "bytes",
  };

  const range = parseRange(request.headers.get("range"), size);
  if (range === "invalid") {
    return new NextResponse(null, {
      status: 416,
      headers: { ...headers, "Content-Range": `bytes */${size}` },
    });
  }

  if (range) {
    const length = range.end - range.start + 1;
    return new NextResponse(
      withBody && length > 0 ? streamFile(filePath, range.start, range.end) : null,
      {
        status: 206,
        headers: {
          ...headers,
          "Content-Range": `bytes ${range.start}-${range.end}/${size}`,
          "Content-Length": String(length),
        },
      },
    );
  }

  return new NextResponse(
    withBody && size > 0 ? streamFile(filePath, 0, size - 1) : null,
    {
      status: 200,
      headers: { ...headers, "Content-Length": String(size) },
    },
  );
};

export const GET = (
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) => serve(request, context, true);

export const HEAD = (
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) => serve(request, context, false);
