import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  deriveDisplayNameFromEmail,
  maskEmailAddress,
  normalizeEmail,
  validateCredentialsInput,
  validateOtpCodeFormat
} from './authValidation';

export interface StoredTargetLanguage {
  language: string;
  level: string;
  goal: string;
}

export interface StoredAccountRecord {
  userId: string;
  email: string;
  name: string;
  nativeLanguage?: string;
  bio?: string;
  country?: string;
  timezone?: string;
  avatarUrl?: string;
  passwordSalt: string;
  passwordHash: string;
  verifiedId: string;
  isVerified: boolean;
  targetLanguageCode: string;
  level: string;
  targetLanguages?: StoredTargetLanguage[];
  learningStats?: Record<string, any>;
  createdAt: number;
  lastVerifiedAt: number | null;
}

export interface PendingOtpChallenge {
  challengeId: string;
  email: string;
  name: string;
  nativeLanguage?: string;
  bio?: string;
  otpCode: string;
  createdAt: number;
  expiresAt: number;
  attempts: number;
  maxAttempts: number;
  targetLanguageCode: string;
  level: string;
  accountExisted: boolean;
  purpose: 'signin' | 'create-profile' | 'profile-update';
  profileUserId?: string;
}

export interface Step1AuthOutcome {
  ok: boolean;
  status: number;
  error?: string;
  challengeId?: string;
  email?: string;
  name?: string;
  maskedEmail?: string;
  expiresAt?: number;
  otpCodeForDelivery?: string;
  accountExisted?: boolean;
  purpose?: 'signin' | 'create-profile' | 'profile-update';
}

export interface LinkedAccountSummary {
  userId: string;
  verifiedId: string;
  email: string;
  name: string;
  nativeLanguage?: string;
  targetLanguageCode: string;
  level: string;
  createdAt: number;
  lastVerifiedAt: number | null;
}

export interface Step2OtpOutcome {
  ok: boolean;
  status: number;
  error?: string;
  requiresProfileSelection?: boolean;
  matchingProfiles?: LinkedAccountSummary[];
  verifiedAccount?: {
    userId: string;
    email: string;
    name: string;
    nativeLanguage?: string;
    bio?: string;
    country?: string;
    timezone?: string;
    avatarUrl?: string;
    verifiedId: string;
    isVerified: true;
    targetLanguageCode: string;
    level: string;
    targetLanguages?: StoredTargetLanguage[];
    learningStats?: Record<string, any>;
    verifiedAt: number;
    sessionToken: string;
  };
}

const OTP_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MAX_OTP_ATTEMPTS = 5;

export function hashPasswordScrypt(password: string, saltHex?: string): { salt: string; hash: string } {
  const salt = saltHex || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash: derived };
}

export function verifyPasswordScrypt(password: string, saltHex: string, expectedHashHex: string): boolean {
  try {
    const candidateHex = crypto.scryptSync(password, saltHex, 64).toString('hex');
    const a = Buffer.from(candidateHex, 'hex');
    const b = Buffer.from(expectedHashHex, 'hex');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export function generateSixDigitOtp(): string {
  return String(crypto.randomInt(100000, 1000000));
}

export function generateVerifiedLearnerId(email: string): string {
  const digest = crypto.createHash('sha256').update(normalizeEmail(email)).digest('hex').slice(0, 6).toUpperCase();
  return `LW-ID-${digest}`;
}

export class ServerAuthManager {
  private accountsById = new Map<string, StoredAccountRecord>();
  private challenges = new Map<string, PendingOtpChallenge>();
  private activeSessions = new Map<string, { userId: string; email: string }>(); // sessionToken -> { userId, email }
  private verifiedUserIds = new Map<string, { verifiedId: string; email: string; name: string; verifiedAt: number }>();
  private persistFilePath: string | null;

  constructor(options?: { persistFilePath?: string | null; seedDemoAccount?: boolean }) {
    this.persistFilePath = options?.persistFilePath ?? null;
    this.loadFromDisk();

    const demoPassword = process.env.DEMO_ACCOUNT_PASSWORD?.trim();
    const allowDemoSeed =
      options?.seedDemoAccount === true &&
      process.env.NODE_ENV !== 'production' &&
      Boolean(demoPassword && demoPassword.length >= 8);

    if (allowDemoSeed && demoPassword) {
      const demoSeeds = [
        { userId: 'usr_alex_rivera', email: 'alex.rivera@lernwelt.io', name: 'Alex Rivera' },
        { userId: 'usr_alex_gmail', email: 'alex.rivera@gmail.com', name: 'Alex Rivera' }
      ];
      for (const seedInfo of demoSeeds) {
        if (!this.accountsById.has(seedInfo.userId)) {
          const { salt, hash } = hashPasswordScrypt(demoPassword);
          const seeded: StoredAccountRecord = {
            userId: seedInfo.userId,
            email: seedInfo.email,
            name: seedInfo.name,
            nativeLanguage: 'English',
            passwordSalt: salt,
            passwordHash: hash,
            verifiedId: this.generateUniqueVerifiedId(seedInfo.email),
            isVerified: true,
            targetLanguageCode: 'de',
            level: 'B1',
            createdAt: Date.now(),
            lastVerifiedAt: Date.now()
          };
          this.accountsById.set(seeded.userId, seeded);
          this.verifiedUserIds.set(seeded.userId, {
            verifiedId: seeded.verifiedId,
            email: seeded.email,
            name: seeded.name,
            verifiedAt: Date.now()
          });
        }
      }
    }
  }

  private generateUniqueUserId(email: string): string {
    const cleanEmail = normalizeEmail(email);
    const deterministic = `usr_${crypto.createHash('sha256').update(cleanEmail).digest('hex').slice(0, 10)}`;
    if (!this.accountsById.has(deterministic)) {
      return deterministic;
    }
    let candidate = '';
    do {
      candidate = `usr_${crypto.randomBytes(6).toString('hex')}`;
    } while (this.accountsById.has(candidate));
    return candidate;
  }

  private generateUniqueVerifiedId(email: string): string {
    const usedIds = new Set<string>();
    for (const acc of this.accountsById.values()) {
      if (acc.verifiedId) usedIds.add(acc.verifiedId.toUpperCase());
    }
    for (const v of this.verifiedUserIds.values()) {
      if (v.verifiedId) usedIds.add(v.verifiedId.toUpperCase());
    }

    const baseCandidate = generateVerifiedLearnerId(email);
    if (!usedIds.has(baseCandidate.toUpperCase())) {
      return baseCandidate;
    }

    let candidate = '';
    do {
      candidate = `LW-ID-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    } while (usedIds.has(candidate));
    return candidate;
  }

  private toLinkedAccountSummary(acc: StoredAccountRecord): LinkedAccountSummary {
    return {
      userId: acc.userId,
      verifiedId: acc.verifiedId,
      email: acc.email,
      name: acc.name,
      nativeLanguage: acc.nativeLanguage,
      targetLanguageCode: acc.targetLanguageCode,
      level: acc.level,
      createdAt: acc.createdAt,
      lastVerifiedAt: acc.lastVerifiedAt
    };
  }

  private buildVerifiedResponse(account: StoredAccountRecord, now: number): Step2OtpOutcome {
    const sessionToken = `sess_${crypto.randomBytes(18).toString('hex')}`;
    this.activeSessions.set(sessionToken, {
      userId: account.userId,
      email: account.email
    });
    this.verifiedUserIds.set(account.userId, {
      verifiedId: account.verifiedId,
      email: account.email,
      name: account.name,
      verifiedAt: now
    });

    return {
      ok: true,
      status: 200,
      verifiedAccount: {
        userId: account.userId,
        email: account.email,
        name: account.name,
        nativeLanguage: account.nativeLanguage,
        bio: account.bio,
        country: account.country,
        timezone: account.timezone,
        avatarUrl: account.avatarUrl,
        verifiedId: account.verifiedId,
        isVerified: true,
        targetLanguageCode: account.targetLanguageCode,
        level: account.level,
        targetLanguages: account.targetLanguages,
        learningStats: account.learningStats,
        verifiedAt: now,
        sessionToken
      }
    };
  }

  private loadFromDisk() {
    if (!this.persistFilePath) return;
    try {
      if (fs.existsSync(this.persistFilePath)) {
        const raw = fs.readFileSync(this.persistFilePath, 'utf8');
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed?.accounts)) {
          for (const acc of parsed.accounts) {
            if (acc && acc.email && acc.passwordHash && acc.passwordSalt) {
              const cleanEmail = normalizeEmail(acc.email);
              const uid = String(acc.userId || '').trim() || this.generateUniqueUserId(cleanEmail);
              const normalizedAcc: StoredAccountRecord = {
                ...acc,
                userId: uid,
                email: cleanEmail
              };
              this.accountsById.set(uid, normalizedAcc);
              if (normalizedAcc.isVerified && normalizedAcc.verifiedId) {
                this.verifiedUserIds.set(uid, {
                  verifiedId: normalizedAcc.verifiedId,
                  email: cleanEmail,
                  name: normalizedAcc.name,
                  verifiedAt: normalizedAcc.lastVerifiedAt || Date.now()
                });
              }
            }
          }
        }
      }
    } catch {
      // Ignore disk hydration issues in ephemeral containers
    }
  }

  private saveToDisk() {
    if (!this.persistFilePath) return;
    try {
      const dir = path.dirname(this.persistFilePath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      fs.writeFileSync(
        this.persistFilePath,
        JSON.stringify({ accounts: Array.from(this.accountsById.values()) }, null, 2),
        'utf8'
      );
    } catch {
      // Ignore write failures in read-only sandboxes
    }
  }

  /**
   * Step 1: Verify Gmail/Email + Password before issuing a 6-digit OTP challenge.
   */
  public verifyCredentialsAndIssueOtp(params: {
    email: string;
    password: string;
    mode: 'signin' | 'signup';
    name?: string;
    nativeLanguage?: string;
    bio?: string;
    targetLanguageCode?: string;
    level?: string;
    now?: number;
  }): Step1AuthOutcome {
    const now = params.now ?? Date.now();
    const validation = validateCredentialsInput({
      email: params.email,
      password: params.password,
      mode: params.mode,
      name: params.name
    });

    if (!validation.valid) {
      return {
        ok: false,
        status: 400,
        error: validation.error
      };
    }

    const email = validation.normalizedEmail;
    const existing = this.getAccountByEmail(email);
    let resolvedName = String(params.name || '').trim() || deriveDisplayNameFromEmail(email);
    const cleanNativeLang = String(params.nativeLanguage || '').trim() || undefined;
    const cleanBio = String(params.bio || '').trim() || undefined;

    if (existing && params.mode === 'signin') {
      const passwordMatches = verifyPasswordScrypt(
        params.password,
        existing.passwordSalt,
        existing.passwordHash
      );
      if (!passwordMatches) {
        return {
          ok: false,
          status: 401,
          error: 'Incorrect password for this email address. Please enter the correct password to receive your OTP.'
        };
      }
      resolvedName = String(params.name || '').trim() || existing.name;
      if (params.targetLanguageCode) existing.targetLanguageCode = params.targetLanguageCode;
      if (params.level) existing.level = params.level;
      if (cleanNativeLang) existing.nativeLanguage = cleanNativeLang;
      if (cleanBio) existing.bio = cleanBio;
    } else {
      const { salt, hash } = hashPasswordScrypt(params.password);
      const userId = this.generateUniqueUserId(email);
      const created: StoredAccountRecord = {
        userId,
        email,
        name: resolvedName,
        nativeLanguage: cleanNativeLang,
        bio: cleanBio,
        passwordSalt: salt,
        passwordHash: hash,
        verifiedId: this.generateUniqueVerifiedId(email),
        isVerified: false,
        targetLanguageCode: params.targetLanguageCode || 'de',
        level: params.level || 'B1',
        createdAt: now,
        lastVerifiedAt: null
      };
      this.accountsById.set(created.userId, created);
      this.saveToDisk();
    }

    // Invalidate any older login/signup challenges for this email so only the newest OTP is active
    for (const [cid, ch] of this.challenges.entries()) {
      if (ch.email === email && ch.purpose !== 'profile-update') {
        this.challenges.delete(cid);
      }
    }

    const challengeId = `otp_${crypto.randomBytes(12).toString('hex')}`;
    const otpCode = generateSixDigitOtp();
    const expiresAt = now + OTP_TTL_MS;
    const purpose: 'signin' | 'create-profile' =
      params.mode === 'signup' ? 'create-profile' : 'signin';

    this.challenges.set(challengeId, {
      challengeId,
      email,
      name: resolvedName,
      nativeLanguage: cleanNativeLang || existing?.nativeLanguage,
      bio: cleanBio || existing?.bio,
      otpCode,
      createdAt: now,
      expiresAt,
      attempts: 0,
      maxAttempts: MAX_OTP_ATTEMPTS,
      targetLanguageCode: params.targetLanguageCode || existing?.targetLanguageCode || 'de',
      level: params.level || existing?.level || 'B1',
      accountExisted: Boolean(existing),
      purpose
    });

    return {
      ok: true,
      status: 200,
      challengeId,
      email,
      name: resolvedName,
      maskedEmail: maskEmailAddress(email),
      expiresAt,
      otpCodeForDelivery: otpCode,
      accountExisted: Boolean(existing),
      purpose
    };
  }

  /**
   * Issues a 6-digit OTP specifically for creating/updating a user's profile & Gmail address inside ProfileView.
   */
  public issueProfileEmailOtp(params: {
    userId: string;
    email: string;
    name?: string;
    nativeLanguage?: string;
    bio?: string;
    targetLanguageCode?: string;
    level?: string;
    now?: number;
  }): Step1AuthOutcome {
    const now = params.now ?? Date.now();
    const email = normalizeEmail(params.email);
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      return {
        ok: false,
        status: 400,
        error: 'Please enter a valid Gmail address (for example, yourname@gmail.com).'
      };
    }

    const cleanName = String(params.name || '').trim() || deriveDisplayNameFromEmail(email);
    if (cleanName.length < 2) {
      return {
        ok: false,
        status: 400,
        error: 'Display name must be at least 2 characters.'
      };
    }

    for (const [cid, ch] of this.challenges.entries()) {
      if (ch.email === email && ch.purpose === 'profile-update') {
        this.challenges.delete(cid);
      }
    }

    const challengeId = `otp_prof_${crypto.randomBytes(12).toString('hex')}`;
    const otpCode = generateSixDigitOtp();
    const expiresAt = now + OTP_TTL_MS;

    this.challenges.set(challengeId, {
      challengeId,
      email,
      name: cleanName,
      nativeLanguage: String(params.nativeLanguage || '').trim() || undefined,
      bio: String(params.bio || '').trim() || undefined,
      otpCode,
      createdAt: now,
      expiresAt,
      attempts: 0,
      maxAttempts: MAX_OTP_ATTEMPTS,
      targetLanguageCode: params.targetLanguageCode || 'de',
      level: params.level || 'B1',
      accountExisted: this.getAccountsByEmail(email).length > 0,
      purpose: 'profile-update',
      profileUserId: String(params.userId || '').trim() || `usr_${crypto.randomBytes(5).toString('hex')}`
    });

    return {
      ok: true,
      status: 200,
      challengeId,
      email,
      name: cleanName,
      maskedEmail: maskEmailAddress(email),
      expiresAt,
      otpCodeForDelivery: otpCode,
      accountExisted: this.getAccountsByEmail(email).length > 0,
      purpose: 'profile-update'
    };
  }

  public getActiveChallengeForDispatch(params: {
    challengeId: string;
    email: string;
    now?: number;
  }): PendingOtpChallenge | null {
    const now = params.now ?? Date.now();
    const cleanEmail = normalizeEmail(params.email);
    const ch = this.challenges.get(params.challengeId);
    if (!ch || ch.email !== cleanEmail || now > ch.expiresAt) {
      return null;
    }
    return ch;
  }

  public resendOtp(params: { challengeId: string; email: string; now?: number }): Step1AuthOutcome {
    const now = params.now ?? Date.now();
    const email = normalizeEmail(params.email);
    const existingChallenge = this.challenges.get(params.challengeId);

    if (!existingChallenge || existingChallenge.email !== email) {
      return {
        ok: false,
        status: 400,
        error: 'Your verification session expired. Please request a new OTP.'
      };
    }

    const freshOtp = generateSixDigitOtp();
    const expiresAt = now + OTP_TTL_MS;
    existingChallenge.otpCode = freshOtp;
    existingChallenge.expiresAt = expiresAt;
    existingChallenge.attempts = 0;

    return {
      ok: true,
      status: 200,
      challengeId: existingChallenge.challengeId,
      email,
      name: existingChallenge.name,
      maskedEmail: maskEmailAddress(email),
      expiresAt,
      otpCodeForDelivery: freshOtp,
      accountExisted: existingChallenge.accountExisted,
      purpose: existingChallenge.purpose
    };
  }

  /**
   * Step 2: Verify the 6-digit OTP sent to the user's Gmail address.
   * Grants entry / profile update and Verified ID status ONLY when the exact 6-digit OTP matches before expiry.
   */
  public verifyEmailOtp(params: {
    challengeId: string;
    email: string;
    otp: string;
    now?: number;
  }): Step2OtpOutcome {
    const now = params.now ?? Date.now();
    const formatCheck = validateOtpCodeFormat(params.otp);
    if (!formatCheck.valid) {
      return {
        ok: false,
        status: 400,
        error: formatCheck.error
      };
    }

    const email = normalizeEmail(params.email);
    const challenge = this.challenges.get(params.challengeId);
    if (!challenge || challenge.email !== email) {
      return {
        ok: false,
        status: 400,
        error: 'Verification challenge not found or expired. Please request a new OTP.'
      };
    }

    if (now > challenge.expiresAt) {
      this.challenges.delete(params.challengeId);
      return {
        ok: false,
        status: 400,
        error: 'This OTP has expired. Click "Resend OTP" to receive a new 6-digit code.'
      };
    }

    if (challenge.attempts >= challenge.maxAttempts) {
      this.challenges.delete(params.challengeId);
      return {
        ok: false,
        status: 429,
        error: 'Too many incorrect OTP attempts. Please click "Resend OTP" or try again.'
      };
    }

    const a = Buffer.from(formatCheck.cleanOtp, 'utf8');
    const b = Buffer.from(challenge.otpCode, 'utf8');
    const matches = a.length === b.length && crypto.timingSafeEqual(a, b);

    if (!matches) {
      challenge.attempts += 1;
      const remaining = Math.max(0, challenge.maxAttempts - challenge.attempts);
      return {
        ok: false,
        status: 401,
        error:
          remaining > 0
            ? `Invalid OTP code. Please check the 6-digit code sent to ${email} (${remaining} attempts left).`
            : 'Invalid OTP code. Maximum attempts reached—please resend a fresh OTP.'
      };
    }

    // OTP matched!
    this.challenges.delete(params.challengeId);

    if (challenge.purpose === 'profile-update') {
      const userId =
        challenge.profileUserId || this.generateUniqueUserId(email);
      const existingAcc = this.accountsById.get(userId);
      const verifiedId = existingAcc?.verifiedId || this.generateUniqueVerifiedId(email);
      if (existingAcc) {
        existingAcc.email = email;
        existingAcc.isVerified = true;
        existingAcc.lastVerifiedAt = now;
        existingAcc.name = challenge.name || existingAcc.name;
        if (challenge.nativeLanguage) existingAcc.nativeLanguage = challenge.nativeLanguage;
        if (challenge.bio) existingAcc.bio = challenge.bio;
        this.saveToDisk();
      }

      const sessionToken = `sess_${crypto.randomBytes(18).toString('hex')}`;
      this.activeSessions.set(sessionToken, { userId, email });
      this.verifiedUserIds.set(userId, {
        verifiedId,
        email,
        name: challenge.name,
        verifiedAt: now
      });

      return {
        ok: true,
        status: 200,
        verifiedAccount: {
          userId,
          email,
          name: challenge.name,
          nativeLanguage: challenge.nativeLanguage,
          bio: challenge.bio,
          verifiedId,
          isVerified: true,
          targetLanguageCode: challenge.targetLanguageCode,
          level: challenge.level,
          verifiedAt: now,
          sessionToken
        }
      };
    }

    const account = this.getAccountByEmail(email);
    if (!account) {
      return {
        ok: false,
        status: 400,
        error: 'Account record missing. Please verify your email and password again.'
      };
    }

    account.isVerified = true;
    account.lastVerifiedAt = now;
    account.name = challenge.name || account.name;
    if (challenge.nativeLanguage) account.nativeLanguage = challenge.nativeLanguage;
    if (challenge.bio) account.bio = challenge.bio;
    this.saveToDisk();

    return this.buildVerifiedResponse(account, now);
  }

  public getAccountById(userId: string): StoredAccountRecord | null {
    const cleanId = String(userId || '').trim();
    if (!cleanId) return null;
    return this.accountsById.get(cleanId) || null;
  }

  public getAccountsByEmail(email: string): StoredAccountRecord[] {
    const cleanEmail = normalizeEmail(email);
    if (!cleanEmail) return [];
    const matched: StoredAccountRecord[] = [];
    for (const acc of this.accountsById.values()) {
      if (acc.email === cleanEmail) {
        matched.push(acc);
      }
    }
    matched.sort((a, b) => (b.lastVerifiedAt || b.createdAt) - (a.lastVerifiedAt || a.createdAt));
    return matched;
  }

  public getAccountByEmail(email: string): StoredAccountRecord | null {
    return this.getAccountsByEmail(email)[0] || null;
  }

  public getSessionInfo(sessionToken?: string | null): { userId: string; email: string } | null {
    const token = String(sessionToken || '').trim();
    if (!token) return null;
    return this.activeSessions.get(token) || null;
  }

  public getLinkedProfilesForSession(sessionToken: string): {
    ok: boolean;
    status: number;
    error?: string;
    profiles?: LinkedAccountSummary[];
  } {
    const sess = this.getSessionInfo(sessionToken);
    if (!sess) {
      return {
        ok: false,
        status: 401,
        error: 'Active session expired. Please sign in to manage your Learner IDs.'
      };
    }
    const profiles = this.getAccountsByEmail(sess.email).map((acc) => this.toLinkedAccountSummary(acc));
    return {
      ok: true,
      status: 200,
      profiles
    };
  }

  public switchProfileWithSession(sessionToken: string, targetUserId: string, now: number = Date.now()): Step2OtpOutcome {
    const sess = this.getSessionInfo(sessionToken);
    if (!sess) {
      return {
        ok: false,
        status: 401,
        error: 'Active session expired. Please sign in to switch Learner IDs.'
      };
    }
    const targetAcc = this.getAccountById(targetUserId);
    if (!targetAcc || targetAcc.email !== sess.email) {
      return {
        ok: false,
        status: 403,
        error: 'You can only switch to Learner IDs linked to your signed-in email address.'
      };
    }
    targetAcc.isVerified = true;
    targetAcc.lastVerifiedAt = now;
    this.saveToDisk();
    return this.buildVerifiedResponse(targetAcc, now);
  }

  public hydrateAccountFromDbRow(row: {
    uid?: string;
    email: string;
    displayName?: string | null;
    nativeLanguage?: string | null;
    targetLanguageCode?: string | null;
    cefrLevel?: string | null;
    targetLanguagesJson?: string | null;
    bio?: string | null;
    country?: string | null;
    timezone?: string | null;
  }): StoredAccountRecord | null {
    const cleanEmail = normalizeEmail(row.email || '');
    if (!cleanEmail) return null;

    let parsedTargets: StoredTargetLanguage[] | undefined;
    if (row.targetLanguagesJson) {
      try {
        const parsed = JSON.parse(row.targetLanguagesJson);
        if (Array.isArray(parsed) && parsed.length > 0) {
          parsedTargets = parsed;
        }
      } catch {}
    }

    const cleanUid = String(row.uid || '').trim();
    const existing = cleanUid
      ? this.accountsById.get(cleanUid)
      : this.getAccountByEmail(cleanEmail);

    if (existing) {
      if (!existing.nativeLanguage && row.nativeLanguage) existing.nativeLanguage = row.nativeLanguage;
      if (!existing.targetLanguageCode && row.targetLanguageCode) existing.targetLanguageCode = row.targetLanguageCode;
      if (!existing.level && row.cefrLevel) existing.level = row.cefrLevel;
      if ((!existing.targetLanguages || existing.targetLanguages.length === 0) && parsedTargets) {
        existing.targetLanguages = parsedTargets;
      }
      if (!existing.bio && row.bio) existing.bio = row.bio;
      if (!existing.country && row.country) existing.country = row.country;
      if (!existing.timezone && row.timezone) existing.timezone = row.timezone;
      if (!existing.name && row.displayName) existing.name = row.displayName;
      return existing;
    }

    const { salt, hash } = hashPasswordScrypt(crypto.randomBytes(24).toString('hex'));
    const userId = cleanUid || this.generateUniqueUserId(cleanEmail);
    const hydrated: StoredAccountRecord = {
      userId,
      email: cleanEmail,
      name: row.displayName || deriveDisplayNameFromEmail(cleanEmail),
      nativeLanguage: row.nativeLanguage || 'English',
      bio: row.bio || undefined,
      country: row.country || undefined,
      timezone: row.timezone || undefined,
      passwordSalt: salt,
      passwordHash: hash,
      verifiedId: this.generateUniqueVerifiedId(cleanEmail),
      isVerified: true,
      targetLanguageCode: row.targetLanguageCode || 'de',
      level: row.cefrLevel || 'B1',
      targetLanguages: parsedTargets,
      createdAt: Date.now(),
      lastVerifiedAt: Date.now()
    };
    this.accountsById.set(userId, hydrated);
    this.verifiedUserIds.set(userId, {
      verifiedId: hydrated.verifiedId,
      email: cleanEmail,
      name: hydrated.name,
      verifiedAt: Date.now()
    });
    return hydrated;
  }

  /**
   * Direct login with email and password (and optional userId / verifiedId when multiple IDs share an email).
   * Restores all previously saved profile preferences (nativeLanguage, targetLanguageCode, level, targetLanguages, bio, country)
   * instead of overwriting them with login-screen defaults.
   */
  public loginDirectly(params: {
    email: string;
    password: string;
    userId?: string;
    verifiedId?: string;
    targetLanguageCode?: string;
    level?: string;
    overridePreferences?: boolean;
    now?: number;
  }): Step2OtpOutcome {
    const now = params.now ?? Date.now();
    const cleanEmail = normalizeEmail(params.email);

    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
      return {
        ok: false,
        status: 400,
        error: 'Please enter a valid email address.'
      };
    }

    if (!params.password || params.password.length < 6) {
      return {
        ok: false,
        status: 400,
        error: 'Password must be at least 6 characters long.'
      };
    }

    const candidates = this.getAccountsByEmail(cleanEmail);
    if (candidates.length === 0) {
      return {
        ok: false,
        status: 404,
        error: 'No account found with this email. Please switch to "Create Profile" to register.'
      };
    }

    const requestedUserId = String(params.userId || '').trim();
    const requestedVerifiedId = String(params.verifiedId || '').trim().toUpperCase();

    let targetCandidates = candidates;
    if (requestedUserId || requestedVerifiedId) {
      targetCandidates = candidates.filter(
        (acc) =>
          (requestedUserId && acc.userId === requestedUserId) ||
          (requestedVerifiedId && acc.verifiedId.toUpperCase() === requestedVerifiedId)
      );
      if (targetCandidates.length === 0) {
        return {
          ok: false,
          status: 404,
          error: 'No matching Learner ID was found under this email address.'
        };
      }
    }

    const matchedWithPassword = targetCandidates.filter((acc) =>
      verifyPasswordScrypt(params.password, acc.passwordSalt, acc.passwordHash)
    );

    if (matchedWithPassword.length === 0) {
      return {
        ok: false,
        status: 401,
        error: 'Incorrect password. Please verify and try again.'
      };
    }

    if (matchedWithPassword.length > 1) {
      return {
        ok: true,
        status: 200,
        requiresProfileSelection: true,
        matchingProfiles: matchedWithPassword.map((acc) => this.toLinkedAccountSummary(acc))
      };
    }

    const existing = matchedWithPassword[0];
    existing.isVerified = true;
    existing.lastVerifiedAt = now;
    if (params.overridePreferences) {
      if (params.targetLanguageCode) existing.targetLanguageCode = params.targetLanguageCode;
      if (params.level) existing.level = params.level;
    } else {
      if (!existing.targetLanguageCode && params.targetLanguageCode) {
        existing.targetLanguageCode = params.targetLanguageCode;
      }
      if (!existing.level && params.level) {
        existing.level = params.level;
      }
    }
    this.saveToDisk();

    return this.buildVerifiedResponse(existing, now);
  }

  /**
   * Direct registration with email, password, and profile fields.
   * Always creates a distinct Learner ID (`userId` + `verifiedId`), allowing users to create
   * multiple independent IDs with the same email address without conflicts or overwriting.
   */
  public registerDirectly(params: {
    name: string;
    email: string;
    password: string;
    nativeLanguage?: string;
    bio?: string;
    country?: string;
    timezone?: string;
    targetLanguageCode?: string;
    level?: string;
    targetLanguages?: StoredTargetLanguage[];
    now?: number;
  }): Step2OtpOutcome {
    const now = params.now ?? Date.now();
    const cleanEmail = normalizeEmail(params.email);
    const cleanName = String(params.name || '').trim();

    if (cleanName.length < 2) {
      return {
        ok: false,
        status: 400,
        error: 'Please enter your full name (at least 2 characters).'
      };
    }

    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
      return {
        ok: false,
        status: 400,
        error: 'Please enter a valid email address.'
      };
    }

    if (!params.password || params.password.length < 6) {
      return {
        ok: false,
        status: 400,
        error: 'Password must be at least 6 characters long.'
      };
    }

    const { salt, hash } = hashPasswordScrypt(params.password);
    const userId = this.generateUniqueUserId(cleanEmail);
    const verifiedId = this.generateUniqueVerifiedId(cleanEmail);

    const created: StoredAccountRecord = {
      userId,
      email: cleanEmail,
      name: cleanName,
      nativeLanguage: params.nativeLanguage?.trim() || 'English',
      bio: params.bio?.trim(),
      country: params.country?.trim(),
      timezone: params.timezone?.trim(),
      passwordSalt: salt,
      passwordHash: hash,
      verifiedId,
      isVerified: true,
      targetLanguageCode: params.targetLanguageCode || 'de',
      level: params.level || 'B1',
      targetLanguages: Array.isArray(params.targetLanguages) && params.targetLanguages.length > 0
        ? params.targetLanguages
        : undefined,
      createdAt: now,
      lastVerifiedAt: now
    };

    this.accountsById.set(userId, created);
    this.saveToDisk();

    return this.buildVerifiedResponse(created, now);
  }

  /**
   * Direct Google Sign-In authentication without OTP verification.
   * Supports multiple IDs under the same Google email via optional userId or createNewId flag.
   */
  public googleAuthDirectly(params: {
    email: string;
    name?: string;
    nativeLanguage?: string;
    targetLanguageCode?: string;
    level?: string;
    userId?: string;
    createNewId?: boolean;
    now?: number;
  }): Step2OtpOutcome {
    const now = params.now ?? Date.now();
    const cleanEmail = normalizeEmail(params.email);

    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
      return {
        ok: false,
        status: 400,
        error: 'Invalid Google email address.'
      };
    }

    const cleanName = String(params.name || '').trim() || deriveDisplayNameFromEmail(cleanEmail);
    const candidates = this.getAccountsByEmail(cleanEmail);
    const requestedUserId = String(params.userId || '').trim();

    let account: StoredAccountRecord | undefined;

    if (!params.createNewId && candidates.length > 0) {
      if (requestedUserId) {
        account = candidates.find((acc) => acc.userId === requestedUserId);
        if (!account) {
          return {
            ok: false,
            status: 404,
            error: 'Requested Learner ID was not found for this Google account.'
          };
        }
      } else if (candidates.length > 1) {
        return {
          ok: true,
          status: 200,
          requiresProfileSelection: true,
          matchingProfiles: candidates.map((acc) => this.toLinkedAccountSummary(acc))
        };
      } else {
        account = candidates[0];
      }
    }

    if (account) {
      account.isVerified = true;
      account.lastVerifiedAt = now;
      if (!account.name && params.name) account.name = cleanName;
      if (!account.nativeLanguage && params.nativeLanguage) account.nativeLanguage = params.nativeLanguage;
      if (!account.targetLanguageCode && params.targetLanguageCode) account.targetLanguageCode = params.targetLanguageCode;
      if (!account.level && params.level) account.level = params.level;
    } else {
      const { salt, hash } = hashPasswordScrypt(crypto.randomBytes(24).toString('hex'));
      const userId = this.generateUniqueUserId(cleanEmail);
      const verifiedId = this.generateUniqueVerifiedId(cleanEmail);

      account = {
        userId,
        email: cleanEmail,
        name: cleanName,
        nativeLanguage: params.nativeLanguage?.trim() || 'English',
        passwordSalt: salt,
        passwordHash: hash,
        verifiedId,
        isVerified: true,
        targetLanguageCode: params.targetLanguageCode || 'de',
        level: params.level || 'B1',
        createdAt: now,
        lastVerifiedAt: now
      };
      this.accountsById.set(userId, account);
    }
    this.saveToDisk();

    return this.buildVerifiedResponse(account, now);
  }

  /**
   * Direct profile update without OTP verification.
   * Updates by `userId` first so sibling profiles sharing the same email never overwrite one another.
   */
  public updateProfileDirectly(params: {
    userId: string;
    email: string;
    name: string;
    nativeLanguage?: string;
    bio?: string;
    country?: string;
    timezone?: string;
    avatarUrl?: string;
    targetLanguageCode?: string;
    level?: string;
    targetLanguages?: StoredTargetLanguage[];
    now?: number;
  }): Step2OtpOutcome {
    const now = params.now ?? Date.now();
    const cleanEmail = normalizeEmail(params.email);
    const cleanName = String(params.name || '').trim();
    const cleanUserId = String(params.userId || '').trim();

    if (cleanName.length < 2) {
      return {
        ok: false,
        status: 400,
        error: 'Display name must be at least 2 characters.'
      };
    }

    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
      return {
        ok: false,
        status: 400,
        error: 'Please enter a valid email address.'
      };
    }

    let existing = cleanUserId
      ? this.accountsById.get(cleanUserId)
      : this.getAccountByEmail(cleanEmail) || undefined;

    if (!existing) {
      const { salt, hash } = hashPasswordScrypt(crypto.randomBytes(24).toString('hex'));
      const resolvedUserId = cleanUserId || this.generateUniqueUserId(cleanEmail);
      const verifiedId = this.generateUniqueVerifiedId(cleanEmail);
      existing = {
        userId: resolvedUserId,
        email: cleanEmail,
        name: cleanName,
        nativeLanguage: params.nativeLanguage?.trim() || 'English',
        bio: params.bio?.trim(),
        country: params.country?.trim(),
        timezone: params.timezone?.trim(),
        avatarUrl: params.avatarUrl?.trim() || undefined,
        passwordSalt: salt,
        passwordHash: hash,
        verifiedId,
        isVerified: true,
        targetLanguageCode: params.targetLanguageCode || 'de',
        level: params.level || 'B1',
        targetLanguages: Array.isArray(params.targetLanguages) && params.targetLanguages.length > 0
          ? params.targetLanguages
          : undefined,
        createdAt: now,
        lastVerifiedAt: now
      };
      this.accountsById.set(existing.userId, existing);
    } else {
      existing.email = cleanEmail;
      existing.name = cleanName;
      if (params.nativeLanguage) existing.nativeLanguage = params.nativeLanguage.trim();
      if (params.bio !== undefined) existing.bio = params.bio.trim();
      if (params.country) existing.country = params.country.trim();
      if (params.timezone) existing.timezone = params.timezone.trim();
      if (params.avatarUrl !== undefined) existing.avatarUrl = params.avatarUrl.trim() || undefined;
      if (params.targetLanguageCode) existing.targetLanguageCode = params.targetLanguageCode;
      if (params.level) existing.level = params.level;
      if (Array.isArray(params.targetLanguages) && params.targetLanguages.length > 0) {
        existing.targetLanguages = params.targetLanguages;
      }
      existing.isVerified = true;
      existing.lastVerifiedAt = now;
    }
    this.saveToDisk();

    return this.buildVerifiedResponse(existing, now);
  }

  public updateLearningStats(
    target: string | { userId?: string; email?: string },
    stats: Record<string, any>
  ): Record<string, any> | null {
    const cleanUserId = typeof target === 'string' ? '' : String(target?.userId || '').trim();
    const cleanEmail = normalizeEmail(typeof target === 'string' ? target : target?.email || '');
    const existing = cleanUserId
      ? this.accountsById.get(cleanUserId) || null
      : cleanEmail
        ? this.getAccountByEmail(cleanEmail)
        : null;
    if (!existing) return null;
    existing.learningStats = {
      ...(existing.learningStats || {}),
      ...stats,
      statsSource: 'real',
      updatedAt: Date.now()
    };
    this.saveToDisk();
    return existing.learningStats;
  }

  public registerVerifiedUserRecord(user: {
    id: string;
    email: string;
    name: string;
    verifiedId?: string;
    isVerified?: boolean;
  }): { isVerified: boolean; verifiedId: string } {
    const cleanEmail = normalizeEmail(user.email || `${user.id}@lernwelt.io`);
    const existingAcc = this.accountsById.get(user.id);
    const badge = user.verifiedId || existingAcc?.verifiedId || this.generateUniqueVerifiedId(cleanEmail);
    if (user.isVerified) {
      this.verifiedUserIds.set(user.id, {
        verifiedId: badge,
        email: cleanEmail,
        name: user.name || 'Verified Learner',
        verifiedAt: Date.now()
      });
    }
    return {
      isVerified: Boolean(this.verifiedUserIds.has(user.id) || user.isVerified),
      verifiedId: badge
    };
  }

  public isUserVerified(userId: string): boolean {
    return this.verifiedUserIds.has(userId);
  }

  public getVerifiedBadge(userId: string): string | null {
    return this.verifiedUserIds.get(userId)?.verifiedId ?? this.accountsById.get(userId)?.verifiedId ?? null;
  }
}

