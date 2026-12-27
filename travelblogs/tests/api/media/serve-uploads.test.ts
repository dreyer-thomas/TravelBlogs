import { afterAll, beforeAll, describe, expect, it } from "vitest";
import os from "node:os";
import path from "node:path";
import { promises as fs } from "node:fs";
import { NextRequest } from "next/server";

import { GET, HEAD } from "../../../src/app/uploads/[...path]/route";

let uploadDir: string;
const previousDir = process.env.MEDIA_UPLOAD_DIR;
const content = Buffer.from("0123456789abcdefghij"); // 20 bytes

const call = (
  handler: typeof GET,
  segments: string[],
  headers: Record<string, string> = {},
) =>
  handler(
    new NextRequest(`http://localhost/uploads/${segments.join("/")}`, {
      headers,
    }),
    { params: Promise.resolve({ path: segments }) },
  );

describe("GET /uploads/[...path]", () => {
  beforeAll(async () => {
    uploadDir = await fs.mkdtemp(path.join(os.tmpdir(), "uploads-route-"));
    await fs.mkdir(path.join(uploadDir, "trips"));
    await fs.writeFile(path.join(uploadDir, "trips", "clip.mp4"), content);
    await fs.writeFile(path.join(uploadDir, "trips", "clip.mov"), content);
    process.env.MEDIA_UPLOAD_DIR = uploadDir;
  });

  afterAll(async () => {
    process.env.MEDIA_UPLOAD_DIR = previousDir;
    await fs.rm(uploadDir, { recursive: true, force: true });
  });

  it("serves the whole file with a video content type and range support", async () => {
    const response = await call(GET, ["trips", "clip.mp4"]);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("video/mp4");
    expect(response.headers.get("accept-ranges")).toBe("bytes");
    expect(response.headers.get("content-length")).toBe("20");
    expect(Buffer.from(await response.arrayBuffer()).equals(content)).toBe(true);
  });

  it("uses video/quicktime for .mov", async () => {
    const response = await call(GET, ["trips", "clip.mov"]);
    expect(response.headers.get("content-type")).toBe("video/quicktime");
  });

  it("answers a byte range with 206 and only that slice", async () => {
    const response = await call(GET, ["trips", "clip.mp4"], {
      range: "bytes=0-1",
    });
    expect(response.status).toBe(206);
    expect(response.headers.get("content-range")).toBe("bytes 0-1/20");
    expect(response.headers.get("content-length")).toBe("2");
    expect(await response.text()).toBe("01");
  });

  it("supports open-ended and suffix ranges", async () => {
    const open = await call(GET, ["trips", "clip.mp4"], { range: "bytes=15-" });
    expect(open.status).toBe(206);
    expect(open.headers.get("content-range")).toBe("bytes 15-19/20");
    expect(await open.text()).toBe("fghij");

    const suffix = await call(GET, ["trips", "clip.mp4"], { range: "bytes=-3" });
    expect(suffix.headers.get("content-range")).toBe("bytes 17-19/20");
    expect(await suffix.text()).toBe("hij");
  });

  it("clamps an end beyond the file size", async () => {
    const response = await call(GET, ["trips", "clip.mp4"], {
      range: "bytes=10-999",
    });
    expect(response.headers.get("content-range")).toBe("bytes 10-19/20");
  });

  it("returns 416 for an unsatisfiable range", async () => {
    const response = await call(GET, ["trips", "clip.mp4"], {
      range: "bytes=50-60",
    });
    expect(response.status).toBe(416);
    expect(response.headers.get("content-range")).toBe("bytes */20");
  });

  it("returns headers without a body for HEAD", async () => {
    const response = await call(HEAD, ["trips", "clip.mp4"]);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-length")).toBe("20");
    expect(await response.text()).toBe("");
  });

  it("returns 404 for missing files and directories, 403 for traversal", async () => {
    expect((await call(GET, ["trips", "missing.mp4"])).status).toBe(404);
    expect((await call(GET, ["trips"])).status).toBe(404);
    expect((await call(GET, ["..", "etc", "passwd"])).status).toBe(403);
  });
});
