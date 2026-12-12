import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { closeStore, commitMutation, getStoreStatus, initStorePersistence, store } from './store.ts';
import { scanOtpLeaksInExports, scrubOtpLeaksInStore } from './notifications.ts';

function parseCliArgs(argv: string[]): { dryRun: boolean; verifyExports: boolean; backupPath: string | null } {
  let dryRun = false;
  let verifyExports = false;
  let backupPath: string | null = null;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dry-run' || arg === '-n') dryRun = true;
    else if (arg === '--verify-exports') verifyExports = true;
    else if (arg.startsWith('--backup=')) backupPath = arg.slice('--backup='.length).trim() || null;
    else if (arg === '--backup' && argv[i + 1]) {
      backupPath = argv[i + 1].trim() || null;
      i += 1;
    }
  }
  return { dryRun, verifyExports, backupPath };
}

async function main(): Promise<void> {
  const { dryRun, verifyExports, backupPath } = parseCliArgs(process.argv.slice(2));
  await initStorePersistence();
  const status = getStoreStatus();
  console.log(
    `[cleanup-otp-leaks] Connected store mode=${status.backend} (${status.users} users, ${store.notifications.length} notifications, ${store.expenses.length} expenses, ${store.incomes.length} incomes, ${store.budgets.length} budgets)`,
  );

  const preScan = scanOtpLeaksInExports(store.snapshot());
  if (!preScan.clean) {
    const countsByTarget = preScan.findings.reduce<Record<string, number>>((acc, f) => {
      const key = `${f.table}.${f.field}`;
      acc[key] = (acc[key] || 0) + 1;
      return acc;
    }, {});
    console.log(`[cleanup-otp-leaks] Pre-check findings: ${JSON.stringify(countsByTarget)}`);
  }

  if (dryRun) {
    const clone = structuredClone(store.snapshot());
    const report = scrubOtpLeaksInStore(clone);
    const postCloneScan = scanOtpLeaksInExports(clone);
    console.log(
      `[cleanup-otp-leaks] DRY RUN (zero writes made): would update ${report.notificationsUpdated} notifications, ${report.expensesUpdated} expenses (categories=${report.expenseCategoriesUpdated}, descriptions=${report.expenseDescriptionsUpdated}), ${report.incomesUpdated} incomes, ${report.budgetsUpdated} budgets (custom_categories=${report.budgetCategoriesCleaned}, category_limits=${report.budgetLimitsCleaned}).`,
    );
    console.log(
      `[cleanup-otp-leaks] Dry-run post-export check: ${postCloneScan.clean ? 'CLEAN (0 remaining leaks)' : `${postCloneScan.findings.length} remaining finding(s)`}`,
    );
    await closeStore({ skipSave: true });
    return;
  }

  // Always write a local gitignored backup snapshot before mutating production data.
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const resolvedBackup = backupPath
    ? path.resolve(backupPath)
    : path.resolve(process.cwd(), 'data', `backup-pre-otp-cleanup-${stamp}.json`);
  fs.mkdirSync(path.dirname(resolvedBackup), { recursive: true });
  fs.writeFileSync(resolvedBackup, `${JSON.stringify(store.snapshot(), null, 2)}\n`, {
    encoding: 'utf8',
    mode: 0o600,
  });
  console.log(`[cleanup-otp-leaks] Pre-cleanup backup written to ${resolvedBackup}`);

  const outcome = await commitMutation(() => scrubOtpLeaksInStore(store));
  if (!outcome.ok) {
    console.error('[cleanup-otp-leaks] Failed to persist cleanup changes.');
    process.exitCode = 1;
    await closeStore({ skipSave: true });
    return;
  }

  const r = outcome.value;
  console.log(
    `[cleanup-otp-leaks] Committed: updated ${r.notificationsUpdated} notifications, ${r.expensesUpdated} expenses (categories=${r.expenseCategoriesUpdated}, descriptions=${r.expenseDescriptionsUpdated}), ${r.incomesUpdated} incomes, ${r.budgetsUpdated} budgets (custom_categories=${r.budgetCategoriesCleaned}, category_limits=${r.budgetLimitsCleaned}).`,
  );

  if (verifyExports || !preScan.clean || r.expensesUpdated + r.budgetsUpdated + r.incomesUpdated + r.notificationsUpdated > 0) {
    const postScan = scanOtpLeaksInExports(store.snapshot());
    console.log(
      `[cleanup-otp-leaks] Export verification (CSV/JSON fields): ${postScan.clean ? 'CLEAN (0 OTP patterns remaining)' : `WARNING — remaining: ${JSON.stringify(postScan.findings)}`}`,
    );
    if (!postScan.clean) {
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
