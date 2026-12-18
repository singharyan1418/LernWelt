import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  PAYMENT_QR_IMAGE_URL,
  TEACHER_ACCESS_PRICE_INR,
  addOneMonthFromDate,
  createTeacherAccessPass,
  evaluateTeacherRoomAccess,
  extractTeacherIdFromRoomId,
  getTeacherAccessStatus,
  getTeacherAccessStatusForTeacher,
  getTeacherMonthlyPriceInr,
  hasActiveAccessForTeacher,
  isTeacherAccessActive,
  isTeacherClassroomRoomId,
  normalizeTeacherAccessPassList,
  upsertTeacherAccessPass,
  validateTeacherPaymentInput
} from './teacherAccessService';
import { TeacherAccessPass, TeacherPaymentMethod } from '../types';

describe('teacherAccessService (per-teacher ₹999 QR-only monthly gate)', () => {
  it('blocks direct access when pass is null or invalid', () => {
    assert.equal(isTeacherAccessActive(null), false);
    assert.equal(isTeacherAccessActive(undefined), false);
    assert.equal(hasActiveAccessForTeacher([], 'teacher_de_hannah'), false);

    const status = getTeacherAccessStatus(null);
    assert.equal(status.hasActiveAccess, false);
    assert.equal(status.isExpired, false);
    assert.equal(status.amountInr, 999);
    assert.equal(status.remainingDays, 0);
    assert.equal(status.teacherId, null);
  });

  it('computes exact 1 calendar month validity from date of payment including month-end clamping', () => {
    const paidFeb = Date.UTC(2026, 1, 10, 9, 30, 0); // Feb 10, 2026
    assert.equal(addOneMonthFromDate(paidFeb), Date.UTC(2026, 2, 10, 9, 30, 0)); // Mar 10, 2026

    const paidJan31 = Date.UTC(2026, 0, 31, 14, 0, 0); // Jan 31, 2026
    assert.equal(addOneMonthFromDate(paidJan31), Date.UTC(2026, 1, 28, 14, 0, 0)); // Feb 28, 2026 (non-leap)

    const paidLeapJan31 = Date.UTC(2024, 0, 31, 14, 0, 0); // Jan 31, 2024
    assert.equal(addOneMonthFromDate(paidLeapJan31), Date.UTC(2024, 1, 29, 14, 0, 0)); // Feb 29, 2024 (leap)

    const paidDec15 = Date.UTC(2026, 11, 15, 8, 0, 0); // Dec 15, 2026
    assert.equal(addOneMonthFromDate(paidDec15), Date.UTC(2027, 0, 15, 8, 0, 0)); // Jan 15, 2027
  });

  it('activates for 1 month after ₹999 QR payment for that specific teacher and expires automatically after 1 month', () => {
    const paidAt = Date.UTC(2026, 4, 5, 10, 0, 0); // May 5, 2026
    const pass = createTeacherAccessPass({
      userId: 'usr_123',
      teacherId: 'teacher_de_hannah',
      teacherName: 'Dr. Hannah Lindner',
      userName: 'Aryan',
      paymentMethod: 'qr',
      paymentSummary: 'QR Payment · ₹1',
      paidAt
    });

    assert.equal(pass.teacherId, 'teacher_de_hannah');
    assert.equal(pass.amountInr, 1);
    assert.equal(getTeacherMonthlyPriceInr('teacher_de_hannah'), 1);
    assert.equal(getTeacherMonthlyPriceInr('teacher_es_mateo'), TEACHER_ACCESS_PRICE_INR);
    assert.equal(pass.currency, 'INR');
    assert.equal(pass.expiresAt, Date.UTC(2026, 5, 5, 10, 0, 0)); // June 5, 2026

    // Active on day of payment and 15 days later for Dr. Hannah Lindner
    const activeStatus = getTeacherAccessStatus(pass, paidAt + 1000 * 60 * 60 * 24 * 15);
    assert.equal(activeStatus.hasActiveAccess, true);
    assert.equal(activeStatus.isExpired, false);
    assert.equal(activeStatus.remainingDays, 16);
    assert.equal(activeStatus.amountInr, 1);
    assert.equal(activeStatus.teacherId, 'teacher_de_hannah');

    // Expired right at expiresAt
    const expiredStatus = getTeacherAccessStatus(pass, pass.expiresAt);
    assert.equal(expiredStatus.hasActiveAccess, false);
    assert.equal(expiredStatus.isExpired, true);
    assert.equal(expiredStatus.remainingDays, 0);
  });

  it('isolates per-teacher unlocks and keeps ₹1 strictly on Dr. Hannah Lindner while others stay ₹999', () => {
    const paidHannah = Date.UTC(2026, 4, 5, 10, 0, 0);
    const paidMateo = Date.UTC(2026, 4, 12, 11, 0, 0);

    const hannahPass = createTeacherAccessPass({
      userId: 'usr_123',
      teacherId: 'teacher_de_hannah',
      teacherName: 'Dr. Hannah Lindner',
      paymentMethod: 'qr',
      paymentSummary: 'QR Payment · ₹1',
      paidAt: paidHannah
    });

    // Paying ₹1 for Hannah unlocks ONLY Hannah, leaving Mateo locked at ₹999
    let passes = upsertTeacherAccessPass([], hannahPass);
    assert.equal(hasActiveAccessForTeacher(passes, 'teacher_de_hannah', paidHannah + 1000), true);
    assert.equal(hasActiveAccessForTeacher(passes, 'teacher_es_mateo', paidHannah + 1000), false);
    const mateoLocked = getTeacherAccessStatusForTeacher(passes, 'teacher_es_mateo', paidHannah + 1000);
    assert.equal(mateoLocked.hasActiveAccess, false);
    assert.equal(mateoLocked.amountInr, 999);

    // Paying ₹999 for Mateo unlocks Mateo independently while keeping Hannah's ₹1 pass intact
    const mateoPass = createTeacherAccessPass({
      userId: 'usr_123',
      teacherId: 'teacher_es_mateo',
      teacherName: 'Prof. Mateo Valdés',
      paymentMethod: 'qr',
      paymentSummary: 'QR Payment · ₹999',
      paidAt: paidMateo
    });
    assert.equal(mateoPass.amountInr, 999);
    passes = upsertTeacherAccessPass(passes, mateoPass);

    assert.equal(passes.length, 2);
    assert.equal(hasActiveAccessForTeacher(passes, 'teacher_de_hannah', paidMateo + 1000), true);
    assert.equal(hasActiveAccessForTeacher(passes, 'teacher_es_mateo', paidMateo + 1000), true);
    assert.equal(hasActiveAccessForTeacher(passes, 'teacher_fr_claire', paidMateo + 1000), false);
  });

  it('rejects legacy passes missing teacherId and passes with tampered price below each teacher price', () => {
    const paidAt = Date.UTC(2026, 4, 5, 10, 0, 0);
    const mateoPass = createTeacherAccessPass({
      userId: 'usr_123',
      teacherId: 'teacher_es_mateo',
      paymentMethod: 'qr',
      paymentSummary: 'QR Payment · ₹999',
      paidAt
    });
    const tamperedMateoPrice = { ...mateoPass, amountInr: 1 };
    assert.equal(isTeacherAccessActive(tamperedMateoPrice, paidAt + 1000), false);

    const hannahPass = createTeacherAccessPass({
      userId: 'usr_123',
      teacherId: 'teacher_de_hannah',
      paymentMethod: 'qr',
      paymentSummary: 'QR Payment · ₹1',
      paidAt
    });
    assert.equal(isTeacherAccessActive({ ...hannahPass, amountInr: 0 }, paidAt + 1000), false);

    const legacyGlobalPass = { ...mateoPass, teacherId: '' } as TeacherAccessPass;
    assert.equal(isTeacherAccessActive(legacyGlobalPass, paidAt + 1000), false);
    assert.equal(normalizeTeacherAccessPassList([legacyGlobalPass, mateoPass, hannahPass]).length, 2);
  });

  it('enforces QR-only payment validation and points to the user QR image', () => {
    const now = Date.UTC(2026, 4, 5, 10, 0, 0);
    assert.equal(PAYMENT_QR_IMAGE_URL, '/assets/aistudio/payment_qr_only.png');

    // Reject wrong amount for ₹999 teacher and ₹1 teacher
    assert.equal(
      validateTeacherPaymentInput({ paymentMethod: 'qr', teacherId: 'teacher_es_mateo', amountInr: 1, qrConfirmed: true }, now).valid,
      false
    );
    assert.equal(
      validateTeacherPaymentInput({ paymentMethod: 'qr', teacherId: 'teacher_de_hannah', amountInr: 999, qrConfirmed: true }, now).valid,
      false
    );
    assert.equal(
      validateTeacherPaymentInput({ paymentMethod: 'qr', teacherId: 'teacher_de_hannah', amountInr: 1, qrConfirmed: true }, now).valid,
      true
    );

    // Reject non-QR methods
    assert.equal(
      validateTeacherPaymentInput(
        { paymentMethod: 'card' as unknown as TeacherPaymentMethod, qrConfirmed: true },
        now
      ).valid,
      false
    );
    assert.equal(
      validateTeacherPaymentInput(
        { paymentMethod: 'netbanking' as unknown as TeacherPaymentMethod, qrConfirmed: true },
        now
      ).valid,
      false
    );

    // Reject unconfirmed QR payment
    assert.equal(
      validateTeacherPaymentInput({ paymentMethod: 'qr', qrConfirmed: false }, now).valid,
      false
    );

    // Reject malformed short UTR reference when provided
    assert.equal(
      validateTeacherPaymentInput(
        { paymentMethod: 'qr', qrConfirmed: true, transactionReference: '12' },
        now
      ).valid,
      false
    );

    // Valid QR payment with and without optional reference
    const noRef = validateTeacherPaymentInput({ paymentMethod: 'qr', qrConfirmed: true }, now);
    assert.equal(noRef.valid, true);
    assert.equal(noRef.paymentSummary, 'QR Payment · ₹999');

    const withRef = validateTeacherPaymentInput(
      { paymentMethod: 'qr', qrConfirmed: true, transactionReference: '432198765432' },
      now
    );
    assert.equal(withRef.valid, true);
    assert.equal(withRef.paymentSummary, 'QR Payment · Ref 432198765432');
  });

  it('identifies teacher classroom room IDs and extracts owning teacherId safely', () => {
    assert.equal(isTeacherClassroomRoomId('teacher-room-teacher_de_hannah'), true);
    assert.equal(isTeacherClassroomRoomId('TEACHER-ROOM-teacher_fr_claire'), true);
    assert.equal(isTeacherClassroomRoomId('de-berlin-cafe'), false);
    assert.equal(isTeacherClassroomRoomId(''), false);

    assert.equal(
      extractTeacherIdFromRoomId('teacher-room-teacher_de_hannah', ['teacher_de_hannah', 'teacher_es_mateo']),
      'teacher_de_hannah'
    );
    assert.equal(
      extractTeacherIdFromRoomId('teacher-room-teacher_de_hannah-booking_sample_01', ['teacher_de_hannah']),
      'teacher_de_hannah'
    );
    assert.equal(
      extractTeacherIdFromRoomId('teacher-room-teacher_es_mateo-booking_99'),
      'teacher_es_mateo'
    );
    assert.equal(extractTeacherIdFromRoomId('de-berlin-cafe'), null);
  });

  it('gates teacher classroom and chat access strictly per teacher and expiry timestamp', () => {
    const paidAt = Date.UTC(2026, 4, 5, 10, 0, 0);
    const hannahPass = createTeacherAccessPass({
      userId: 'usr_123',
      teacherId: 'teacher_de_hannah',
      paymentMethod: 'qr',
      paymentSummary: 'QR Payment · ₹999',
      paidAt
    });

    // Regular public language room stays open without payment
    assert.deepEqual(
      evaluateTeacherRoomAccess({
        roomId: 'de-berlin-cafe',
        userId: 'usr_123',
        passes: [],
        nowMs: paidAt + 1000
      }),
      { allowed: true, requiresPayment: false, teacherId: null }
    );

    // Unpaid user is blocked from Hannah's chat room
    assert.deepEqual(
      evaluateTeacherRoomAccess({
        roomId: 'teacher-room-teacher_de_hannah',
        userId: 'usr_123',
        passes: [],
        nowMs: paidAt + 1000
      }),
      { allowed: false, requiresPayment: true, teacherId: 'teacher_de_hannah' }
    );

    // Paid for Hannah unlocks Hannah's direct & booking chat rooms, NOT Mateo's
    assert.equal(
      evaluateTeacherRoomAccess({
        roomId: 'teacher-room-teacher_de_hannah',
        userId: 'usr_123',
        passes: [hannahPass],
        nowMs: paidAt + 1000
      }).allowed,
      true
    );
    assert.equal(
      evaluateTeacherRoomAccess({
        roomId: 'teacher-room-teacher_de_hannah-booking_sample_01',
        knownTeacherIds: ['teacher_de_hannah', 'teacher_es_mateo'],
        userId: 'usr_123',
        passes: [hannahPass],
        nowMs: paidAt + 1000
      }).allowed,
      true
    );
    assert.equal(
      evaluateTeacherRoomAccess({
        roomId: 'teacher-room-teacher_es_mateo',
        userId: 'usr_123',
        passes: [hannahPass],
        nowMs: paidAt + 1000
      }).allowed,
      false
    );

    // After 1 full month, Hannah's chat room locks again automatically
    assert.equal(
      evaluateTeacherRoomAccess({
        roomId: 'teacher-room-teacher_de_hannah',
        userId: 'usr_123',
        passes: [hannahPass],
        nowMs: hannahPass.expiresAt
      }).allowed,
      false
    );

    // Teacher can enter their own classroom without buying a learner pass
    assert.equal(
      evaluateTeacherRoomAccess({
        roomId: 'teacher-room-teacher_es_mateo',
        userId: 'teacher_es_mateo',
        passes: [],
        nowMs: paidAt + 1000
      }).allowed,
      true
    );
  });
});
