import crypto from 'node:crypto';
import { Storage } from '@google-cloud/storage';
import { isSafeObjectKey } from './security.ts';

export const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

export const MAX_AVATAR_BYTES = 5 * 1024 * 1024; // 5 MB

export interface UploadValidationResult {
  valid: boolean;
  error?: string;
  extension?: string;
  byteLength?: number;
  mimeType?: string;
  buffer?: Buffer;
}

export interface StorageConfig {
  bucket?: string;
  publicBaseUrl?: string;
}

export interface StorageUploadPolicy {
  configured: boolean;
  provider: 'gcs' | 'local-inline-fallback';
  bucket: string | null;
  objectKey?: string;
  maxBytes: number;
  allowedMimeTypes: string[];
  publicUrl?: string;
  signedUploadUrl?: string;
  note?: string;
}

function extensionForMime(mimeType: string): string {
  switch (mimeType.toLowerCase()) {
    case 'image/jpeg':
      return 'jpg';
    case 'image/png':
      return 'png';
    case 'image/webp':
      return 'webp';
    default:
      return 'bin';
  }
}

/**
 * Validates magic bytes to prevent spoofed Content-Type uploads.
 */
export function hasValidImageSignature(buffer: Buffer, mimeType: string): boolean {
  if (buffer.length < 12) return false;
  const clean = mimeType.toLowerCase();
  if (clean === 'image/jpeg') {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (clean === 'image/png') {
    return (
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47
    );
  }
  if (clean === 'image/webp') {
    return (
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  return false;
}

export function validateAvatarDataUri(dataUri: string): UploadValidationResult {
  const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/i.exec(dataUri.trim());
  if (!match) {
    return { valid: false, error: 'Unsupported image format. Use JPEG, PNG, or WebP.' };
  }
  const mimeType = match[1].toLowerCase();
  if (!ALLOWED_IMAGE_MIME_TYPES.has(mimeType)) {
    return { valid: false, error: 'Image MIME type is not allowed.' };
  }
  const buf = Buffer.from(match[2], 'base64');
  if (buf.length === 0 || buf.length > MAX_AVATAR_BYTES) {
    return {
      valid: false,
      error: `Image exceeds maximum allowed size (${MAX_AVATAR_BYTES / (1024 * 1024)} MB).`,
    };
  }
  if (!hasValidImageSignature(buf, mimeType)) {
    return { valid: false, error: 'File content does not match declared image type.' };
  }
  return {
    valid: true,
    extension: extensionForMime(mimeType),
    byteLength: buf.length,
    mimeType,
    buffer: buf,
  };
}

export function generateSafeObjectKey(params: {
  folder: 'avatars' | 'attachments' | 'teacher-docs';
  ownerId: string;
  mimeType: string;
}): string {
  const safeOwner = params.ownerId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48) || 'anon';
  const ext = extensionForMime(params.mimeType);
  const nonce = crypto.randomBytes(10).toString('hex');
  return `${params.folder}/${safeOwner}/${Date.now()}-${nonce}.${ext}`;
}

/**
 * Full Google Cloud Storage service (@google-cloud/storage SDK).
 * Uses Application Default Credentials (Cloud Run Workload Identity) — zero static keys in code.
 * Supports: direct upload, V4 signed upload URL, V4 signed authenticated download URL, and deletion.
 */
export class ObjectStorageService {
  private readonly bucketName?: string;
  private readonly publicBaseUrl?: string;
  private client: Storage | null = null;

  constructor(config: StorageConfig) {
    this.bucketName = config.bucket;
    this.publicBaseUrl = config.publicBaseUrl;
    if (this.bucketName) {
      this.client = new Storage();
    }
  }

  public isConfigured(): boolean {
    return Boolean(this.bucketName && this.client);
  }

  public getBucketName(): string | null {
    return this.bucketName || null;
  }

  public getUploadPolicy(params: {
    folder: 'avatars' | 'attachments' | 'teacher-docs';
    ownerId: string;
    mimeType: string;
  }): StorageUploadPolicy {
    if (!ALLOWED_IMAGE_MIME_TYPES.has(params.mimeType.toLowerCase())) {
      return {
        configured: this.isConfigured(),
        provider: this.isConfigured() ? 'gcs' : 'local-inline-fallback',
        bucket: this.bucketName || null,
        maxBytes: MAX_AVATAR_BYTES,
        allowedMimeTypes: Array.from(ALLOWED_IMAGE_MIME_TYPES),
        note: 'Requested MIME type is not permitted.',
      };
    }

    const objectKey = generateSafeObjectKey(params);
    if (!this.isConfigured() || !isSafeObjectKey(objectKey)) {
      return {
        configured: false,
        provider: 'local-inline-fallback',
        bucket: null,
        maxBytes: MAX_AVATAR_BYTES,
        allowedMimeTypes: Array.from(ALLOWED_IMAGE_MIME_TYPES),
        note: 'Set GCS_BUCKET and grant Cloud Run IAM Storage Object Admin / Sign Blob role to enable GCS uploads.',
      };
    }

    const baseUrl = this.publicBaseUrl || `https://storage.googleapis.com/${this.bucketName}`;
    return {
      configured: true,
      provider: 'gcs',
      bucket: this.bucketName!,
      objectKey,
      maxBytes: MAX_AVATAR_BYTES,
      allowedMimeTypes: Array.from(ALLOWED_IMAGE_MIME_TYPES),
      publicUrl: `${baseUrl}/${objectKey}`,
      note: 'GCS bucket configured via @google-cloud/storage SDK.',
    };
  }

  public async createSignedUploadUrl(params: {
    objectKey: string;
    mimeType: string;
    expiresInSeconds?: number;
  }): Promise<string> {
    if (!this.isConfigured() || !this.bucketName) {
      throw new Error('Google Cloud Storage bucket is not configured.');
    }
    if (!isSafeObjectKey(params.objectKey)) {
      throw new Error('Unsafe object key rejected.');
    }
    const expires = Date.now() + Math.min(3600, Math.max(60, params.expiresInSeconds || 900)) * 1000;
    const [url] = await this.client!
      .bucket(this.bucketName)
      .file(params.objectKey)
      .getSignedUrl({
        version: 'v4',
        action: 'write',
        expires,
        contentType: params.mimeType,
      });
    return url;
  }

  public async uploadBuffer(params: {
    objectKey: string;
    buffer: Buffer;
    mimeType: string;
    cacheControl?: string;
    visibility?: 'private' | 'public';
  }): Promise<{ bucket: string; objectKey: string; sizeBytes: number; url: string }> {
    if (!this.isConfigured() || !this.bucketName) {
      throw new Error('Google Cloud Storage bucket is not configured.');
    }
    if (!isSafeObjectKey(params.objectKey)) {
      throw new Error('Unsafe object key rejected.');
    }
    const file = this.client!.bucket(this.bucketName).file(params.objectKey);
    await file.save(params.buffer, {
      resumable: false,
      contentType: params.mimeType,
      metadata: {
        cacheControl:
          params.cacheControl ||
          (params.visibility === 'public' ? 'public, max-age=31536000, immutable' : 'private, max-age=300'),
      },
    });
    const baseUrl = this.publicBaseUrl || `https://storage.googleapis.com/${this.bucketName}`;
    return {
      bucket: this.bucketName,
      objectKey: params.objectKey,
      sizeBytes: params.buffer.length,
      url: `${baseUrl}/${params.objectKey}`,
    };
  }

  public async createSignedDownloadUrl(params: {
    objectKey: string;
    expiresInSeconds?: number;
  }): Promise<string> {
    if (!this.isConfigured() || !this.bucketName) {
      throw new Error('Google Cloud Storage bucket is not configured.');
    }
    if (!isSafeObjectKey(params.objectKey)) {
      throw new Error('Unsafe object key rejected.');
    }
    const expires = Date.now() + Math.min(3600, Math.max(60, params.expiresInSeconds || 900)) * 1000;
    const [url] = await this.client!
      .bucket(this.bucketName)
      .file(params.objectKey)
      .getSignedUrl({
        version: 'v4',
        action: 'read',
        expires,
      });
    return url;
  }

  public async deleteObject(objectKey: string): Promise<void> {
    if (!this.isConfigured() || !this.bucketName) {
      throw new Error('Google Cloud Storage bucket is not configured.');
    }
    if (!isSafeObjectKey(objectKey)) {
      throw new Error('Unsafe object key rejected.');
    }
    await this.client!
      .bucket(this.bucketName)
      .file(objectKey)
      .delete({ ignoreNotFound: true });
  }
}
