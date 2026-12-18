export const MAX_PROFILE_PHOTO_BYTES = 10 * 1024 * 1024; // 10 MB raw upload limit
export const MAX_SERVER_AVATAR_URL_LENGTH = 1_500_000; // ~1.1 MB binary base64 limit
export const DEFAULT_AVATAR_OUTPUT_SIZE = 512;

export interface PhotoValidationResult {
  valid: boolean;
  error?: string;
}

export interface SquareCropRegion {
  sx: number;
  sy: number;
  sSize: number;
}

const ACCEPTED_IMAGE_MIME_PREFIX = 'image/';
const ACCEPTED_DATA_URL_REGEX = /^data:image\/(jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/i;

export function validateProfilePhotoFile(file: {
  type?: string;
  size: number;
}): PhotoValidationResult {
  const mime = String(file.type || '').trim().toLowerCase();
  if (!mime || !mime.startsWith(ACCEPTED_IMAGE_MIME_PREFIX)) {
    return {
      valid: false,
      error: 'Please choose a valid image file (JPG, PNG, or WebP).'
    };
  }

  if (!Number.isFinite(file.size) || file.size <= 0) {
    return {
      valid: false,
      error: 'The selected image file is empty. Please choose another photo.'
    };
  }

  if (file.size > MAX_PROFILE_PHOTO_BYTES) {
    return {
      valid: false,
      error: 'That image is too large. Please pick a photo smaller than 10 MB.'
    };
  }

  return { valid: true };
}

export function computeSquareCropRegion(
  sourceWidth: number,
  sourceHeight: number
): SquareCropRegion {
  const width = Math.max(1, Math.floor(sourceWidth));
  const height = Math.max(1, Math.floor(sourceHeight));
  const sSize = Math.min(width, height);
  const sx = Math.floor((width - sSize) / 2);
  const sy = Math.floor((height - sSize) / 2);
  return { sx, sy, sSize };
}

export function computeAvatarOutputSize(
  sourceWidth: number,
  sourceHeight: number,
  maxDim: number = DEFAULT_AVATAR_OUTPUT_SIZE
): number {
  const minSide = Math.min(Math.max(1, Math.floor(sourceWidth)), Math.max(1, Math.floor(sourceHeight)));
  return Math.min(minSide, Math.max(64, Math.floor(maxDim)));
}

export function isValidProfilePhotoUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > MAX_SERVER_AVATAR_URL_LENGTH) return false;
  if (ACCEPTED_DATA_URL_REGEX.test(trimmed)) return true;
  if (/^data:image\/svg\+xml/i.test(trimmed)) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function formatCameraErrorMessage(errorName?: string): string {
  switch (errorName) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
      return 'Camera access was blocked. Please allow camera permission in your browser settings and try again.';
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return 'No camera was found on this device. You can upload a photo from your gallery instead.';
    case 'NotReadableError':
    case 'TrackStartError':
      return 'Your camera is currently being used by another app. Close it and try again, or choose a photo from your gallery.';
    case 'OverconstrainedError':
      return 'Could not start the selected camera lens. Please try again or upload a photo from your gallery.';
    case 'UnsupportedError':
      return 'Live camera preview is not supported in this browser. You can capture or select a photo from your device below.';
    default:
      return 'Unable to access the camera right now. Please try again or upload a photo from your gallery.';
  }
}

function drawCroppedAvatarToDataUrl(
  source: CanvasImageSource,
  sourceWidth: number,
  sourceHeight: number,
  options?: { mirrorHorizontal?: boolean; maxDim?: number; quality?: number }
): string {
  const crop = computeSquareCropRegion(sourceWidth, sourceHeight);
  const outSize = computeAvatarOutputSize(
    sourceWidth,
    sourceHeight,
    options?.maxDim ?? DEFAULT_AVATAR_OUTPUT_SIZE
  );
  const canvas = document.createElement('canvas');
  canvas.width = outSize;
  canvas.height = outSize;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not prepare image canvas.');
  }

  ctx.save();
  if (options?.mirrorHorizontal) {
    ctx.translate(outSize, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(
    source,
    crop.sx,
    crop.sy,
    crop.sSize,
    crop.sSize,
    0,
    0,
    outSize,
    outSize
  );
  ctx.restore();

  return canvas.toDataURL('image/jpeg', options?.quality ?? 0.88);
}

export async function processGalleryImageFile(file: File): Promise<string> {
  const validation = validateProfilePhotoFile(file);
  if (!validation.valid) {
    throw new Error(validation.error || 'Invalid image file.');
  }

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not read the selected image file.'));
      }
    };
    reader.onerror = () => reject(new Error('Could not read the selected image file.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Could not decode the selected image. Please try another photo.'));
    image.src = rawDataUrl;
  });

  const naturalWidth = img.naturalWidth || img.width;
  const naturalHeight = img.naturalHeight || img.height;
  if (!naturalWidth || !naturalHeight) {
    throw new Error('The selected image has invalid dimensions.');
  }

  return drawCroppedAvatarToDataUrl(img, naturalWidth, naturalHeight, {
    mirrorHorizontal: false,
    maxDim: DEFAULT_AVATAR_OUTPUT_SIZE,
    quality: 0.88
  });
}

export function captureVideoFrameAsAvatar(
  video: HTMLVideoElement,
  options?: { mirrorHorizontal?: boolean }
): string {
  const width = video.videoWidth;
  const height = video.videoHeight;
  if (!width || !height) {
    throw new Error('Camera feed is not ready yet. Please wait a moment and try again.');
  }

  return drawCroppedAvatarToDataUrl(video, width, height, {
    mirrorHorizontal: Boolean(options?.mirrorHorizontal),
    maxDim: DEFAULT_AVATAR_OUTPUT_SIZE,
    quality: 0.88
  });
}
