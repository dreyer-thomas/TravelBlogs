import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import os from "node:os";
import path from "node:path";
import { promises as fs } from "node:fs";
import sharp from "sharp";

import {
  getMediaCaptureTime,
  parseExifDateTime,
  resetMediaCaptureTimeCacheForTests,
  sortMediaByCaptureTime,
} from "../../src/utils/media-capture-time";

let uploadDir: string;
const previousDir = process.env.MEDIA_UPLOAD_DIR;

const jpegWithExif = (dateTimeOriginal?: string, offset?: string) => {
  const image = sharp({
    create: { width: 8, height: 8, channels: 3, background: "#808080" },
  });
  const exif: Record<string, string> = {};
  if (dateTimeOriginal) {
    exif.DateTimeOriginal = dateTimeOriginal;
  }
  if (offset) {
    exif.OffsetTimeOriginal = offset;
  }
  return (dateTimeOriginal ? image.withExif({ IFD2: exif }) : image).jpeg().toBuffer();
};

const box = (type: string, payload: Buffer) => {
  const header = Buffer.alloc(8);
  header.writeUInt32BE(8 + payload.length, 0);
  header.write(type, 4, "latin1");
  return Buffer.concat([header, payload]);
};

/** Minimal MP4: ftyp, mdat and a moov holding a version-0 mvhd with the given creation time. */
const mp4 = (createdAtMs: number | null, moovFirst: boolean) => {
  const mvhd = Buffer.alloc(100);
  mvhd.writeUInt8(0, 0); // version
  const seconds = createdAtMs === null ? 0 : createdAtMs / 1000 + 2_082_844_800;
  mvhd.writeUInt32BE(seconds, 4);
  const moov = box("moov", box("mvhd", mvhd));
  const ftyp = box("ftyp", Buffer.from("isom0000", "latin1"));
  const mdat = box("mdat", Buffer.alloc(256));
  return Buffer.concat(moovFirst ? [ftyp, moov, mdat] : [ftyp, mdat, moov]);
};

const write = (name: string, data: Buffer) =>
  fs.writeFile(path.join(uploadDir, "trips", name), data);

describe("media capture time", () => {
  beforeAll(async () => {
    uploadDir = await fs.mkdtemp(path.join(os.tmpdir(), "capture-time-"));
    await fs.mkdir(path.join(uploadDir, "trips"));
    process.env.MEDIA_UPLOAD_DIR = uploadDir;

    await write("morning.jpg", await jpegWithExif("2026:12:27 08:00:00", "+13:00"));
    await write("noon.jpg", await jpegWithExif("2026:12:27 12:00:00", "+13:00"));
    await write("no-exif.jpg", await jpegWithExif());
    // 10:00 NZDT = 2026-12-26T21:00:00Z
    await write("clip.mp4", mp4(Date.UTC(2026, 11, 26, 21, 0, 0), false));
    await write("clip-front.mov", mp4(Date.UTC(2026, 11, 26, 22, 0, 0), true));
    await write("clip-unset.mp4", mp4(null, true));
  });

  beforeEach(() => resetMediaCaptureTimeCacheForTests());

  afterAll(async () => {
    process.env.MEDIA_UPLOAD_DIR = previousDir;
    await fs.rm(uploadDir, { recursive: true, force: true });
  });

  it("parses EXIF date strings with and without an offset", () => {
    expect(parseExifDateTime("2026:12:27 08:00:00", "+13:00")).toBe(
      Date.UTC(2026, 11, 26, 19, 0, 0),
    );
    expect(parseExifDateTime("2026:12:27 08:00:00", "-0500")).toBe(
      Date.UTC(2026, 11, 27, 13, 0, 0),
    );
    expect(parseExifDateTime("2026:12:27 08:00:00")).toBe(Date.UTC(2026, 11, 27, 8, 0, 0));
    expect(parseExifDateTime("0000:00:00 00:00:00")).toBeNull();
    expect(parseExifDateTime(undefined)).toBeNull();
  });

  it("reads a photo's DateTimeOriginal including its offset", async () => {
    expect(await getMediaCaptureTime("/uploads/trips/morning.jpg")).toBe(
      Date.UTC(2026, 11, 26, 19, 0, 0),
    );
    expect(await getMediaCaptureTime("/uploads/trips/no-exif.jpg")).toBeNull();
  });

  it("reads a video's creation time whether moov is at the start or the end", async () => {
    expect(await getMediaCaptureTime("/uploads/trips/clip.mp4")).toBe(
      Date.UTC(2026, 11, 26, 21, 0, 0),
    );
    expect(await getMediaCaptureTime("/uploads/trips/clip-front.mov")).toBe(
      Date.UTC(2026, 11, 26, 22, 0, 0),
    );
    expect(await getMediaCaptureTime("/uploads/trips/clip-unset.mp4")).toBeNull();
  });

  it("returns null for missing files and URLs outside the uploads", async () => {
    expect(await getMediaCaptureTime("/uploads/trips/missing.jpg")).toBeNull();
    expect(await getMediaCaptureTime("https://example.com/a.jpg")).toBeNull();
    expect(await getMediaCaptureTime("/uploads/../../etc/passwd")).toBeNull();
  });

  it("sorts by capture time across photos and videos, undated items last in stored order", async () => {
    const sorted = await sortMediaByCaptureTime([
      { id: "a", url: "/uploads/trips/noon.jpg" },
      { id: "b", url: "/uploads/trips/no-exif.jpg" },
      { id: "c", url: "/uploads/trips/clip-front.mov" },
      { id: "d", url: "https://example.com/remote.jpg" },
      { id: "e", url: "/uploads/trips/morning.jpg" },
      { id: "f", url: "/uploads/trips/clip.mp4" },
    ]);
    // morning 19:00Z, clip 21:00Z, clip-front 22:00Z, noon 23:00Z, then b and d as stored.
    expect(sorted.map((item) => item.id)).toEqual(["e", "f", "c", "a", "b", "d"]);
  });
});
