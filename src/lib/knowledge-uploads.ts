export const KNOWLEDGE_UPLOADS_BUCKET = "knowledge-uploads";

export const MAX_UPLOAD_MB = 10;
export const MAX_UPLOAD_BYTES = MAX_UPLOAD_MB * 1024 * 1024;

export const MAX_UPLOAD_FILES = 10;

export const UPLOAD_EXTENSIONS = ["xlsx", "csv", "pdf", "txt"] as const;

export function uploadPath(userId: string, extension: string) {
  return `${userId}/${crypto.randomUUID()}.${extension}`;
}

export function isOwnUploadPath(userId: string, path: string) {
  const pattern = new RegExp(
    `^${userId}/[0-9a-f-]{36}\\.(${UPLOAD_EXTENSIONS.join("|")})$`,
  );
  return pattern.test(path);
}
