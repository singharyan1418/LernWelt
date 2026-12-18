import React, { useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Calendar,
  CalendarCheck,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Lock,
  Mail,
  Plus,
  Search,
  Send,
  UserCheck,
  Video,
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
  TEACHER_APPLICATION_RECIPIENT_EMAIL,
  TeacherApplicationInput,
  TeacherApplicationSubmitResult,
  buildTeacherApplicationEmailPayload,
  buildTeacherRoomId,
  filterPersonalTeachers,
  validateLessonBookingInput,
  validateTeacherApplicationInput
} from '../../services/personalTeacherService';
import {
  formatTeacherPassDate,
  getTeacherAccessStatusForTeacher,
  getTeacherMonthlyPriceInr
} from '../../services/teacherAccessService';
import {
  localizeAvailability,
  localizeLanguageName,
  localizeSlotLabel,
  localizeTeacherAccessLabel,
  t
} from '../../services/uiLocalization';

function localizeSpecialty(spec: TeacherSpecialty, nativeLanguage?: string | null): string {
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

const SPECIALTY_OPTIONS: TeacherSpecialty[] = [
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

const TeacherAvatar: React.FC<TeacherAvatarProps> = ({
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
 * Direct teacher interaction requires an active ₹999 monthly pass per individual teacher (1 month from payment date).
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

  // Prioritize teachers matching selectedLanguage first, then show top available teachers so column always has 4 rich options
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

interface PersonalTeachersViewProps {
  teachers: PersonalTeacher[];
  bookings: TeacherLessonBooking[];
  selectedLanguage: LanguageInfo;
  supportedLanguages: LanguageInfo[];
  userProfile: UserProfile;
  teacherAccessPasses: TeacherAccessPass[];
  onRequireTeacherPayment: (action: TeacherPaymentRequestAction) => void;
  onStartLessonWithTeacher: (teacher: PersonalTeacher) => void;
  onBookTeacherSession: (booking: TeacherLessonBooking, teacher: PersonalTeacher) => Promise<void> | void;
  onCancelBooking: (bookingId: string) => Promise<void> | void;
  onSubmitTeacherApplication: (input: TeacherApplicationInput) => Promise<TeacherApplicationSubmitResult>;
  onSendApplicationViaGmail?: (applicationId: string) => Promise<TeacherApplicationSubmitResult>;
}

/**
 * Full-page Personal Teachers Directory & 1-on-1 Coaching Hub accessible to every user.
 */
export const PersonalTeachersView: React.FC<PersonalTeachersViewProps> = ({
  teachers,
  bookings,
  selectedLanguage,
  supportedLanguages,
  userProfile,
  teacherAccessPasses,
  onRequireTeacherPayment,
  onStartLessonWithTeacher,
  onBookTeacherSession,
  onCancelBooking,
  onSubmitTeacherApplication,
  onSendApplicationViaGmail
}) => {
  const uiLang = userProfile.nativeLanguage;
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [languageFilter, setLanguageFilter] = useState<string>('all');
  const [specialtyFilter, setSpecialtyFilter] = useState<TeacherSpecialty | 'all'>('all');
  const [bookingTeacher, setBookingTeacher] = useState<PersonalTeacher | null>(null);
  const [showRegisterModal, setShowRegisterModal] = useState<boolean>(false);

  // Apply as Personal Teacher modal state
  const [regName, setRegName] = useState<string>('');
  const [regEmail, setRegEmail] = useState<string>(userProfile.email || '');
  const [regLanguage, setRegLanguage] = useState<string>(selectedLanguage.name);
  const [regCountry, setRegCountry] = useState<string>(userProfile.country || 'Global');
  const [regCefrRange, setRegCefrRange] = useState<string>('A1 – C1');
  const [regSpecialty, setRegSpecialty] = useState<TeacherSpecialty>('Conversation & Fluency');
  const [regCredentials, setRegCredentials] = useState<string>('');
  const [regFocus, setRegFocus] = useState<string>('');
  const [regBio, setRegBio] = useState<string>('');
  const [regError, setRegError] = useState<string | null>(null);
  const [isSubmittingApplication, setIsSubmittingApplication] = useState<boolean>(false);
  const [isSendingGmail, setIsSendingGmail] = useState<boolean>(false);
  const [gmailSendError, setGmailSendError] = useState<string | null>(null);
  const [copiedEmailText, setCopiedEmailText] = useState<boolean>(false);
  const [applicationResult, setApplicationResult] = useState<TeacherApplicationSubmitResult | null>(null);
  const regErrorRef = React.useRef<HTMLDivElement | null>(null);

  const filteredTeachers = React.useMemo(
    () =>
      filterPersonalTeachers(teachers, {
        search: searchQuery,
        language: languageFilter,
        specialty: specialtyFilter
      }),
    [teachers, searchQuery, languageFilter, specialtyFilter]
  );

  const activeBookings = React.useMemo(
    () => bookings.filter(b => b.status === 'confirmed'),
    [bookings]
  );

  const showValidationError = (msg: string) => {
    setRegError(msg);
    requestAnimationFrame(() => {
      regErrorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  };

  const handleOpenApplicationModal = () => {
    setRegError(null);
    setGmailSendError(null);
    setCopiedEmailText(false);
    setIsSubmittingApplication(false);
    setIsSendingGmail(false);
    setApplicationResult(null);
    if (!regEmail && userProfile.email) {
      setRegEmail(userProfile.email);
    }
    if (!regCountry && userProfile.country) {
      setRegCountry(userProfile.country);
    }
    setShowRegisterModal(true);
  };

  const handleCloseApplicationModal = () => {
    setShowRegisterModal(false);
    setRegError(null);
    setGmailSendError(null);
    setCopiedEmailText(false);
    setApplicationResult(null);
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const applicationInput: TeacherApplicationInput = {
      name: regName.trim(),
      applicantEmail: regEmail.trim(),
      languageName: regLanguage,
      country: regCountry.trim() || 'Global',
      cefrRange: regCefrRange,
      specialty: regSpecialty,
      credentials: regCredentials.trim(),
      lessonFocus: regFocus.trim(),
      bio: regBio.trim(),
      applicantUserId: userProfile.id
    };

    const check = validateTeacherApplicationInput(applicationInput);
    if (!check.valid) {
      showValidationError(check.error || 'Please complete all required fields.');
      return;
    }

    setRegError(null);
    setGmailSendError(null);
    setIsSubmittingApplication(true);
    try {
      const result = await onSubmitTeacherApplication(applicationInput);
      setApplicationResult(result);
      setRegName('');
      setRegCredentials('');
      setRegFocus('');
      setRegBio('');
    } catch (err) {
      showValidationError(
        err instanceof Error && err.message
          ? err.message
          : 'Could not send your teacher application right now. Please try again.'
      );
    } finally {
      setIsSubmittingApplication(false);
    }
  };

  const handleSendSavedViaGmail = async () => {
    if (!applicationResult || !onSendApplicationViaGmail) return;
    setGmailSendError(null);
    setIsSendingGmail(true);
    try {
      const updated = await onSendApplicationViaGmail(applicationResult.application.id);
      setApplicationResult(updated);
    } catch (err) {
      setGmailSendError(
        err instanceof Error && err.message
          ? err.message
          : 'Could not complete Gmail sign-in or email dispatch. You can also use Open in Email App or Copy Email Text.'
      );
    } finally {
      setIsSendingGmail(false);
    }
  };

  const handleCopyApplicationEmail = async () => {
    if (!applicationResult) return;
    const payload = buildTeacherApplicationEmailPayload(applicationResult.application);
    const fullText = `To: ${payload.to}\nSubject: ${payload.subject}\n\n${payload.textBody}`;
    try {
      await navigator.clipboard.writeText(fullText);
      setCopiedEmailText(true);
      setTimeout(() => setCopiedEmailText(false), 2500);
    } catch {
      setGmailSendError('Clipboard access was blocked. Please use Open in Email App instead.');
    }
  };

  const handleJoinTeacherClassroom = (teacher: PersonalTeacher) => {
    const teacherStatus = getTeacherAccessStatusForTeacher(teacherAccessPasses, teacher.id);
    if (!teacherStatus.hasActiveAccess) {
      onRequireTeacherPayment({ type: 'enter-room', teacher });
      return;
    }
    onStartLessonWithTeacher(teacher);
  };

  const handleOpenBookingForTeacher = (teacher: PersonalTeacher) => {
    const teacherStatus = getTeacherAccessStatusForTeacher(teacherAccessPasses, teacher.id);
    if (!teacherStatus.hasActiveAccess) {
      onRequireTeacherPayment({ type: 'book-lesson', teacher });
      return;
    }
    setBookingTeacher(teacher);
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-8 w-full min-w-0">
      {/* Header Section */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-5 border-b border-slate-200 dark:border-[#293342]">
        <div className="max-w-2xl">
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-[#F0F2F5] tracking-tight">
            {t('teachers.title', uiLang)}
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-[#9BA6B2] mt-1">
            {t('teachers.subtitle', uiLang)}
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={handleOpenApplicationModal}
            className="flex items-center gap-2 px-4 py-2.5 rounded-lg bg-slate-100 dark:bg-[#1B2430] hover:bg-slate-200 dark:hover:bg-[#232F3F] border border-slate-300 dark:border-[#293342] text-slate-900 dark:text-[#F0F2F5] font-medium text-xs transition-colors cursor-pointer whitespace-nowrap shrink-0 active:scale-[0.99]"
          >
            <Plus className="w-4 h-4 text-slate-700 dark:text-[#6485F5] shrink-0" />
            <span>{t('teachers.registerBtn', uiLang)}</span>
          </button>
        </div>
      </div>

      {/* Scheduled 1-on-1 Personal Teacher Sessions */}
      <section aria-label={t('teachers.upcomingSessions', uiLang)} className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-[#F0F2F5] tracking-tight">
            {t('teachers.upcomingSessions', uiLang)} ({activeBookings.length})
          </h2>
        </div>

        {activeBookings.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {activeBookings.map(bk => {
              const teacherObj = teachers.find(tItem => tItem.id === bk.teacherId);
              const bkAccessStatus = getTeacherAccessStatusForTeacher(teacherAccessPasses, bk.teacherId);
              return (
                <div
                  key={bk.id}
                  className="rounded-xl bg-white dark:bg-[#161D27] border border-slate-200 dark:border-[#293342] p-5 flex flex-col justify-between gap-4 shadow-xs dark:shadow-none"
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <TeacherAvatar
                          name={bk.teacherName}
                          avatarUrl={bk.teacherAvatar}
                          sizeClass="w-10 h-10 rounded-lg"
                        />
                        <div className="min-w-0">
                          <h3 className="text-sm font-semibold text-slate-900 dark:text-[#F0F2F5] truncate">
                            {bk.flag} {bk.teacherName}
                          </h3>
                          <p className="text-xs text-slate-600 dark:text-[#9BA6B2] truncate">
                            <span>{localizeSlotLabel(bk.slotLabel, uiLang)}</span>
                            <span aria-hidden="true"> · </span>
                            <span>{localizeSpecialty(bk.focusArea, uiLang)}</span>
                            <span aria-hidden="true"> · </span>
                            <span className="text-emerald-700 dark:text-emerald-400">{t('teachers.confirmed', uiLang)} · {bk.studentName}</span>
                          </p>
                        </div>
                      </div>
                    </div>

                    <p className="text-xs text-slate-700 dark:text-[#F0F2F5] leading-relaxed">
                      {t('profile.goalLabel', uiLang)} {bk.learningGoal}
                    </p>
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-[#293342]">
                    <button
                      type="button"
                      onClick={() => onCancelBooking(bk.id)}
                      aria-label={`${t('teachers.cancelBooking', uiLang)} · ${bk.teacherName}`}
                      className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-[#1B2430] hover:bg-slate-200 dark:hover:bg-[#232F3F] border border-slate-300 dark:border-[#293342] text-slate-800 dark:text-[#F0F2F5] font-medium text-xs transition-colors cursor-pointer whitespace-nowrap"
                    >
                      {t('teachers.cancelBooking', uiLang)}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (teacherObj) {
                          handleJoinTeacherClassroom(teacherObj);
                        } else {
                          handleJoinTeacherClassroom({
                            id: bk.teacherId,
                            name: bk.teacherName,
                            avatarUrl: bk.teacherAvatar,
                            country: 'Global',
                            flag: bk.flag,
                            languageCode: bk.languageCode,
                            languageName: bk.languageName,
                            alsoSpeaks: ['English'],
                            cefrRange: 'All Levels',
                            specialties: [bk.focusArea],
                            credentials: 'Personal Language Teacher',
                            yearsExperience: 5,
                            rating: 5.0,
                            lessonsCompleted: 20,
                            availability: 'Available Now',
                            nextAvailableSlots: [bk.slotLabel],
                            bio: bk.learningGoal,
                            lessonFocus: bk.learningGoal,
                            accessLabel: `₹${getTeacherMonthlyPriceInr(bk.teacherId)} / Month Pass`
                          });
                        }
                      }}
                      aria-label={`${t('teachers.joinClassroom', uiLang)} · ${bk.teacherName}`}
                      className="flex items-center justify-center gap-1.5 px-4 py-1.5 rounded-lg bg-[#6485F5] hover:bg-[#7593F7] text-white font-semibold text-xs border border-[#6485F5]/40 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.14),0_1px_2px_rgba(0,0,0,0.45)] transition-colors cursor-pointer whitespace-nowrap"
                    >
                      {!bkAccessStatus.hasActiveAccess && <Lock className="w-3.5 h-3.5 shrink-0" />}
                      <span>{t('teachers.joinClassroom', uiLang)}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Filters & Search Toolbar */}
      <section aria-label={t('teachers.allSpecialties', uiLang)} className="space-y-3">
        <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <label htmlFor="teacher-search-input" className="sr-only">
              {t('teachers.searchPlaceholder', uiLang)}
            </label>
            <Search className="w-4 h-4 text-slate-400 dark:text-[#9BA6B2] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id="teacher-search-input"
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('teachers.searchPlaceholder', uiLang)}
              className="w-full bg-white dark:bg-[#10151D] border border-slate-300 dark:border-[#293342] rounded-lg pl-10 pr-4 py-2.5 text-xs text-slate-900 dark:text-[#F0F2F5] placeholder-slate-400 dark:placeholder-[#9BA6B2] focus:outline-none focus:border-[#6485F5] transition-colors"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div>
              <label htmlFor="teacher-language-filter" className="sr-only">
                {t('rooms.allLanguages', uiLang)}
              </label>
              <select
                id="teacher-language-filter"
                value={languageFilter}
                onChange={(e) => setLanguageFilter(e.target.value)}
                className="bg-white dark:bg-[#10151D] border border-slate-300 dark:border-[#293342] text-slate-800 dark:text-[#F0F2F5] text-xs font-medium px-3 py-2.5 rounded-lg focus:outline-none focus:border-[#6485F5] cursor-pointer transition-colors"
              >
                <option value="all" className="bg-white dark:bg-[#161D27] text-slate-900 dark:text-[#F0F2F5]">{t('rooms.allLanguages', uiLang)}</option>
                {supportedLanguages.map(lang => (
                  <option key={lang.code} value={lang.code} className="bg-white dark:bg-[#161D27] text-slate-900 dark:text-[#F0F2F5]">
                    {lang.flag} {localizeLanguageName(lang.name, uiLang)}
                  </option>
                ))}
              </select>
            </div>

          </div>
        </div>

        {/* Specialty Segmented Filter Controls */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
          <button
            type="button"
            onClick={() => setSpecialtyFilter('all')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              specialtyFilter === 'all'
                ? 'bg-[#6485F5] text-white font-semibold'
                : 'bg-slate-100 dark:bg-[#1B2430] text-slate-600 dark:text-[#9BA6B2] hover:text-slate-900 dark:hover:text-[#F0F2F5] border border-slate-200 dark:border-[#293342]'
            }`}
          >
            {t('teachers.allSpecialties', uiLang)}
          </button>
          {SPECIALTY_OPTIONS.map(spec => (
            <button
              key={spec}
              type="button"
              onClick={() => setSpecialtyFilter(spec)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                specialtyFilter === spec
                  ? 'bg-[#6485F5] text-white font-semibold'
                  : 'bg-slate-100 dark:bg-[#1B2430] text-slate-600 dark:text-[#9BA6B2] hover:text-slate-900 dark:hover:text-[#F0F2F5] border border-slate-200 dark:border-[#293342]'
              }`}
            >
              {localizeSpecialty(spec, uiLang)}
            </button>
          ))}
        </div>
      </section>

      {/* Personal Teachers Directory Grid */}
      {filteredTeachers.length === 0 ? (
        <div className="rounded-xl bg-white dark:bg-[#161D27] border border-slate-200 dark:border-[#293342] p-10 text-center space-y-3 shadow-xs dark:shadow-none">
          <p className="text-sm font-semibold text-slate-900 dark:text-[#F0F2F5]">{t('teachers.noTeachersFound', uiLang)}</p>
          <p className="text-xs text-slate-600 dark:text-[#9BA6B2] max-w-md mx-auto">
            {t('teachers.subtitle', uiLang)}
          </p>
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              setLanguageFilter('all');
              setSpecialtyFilter('all');
            }}
            className="px-4 py-2 rounded-lg bg-slate-100 dark:bg-[#1B2430] hover:bg-slate-200 dark:hover:bg-[#232F3F] border border-slate-300 dark:border-[#293342] text-xs font-medium text-slate-900 dark:text-[#F0F2F5] transition-colors cursor-pointer"
          >
            {t('common.resetFilters', uiLang)}
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {filteredTeachers.map(teacher => {
            const teacherStatus = getTeacherAccessStatusForTeacher(teacherAccessPasses, teacher.id);
            return (
              <article
                key={teacher.id}
                data-testid={`teacher-card-${teacher.id}`}
                className="rounded-xl bg-white dark:bg-[#161D27] border border-slate-200 dark:border-[#293342] hover:border-slate-300 dark:hover:border-[#293342] p-6 flex flex-col justify-between gap-5 transition-colors shadow-xs dark:shadow-none"
              >
                <div className="space-y-4">
                  {/* Identity & Unboxed Metadata */}
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex items-start gap-3.5 min-w-0">
                      <TeacherAvatar
                        name={teacher.name}
                        avatarUrl={teacher.avatarUrl}
                        sizeClass="w-12 h-12 rounded-lg"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <h3 className="text-base font-semibold text-slate-900 dark:text-[#F0F2F5] truncate">
                            {teacher.name}
                          </h3>
                          <CheckCircle2
                            className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0"
                            aria-label={t('teachers.verifiedNative', uiLang)}
                          />
                        </div>
                        <p className="text-xs text-slate-600 dark:text-[#9BA6B2] mt-0.5">
                          {teacher.credentials}
                        </p>
                        <p className="text-xs text-slate-600 dark:text-[#9BA6B2] mt-1">
                          <span className="text-slate-800 dark:text-[#F0F2F5]">{teacher.flag} {localizeLanguageName(teacher.languageName, uiLang)}</span>
                          <span aria-hidden="true"> · </span>
                          <span>{teacher.cefrRange}</span>
                          <span aria-hidden="true"> · </span>
                          <span className="tabular-nums">{t('teachers.yearsExp', uiLang, { count: teacher.yearsExperience })}</span>
                          <span aria-hidden="true"> · </span>
                          <span className="text-emerald-700 dark:text-emerald-400">{localizeAvailability(teacher.availability, uiLang)}</span>
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Bio & Teaching Focus */}
                  <p className="text-xs sm:text-sm text-slate-700 dark:text-[#F0F2F5] leading-relaxed">
                    {teacher.bio}
                  </p>

                  <div className="pt-3 border-t border-slate-200 dark:border-[#293342] space-y-1.5 text-xs">
                    <p className="text-slate-800 dark:text-[#F0F2F5]">
                      <span className="text-slate-600 dark:text-[#9BA6B2]">{t('teachers.oneOnOneFocus', uiLang)} </span>
                      {teacher.lessonFocus}
                    </p>
                    <p className="text-slate-600 dark:text-[#9BA6B2]">
                      <span>{t('teachers.specialtiesLabel', uiLang)} {teacher.specialties.map(s => localizeSpecialty(s, uiLang)).join(' · ')}</span>
                      <span aria-hidden="true"> · </span>
                      <span>{t('teachers.speaksLabel', uiLang)} {teacher.alsoSpeaks.map(l => localizeLanguageName(l, uiLang)).join(', ')}</span>
                    </p>
                    <p className="text-slate-600 dark:text-[#9BA6B2]">
                      <span>{t('teachers.nextSlotsLabel', uiLang)} {teacher.nextAvailableSlots.map(s => localizeSlotLabel(s, uiLang)).join(' · ')}</span>
                      <span aria-hidden="true"> · </span>
                      <span className="text-slate-700 dark:text-[#F0F2F5] font-medium">{localizeTeacherAccessLabel(teacher.accessLabel, uiLang)}</span>
                    </p>
                  </div>
                </div>

                {/* Per-Teacher Monthly Unlock Status & Actions */}
                <div className="space-y-3 pt-1">
                  {teacherStatus.hasActiveAccess && teacherStatus.expiresAt ? (
                    <div
                      data-testid={`teacher-unlocked-badge-${teacher.id}`}
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs"
                    >
                      <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700 dark:text-emerald-300">
                        <CalendarCheck className="w-3.5 h-3.5 shrink-0" />
                        <span>{t('teachers.passActiveBadge', uiLang).replace(/₹999/g, `₹${teacherStatus.amountInr}`)}</span>
                      </span>
                      <span className="text-[11px] text-emerald-700 dark:text-emerald-200/90 tabular-nums">
                        {t('teachers.passActiveDesc', uiLang, {
                          expiryDate: formatTeacherPassDate(teacherStatus.expiresAt, uiLang),
                          days: teacherStatus.remainingDays
                        })}
                      </span>
                    </div>
                  ) : (
                    <div
                      data-testid={`teacher-locked-bar-${teacher.id}`}
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#6485F5]/10 border border-[#6485F5]/25 text-xs"
                    >
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-700 dark:text-[#CBD5E1] min-w-0 truncate">
                        <Lock className="w-3.5 h-3.5 text-indigo-600 dark:text-[#A5B4FC] shrink-0" />
                        <span className="truncate">
                          {teacherStatus.isExpired && teacherStatus.expiresAt
                            ? t('teachers.passExpiredDesc', uiLang, {
                                date: formatTeacherPassDate(teacherStatus.expiresAt, uiLang)
                              }).replace(/₹999/g, `₹${teacherStatus.amountInr}`)
                            : t('teachers.passMonthPassLabel', uiLang).replace(/₹999/g, `₹${teacherStatus.amountInr}`)}
                        </span>
                      </span>
                      <button
                        type="button"
                        data-testid={`unlock-teacher-btn-${teacher.id}`}
                        onClick={() => onRequireTeacherPayment({ type: 'unlock-only', teacher })}
                        className="px-2.5 py-1 rounded-md bg-[#6485F5] hover:bg-[#7593F7] text-white font-semibold text-[11px] transition-colors cursor-pointer whitespace-nowrap shrink-0"
                      >
                        {(teacherStatus.isExpired ? t('teachers.passRenewBtn', uiLang) : t('teachers.passUnlockBtn', uiLang)).replace(
                          /₹999/g,
                          `₹${teacherStatus.amountInr}`
                        )}
                      </button>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => handleJoinTeacherClassroom(teacher)}
                      aria-label={`${t('teachers.joinClassroom', uiLang)} · ${teacher.name}`}
                      className="flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-[#6485F5] hover:bg-[#7593F7] text-white font-semibold text-xs border border-[#6485F5]/40 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.14),0_1px_2px_rgba(0,0,0,0.45)] transition-colors cursor-pointer whitespace-nowrap active:scale-[0.99]"
                    >
                      {teacherStatus.hasActiveAccess ? (
                        <Video className="w-4 h-4 shrink-0" />
                      ) : (
                        <Lock className="w-4 h-4 shrink-0" />
                      )}
                      <span>{t('teachers.joinClassroom', uiLang)}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleOpenBookingForTeacher(teacher)}
                      aria-label={`${t('teachers.bookLesson', uiLang)} · ${teacher.name}`}
                      className="flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-slate-100 dark:bg-[#1B2430] hover:bg-slate-200 dark:hover:bg-[#232F3F] border border-slate-300 dark:border-[#293342] text-slate-800 dark:text-[#F0F2F5] font-medium text-xs transition-colors cursor-pointer whitespace-nowrap"
                    >
                      {teacherStatus.hasActiveAccess ? (
                        <Calendar className="w-4 h-4 shrink-0" />
                      ) : (
                        <Lock className="w-4 h-4 shrink-0" />
                      )}
                      <span>{t('teachers.bookLesson', uiLang)}</span>
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Book Lesson Modal */}
      {bookingTeacher && (
        <BookLessonModal
          teacher={bookingTeacher}
          userProfile={userProfile}
          onClose={() => setBookingTeacher(null)}
          onConfirmBooking={onBookTeacherSession}
        />
      )}

      {/* Register as Personal Teacher Modal */}
      {showRegisterModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0D1117]/80 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="register-teacher-modal-title"
        >
          <div className="bg-white dark:bg-[#161D27] border border-slate-200 dark:border-[#293342] rounded-xl max-w-lg w-full p-6 shadow-2xl dark:shadow-[0_24px_64px_rgba(0,0,0,0.7)] space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-[#293342]">
              <div className="flex items-center gap-2">
                <UserCheck className="w-4 h-4 text-indigo-600 dark:text-[#6485F5] shrink-0" />
                <div>
                  <h3 id="register-teacher-modal-title" className="font-semibold text-base text-slate-900 dark:text-[#F0F2F5]">
                    {t('teachers.regModalTitle', uiLang)}
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-[#9BA6B2] mt-0.5">
                    {t('teachers.regModalSub', uiLang)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleCloseApplicationModal}
                className="p-1.5 rounded-lg text-slate-500 dark:text-[#9BA6B2] hover:text-slate-900 dark:hover:text-[#F0F2F5] hover:bg-slate-100 dark:hover:bg-[#1B2430] transition-colors cursor-pointer"
                aria-label={t('common.close', uiLang)}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {applicationResult ? (
              <div className="space-y-4 text-xs" data-testid="teacher-application-confirmation">
                {applicationResult.emailDelivery.sent ? (
                  <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-start gap-3">
                    <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                    <div className="space-y-1.5 min-w-0">
                      <h4 className="font-semibold text-sm text-slate-900 dark:text-[#F0F2F5]">
                        {t('teachers.applicationSentTitle', uiLang)}
                      </h4>
                      <p className="text-slate-700 dark:text-[#C9D1D9] leading-relaxed">
                        {t('teachers.applicationSentAutoDesc', uiLang, { id: applicationResult.application.id })}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-[#9BA6B2] font-mono break-all">
                        {TEACHER_APPLICATION_RECIPIENT_EMAIL} · {applicationResult.application.id}
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-start gap-3">
                    <AlertCircle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                    <div className="space-y-1.5 min-w-0">
                      <h4 className="font-semibold text-sm text-slate-900 dark:text-[#F0F2F5]">
                        {t('teachers.applicationPendingTitle', uiLang)}
                      </h4>
                      <p className="text-slate-700 dark:text-[#C9D1D9] leading-relaxed">
                        {t('teachers.applicationSentQueuedDesc', uiLang, { id: applicationResult.application.id })}
                      </p>
                      {(gmailSendError || applicationResult.emailDelivery.error) && (
                        <p className="text-[11px] text-rose-700 dark:text-rose-300 font-medium">
                          {gmailSendError || applicationResult.emailDelivery.error}
                        </p>
                      )}
                      <p className="text-[11px] text-slate-500 dark:text-[#9BA6B2] font-mono break-all">
                        {TEACHER_APPLICATION_RECIPIENT_EMAIL} · {applicationResult.application.id}
                      </p>
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                  {!applicationResult.emailDelivery.sent && onSendApplicationViaGmail && (
                    <button
                      type="button"
                      onClick={handleSendSavedViaGmail}
                      disabled={isSendingGmail}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#6485F5] hover:bg-[#7593F7] disabled:opacity-60 text-white font-semibold border border-[#6485F5]/40 transition-colors cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {isSendingGmail
                          ? t('teachers.sendingViaGmail', uiLang)
                          : t('teachers.sendViaGmailNow', uiLang)}
                      </span>
                    </button>
                  )}
                  <a
                    href={applicationResult.emailDelivery.mailtoHref}
                    target="_top"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-100 dark:bg-[#1B2430] hover:bg-slate-200 dark:hover:bg-[#232F3F] border border-slate-300 dark:border-[#293342] text-slate-800 dark:text-[#F0F2F5] font-medium transition-colors"
                  >
                    <Mail className="w-3.5 h-3.5 text-indigo-600 dark:text-[#6485F5]" />
                    <span>{t('teachers.openEmailApp', uiLang)}</span>
                    <ExternalLink className="w-3 h-3 opacity-75" />
                  </a>
                  <button
                    type="button"
                    onClick={handleCopyApplicationEmail}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-100 dark:bg-[#1B2430] hover:bg-slate-200 dark:hover:bg-[#232F3F] border border-slate-300 dark:border-[#293342] text-slate-800 dark:text-[#F0F2F5] font-medium transition-colors cursor-pointer"
                  >
                    {copiedEmailText ? (
                      <Check className="w-3.5 h-3.5 text-emerald-500" />
                    ) : (
                      <Copy className="w-3.5 h-3.5 text-slate-500 dark:text-[#9BA6B2]" />
                    )}
                    <span>
                      {copiedEmailText
                        ? t('teachers.copiedEmailDetails', uiLang)
                        : t('teachers.copyEmailDetails', uiLang)}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={handleCloseApplicationModal}
                    className="px-4 py-2 rounded-lg bg-slate-100 dark:bg-[#1B2430] hover:bg-slate-200 dark:hover:bg-[#232F3F] border border-slate-300 dark:border-[#293342] text-slate-800 dark:text-[#F0F2F5] font-semibold transition-colors cursor-pointer"
                  >
                    {t('common.close', uiLang)}
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleRegisterSubmit} noValidate className="space-y-4 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="reg-teacher-name" className="block text-slate-700 dark:text-[#F0F2F5] font-medium mb-1.5">
                      {t('teachers.regName', uiLang)}
                    </label>
                    <input
                      id="reg-teacher-name"
                      type="text"
                      value={regName}
                      onChange={(e) => setRegName(e.target.value)}
                      placeholder="e.g. Prof. Elena Rostova"
                      className="w-full bg-slate-50 dark:bg-[#10151D] border border-slate-300 dark:border-[#293342] rounded-lg px-3 py-2.5 text-slate-900 dark:text-[#F0F2F5] placeholder-slate-400 dark:placeholder-[#9BA6B2] focus:outline-none focus:border-[#6485F5] transition-colors"
                    />
                  </div>

                  <div>
                    <label htmlFor="reg-teacher-email" className="block text-slate-700 dark:text-[#F0F2F5] font-medium mb-1.5">
                      {t('teachers.regEmail', uiLang)}
                    </label>
                    <input
                      id="reg-teacher-email"
                      type="email"
                      value={regEmail}
                      onChange={(e) => setRegEmail(e.target.value)}
                      placeholder={t('teachers.regEmailPlaceholder', uiLang)}
                      className="w-full bg-slate-50 dark:bg-[#10151D] border border-slate-300 dark:border-[#293342] rounded-lg px-3 py-2.5 text-slate-900 dark:text-[#F0F2F5] placeholder-slate-400 dark:placeholder-[#9BA6B2] focus:outline-none focus:border-[#6485F5] transition-colors"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="reg-teacher-lang" className="block text-slate-700 dark:text-[#F0F2F5] font-medium mb-1.5">
                      {t('teachers.regLang', uiLang)}
                    </label>
                    <select
                      id="reg-teacher-lang"
                      value={regLanguage}
                      onChange={(e) => setRegLanguage(e.target.value)}
                      className="w-full bg-slate-50 dark:bg-[#10151D] border border-slate-300 dark:border-[#293342] rounded-lg px-3 py-2.5 text-slate-900 dark:text-[#F0F2F5] focus:outline-none focus:border-[#6485F5] transition-colors"
                    >
                      {supportedLanguages.map(lang => (
                        <option key={lang.code} value={lang.name} className="bg-white dark:bg-[#161D27] text-slate-900 dark:text-[#F0F2F5]">
                          {lang.flag} {localizeLanguageName(lang.name, uiLang)}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="reg-teacher-country" className="block text-slate-700 dark:text-[#F0F2F5] font-medium mb-1.5">
                      {t('teachers.regCountry', uiLang)}
                    </label>
                    <input
                      id="reg-teacher-country"
                      type="text"
                      value={regCountry}
                      onChange={(e) => setRegCountry(e.target.value)}
                      placeholder={t('profile.countryPlaceholder', uiLang)}
                      className="w-full bg-slate-50 dark:bg-[#10151D] border border-slate-300 dark:border-[#293342] rounded-lg px-3 py-2.5 text-slate-900 dark:text-[#F0F2F5] placeholder-slate-400 dark:placeholder-[#9BA6B2] focus:outline-none focus:border-[#6485F5] transition-colors"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="reg-teacher-cefr" className="block text-slate-700 dark:text-[#F0F2F5] font-medium mb-1.5">
                      {t('teachers.cefrRange', uiLang)}
                    </label>
                    <select
                      id="reg-teacher-cefr"
                      value={regCefrRange}
                      onChange={(e) => setRegCefrRange(e.target.value)}
                      className="w-full bg-slate-50 dark:bg-[#10151D] border border-slate-300 dark:border-[#293342] rounded-lg px-3 py-2.5 text-slate-900 dark:text-[#F0F2F5] focus:outline-none focus:border-[#6485F5] transition-colors"
                    >
                      <option value="A1 – C2" className="bg-white dark:bg-[#161D27] text-slate-900 dark:text-[#F0F2F5]">A1 – C2</option>
                      <option value="A1 – B2" className="bg-white dark:bg-[#161D27] text-slate-900 dark:text-[#F0F2F5]">A1 – B2</option>
                      <option value="B1 – C2" className="bg-white dark:bg-[#161D27] text-slate-900 dark:text-[#F0F2F5]">B1 – C2</option>
                    </select>
                  </div>

                  <div>
                    <label htmlFor="reg-teacher-specialty" className="block text-slate-700 dark:text-[#F0F2F5] font-medium mb-1.5">
                      {t('teachers.regSpecialty', uiLang)}
                    </label>
                    <select
                      id="reg-teacher-specialty"
                      value={regSpecialty}
                      onChange={(e) => setRegSpecialty(e.target.value as TeacherSpecialty)}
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
                  <label htmlFor="reg-teacher-credentials" className="block text-slate-700 dark:text-[#F0F2F5] font-medium mb-1.5">
                    {t('teachers.regCredentials', uiLang)}
                  </label>
                  <input
                    id="reg-teacher-credentials"
                    type="text"
                    value={regCredentials}
                    onChange={(e) => setRegCredentials(e.target.value)}
                    placeholder="e.g. Goethe / DELE / IELTS · 6 Years Coaching"
                    className="w-full bg-slate-50 dark:bg-[#10151D] border border-slate-300 dark:border-[#293342] rounded-lg px-3 py-2.5 text-slate-900 dark:text-[#F0F2F5] placeholder-slate-400 dark:placeholder-[#9BA6B2] focus:outline-none focus:border-[#6485F5] transition-colors"
                  />
                </div>

                <div>
                  <label htmlFor="reg-teacher-focus" className="block text-slate-700 dark:text-[#F0F2F5] font-medium mb-1.5">
                    {t('teachers.regFocus', uiLang)}
                  </label>
                  <input
                    id="reg-teacher-focus"
                    type="text"
                    value={regFocus}
                    onChange={(e) => setRegFocus(e.target.value)}
                    placeholder={t('teachers.regFocus', uiLang)}
                    className="w-full bg-slate-50 dark:bg-[#10151D] border border-slate-300 dark:border-[#293342] rounded-lg px-3 py-2.5 text-slate-900 dark:text-[#F0F2F5] placeholder-slate-400 dark:placeholder-[#9BA6B2] focus:outline-none focus:border-[#6485F5] transition-colors"
                  />
                </div>

                <div>
                  <label htmlFor="reg-teacher-bio" className="block text-slate-700 dark:text-[#F0F2F5] font-medium mb-1.5">
                    {t('teachers.regBio', uiLang)}
                  </label>
                  <textarea
                    id="reg-teacher-bio"
                    rows={3}
                    value={regBio}
                    onChange={(e) => setRegBio(e.target.value)}
                    placeholder={t('teachers.regBio', uiLang)}
                    className="w-full bg-slate-50 dark:bg-[#10151D] border border-slate-300 dark:border-[#293342] rounded-lg px-3 py-2.5 text-slate-900 dark:text-[#F0F2F5] placeholder-slate-400 dark:placeholder-[#9BA6B2] focus:outline-none focus:border-[#6485F5] resize-none transition-colors"
                  />
                </div>

                {regError && (
                  <div
                    ref={regErrorRef}
                    role="alert"
                    className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs font-medium"
                  >
                    {regError}
                  </div>
                )}

                <div className="flex items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={handleCloseApplicationModal}
                    className="px-4 py-2 rounded-lg bg-slate-100 dark:bg-[#1B2430] hover:bg-slate-200 dark:hover:bg-[#232F3F] border border-slate-300 dark:border-[#293342] text-slate-800 dark:text-[#F0F2F5] font-medium transition-colors cursor-pointer"
                  >
                    {t('common.cancel', uiLang)}
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmittingApplication}
                    className="px-5 py-2 rounded-lg bg-[#6485F5] hover:bg-[#7593F7] disabled:opacity-60 text-white font-semibold border border-[#6485F5]/40 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.14),0_1px_2px_rgba(0,0,0,0.45)] transition-colors cursor-pointer"
                  >
                    {isSubmittingApplication
                      ? t('teachers.submittingApplication', uiLang)
                      : t('teachers.submitApplication', uiLang)}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
