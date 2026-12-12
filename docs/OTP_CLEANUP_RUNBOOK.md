# Legacy OTP Cleanup Runbook (production)

The cleanup script is **manual by design** — deploying code does not scrub old
rows. Run it once against production TiDB, in this exact order:

1. **Pause the Render service** (or deploy during a quiet window) so no writes
   race the cleanup. The store is row-level and version-checked, but a quiet
   window keeps the backup/export spot-checks unambiguous. Keep
   `numInstances: 1` for now — rate limiters/idempotency are process-local.
2. **Take a separate TiDB backup** in the TiDB Cloud console. Do not rely only
   on the script's local JSON backup (it contains password hashes + old OTPs).
3. Set the production environment (`DATABASE_URL`, `SECRET_KEY`, `NODE_ENV=production`)
   in the shell that will run the script. Confirm `SECRET_KEY` and Brevo
   (`BREVO_API_KEY`, `BREVO_SENDER_EMAIL`) are set in Render — production now
   refuses to boot without `SECRET_KEY`, and the email-verification gate stays
   closed if Brevo is missing.
4. Dry run first (zero writes; exit 2 means leaks found, 0 means clean):

   ```bash
   npm run cleanup:otp:dry-run
   ```

   Confirm the log says `mode=tidb`. If it says `mode=file` or `mode=memory`,
   stop — you are not pointing at production.

   **Retained `*_v2_old` migration backups:** if the log warns about
   `*_v2_old` tables (e.g. `captured_notifications_v2_old`,
   `expenses_v2_old_1730000000`), those tables hold a full pre-migration
   copy of every row — including any legacy OTP text — and this cleanup
   does **not** scrub them. The dry run exits 2 while they exist. Do not
   drop them yet: first verify the live v2 tables are correct and take the
   separate TiDB backup from step 2. They are dropped in step 7 below.
5. Real cleanup with export verification:

   ```bash
   npm run cleanup:otp
   ```

   Check the exit code (0 = clean) and the `Export verification ... CLEAN` line.
6. Spot-check a JSON export and CSV export for OTP patterns.
7. **Drop retained `*_v2_old` migration backups** (only after steps 2, 5 and 6
   pass — live v2 data verified, separate TiDB backup taken, exports clean).
   The cleanup log prints the exact validated statements, e.g.:

   ```sql
   DROP TABLE `captured_notifications_v2_old`;
   DROP TABLE `expenses_v2_old`;
   -- ... one per table named in the cleanup warning, incl. timestamped retries
   ```

   Then re-run the dry run (`npm run cleanup:otp:dry-run`): it must exit 0
   with no `*_v2_old` warning. Until this step, a "CLEAN" export check only
   covers the live tables — the old OTP values still exist in the backups.
8. **Securely delete the local backup file** the script wrote (mode 0600, but it
   still contains hashes and the old OTP values).
9. Resume the Render service and confirm `GET /api/health` returns healthy.

Never use typo flags such as `--dryrun`: unknown flags are rejected with exit 2
and nothing runs.
