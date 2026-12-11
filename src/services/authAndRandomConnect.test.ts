import test from 'node:test';
import assert from 'node:assert/strict';
import { ServerAuthManager } from './serverAuthStore';
import {
  VerifiedRandomMatchmaker,
  VerifiedRandomCandidate,
  countOtherSearchingCandidates
} from './randomConnectLogic';
import { generateAccurateAiCoachReply } from './aiCoachEngine';

test('direct auth rejects invalid email or short password', () => {
  const auth = new ServerAuthManager({ persistFilePath: null, seedDemoAccount: true });

  const badEmail = auth.loginDirectly({
    email: 'invalid-email',
    password: 'StrongPassword1'
  });
  assert.equal(badEmail.ok, false);
  assert.equal(badEmail.status, 400);

  const shortPass = auth.loginDirectly({
    email: 'learner@example.com',
    password: '123'
  });
  assert.equal(shortPass.ok, false);
  assert.equal(shortPass.status, 400);
});

test('direct auth registers new user and grants verified access without OTP', () => {
  const auth = new ServerAuthManager({ persistFilePath: null, seedDemoAccount: false });

  // Direct registration creates verified user profile without OTP
  const registered = auth.registerDirectly({
    email: 'abhay@example.com',
    password: 'CorrectHorseBattery9',
    name: 'Abhay Singh',
    nativeLanguage: 'Hindi',
    targetLanguageCode: 'de'
  });
  assert.equal(registered.ok, true);
  assert.equal(registered.verifiedAccount?.isVerified, true);
  assert.match(registered.verifiedAccount?.verifiedId || '', /^LW-ID-[A-F0-9]{6}$/);
  assert.equal(registered.verifiedAccount?.name, 'Abhay Singh');
  assert.equal(auth.isUserVerified(registered.verifiedAccount!.userId), true);

  // Sign in with correct password works immediately
  const loginSuccess = auth.loginDirectly({
    email: 'abhay@example.com',
    password: 'CorrectHorseBattery9'
  });
  assert.equal(loginSuccess.ok, true);
  assert.equal(loginSuccess.verifiedAccount?.isVerified, true);

  // Attempt login with WRONG password fails with 401
  const wrongPass = auth.loginDirectly({
    email: 'abhay@example.com',
    password: 'WrongPassword999'
  });
  assert.equal(wrongPass.ok, false);
  assert.equal(wrongPass.status, 401);
});

test('direct auth supports Google login and direct profile update without OTP', () => {
  const auth = new ServerAuthManager({ persistFilePath: null, seedDemoAccount: false });

  // Google sign in authenticates directly
  const googleAuth = auth.googleAuthDirectly({
    email: 'priya@gmail.com',
    name: 'Priya Nair',
    targetLanguageCode: 'es'
  });
  assert.equal(googleAuth.ok, true);
  assert.equal(googleAuth.verifiedAccount?.isVerified, true);
  assert.match(googleAuth.verifiedAccount?.verifiedId || '', /^LW-ID-[A-F0-9]{6}$/);

  // Direct profile update without OTP
  const updated = auth.updateProfileDirectly({
    userId: googleAuth.verifiedAccount!.userId,
    email: 'priya@gmail.com',
    name: 'Priya N. (Updated)',
    bio: 'Learning Spanish for travel'
  });
  assert.equal(updated.ok, true);
  assert.equal(updated.verifiedAccount?.name, 'Priya N. (Updated)');
  assert.equal(updated.verifiedAccount?.bio, 'Learning Spanish for travel');
});

test('returning users keep saved nativeLanguage, targetLanguageCode, level, and targetLanguages across logins and DB hydration', () => {
  const auth = new ServerAuthManager({ persistFilePath: null, seedDemoAccount: false });

  const reg = auth.registerDirectly({
    email: 'rohan@example.com',
    password: 'SecretPassword99',
    name: 'Rohan Verma',
    nativeLanguage: 'Hindi',
    country: 'India',
    timezone: 'Asia/Kolkata',
    targetLanguageCode: 'es',
    level: 'B2',
    targetLanguages: [
      { language: 'Spanish', level: 'B2', goal: 'Fluency for Madrid work' }
    ]
  });
  assert.equal(reg.ok, true);
  assert.equal(reg.verifiedAccount?.nativeLanguage, 'Hindi');
  assert.equal(reg.verifiedAccount?.targetLanguageCode, 'es');
  assert.equal(reg.verifiedAccount?.level, 'B2');
  assert.equal(reg.verifiedAccount?.country, 'India');
  assert.equal(reg.verifiedAccount?.targetLanguages?.[0]?.language, 'Spanish');

  // Re-login without passing targetLanguageCode or with conflicting default does NOT overwrite saved preferences
  const relogin = auth.loginDirectly({
    email: 'rohan@example.com',
    password: 'SecretPassword99',
    targetLanguageCode: 'de',
    level: 'A1',
    overridePreferences: false
  });
  assert.equal(relogin.ok, true);
  assert.equal(relogin.verifiedAccount?.nativeLanguage, 'Hindi');
  assert.equal(relogin.verifiedAccount?.targetLanguageCode, 'es');
  assert.equal(relogin.verifiedAccount?.level, 'B2');
  assert.equal(relogin.verifiedAccount?.targetLanguages?.[0]?.language, 'Spanish');

  // Google Sign-In on returning account also preserves saved native & target languages
  const googleReturning = auth.googleAuthDirectly({
    email: 'rohan@example.com',
    name: 'Rohan Verma',
    targetLanguageCode: 'de',
    level: 'A1'
  });
  assert.equal(googleReturning.ok, true);
  assert.equal(googleReturning.verifiedAccount?.nativeLanguage, 'Hindi');
  assert.equal(googleReturning.verifiedAccount?.targetLanguageCode, 'es');
  assert.equal(googleReturning.verifiedAccount?.level, 'B2');

  // Hydration from Cloud SQL row into a fresh ServerAuthManager restores profile
  const freshAuth = new ServerAuthManager({ persistFilePath: null, seedDemoAccount: false });
  const hydrated = freshAuth.hydrateAccountFromDbRow({
    uid: reg.verifiedAccount!.userId,
    email: 'rohan@example.com',
    displayName: 'Rohan Verma',
    nativeLanguage: 'Hindi',
    targetLanguageCode: 'es',
    cefrLevel: 'B2',
    targetLanguagesJson: JSON.stringify([{ language: 'Spanish', level: 'B2', goal: 'Fluency for Madrid work' }]),
    bio: 'Speaking daily',
    country: 'India',
    timezone: 'Asia/Kolkata'
  });
  assert.ok(hydrated);
  assert.equal(hydrated?.nativeLanguage, 'Hindi');
  assert.equal(hydrated?.targetLanguageCode, 'es');
  assert.equal(hydrated?.targetLanguages?.[0]?.language, 'Spanish');
});

test('VerifiedRandomMatchmaker rejects unverified users and pairs two verified users into a live room', () => {
  const matchmaker = new VerifiedRandomMatchmaker();

  const unverifiedUser: VerifiedRandomCandidate = {
    userId: 'usr_unverified',
    name: 'Unverified Guest',
    email: 'guest@example.com',
    avatarUrl: '',
    country: 'India',
    nativeLanguage: 'English',
    targetLanguage: 'German',
    preferredLanguage: 'any',
    preferredMode: 'video',
    isVerified: false,
    verifiedId: '',
    joinedAt: 1000
  };

  const rejected = matchmaker.enqueueOrMatch(unverifiedUser, { now: 1000 });
  assert.equal(rejected.status, 'rejected');
  assert.equal(matchmaker.getQueueSize(), 0);

  const verifiedA: VerifiedRandomCandidate = {
    userId: 'usr_ver_a',
    name: 'Lukas Meyer',
    email: 'lukas@example.com',
    avatarUrl: '',
    country: 'Germany',
    nativeLanguage: 'German',
    targetLanguage: 'English',
    preferredLanguage: 'German',
    preferredMode: 'video',
    isVerified: true,
    verifiedId: 'LW-ID-11AA22',
    joinedAt: 1100
  };

  const verifiedB: VerifiedRandomCandidate = {
    userId: 'usr_ver_b',
    name: 'Sara Alvarez',
    email: 'sara@example.com',
    avatarUrl: '',
    country: 'Spain',
    nativeLanguage: 'Spanish',
    targetLanguage: 'German',
    preferredLanguage: 'any',
    preferredMode: 'video',
    isVerified: true,
    verifiedId: 'LW-ID-33BB44',
    joinedAt: 1200
  };

  const firstJoin = matchmaker.enqueueOrMatch(verifiedA, { now: 1100 });
  assert.equal(firstJoin.status, 'waiting');
  assert.equal(firstJoin.queueSize, 1);

  const secondJoin = matchmaker.enqueueOrMatch(verifiedB, { now: 1200 });
  assert.equal(secondJoin.status, 'matched');
  assert.equal(secondJoin.queueSize, 0);
  assert.ok(secondJoin.match?.room.id.startsWith('random-verified-'));
  assert.equal(secondJoin.match?.resolvedCallMode, 'video');
});

test('VerifiedRandomMatchmaker keeps solitary searcher waiting until another real searcher joins and counts others accurately', () => {
  const matchmaker = new VerifiedRandomMatchmaker();

  const alice: VerifiedRandomCandidate = {
    userId: 'usr_alice',
    name: 'Alice',
    email: 'alice@example.com',
    avatarUrl: '',
    country: 'UK',
    nativeLanguage: 'English',
    targetLanguage: 'German',
    preferredLanguage: 'German',
    preferredMode: 'video',
    isVerified: true,
    verifiedId: 'LW-ID-ALICE1',
    joinedAt: 2000
  };

  const waiting = matchmaker.enqueueOrMatch(alice, { now: 2000 });
  assert.equal(waiting.status, 'waiting');
  assert.equal(waiting.match, undefined);
  assert.equal(countOtherSearchingCandidates(matchmaker.getWaitingCandidates(), 'usr_alice', 'German'), 0);
  assert.equal(countOtherSearchingCandidates(matchmaker.getWaitingCandidates(), 'usr_bob', 'German'), 1);
  assert.equal(countOtherSearchingCandidates(matchmaker.getWaitingCandidates(), 'usr_bob', 'Spanish'), 0);

  // If Alice leaves because no one else was searching, Bob searching next also waits (never pairs with departed/fake user)
  matchmaker.leaveQueue('usr_alice');
  assert.equal(matchmaker.getQueueSize(), 0);

  const bob: VerifiedRandomCandidate = {
    ...alice,
    userId: 'usr_bob',
    name: 'Bob',
    email: 'bob@example.com',
    verifiedId: 'LW-ID-BOB002',
    preferredLanguage: 'any',
    joinedAt: 3000
  };
  const bobJoin = matchmaker.enqueueOrMatch(bob, { now: 3000 });
  assert.equal(bobJoin.status, 'waiting');
  assert.equal(bobJoin.match, undefined);
});

test('AI Coach engine answers translations, grammar questions, and corrections accurately without errors', () => {
  const transReply = generateAccurateAiCoachReply({
    messages: [{ sender: 'user', text: 'How do I say "I have been waiting for two hours" in German?' }],
    targetLanguage: 'German',
    userLevel: 'B1'
  });
  assert.ok(transReply.replyText.includes('Ich warte schon seit zwei Stunden'));

  const grammarReply = generateAccurateAiCoachReply({
    messages: [{ sender: 'user', text: 'What is the difference between ser vs estar?' }],
    targetLanguage: 'Spanish',
    userLevel: 'A2'
  });
  assert.ok(grammarReply.replyText.includes('Ser'));
  assert.ok(grammarReply.replyText.includes('Estar'));

  const correctionReply = generateAccurateAiCoachReply({
    messages: [{ sender: 'user', text: 'Ich helfe dich heute.' }],
    targetLanguage: 'German',
    userLevel: 'B1'
  });
  assert.ok(correctionReply.replyText.includes('dir'));
});

test('allows creating multiple distinct Learner IDs with the same email, disambiguates login, and isolates profile edits & stats', () => {
  const auth = new ServerAuthManager({ persistFilePath: null, seedDemoAccount: false });
  const sharedEmail = 'multi.user@example.com';

  // Create ID #1 (German) with Password A
  const id1 = auth.registerDirectly({
    name: 'Aryan German ID',
    email: sharedEmail,
    password: 'PasswordOne1',
    nativeLanguage: 'English',
    targetLanguageCode: 'de',
    level: 'B1',
    now: 1000
  });
  assert.equal(id1.ok, true);
  assert.ok(id1.verifiedAccount);

  // Create ID #2 (Spanish) with the SAME email and SAME password
  const id2 = auth.registerDirectly({
    name: 'Aryan Spanish ID',
    email: sharedEmail,
    password: 'PasswordOne1',
    nativeLanguage: 'Hindi',
    targetLanguageCode: 'es',
    level: 'A2',
    now: 2000
  });
  assert.equal(id2.ok, true);
  assert.ok(id2.verifiedAccount);

  // Create ID #3 (French) with the SAME email and DIFFERENT password
  const id3 = auth.registerDirectly({
    name: 'Aryan French ID',
    email: sharedEmail,
    password: 'PasswordThree3',
    nativeLanguage: 'English',
    targetLanguageCode: 'fr',
    level: 'C1',
    now: 3000
  });
  assert.equal(id3.ok, true);
  assert.ok(id3.verifiedAccount);

  // Also test creating another user with a different email to verify cross-email isolation
  const otherUser = auth.registerDirectly({
    name: 'Other Person',
    email: 'other.person@example.com',
    password: 'OtherPassword1',
    targetLanguageCode: 'it',
    now: 3500
  });
  assert.equal(otherUser.ok, true);

  // All three IDs on sharedEmail must have distinct userId and verifiedId badges
  const uid1 = id1.verifiedAccount!.userId;
  const uid2 = id2.verifiedAccount!.userId;
  const uid3 = id3.verifiedAccount!.userId;
  assert.notEqual(uid1, uid2);
  assert.notEqual(uid2, uid3);
  assert.notEqual(uid1, uid3);
  assert.notEqual(id1.verifiedAccount!.verifiedId, id2.verifiedAccount!.verifiedId);
  assert.notEqual(id2.verifiedAccount!.verifiedId, id3.verifiedAccount!.verifiedId);
  assert.match(id2.verifiedAccount!.verifiedId, /^LW-ID-[A-F0-9]{6}$/);
  assert.equal(auth.getAccountsByEmail(sharedEmail).length, 3);

  // Signing in with unique PasswordThree3 logs straight into ID #3 without picker
  const directFrench = auth.loginDirectly({
    email: sharedEmail,
    password: 'PasswordThree3'
  });
  assert.equal(directFrench.ok, true);
  assert.equal(directFrench.requiresProfileSelection, undefined);
  assert.equal(directFrench.verifiedAccount?.userId, uid3);

  // Signing in with shared PasswordOne1 verifies credentials and asks user to choose between ID #1 and ID #2 (never ID #3)
  const pickerResult = auth.loginDirectly({
    email: sharedEmail,
    password: 'PasswordOne1'
  });
  assert.equal(pickerResult.ok, true);
  assert.equal(pickerResult.requiresProfileSelection, true);
  assert.equal(pickerResult.matchingProfiles?.length, 2);
  const pickerUserIds = new Set(pickerResult.matchingProfiles?.map((p) => p.userId));
  assert.equal(pickerUserIds.has(uid1), true);
  assert.equal(pickerUserIds.has(uid2), true);
  assert.equal(pickerUserIds.has(uid3), false);

  // Wrong password still rejected with 401
  const badLogin = auth.loginDirectly({
    email: sharedEmail,
    password: 'WrongPassword00'
  });
  assert.equal(badLogin.ok, false);
  assert.equal(badLogin.status, 401);

  // Picking ID #1 signs directly into ID #1
  const selectedId1 = auth.loginDirectly({
    email: sharedEmail,
    password: 'PasswordOne1',
    userId: uid1
  });
  assert.equal(selectedId1.ok, true);
  assert.equal(selectedId1.verifiedAccount?.userId, uid1);
  assert.equal(selectedId1.verifiedAccount?.name, 'Aryan German ID');

  // Updating profile & stats on ID #1 does NOT mutate ID #2
  const updatedId1 = auth.updateProfileDirectly({
    userId: uid1,
    email: sharedEmail,
    name: 'Aryan DE Edited',
    bio: 'Only on ID #1',
    targetLanguageCode: 'de',
    level: 'B2'
  });
  assert.equal(updatedId1.ok, true);
  auth.updateLearningStats({ userId: uid1, email: sharedEmail }, { totalPracticeSeconds: 420 });
  auth.updateLearningStats({ userId: uid2, email: sharedEmail }, { totalPracticeSeconds: 90 });

  assert.equal(auth.getAccountById(uid1)?.name, 'Aryan DE Edited');
  assert.equal(auth.getAccountById(uid1)?.learningStats?.totalPracticeSeconds, 420);
  assert.equal(auth.getAccountById(uid2)?.name, 'Aryan Spanish ID');
  assert.equal(auth.getAccountById(uid2)?.learningStats?.totalPracticeSeconds, 90);

  // Session token allows listing & switching across linked IDs for sharedEmail ONLY
  const token1 = selectedId1.verifiedAccount!.sessionToken;
  const linked = auth.getLinkedProfilesForSession(token1);
  assert.equal(linked.ok, true);
  assert.equal(linked.profiles?.length, 3);

  const switchToId2 = auth.switchProfileWithSession(token1, uid2);
  assert.equal(switchToId2.ok, true);
  assert.equal(switchToId2.verifiedAccount?.userId, uid2);

  // Cross-email switch attempt must be forbidden (403)
  const crossEmailSwitch = auth.switchProfileWithSession(token1, otherUser.verifiedAccount!.userId);
  assert.equal(crossEmailSwitch.ok, false);
  assert.equal(crossEmailSwitch.status, 403);
});

