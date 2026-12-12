import 'dotenv/config';
import { closeStore, commitMutation, getStoreStatus, initStorePersistence, store } from './store.ts';
import { scrubOtpLeaksInStore } from './notifications.ts';

async function main(): Promise<void> {
  await initStorePersistence();
  const status = getStoreStatus();
  console.log(`[cleanup-otp-leaks] Connected store mode=${status.backend} (${status.users} users, ${store.notifications.length} notifications, ${store.expenses.length} expenses, ${store.incomes.length} incomes)`);

  const outcome = await commitMutation(() => scrubOtpLeaksInStore(store));
  if (!outcome.ok) {
    console.error('[cleanup-otp-leaks] Failed to persist cleanup changes.');
    process.exitCode = 1;
  } else {
    const { notificationsUpdated, expensesUpdated, incomesUpdated } = outcome.value;
    console.log(
      `[cleanup-otp-leaks] Done: updated ${notificationsUpdated} notifications, ${expensesUpdated} expenses, ${incomesUpdated} incomes.`,
    );
  }
  await closeStore();
}

main().catch(async (err) => {
  console.error('[cleanup-otp-leaks] Error:', err);
  await closeStore().catch(() => {});
  process.exit(1);
});
