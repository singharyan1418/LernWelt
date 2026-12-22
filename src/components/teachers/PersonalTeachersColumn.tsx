import React, { useState } from 'react';
import {
  ArrowRight,
  CalendarCheck,
  Lock,
  X
} from 'lucide-react';
import {
  LanguageInfo,
  PersonalTeacher,
  TeacherAccessPass,
  TeacherLessonBooking,
  TeacherSpecialty,
  UserProfile
} from '../../types';
import { createInitialsAvatarDataUri } from '../../data/teacherData';
import {
  buildTeacherRoomId,
  filterPersonalTeachers,
  validateLessonBookingInput
} from '../../services/personalTeacherService';
import { getTeacherAccessStatusForTeacher } from '../../services/teacherAccessService';
import {
  localizeAvailability,
  localizeLanguageName,
  localizeSlotLabel,
  t
} from '../../services/uiLocalization';

export function localizeSpecialty(spec: TeacherSpecialty, nativeLanguage?: string | null): string {
  switch (spec) {
    case 'Conversation & Fluency':
      return t('teachers.specConversation', nativeLanguage);
    case 'Grammar & Writing':
      return t('teachers.specGrammar', nativeLanguage);
    case 'Exam Preparation':
      return t('teachers.specExam', nativeLanguage);
    case 'Pronunciation & Accent':
      return t('teachers.specPronunciation', nativeLanguage);
    case 'Business & Career':
      return t('teachers.specBusiness', nativeLanguage);
    default:
      return spec;
  }
}

export const SPECIALTY_OPTIONS: TeacherSpecialty[] = [
  'Conversation & Fluency',
  'Grammar & Writing',
  'Exam Preparation',
  'Pronunciation & Accent',
  'Business & Career'
];

interface TeacherAvatarProps {
  name: string;
  avatarUrl: string;
  sizeClass?: string;
}

export const TeacherAvatar: React.FC<TeacherAvatarProps> = ({
  name,
  avatarUrl,
  sizeClass = 'w-11 h-11 rounded-lg'
}) => {
  const fallback = createInitialsAvatarDataUri(name, '#6485F5');
  const [src, setSrc] = useState<string>(avatarUrl || fallback);

  return (
    <img
      src={src}
      alt={name}
      width={44}
      height={44}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => {
        if (src !== fallback) setSrc(fallback);
      }}
      className={`${sizeClass} object-cover border border-slate-300 dark:border-[#293342] shrink-0`}
    />
  );
};

interface BookLessonModalProps {
  teacher: PersonalTeacher;
  userProfile: UserProfile;
  onClose: () => void;
  onConfirmBooking: (booking: TeacherLessonBooking, teacher: PersonalTeacher) => Promise<void> | void;
}

export const BookLessonModal: React.FC<BookLessonModalProps> = ({
  teacher,
  userProfile,
  onClose,
  onConfirmBooking
}) => {
  const uiLang = userProfile.nativeLanguage;
  const [slotLabel, setSlotLabel] = useState<string>(teacher.nextAvailableSlots[0] || 'Today · 18:00');
  const [focusArea, setFocusArea] = useState<TeacherSpecialty>(
    teacher.specialties[0] || 'Conversation & Fluency'
  );
  const [learningGoal, setLearningGoal] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const validation = validateLessonBookingInput({
      slotLabel,
      learningGoal,
      focusArea
    });

    if (!validation.valid) {
      setErrorMsg(validation.error || 'Please fill in all required lesson details.');
      return;
    }

    setErrorMsg(null);
    setIsSubmitting(true);

    const newBooking: TeacherLessonBooking = {
      id: `bk_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      teacherId: teacher.id,
      teacherName: teacher.name,
      teacherAvatar: teacher.avatarUrl,
      languageCode: teacher.languageCode,
      languageName: teacher.languageName,
      flag: teacher.flag,
      studentId: userProfile.id,
      studentName: userProfile.name,
      slotLabel: slotLabel.trim(),
      learningGoal: learningGoal.trim(),
      focusArea,
      roomId: buildTeacherRoomId(teacher.id),
      status: 'confirmed',
      createdAt: Date.now()
    };

    try {
      await onConfirmBooking(newBooking, teacher);
      onClose();
    } catch {
      setErrorMsg('Could not schedule session right now. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0D1117]/80 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="book-teacher-modal-title"
    >
      <div className="bg-white dark:bg-[#161D27] border border-slate-200 dark:border-[#293342] rounded-xl max-w-lg w-full p-6 shadow-2xl dark:shadow-[0_24px_64px_rgba(0,0,0,0.7)] space-y-5">
        <div className="flex items-start justify-between gap-3 pb-4 border-b border-slate-200 dark:border-[#293342]">
          <div className="flex items-center gap-3 min-w-0">
            <TeacherAvatar name={teacher.name} avatarUrl={teacher.avatarUrl} sizeClass="w-11 h-11 rounded-lg" />
            <div className="min-w-0">
              <h3 id="book-teacher-modal-title" className="font-semibold text-base text-slate-900 dark:text-[#F0F2F5] truncate">
                {t('teachers.bookModalTitle', uiLang, { name: teacher.name })}
              </h3>
              <p className="text-xs text-slate-600 dark:text-[#9BA6B2] mt-0.5 truncate">
                {teacher.flag} {localizeLanguageName(teacher.languageName, uiLang)} · {teacher.cefrRange} · {teacher.accessLabel}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 dark:text-[#9BA6B2] hover:text-slate-900 dark:hover:text-[#F0F2F5] hover:bg-slate-100 dark:hover:bg-[#1B2430] transition-colors cursor-pointer shrink-0"
            aria-label={t('common.close', uiLang)}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="space-y-4 text-xs">
          {errorMsg && (
            <div
              role="alert"
              className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs font-medium"
            >
              {errorMsg}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="booking-slot-select" className="block text-slate-700 dark:text-[#F0F2F5] font-medium mb-1.5">
                {t('teachers.preferredSlot', uiLang)}
              </label>
              <select
                id="booking-slot-select"
                value={slotLabel}
                onChange={(e) => setSlotLabel(e.target.value)}
                className="w-full bg-slate-50 dark:bg-[#10151D] border border-slate-300 dark:border-[#293342] rounded-lg px-3 py-2.5 text-slate-900 dark:text-[#F0F2F5] focus:outline-none focus:border-[#6485F5] transition-colors"
              >
                {teacher.nextAvailableSlots.map(slot => (
                  <option key={slot} value={slot} className="bg-white dark:bg-[#161D27] text-slate-900 dark:text-[#F0F2F5]">
                    {slot}
                  </option>
                ))}
                <option value="Custom · Flexible Today" className="bg-white dark:bg-[#161D27] text-slate-900 dark:text-[#F0F2F5]">Custom · Flexible Today</option>
              </select>
            </div>

            <div>
              <label htmlFor="booking-focus-select" className="block text-slate-700 dark:text-[#F0F2F5] font-medium mb-1.5">
                {t('teachers.coachingFocus', uiLang)}
              </label>
              <select
                id="booking-focus-select"
                value={focusArea}
                onChange={(e) => setFocusArea(e.target.value as TeacherSpecialty)}
                className="w-full bg-slate-50 dark:bg-[#10151D] border border-slate-300 dark:border-[#293342] rounded-lg px-3 py-2.5 text-slate-900 dark:text-[#F0F2F5] focus:outline-none focus:border-[#6485F5] transition-colors"
              >
                {SPECIALTY_OPTIONS.map(spec => (
                  <option key={spec} value={spec} className="bg-white dark:bg-[#161D27] text-slate-900 dark:text-[#F0F2F5]">
                    {localizeSpecialty(spec, uiLang)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="booking-goal-input" className="block text-slate-700 dark:text-[#F0F2F5] font-medium mb-1.5">
              {t('teachers.goalPromptLabel', uiLang)}
            </label>
            <textarea
              id="booking-goal-input"
              rows={3}
              value={learningGoal}
              onChange={(e) => {
                setLearningGoal(e.target.value);
                if (errorMsg) setErrorMsg(null);
              }}
              placeholder={t('teachers.learningGoal', uiLang)}
              className="w-full bg-slate-50 dark:bg-[#10151D] border border-slate-300 dark:border-[#293342] rounded-lg px-3 py-2.5 text-slate-900 dark:text-[#F0F2F5] placeholder-slate-400 dark:placeholder-[#9BA6B2] focus:outline-none focus:border-[#6485F5] resize-none transition-colors"
            />
          </div>

          <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#10151D] border border-slate-200 dark:border-[#293342] text-slate-600 dark:text-[#9BA6B2] leading-relaxed">
            {t('teachers.includedNote', uiLang, { name: teacher.name })}
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg bg-slate-100 dark:bg-[#1B2430] hover:bg-slate-200 dark:hover:bg-[#232F3F] border border-slate-300 dark:border-[#293342] text-slate-800 dark:text-[#F0F2F5] font-medium transition-colors cursor-pointer whitespace-nowrap"
            >
              {t('common.cancel', uiLang)}
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-5 py-2 rounded-lg bg-[#6485F5] hover:bg-[#7593F7] disabled:opacity-40 text-white font-semibold border border-[#6485F5]/40 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.14),0_1px_2px_rgba(0,0,0,0.45)] transition-colors cursor-pointer whitespace-nowrap"
            >
              {isSubmitting ? t('teachers.confirming', uiLang) : t('teachers.confirmBooking', uiLang)}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export interface TeacherPaymentRequestAction {
  type: 'enter-room' | 'book-lesson' | 'unlock-only';
  teacher?: PersonalTeacher;
}

interface PersonalTeachersColumnProps {
  teachers: PersonalTeacher[];
  bookings: TeacherLessonBooking[];
  selectedLanguage: LanguageInfo;
  userProfile: UserProfile;
  teacherAccessPasses: TeacherAccessPass[];
  onRequireTeacherPayment: (action: TeacherPaymentRequestAction) => void;
  onStartLessonWithTeacher: (teacher: PersonalTeacher) => void;
  onBookTeacherSession: (booking: TeacherLessonBooking, teacher: PersonalTeacher) => Promise<void> | void;
  onOpenFullTeachersTab: () => void;
}

/**
 * Dedicated Personal Teachers Column rendered alongside Active Language Chat Rooms.
 * Extracted into its own lightweight module so the full PersonalTeachersView lazy-loads on demand.
 */
export const PersonalTeachersColumn: React.FC<PersonalTeachersColumnProps> = ({
  teachers,
  bookings,
  selectedLanguage,
  userProfile,
  teacherAccessPasses,
  onRequireTeacherPayment,
  onStartLessonWithTeacher,
  onBookTeacherSession,
  onOpenFullTeachersTab
}) => {
  const uiLang = userProfile.nativeLanguage;
  const [bookingTeacher, setBookingTeacher] = useState<PersonalTeacher | null>(null);

  const prioritizedTeachers = React.useMemo(() => {
    const matching = filterPersonalTeachers(teachers, { language: selectedLanguage.code });
    const others = filterPersonalTeachers(teachers, {}).filter(
      t => t.languageCode.toLowerCase() !== selectedLanguage.code.toLowerCase()
    );
    return [...matching, ...others].slice(0, 4);
  }, [teachers, selectedLanguage.code]);

  const myUpcomingBookings = React.useMemo(
    () =>
      bookings.filter(
        b => b.status === 'confirmed' && (b.studentId === userProfile.id || b.studentName === userProfile.name)
      ),
    [bookings, userProfile.id, userProfile.name]
  );

  const handleTeacherRoomClick = (teacher: PersonalTeacher) => {
    const teacherStatus = getTeacherAccessStatusForTeacher(teacherAccessPasses, teacher.id);
    if (!teacherStatus.hasActiveAccess) {
      onRequireTeacherPayment({ type: 'enter-room', teacher });
      return;
    }
    onStartLessonWithTeacher(teacher);
  };

  const handleTeacherBookClick = (teacher: PersonalTeacher) => {
    const teacherStatus = getTeacherAccessStatusForTeacher(teacherAccessPasses, teacher.id);
    if (!teacherStatus.hasActiveAccess) {
      onRequireTeacherPayment({ type: 'book-lesson', teacher });
      return;
    }
    setBookingTeacher(teacher);
  };

  return (
    <aside
      aria-label={t('teachers.columnAriaLabel', uiLang)}
      className="rounded-xl bg-white dark:bg-[#161D27] border border-slate-200 dark:border-[#293342] p-5 flex flex-col gap-5 h-fit shadow-xs dark:shadow-none"
    >
      <div className="flex items-start justify-between gap-3 pb-4 border-b border-slate-200 dark:border-[#293342]">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-[#F0F2F5] tracking-tight">
            {t('nav.teachers', uiLang)}
          </h2>
          <p className="text-xs text-slate-600 dark:text-[#9BA6B2] mt-1 leading-relaxed">
            {t('teachers.subtitle', uiLang)}
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenFullTeachersTab}
          className="text-xs font-semibold text-slate-700 dark:text-[#9278D8] hover:text-slate-900 dark:hover:text-[#F0F2F5] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {t('teachers.viewAll', uiLang, { count: teachers.length })}
        </button>
      </div>

      {myUpcomingBookings.length > 0 && (
        <div className="space-y-2.5 pb-4 border-b border-slate-200 dark:border-[#293342]">
          <div className="text-xs font-semibold text-slate-800 dark:text-[#F0F2F5]">
            {t('teachers.scheduledShort', uiLang, { count: myUpcomingBookings.length })}
          </div>
          <div className="space-y-2">
            {myUpcomingBookings.slice(0, 2).map(bk => {
              const matched = teachers.find(tItem => tItem.id === bk.teacherId);
              const bkStatus = getTeacherAccessStatusForTeacher(teacherAccessPasses, bk.teacherId);
              return (
                <div
                  key={bk.id}
                  className="p-3 rounded-lg bg-slate-50 dark:bg-[#10151D] border border-slate-200 dark:border-[#293342] space-y-2"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-slate-900 dark:text-[#F0F2F5] truncate">
                      {bk.flag} {bk.teacherName}
                    </span>
                    <span className="text-emerald-700 dark:text-emerald-400 font-medium whitespace-nowrap shrink-0">
                      {localizeSlotLabel(bk.slotLabel, uiLang)}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-[#9BA6B2] line-clamp-1">{bk.learningGoal}</p>
                  {matched && (
                    <button
                      type="button"
                      onClick={() => handleTeacherRoomClick(matched)}
                      className="w-full flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg bg-[#6485F5] hover:bg-[#7593F7] text-white font-semibold text-xs border border-[#6485F5]/40 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.14),0_1px_2px_rgba(0,0,0,0.45)] transition-colors cursor-pointer whitespace-nowrap"
                    >
                      {!bkStatus.hasActiveAccess && <Lock className="w-3 h-3 shrink-0" />}
                      <span>{t('teachers.joinClassroom', uiLang)}</span>
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="space-y-3.5">
        {prioritizedTeachers.map(teacher => {
          const teacherStatus = getTeacherAccessStatusForTeacher(teacherAccessPasses, teacher.id);
          return (
            <div
              key={teacher.id}
              className="rounded-lg bg-slate-50 dark:bg-[#10151D] border border-slate-200 dark:border-[#293342] hover:border-slate-300 dark:hover:border-[#293342] p-4 space-y-3 transition-colors duration-200"
            >
              <div className="flex items-start gap-3">
                <TeacherAvatar
                  name={teacher.name}
                  avatarUrl={teacher.avatarUrl}
                  sizeClass="w-10 h-10 rounded-lg"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-[#F0F2F5] truncate">{teacher.name}</h3>
                    <span className="text-xs font-semibold text-amber-600 dark:text-amber-300 tabular-nums shrink-0">
                      <span>★ {teacher.rating.toFixed(2)}</span>
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-[#9BA6B2] mt-0.5">
                    <span>{teacher.flag} {localizeLanguageName(teacher.languageName, uiLang)}</span>
                    <span aria-hidden="true"> · </span>
                    <span>{teacher.cefrRange}</span>
                    <span aria-hidden="true"> · </span>
                    <span className="text-emerald-700 dark:text-emerald-400">{localizeAvailability(teacher.availability, uiLang)}</span>
                  </p>
                </div>
              </div>

              <p className="text-xs text-slate-700 dark:text-[#F0F2F5] leading-relaxed line-clamp-2">
                {teacher.lessonFocus}
              </p>

              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="text-slate-600 dark:text-[#9BA6B2] truncate">
                  {teacher.specialties.slice(0, 2).map(s => localizeSpecialty(s, uiLang)).join(' · ')}
                </span>
                {teacherStatus.hasActiveAccess && teacherStatus.expiresAt ? (
                  <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300 font-semibold whitespace-nowrap shrink-0">
                    <CalendarCheck className="w-3 h-3 shrink-0" />
                    <span>{t('teachers.passActiveBadge', uiLang).replace(/₹999/g, `₹${teacherStatus.amountInr}`)}</span>
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => onRequireTeacherPayment({ type: 'unlock-only', teacher })}
                    className="inline-flex items-center gap-1 text-indigo-700 dark:text-[#A5B4FC] hover:underline font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Lock className="w-3 h-3 shrink-0" />
                    <span>
                      {(teacherStatus.isExpired ? t('teachers.passRenewBtn', uiLang) : t('teachers.passUnlockBtn', uiLang)).replace(
                        /₹999/g,
                        `₹${teacherStatus.amountInr}`
                      )}
                    </span>
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => handleTeacherRoomClick(teacher)}
                  aria-label={`${t('teachers.oneOnOneRoom', uiLang)} · ${teacher.name}`}
                  className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-[#6485F5]/10 dark:bg-[#6485F5]/15 hover:bg-[#6485F5] text-indigo-700 dark:text-[#F0F2F5] hover:text-white font-medium text-xs border border-[#6485F5]/35 transition-colors cursor-pointer whitespace-nowrap active:scale-[0.99]"
                >
                  {!teacherStatus.hasActiveAccess && <Lock className="w-3 h-3 shrink-0" />}
                  <span>{t('teachers.oneOnOneRoom', uiLang)}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleTeacherBookClick(teacher)}
                  aria-label={`${t('teachers.bookSlot', uiLang)} · ${teacher.name}`}
                  className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-slate-100 dark:bg-[#1B2430] hover:bg-slate-200 dark:hover:bg-[#232F3F] border border-slate-300 dark:border-[#293342] text-slate-800 dark:text-[#F0F2F5] font-medium text-xs transition-colors cursor-pointer whitespace-nowrap"
                >
                  {!teacherStatus.hasActiveAccess && <Lock className="w-3 h-3 shrink-0" />}
                  <span>{t('teachers.bookSlot', uiLang)}</span>
                </button>
              </div>
            </div>
          );
        })}
      </div>

      <button
        type="button"
        onClick={onOpenFullTeachersTab}
        className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-slate-100 dark:bg-[#1B2430] hover:bg-slate-200 dark:hover:bg-[#232F3F] border border-slate-300 dark:border-[#293342] text-slate-800 dark:text-[#F0F2F5] font-medium text-xs transition-colors cursor-pointer whitespace-nowrap"
      >
        <span>{t('teachers.browseAll', uiLang)}</span>
        <ArrowRight className="w-3.5 h-3.5 shrink-0" />
      </button>

      {bookingTeacher && (
        <BookLessonModal
          teacher={bookingTeacher}
          userProfile={userProfile}
          onClose={() => setBookingTeacher(null)}
          onConfirmBooking={onBookTeacherSession}
        />
      )}
    </aside>
  );
};
