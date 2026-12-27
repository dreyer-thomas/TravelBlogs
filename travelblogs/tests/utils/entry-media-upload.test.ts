import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { uploadEntryMedia } from "../../src/utils/entry-media";

type Listener = ((event: ProgressEvent) => void) | null;

class FakeXhr {
  static last: FakeXhr | null = null;
  method = "";
  url = "";
  responseType = "";
  status = 0;
  response: unknown = null;
  body: FormData | null = null;
  upload: { onprogress: Listener } = { onprogress: null };
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onabort: (() => void) | null = null;

  constructor() {
    FakeXhr.last = this;
  }

  open(method: string, url: string) {
    this.method = method;
    this.url = url;
  }

  send(body: FormData) {
    this.body = body;
  }

  progress(loaded: number, total: number) {
    this.upload.onprogress?.({
      lengthComputable: true,
      loaded,
      total,
    } as ProgressEvent);
  }

  respond(status: number, response: unknown) {
    this.status = status;
    this.response = response;
    this.onload?.();
  }
}

const makeFile = (type = "video/mp4") =>
  new File([new Uint8Array(10)], "clip.mp4", { type });

describe("uploadEntryMedia", () => {
  beforeEach(() => {
    FakeXhr.last = null;
    vi.stubGlobal("XMLHttpRequest", FakeXhr);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("posts to the media API and reports intermediate progress", async () => {
    const progress: number[] = [];
    const promise = uploadEntryMedia(makeFile(), {
      onProgress: (value) => progress.push(value),
    });
    const xhr = FakeXhr.last!;
    expect(xhr.method).toBe("POST");
    expect(xhr.url).toBe("/api/media/upload");
    expect(xhr.body?.get("file")).toBeInstanceOf(File);

    xhr.progress(25, 100);
    xhr.progress(60, 100);
    xhr.progress(100, 100);
    xhr.respond(201, {
      data: { url: "/uploads/trips/video-1.mp4", mediaType: "video" },
      error: null,
    });

    await expect(promise).resolves.toEqual({
      url: "/uploads/trips/video-1.mp4",
      mediaType: "video",
    });
    // Capped at 99 until the server answers, then 100.
    expect(progress).toEqual([0, 25, 60, 99, 100]);
  });

  it("rejects with the translated HEIC message", async () => {
    const promise = uploadEntryMedia(makeFile("image/heic"), {
      translate: (key) => `t:${key}`,
    });
    FakeXhr.last!.respond(400, {
      data: null,
      error: { code: "HEIC_UNSUPPORTED", message: "trips.heicUnsupportedError" },
    });
    await expect(promise).rejects.toThrow("t:entries.heicUnsupportedError");
  });

  it("maps 413 to the size message", async () => {
    const promise = uploadEntryMedia(makeFile(), {
      translate: (key) => `t:${key}`,
    });
    FakeXhr.last!.respond(413, null);
    await expect(promise).rejects.toThrow("t:entries.videoSizeError");
  });

  it("rejects on a network error", async () => {
    const promise = uploadEntryMedia(makeFile());
    FakeXhr.last!.onerror?.();
    await expect(promise).rejects.toThrow("Unable to upload media file.");
  });
});
