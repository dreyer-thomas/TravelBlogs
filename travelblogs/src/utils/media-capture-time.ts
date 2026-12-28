import { promises as fs } from "node:fs";

import { getMediaTypeFromUrl, resolveUploadFilePath } from "./media";

/**
 * When a photo or video was taken, read from the stored upload itself: EXIF `DateTimeOriginal`
 * for photos (compression keeps the metadata), the `mvhd` creation time for MP4/MOV videos.
 * Returns epoch milliseconds, or null when the file carries no usable timestamp.
 */

// Upload file names are unique and files never change, so a result is valid forever.
const cache = new Map<string, number | null>();
const CACHE_LIMIT = 5000;

const remember = (url: string, value: number | null) => {
  if (cache.size >= CACHE_LIMIT) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) {
      cache.delete(oldest);
    }
  }
  cache.set(url, value);
  return value;
};

/** "2026:12:27 14:03:11" + optional "+13:00" → epoch ms. Without an offset the time is read as UTC. */
export const parseExifDateTime = (
  value: unknown,
  offset?: unknown,
): number | null => {
  if (typeof value !== "string") {
    return null;
  }
  const match = /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(value.trim());
  if (!match) {
    return null;
  }
  const [, y, mo, d, h, mi, s] = match.map(Number);
  if (y < 1971 || mo < 1 || mo > 12 || d < 1 || d > 31) {
    return null;
  }
  let ms = Date.UTC(y, mo - 1, d, h, mi, s);
  if (typeof offset === "string") {
    const off = /^([+-])(\d{2}):?(\d{2})$/.exec(offset.trim());
    if (off) {
      const minutes = Number(off[2]) * 60 + Number(off[3]);
      ms -= (off[1] === "+" ? 1 : -1) * minutes * 60_000;
    }
  }
  return Number.isFinite(ms) ? ms : null;
};

const readPhotoTime = async (filePath: string): Promise<number | null> => {
  const exifr = await import("exifr");
  const tags = await exifr.parse(filePath, {
    pick: ["DateTimeOriginal", "OffsetTimeOriginal", "CreateDate", "OffsetTime"],
    reviveValues: false,
  });
  if (!tags) {
    return null;
  }
  return (
    parseExifDateTime(tags.DateTimeOriginal, tags.OffsetTimeOriginal ?? tags.OffsetTime) ??
    parseExifDateTime(tags.CreateDate, tags.OffsetTime)
  );
};

// Seconds between 1904-01-01 (QuickTime epoch) and 1970-01-01.
const QUICKTIME_EPOCH_OFFSET = 2_082_844_800;

/** Walks the top-level boxes to `moov`, wherever it sits, and reads `mvhd.creation_time` (UTC). */
const readVideoTime = async (filePath: string): Promise<number | null> => {
  const handle = await fs.open(filePath, "r");
  try {
    const { size } = await handle.stat();
    const header = Buffer.alloc(16);
    let position = 0;
    while (position + 8 <= size) {
      await handle.read(header, 0, 16, position);
      let boxSize = header.readUInt32BE(0);
      const type = header.toString("latin1", 4, 8);
      let headerSize = 8;
      if (boxSize === 1) {
        boxSize = Number(header.readBigUInt64BE(8));
        headerSize = 16;
      } else if (boxSize === 0) {
        boxSize = size - position;
      }
      if (boxSize < headerSize) {
        return null;
      }
      if (type === "moov") {
        const length = Math.min(boxSize - headerSize, 64 * 1024);
        const moov = Buffer.alloc(length);
        await handle.read(moov, 0, length, position + headerSize);
        const index = moov.indexOf("mvhd", 0, "latin1");
        if (index < 0) {
          return null;
        }
        const version = moov[index + 4];
        const seconds =
          version === 1
            ? Number(moov.readBigUInt64BE(index + 8))
            : moov.readUInt32BE(index + 8);
        // 0 means "not set"; anything before 1971 is a camera without a clock.
        const unixSeconds = seconds - QUICKTIME_EPOCH_OFFSET;
        return seconds === 0 || unixSeconds < 31_536_000 ? null : unixSeconds * 1000;
      }
      position += boxSize;
    }
    return null;
  } finally {
    await handle.close();
  }
};

export const getMediaCaptureTime = async (url: string): Promise<number | null> => {
  if (cache.has(url)) {
    return cache.get(url) ?? null;
  }
  const filePath = resolveUploadFilePath(url);
  if (!filePath) {
    return null;
  }
  try {
    const value =
      getMediaTypeFromUrl(url) === "video"
        ? await readVideoTime(filePath)
        : await readPhotoTime(filePath);
    return remember(url, value);
  } catch {
    // Missing or unreadable file: remember nothing, it may appear later (e.g. a NAS remount).
    return null;
  }
};

/**
 * Orders media by capture time; items without one keep their previous relative order and go
 * last. Stable, so equal times keep the stored order.
 */
export const sortMediaByCaptureTime = async <T extends { url: string }>(
  media: T[],
): Promise<T[]> => {
  const times = await Promise.all(media.map((item) => getMediaCaptureTime(item.url)));
  return media
    .map((item, index) => ({ item, index, time: times[index] }))
    .sort((a, b) => {
      if (a.time !== null && b.time !== null && a.time !== b.time) {
        return a.time - b.time;
      }
      if (a.time === null && b.time !== null) {
        return 1;
      }
      if (a.time !== null && b.time === null) {
        return -1;
      }
      return a.index - b.index;
    })
    .map(({ item }) => item);
};

export const resetMediaCaptureTimeCacheForTests = () => cache.clear();
