import crypto from 'node:crypto';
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
    return { valid: false, error: `Image exceeds maximum allowed size (${MAX_AVATAR_BYTES / (1024 * 1024)} MB).` };
  }
  if (!hasValidImageSignature(buf, mimeType)) {
    return { valid: false, error: 'File content does not match declared image type.' };
  }
  return { valid: true, extension: extensionForMime(mimeType), byteLength: buf.length };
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
 * Provider-independent Cloud Storage abstraction targeting Google Cloud Storage.
 * When GCS_BUCKET is not provisioned, safely reports fallback mode without failing uploads.
 */
export class ObjectStorageService {
  private readonly bucket?: string;
  private readonly publicBaseUrl?: string;

  constructor(config: StorageConfig) {
    this.bucket = config.bucket;
    this.publicBaseUrl = config.publicBaseUrl;
  }

  public isConfigured(): boolean {
    return Boolean(this.bucket);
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
        bucket: this.bucket || null,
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
        note: 'Set GCS_BUCKET and IAM signing credentials to enable direct Google Cloud Storage uploads.',
      };
    }

    const baseUrl = this.publicBaseUrl || `https://storage.googleapis.com/${this.bucket}`;
    return {
      configured: true,
      provider: 'gcs',
      bucket: this.bucket!,
      objectKey,
      maxBytes: MAX_AVATAR_BYTES,
      allowedMimeTypes: Array.from(ALLOWED_IMAGE_MIME_TYPES),
      publicUrl: `${baseUrl}/${objectKey}`,
      note: 'Bucket configured. Attach Cloud Run service account Storage Object Admin / Sign Blob role for V4 signed PUT URLs.',
    };
  }
}
