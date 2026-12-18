import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_PROFILE_PHOTO_BYTES,
  computeAvatarOutputSize,
  computeSquareCropRegion,
  formatCameraErrorMessage,
  isValidProfilePhotoUrl,
  validateProfilePhotoFile
} from './profilePhotoService';

test('validateProfilePhotoFile accepts valid image files and rejects invalid types or sizes', () => {
  assert.deepEqual(validateProfilePhotoFile({ type: 'image/jpeg', size: 2048 }), { valid: true });
  assert.deepEqual(validateProfilePhotoFile({ type: 'image/png', size: 1024 }), { valid: true });
  assert.deepEqual(validateProfilePhotoFile({ type: 'image/webp', size: 512 }), { valid: true });

  const nonImage = validateProfilePhotoFile({ type: 'application/pdf', size: 1024 });
  assert.equal(nonImage.valid, false);
  assert.ok(nonImage.error);

  const empty = validateProfilePhotoFile({ type: 'image/png', size: 0 });
  assert.equal(empty.valid, false);

  const tooLarge = validateProfilePhotoFile({ type: 'image/jpeg', size: MAX_PROFILE_PHOTO_BYTES + 1 });
  assert.equal(tooLarge.valid, false);
});

test('computeSquareCropRegion center-crops landscape, portrait, and square frames', () => {
  assert.deepEqual(computeSquareCropRegion(1200, 800), { sx: 200, sy: 0, sSize: 800 });
  assert.deepEqual(computeSquareCropRegion(600, 1000), { sx: 0, sy: 200, sSize: 600 });
  assert.deepEqual(computeSquareCropRegion(512, 512), { sx: 0, sy: 0, sSize: 512 });
});

test('computeAvatarOutputSize caps large photos at 512px without upscaling smaller photos', () => {
  assert.equal(computeAvatarOutputSize(2000, 1500, 512), 512);
  assert.equal(computeAvatarOutputSize(300, 400, 512), 300);
  assert.equal(computeAvatarOutputSize(32, 32, 512), 32);
});

test('isValidProfilePhotoUrl allows image data URLs and http(s) URLs and rejects unsafe strings', () => {
  assert.equal(isValidProfilePhotoUrl('data:image/jpeg;base64,/9j/4AAQSkZJRg=='), true);
  assert.equal(isValidProfilePhotoUrl('data:image/png;base64,iVBORw0KGgo='), true);
  assert.equal(isValidProfilePhotoUrl('https://example.com/avatar.jpg'), true);
  assert.equal(isValidProfilePhotoUrl('javascript:alert(1)'), false);
  assert.equal(isValidProfilePhotoUrl(''), false);
  assert.equal(isValidProfilePhotoUrl(null), false);
});

test('formatCameraErrorMessage returns clear user guidance for common camera errors', () => {
  assert.match(formatCameraErrorMessage('NotAllowedError'), /permission/i);
  assert.match(formatCameraErrorMessage('NotFoundError'), /no camera/i);
  assert.match(formatCameraErrorMessage('NotReadableError'), /another app/i);
  assert.match(formatCameraErrorMessage('UnsupportedError'), /not supported/i);
  assert.match(formatCameraErrorMessage('UnknownError'), /gallery/i);
});
