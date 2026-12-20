import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { closeDatabasePool, isDatabaseConfigured } from './index.ts';
import {
  appendDrillHistoryInDb,
  ensureDefaultSubscriptionPlans,
  upsertLearnerAccountInDb,
  upsertTeacherApplicationInDb,
  upsertTeacherPassInDb,
} from './repositories.ts';
import { normalizeDrillKey } from '../services/drillEvaluation.ts';

dotenv.config();

/**
 * Idempotent migration utility: imports legacy local JSON files from `.data/`
 * into PostgreSQL (Cloud SQL) without deleting source backups.
 * Usage: npx tsx src/db/migrateLocalData.ts
 */
export async function migrateLocalJsonToPostgres(): Promise<{
  accountsMigrated: number;
  drillEntriesMigrated: number;
  teacherPassesMigrated: number;
  teacherApplicationsMigrated: number;
}> {
  if (!isDatabaseConfigured()) {
    throw new Error('SQL_HOST, SQL_USER, and SQL_DB_NAME must be configured before migrating.');
  }

  await ensureDefaultSubscriptionPlans();

  let accountsMigrated = 0;
  let drillEntriesMigrated = 0;
  let teacherPassesMigrated = 0;
  let teacherApplicationsMigrated = 0;

  const dataDir = path.resolve(process.cwd(), '.data');

  // 1. verified-accounts.json
  const accountsFile = path.join(dataDir, 'verified-accounts.json');
  if (fs.existsSync(accountsFile)) {
    const parsed = JSON.parse(fs.readFileSync(accountsFile, 'utf8'));
    if (Array.isArray(parsed?.accounts)) {
      for (const acc of parsed.accounts) {
        if (acc?.userId && acc?.email && acc?.passwordHash && acc?.passwordSalt) {
          await upsertLearnerAccountInDb(acc);
          accountsMigrated++;
        }
      }
    }
  }

  // 2. drill-history.json
  const drillsFile = path.join(dataDir, 'drill-history.json');
  if (fs.existsSync(drillsFile)) {
    const parsed = JSON.parse(fs.readFileSync(drillsFile, 'utf8'));
    if (parsed && typeof parsed === 'object') {
      for (const [lang, list] of Object.entries(parsed)) {
        if (Array.isArray(list)) {
          const entries = list
            .map((p) => String(p || '').trim())
            .filter(Boolean)
            .map((promptText) => ({
              normalizedKey: normalizeDrillKey(promptText),
              promptText,
            }))
            .filter((e) => e.normalizedKey.length > 0);
          if (entries.length > 0) {
            await appendDrillHistoryInDb(lang, entries);
            drillEntriesMigrated += entries.length;
          }
        }
      }
    }
  }

  // 3. teacher-access-passes.json
  const passesFile = path.join(dataDir, 'teacher-access-passes.json');
  if (fs.existsSync(passesFile)) {
    const parsed = JSON.parse(fs.readFileSync(passesFile, 'utf8'));
    if (parsed && typeof parsed === 'object') {
      for (const [ownerKey, list] of Object.entries(parsed)) {
        if (Array.isArray(list)) {
          for (const pass of list) {
            if (pass?.id && pass?.teacherId) {
              await upsertTeacherPassInDb(ownerKey, pass as any);
              teacherPassesMigrated++;
            }
          }
        }
      }
    }
  }

  // 4. teacher-applications.json
  const appsFile = path.join(dataDir, 'teacher-applications.json');
  if (fs.existsSync(appsFile)) {
    const parsed = JSON.parse(fs.readFileSync(appsFile, 'utf8'));
    if (Array.isArray(parsed)) {
      for (const appRecord of parsed) {
        if (appRecord?.id && appRecord?.applicantEmail) {
          await upsertTeacherApplicationInDb(appRecord);
          teacherApplicationsMigrated++;
        }
      }
    }
  }

  return {
    accountsMigrated,
    drillEntriesMigrated,
    teacherPassesMigrated,
    teacherApplicationsMigrated,
  };
}

const isDirectRun = process.argv[1]?.includes('migrateLocalData');
if (isDirectRun) {
  migrateLocalJsonToPostgres()
    .then((summary) => {
      console.log(JSON.stringify({ severity: 'INFO', message: 'Local JSON migration complete', ...summary }));
    })
    .catch((err) => {
      console.error(JSON.stringify({ severity: 'ERROR', message: err?.message || 'Migration failed' }));
      process.exitCode = 1;
    })
    .finally(() => closeDatabasePool());
}
