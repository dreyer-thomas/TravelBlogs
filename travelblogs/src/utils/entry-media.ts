import {
  COVER_IMAGE_ALLOWED_MIME_TYPES,
  COVER_IMAGE_FIELD_NAME,
  COVER_IMAGE_MAX_BYTES,
  VIDEO_MAX_BYTES,
  isVideoMimeType,
} from "./media";

export const ENTRY_MEDIA_ALLOWED_MIME_TYPES = COVER_IMAGE_ALLOWED_MIME_TYPES;

const ENTRY_MEDIA_ALLOWED_TYPE_SET = new Set<string>(
  ENTRY_MEDIA_ALLOWED_MIME_TYPES,
);

type UploadOptions = {
  onProgress?: (progress: number) => void;
  translate?: (key: string) => string;
};

type UploadedMedia = {
  url: string;
  mediaType: "image" | "video";
};

const resolveI18nMessage = (
  message: string | undefined,
  translate?: (key: string) => string,
) => {
  if (!message) {
    return undefined;
  }
  if (
    translate &&
    (message.startsWith("entries.") ||
      message.startsWith("trips.") ||
      message.startsWith("common."))
  ) {
    return translate(message);
  }
  return message;
};

type BatchUploadOptions = {
  onFileProgress?: (file: File, progress: number) => void;
  uploadFn?: (file: File, options?: UploadOptions) => Promise<UploadedMedia>;
  strategy?: "sequential" | "parallel";
  getFileId?: (file: File) => string;
  translate?: (key: string) => string;
};

type BatchUploadResult = {
  uploads: {
    fileId: string;
    fileName: string;
    url: string;
    mediaType: "image" | "video";
  }[];
  failures: { fileId: string; fileName: string; message: string }[];
};

export const validateEntryMediaFile = (
  file: File,
  translate?: (key: string) => string,
) => {
  if (!ENTRY_MEDIA_ALLOWED_TYPE_SET.has(file.type)) {
    return translate
      ? translate("entries.mediaTypeError")
      : "Media files must be a JPG, PNG, WebP, HEIC, HEIF, MP4, WebM, or MOV file.";
  }
  const isVideo = isVideoMimeType(file.type);
  const maxBytes = isVideo ? VIDEO_MAX_BYTES : COVER_IMAGE_MAX_BYTES;
  if (file.size > maxBytes) {
    if (translate) {
      return translate(
        isVideo ? "entries.videoSizeError" : "entries.photoSizeError",
      );
    }
    return isVideo
      ? "Video must be 100MB or less."
      : "Photo must be 15MB or less.";
  }
  return null;
};

export const createEntryPreviewUrl = (file: File) => {
  return URL.createObjectURL(file);
};

// Uploads go through the API route with XMLHttpRequest because only XHR
// reports upload progress (`fetch`, and therefore Server Actions, do not).
// Large bodies pass the proxy thanks to `proxyClientMaxBodySize` in next.config.
export const uploadEntryMedia = (
  file: File,
  options: UploadOptions = {},
): Promise<UploadedMedia> => {
  const translate = options.translate;
  return new Promise<UploadedMedia>((resolve, reject) => {
    const request = new XMLHttpRequest();
    const formData = new FormData();
    formData.append(COVER_IMAGE_FIELD_NAME, file);

    request.open("POST", "/api/media/upload");
    request.responseType = "json";

    options.onProgress?.(0);
    if (request.upload && options.onProgress) {
      request.upload.onprogress = (event) => {
        if (!event.lengthComputable || event.total <= 0) {
          return;
        }
        // Hold at 99 % until the server has stored the file and answered.
        const percent = Math.min(
          99,
          Math.round((event.loaded / event.total) * 100),
        );
        options.onProgress?.(percent);
      };
    }

    request.onerror = () => {
      reject(
        new Error(
          translate
            ? translate("entries.mediaUploadError")
            : "Unable to upload media file.",
        ),
      );
    };

    request.onabort = () => {
      reject(
        new Error(
          translate
            ? translate("entries.mediaUploadCancelled")
            : "Media upload was cancelled.",
        ),
      );
    };

    request.onload = () => {
      const response =
        typeof request.response === "object" && request.response
          ? request.response
          : null;

      if (request.status >= 200 && request.status < 300 && response?.data?.url) {
        options.onProgress?.(100);
        const responseMediaType =
          response.data.mediaType === "video" ||
          response.data.mediaType === "image"
            ? (response.data.mediaType as "video" | "image")
            : null;
        resolve({
          url: response.data.url as string,
          mediaType:
            responseMediaType ??
            (isVideoMimeType(file.type) ? "video" : "image"),
        });
        return;
      }

      const message =
        response?.error?.code === "HEIC_UNSUPPORTED"
          ? translate
            ? translate("entries.heicUnsupportedError")
            : "HEIC/HEIF images are not supported on this server yet."
          : request.status === 413
            ? translate
              ? translate("entries.videoSizeError")
              : "Video must be 100MB or less."
            : resolveI18nMessage(response?.error?.message, translate) ??
              (translate
                ? translate("entries.mediaUploadRetryError")
                : "Unable to upload media file. Please try again.");
      reject(new Error(message));
    };

    request.send(formData);
  });
};

export const uploadEntryMediaBatch = async (
  files: File[],
  options: BatchUploadOptions = {},
): Promise<BatchUploadResult> => {
  const uploads: BatchUploadResult["uploads"] = [];
  const failures: BatchUploadResult["failures"] = [];
  const uploadFn = options.uploadFn ?? uploadEntryMedia;
  const getFileId = options.getFileId ?? ((file) => file.name);

  const uploadSingle = async (file: File) => {
    const fileId = getFileId(file);
    try {
      const upload = await uploadFn(file, {
        onProgress: (progress) => options.onFileProgress?.(file, progress),
        translate: options.translate,
      });
      uploads.push({
        fileId,
        fileName: file.name,
        url: upload.url,
        mediaType: upload.mediaType,
      });
    } catch (error) {
      failures.push({
        fileId,
        fileName: file.name,
        message:
          error instanceof Error
            ? error.message
            : options.translate
              ? options.translate("entries.mediaUploadError")
              : "Unable to upload media file.",
      });
    }
  };

  if (options.strategy === "parallel") {
    await Promise.all(files.map((file) => uploadSingle(file)));
    return { uploads, failures };
  }

  for (const file of files) {
    await uploadSingle(file);
  }

  return { uploads, failures };
};
