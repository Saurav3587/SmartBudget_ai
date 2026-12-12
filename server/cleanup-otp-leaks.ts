import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  closeStore,
  commitMutation,
  getStoreStatus,
  initStorePersistence,
  legacyMigrationBackupDropSql,
  listLegacyMigrationBackupTables,
  store,
} from './store.ts';
import { scanOtpLeaksInExports, scrubOtpLeaksInStore, type OtpScrubReport } from './notifications.ts';

interface CliOptions {
  dryRun: boolean;
  verifyExports: boolean;
  backupPath: string | null;
  help: boolean;
}

class CliUsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CliUsageError';
  }
}

const USAGE_TEXT = [
  'Usage: tsx server/cleanup-otp-leaks.ts [options]',
  '',
  'Options:',
  '  --dry-run, -n          Inspect and simulate cleanup without writing to the store (exits 2 if leaks found, 0 if clean)',
  '  --verify-exports       Run post-cleanup CSV/JSON export leak verification',
  '  --backup <path>        Write pre-cleanup JSON snapshot to <path> (mode 0600)',
  '  --backup=<path>        Same as --backup <path>',
  '  --help, -h             Show this help text and exit without touching the store',
].join('\n');

export function parseCliArgs(argv: string[]): CliOptions {
  let dryRun = false;
  let verifyExports = false;
  let backupPath: string | null = null;
  let help = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      help = true;
    } else if (arg === '--dry-run' || arg === '-n') {
      dryRun = true;
    } else if (arg === '--verify-exports') {
      verifyExports = true;
    } else if (arg.startsWith('--backup=')) {
      const val = arg.slice('--backup='.length).trim();
      if (!val || val.startsWith('-')) {
        throw new CliUsageError('Invalid value for --backup=<path>.');
      }
      backupPath = val;
    } else if (arg === '--backup') {
      const next = argv[i + 1];
      if (!next || next.trim() === '' || next.startsWith('-')) {
        throw new CliUsageError('Missing file path after --backup.');
      }
      backupPath = next.trim();
      i += 1;
    } else {
      throw new CliUsageError(
        `Unknown or invalid argument "${arg}". Refusing to run cleanup to prevent accidental production writes.`,
      );
    }
  }

  return { dryRun, verifyExports, backupPath, help };
}

function totalReportUpdates(r: OtpScrubReport): number {
  return (
    r.usersUpdated +
    r.notificationsUpdated +
    r.expensesUpdated +
    r.incomesUpdated +
    r.budgetsUpdated +
    r.holdingsUpdated +
    r.watchlistUpdated
  );
}

function formatReportSummary(r: OtpScrubReport): string {
  return (
    `${r.usersUpdated} users, ${r.notificationsUpdated} notifications, ` +
    `${r.expensesUpdated} expenses (categories=${r.expenseCategoriesUpdated}, descriptions=${r.expenseDescriptionsUpdated}), ` +
    `${r.incomesUpdated} incomes, ` +
    `${r.budgetsUpdated} budgets (custom_categories=${r.budgetCategoriesCleaned}, category_limits=${r.budgetLimitsCleaned}), ` +
    `${r.holdingsUpdated} holdings, ${r.watchlistUpdated} watchlist`
  );
}

function writeSecureBackupFile(targetPath: string, content: string): void {
  const dir = path.dirname(targetPath);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const tmpPath = path.join(
    dir,
    `.${path.basename(targetPath)}.tmp-${process.pid}-${crypto.randomBytes(6).toString('hex')}`,
  );
  try {
    fs.writeFileSync(tmpPath, content, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
    fs.chmodSync(tmpPath, 0o600);
    fs.renameSync(tmpPath, targetPath);
    // Explicitly enforce 0600 on destination even if an older 0644 file previously existed.
    fs.chmodSync(targetPath, 0o600);
  } catch (err) {
    try {
      fs.unlinkSync(tmpPath);
    } catch {
      // ignore temp cleanup failure
    }
    throw err;
  }
}

async function main(): Promise<void> {
  let options: CliOptions;
  try {
    options = parseCliArgs(process.argv.slice(2));
  } catch (err) {
    if (err instanceof CliUsageError) {
      console.error(`[cleanup-otp-leaks] Error: ${err.message}\n\n${USAGE_TEXT}`);
      process.exitCode = 2;
      return;
    }
    throw err;
  }

  if (options.help) {
    console.log(USAGE_TEXT);
    return;
  }

  const { dryRun, verifyExports, backupPath } = options;
  await initStorePersistence();
  const status = getStoreStatus();
  console.log(
    `[cleanup-otp-leaks] Connected store mode=${status.backend} (${status.users} users, ${store.notifications.length} notifications, ${store.expenses.length} expenses, ${store.incomes.length} incomes, ${store.budgets.length} budgets, ${store.holdings.length} holdings, ${store.watchlist.length} watchlist)`,
  );

  // Retained *_v2_old migration backups hold a full pre-v2 copy (incl. any
  // legacy OTP text) and are NOT scrubbed by this script. Surface them on
  // every run until the operator drops them (runbook step: verify v2 data
  // + separate TiDB backup first, then DROP).
  const legacyBackupTables = await listLegacyMigrationBackupTables().catch(() => [] as string[]);
  if (legacyBackupTables.length > 0) {
    console.log(
      `[cleanup-otp-leaks] WARNING: ${legacyBackupTables.length} retained migration backup table(s) NOT scrubbed by this cleanup and may contain legacy OTP text: ${legacyBackupTables.join(', ')}`,
    );
    console.log(
      '[cleanup-otp-leaks] After verifying production v2 data and taking a separate TiDB backup, drop them manually (see docs/OTP_CLEANUP_RUNBOOK.md):',
    );
    for (const sql of legacyMigrationBackupDropSql(legacyBackupTables)) {
      console.log(`[cleanup-otp-leaks]   ${sql}`);
    }
  }

  const preScan = scanOtpLeaksInExports(store.snapshot());
  if (!preScan.clean) {
    const countsByTarget = preScan.findings.reduce<Record<string, number>>((acc, f) => {
      const key = `${f.table}.${f.field}`;
      acc[key] = (acc[key] || 0) + 1;
      return acc;
    }, {});
    console.log(`[cleanup-otp-leaks] Pre-check findings: ${JSON.stringify(countsByTarget)}`);
  }

  const clone = structuredClone(store.snapshot());
  const previewReport = scrubOtpLeaksInStore(clone);
  const previewChanges = totalReportUpdates(previewReport);
  const postCloneScan = scanOtpLeaksInExports(clone);

  if (dryRun) {
    console.log(
      `[cleanup-otp-leaks] DRY RUN (zero writes made): would update ${formatReportSummary(previewReport)}.`,
    );
    console.log(
      `[cleanup-otp-leaks] Dry-run post-export check: ${postCloneScan.clean ? 'CLEAN (0 remaining leaks)' : `${postCloneScan.findings.length} remaining finding(s)`}`,
    );
    if (!preScan.clean || previewChanges > 0 || !postCloneScan.clean || legacyBackupTables.length > 0) {
      process.exitCode = 2;
    }
    await closeStore({ skipSave: true });
    return;
  }

  if (preScan.clean && previewChanges === 0) {
    console.log(
      '[cleanup-otp-leaks] Live store is already clean (0 leaks found, 0 updates needed). Skipping backup and write.',
    );
    if (legacyBackupTables.length > 0) {
      console.log(
        '[cleanup-otp-leaks] NOT fully clean: retained *_v2_old backup table(s) above still hold pre-cleanup data until dropped.',
      );
      process.exitCode = 2;
    }
    if (verifyExports) {
      console.log('[cleanup-otp-leaks] Export verification (CSV/JSON fields): CLEAN (0 OTP patterns remaining)');
    }
    await closeStore({ skipSave: true });
    return;
  }

  // Write a local 0600 backup snapshot only when mutations will actually occur.
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const resolvedBackup = backupPath
    ? path.resolve(backupPath)
    : path.resolve(process.cwd(), 'data', `backup-pre-otp-cleanup-${stamp}.json`);
  writeSecureBackupFile(resolvedBackup, `${JSON.stringify(store.snapshot(), null, 2)}\n`);
  console.log(`[cleanup-otp-leaks] Pre-cleanup backup written to ${resolvedBackup} (mode 0600)`);

  const outcome = await commitMutation(() => scrubOtpLeaksInStore(store));
  if (!outcome.ok) {
    console.error('[cleanup-otp-leaks] Failed to persist cleanup changes.');
    process.exitCode = 1;
    await closeStore({ skipSave: true });
    return;
  }

  const r = outcome.value;
  console.log(`[cleanup-otp-leaks] Committed: updated ${formatReportSummary(r)}.`);

  if (verifyExports || !preScan.clean || totalReportUpdates(r) > 0) {
    const postScan = scanOtpLeaksInExports(store.snapshot());
    console.log(
      `[cleanup-otp-leaks] Export verification (CSV/JSON fields): ${postScan.clean ? 'CLEAN (0 OTP patterns remaining)' : `WARNING — remaining: ${JSON.stringify(postScan.findings)}`}`,
    );
    if (!postScan.clean || legacyBackupTables.length > 0) {
      if (postScan.clean && legacyBackupTables.length > 0) {
        console.log(
          '[cleanup-otp-leaks] Live tables CLEAN, but retained *_v2_old backup table(s) above still hold pre-cleanup data until dropped.',
        );
      }
      process.exitCode = 2;
    }
  }

  await closeStore();
}

main().catch(async (err) => {
  console.error('[cleanup-otp-leaks] Error:', err);
  await closeStore({ skipSave: true }).catch(() => {});
  process.exit(1);
});

