# Legacy OTP Cleanup Runbook (production)

The cleanup script is **manual by design** — deploying code does not scrub old
rows. Run it once against production TiDB, in this exact order:

1. **Pause the Render service** (or deploy during a quiet window) so no writes
   race the cleanup. Keep `numInstances: 1` — the store is single-instance.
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
5. Real cleanup with export verification:

   ```bash
   npm run cleanup:otp
   ```

   Check the exit code (0 = clean) and the `Export verification ... CLEAN` line.
6. Spot-check a JSON export and CSV export for OTP patterns.
7. **Securely delete the local backup file** the script wrote (mode 0600, but it
   still contains hashes and the old OTP values).
8. Resume the Render service and confirm `GET /api/health` returns healthy.

Never use typo flags such as `--dryrun`: unknown flags are rejected with exit 2
and nothing runs.
