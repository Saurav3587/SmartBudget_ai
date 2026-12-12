import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import http from 'node:http';
import jwt from 'jsonwebtoken';
import type { AddressInfo } from 'node:net';
import {
  createAccessToken,
  createAutoTrackToken,
  hashPassword,
  hashResetOtp,
  isValidEmail,
  normalizePhone,
  parseStrictBoolean,
  phoneEquals,
  validatePasswordComplexity,
  verifyAutoTrackToken,
  verifyBearerToken,
  verifyPassword,
  assertJwtSecretConfigured,
  createRefreshToken,
  getJwtSecret,
  verifyRefreshToken,
} from './security.ts';
import { categorizeNarration, MAX_MONEY_AMOUNT, normalizeDateStr, parseCsvStatementText, parseCsvStatementTextWithMeta } from './imports.ts';
import {
  hasOtpLeak,
  maskUtrForDisplay,
  parseNotificationPayload,
  processAndIngestNotification,
  redactSensitiveNotificationText,
  scanOtpLeaksInExports,
  scrubOtpLeaksInStore,
  AUTO_TRACK_RAW_PLACEHOLDER,
  hasStoredDigitSequence,
  stripStoredDigitSequences,
  hasDedupReasonLeak,
  sanitizeDedupReason,
  sanitizeStoredOtpText,
  stripEmbeddedBareCodes,
} from './notifications.ts';
import { generateFallbackFinancialAdvice, queryGeminiAdvisor } from './advisor.ts';
import { __storeTestHooks, commitMutation, InMemoryStore, legacyMigrationBackupDropSql, resetStorePersistenceForTests, store, withTiDbMigrationLock } from './store.ts';
import { maskFreeTextAmounts } from './routes.ts';
import { createConfiguredApp, isAllowedOriginBySuffix } from '../server.ts';

test('password complexity validation enforces 8-64 chars with letters, digits, and symbols', () => {
  assert.equal(validatePasswordComplexity('Abc123!@'), null);
  assert.equal(validatePasswordComplexity('ValidLongPassword@2026'), null);
  assert.ok(validatePasswordComplexity('short1!'));
  assert.ok(validatePasswordComplexity('A1!a'.repeat(17)));
  assert.ok(validatePasswordComplexity('abcdefgh'));
  assert.ok(validatePasswordComplexity('Abcdefg1'));
});

test('bcrypt password hashing, strict boolean parsing, and JWT verification round-trip', async () => {
  const hash = await hashPassword('Kuber1x!');
  assert.equal(await verifyPassword('Kuber1x!', hash), true);
  assert.equal(await verifyPassword('Wrong123!', hash), false);

  assert.equal(parseStrictBoolean(true), true);
  assert.equal(parseStrictBoolean(false), false);
  assert.equal(parseStrictBoolean('false'), false);
  assert.equal(parseStrictBoolean('0'), false);
  assert.equal(parseStrictBoolean('true'), false);
  assert.equal(parseStrictBoolean('1'), false);
  assert.equal(parseStrictBoolean('yes'), false);

  const token = createAccessToken({ sub: 'SB12345678', email: 'test@example.com', phone: '9876543210', rm: true });
  const decoded = verifyBearerToken(token);
  assert.ok(decoded);
  assert.equal(decoded.user_id, 'SB12345678');
  assert.equal(decoded.email, 'test@example.com');
  assert.equal(decoded.rm, true);

  const otpA = hashResetOtp('SBUSER1', '123456');
  const otpB = hashResetOtp('SBUSER2', '123456');
  assert.notEqual(otpA, otpB);
});

test('CORS suffix matcher prevents lookalike domain bypasses and requires HTTPS', () => {
  assert.equal(isAllowedOriginBySuffix('https://sub.example.com', ['.example.com']), true);
  assert.equal(isAllowedOriginBySuffix('https://example.com', ['.example.com']), false);
  assert.equal(isAllowedOriginBySuffix('https://evilexample.com', ['.example.com']), false);
  assert.equal(isAllowedOriginBySuffix('http://sub.example.com', ['.example.com']), false);
  assert.equal(isAllowedOriginBySuffix('https://example.com.evil.com', ['.example.com']), false);
  assert.equal(isAllowedOriginBySuffix('not-a-url', ['.example.com']), false);
});

test('phone canonicalization, email length cap, and date calendar validation', () => {
  assert.equal(normalizePhone('+91 98765-43210').value, '+919876543210');
  assert.equal(normalizePhone('9876543210').value, '+919876543210');
  assert.equal(phoneEquals('9876543210', '+919876543210'), true);
  assert.equal(phoneEquals('+19876543210', '+919876543210'), false);
  assert.ok(normalizePhone('12345').error);

  assert.equal(isValidEmail('user@example.com'), true);
  assert.equal(isValidEmail(`${'a'.repeat(145)}@example.com`), false);

  assert.equal(normalizeDateStr('2026-02-31'), null);
  assert.equal(normalizeDateStr('2099-01-01'), null);
  assert.equal(MAX_MONEY_AMOUNT, 1_000_000_000);
});

test('CSV bank statement parser extracts debits, credits, categories, and dates', () => {
  const csv = [
    'Date,Narration,Debit,Credit',
    '15/03/2026,UPI/SWIGGY INSTAMART,845.50,',
    '16/03/2026,SALARY CREDIT ACME CORP,,75000',
    '17/03/2026,Closing Balance,,95000',
  ].join('\n');

  const parsed = parseCsvStatementText(csv);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].type, 'expense');
  assert.equal(parsed[0].amount, 845.5);
  assert.equal(parsed[0].category, 'food');
  assert.equal(parsed[0].date, '2026-03-15');

  assert.equal(parsed[1].type, 'income');
  assert.equal(parsed[1].amount, 75000);
  assert.equal(parsed[1].category, 'Salary');
  assert.equal(normalizeDateStr('05-Jan-2026'), '2026-01-05');
  assert.equal(categorizeNarration('Uber Auto trip', 'expense'), 'travel');
});

test('notification auto-track masks UTRs, strips ignored OTP payloads, supports dry_run, and deduplicates dual alerts', () => {
  const db = new InMemoryStore();
  const baseTime = Date.parse('2026-04-01T10:00:00Z');

  const otp = parseNotificationPayload(
    'com.google.android.apps.messaging',
    'Messages',
    'HDFC',
    'Your OTP is 458912 for Rs 500. Do not share.',
  );
  assert.equal(otp.should_record, false);

  // Dry run parses without mutating ledger or notification logs
  const dry = processAndIngestNotification(
    db,
    'SBUSER001',
    'com.phonepe.app',
    'PhonePe',
    'Payment Successful',
    'Paid ₹450 to Swiggy via UPI Ref 412345678901',
    baseTime,
    { dryRun: true },
  );
  assert.equal(dry.dry_run, true);
  assert.equal(dry.status, 'simulated');
  assert.equal(dry.transaction?.amount, 450);
  assert.equal(db.expenses.length, 0);
  assert.equal(db.notifications.length, 0);

  // Real ingestion creates expense and stores privacy-masked UTR
  const first = processAndIngestNotification(
    db,
    'SBUSER001',
    'com.phonepe.app',
    'PhonePe',
    'Payment Successful',
    'Paid ₹450 to Swiggy via UPI Ref 412345678901',
    baseTime,
  );
  assert.equal(first.status, 'created');
  assert.equal(db.expenses.length, 1);
  assert.equal(db.expenses[0].amount, 450);
  assert.equal(db.expenses[0].category, 'food');
  assert.equal(maskUtrForDisplay(db.notifications[0].utr_ref), '****8901');

  // Second SMS with same UTR deduplicates cleanly even with hashed UTR storage
  const second = processAndIngestNotification(
    db,
    'SBUSER001',
    'com.google.android.apps.messaging',
    'Messages',
    'HDFC Bank',
    'A/c XX1234 debited by Rs.450.00 on 01-Apr-26 Ref 412345678901 Avl Bal Rs.25,000',
    baseTime + 30_000,
  );
  assert.equal(second.status, 'deduplicated');
  assert.equal(db.expenses.length, 1);

  // Ignored OTP SMS does not store raw OTP text
  const ignored = processAndIngestNotification(
    db,
    'SBUSER001',
    'com.google.android.apps.messaging',
    'Messages',
    'Bank OTP 458912',
    'Your OTP is 458912 for Rs 500. Do not share.',
    baseTime + 60_000,
  );
  assert.equal(ignored.status, 'ignored');
  const ignoredRow = db.notifications[db.notifications.length - 1];
  assert.ok(!(ignoredRow.raw_text || '').includes('458912'));
  assert.ok(!(ignoredRow.title || '').includes('458912'));

  // Redaction masks account numbers, balances, OTPs, AND UTR numbers
  const redacted = redactSensitiveNotificationText(
    'Acct XX1234 debited Rs.450 via Ref 412345678901 Avl Bal INR 18,450.00',
  );
  assert.ok(!redacted.includes('18,450'));
  assert.ok(!redacted.includes('XX1234'));
  assert.ok(!redacted.includes('412345678901'));
  assert.match(redacted, /\*\*\*\*8901/);
});

test('fallback financial advisor avoids fabricated defaults when totals are zero', () => {
  const zeroReply = generateFallbackFinancialAdvice('How much should I save?', {
    total_income: 0,
    total_expenses: 0,
    top_category: 'none',
    top_category_amount: 0,
    overall_budget_limit: 35000,
    categories_breakdown: {},
  });
  assert.ok(!zeroReply.includes('50,000'));
  assert.match(zeroReply, /Educational estimates only/i);

  const reply = generateFallbackFinancialAdvice('How can I save more money?', {
    total_income: 80000,
    total_expenses: 30000,
    top_category: 'food',
    top_category_amount: 12000,
    overall_budget_limit: 35000,
    categories_breakdown: { food: 12000, bills: 18000 },
  });
  assert.match(reply, /Food/);
  assert.match(reply, /62\.5%/);
});

test('express server enforces hardened auth, HttpOnly refresh cookies, OTP race protection, idempotency, budgets, CSV export, and minimal health', async () => {
  process.env.KUBERIX_PERSIST = '0';
  store.reset();

  const app = await createConfiguredApp({ skipFrontend: true });
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  try {
    const port = (server.address() as AddressInfo).port;
    const base = `http://127.0.0.1:${port}`;

    // Minimal health payload (#30) + legacy /api/v1/health compatibility (#36) + CSP header (#14)
    const healthGet = await fetch(`${base}/api/health`);
    assert.equal(healthGet.status, 200);
    const healthJson = (await healthGet.json()) as Record<string, unknown>;
    assert.deepEqual(healthJson, { status: 'healthy' });
    assert.ok(healthGet.headers.get('content-security-policy')?.includes("default-src 'self'"));
    assert.equal(healthGet.headers.get('x-powered-by'), null);
    assert.equal(healthGet.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(healthGet.headers.get('x-frame-options'), 'DENY');

    const legacyHealth = await fetch(`${base}/api/v1/health`);
    assert.equal(legacyHealth.status, 200);
    assert.deepEqual(await legacyHealth.json(), { status: 'healthy' });

    const healthHead = await fetch(`${base}/api/health`, { method: 'HEAD' });
    assert.equal(healthHead.status, 200);

    // CORS check
    const cors = await fetch(`${base}/api/auth/login`, {
      method: 'OPTIONS',
      headers: { Origin: 'https://localhost', 'Access-Control-Request-Method': 'POST' },
    });
    assert.equal(cors.status, 204);
    assert.equal(cors.headers.get('access-control-allow-origin'), 'https://localhost');

    const untrustedCors = await fetch(`${base}/api/auth/login`, {
      method: 'OPTIONS',
      headers: { Origin: 'https://evil.onrender.com', 'Access-Control-Request-Method': 'POST' },
    });
    assert.equal(untrustedCors.status, 204);
    assert.equal(untrustedCors.headers.get('access-control-allow-origin'), null);

    // Registration + duplicate anti-enumeration 409 (#3)
    const reg = await fetch(`${base}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Kuberix Test',
        email: 'e2e@example.com',
        phone: '+919876500111',
        password: 'Test@1234',
        remember_me: 'false', // string "false" must NOT be treated as truthy (#13)
      }),
    });
    assert.equal(reg.status, 201);
    const regBody = (await reg.json()) as { access_token: string; user: { email_verified: boolean; has_profile_photo: boolean } };
    assert.equal(regBody.user.email_verified, false);
    assert.equal(regBody.user.has_profile_photo, false);
    const regFalsePayload = JSON.parse(
      Buffer.from(regBody.access_token.split('.')[1], 'base64url').toString('utf8'),
    ) as { rm?: boolean };
    assert.equal(regFalsePayload.rm, false);

    const dupReg = await fetch(`${base}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Duplicate',
        email: 'e2e@example.com',
        phone: '+919876500999',
        password: 'Test@1234',
      }),
    });
    assert.equal(dupReg.status, 409);

    // Login with remember_me: true sets short-lived access JWT + 30d HttpOnly refresh cookie (#13)
    const longLogin = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: '9876500111', password: 'Test@1234', remember_me: true }),
    });
    assert.equal(longLogin.status, 200);
    const setCookieHeader = longLogin.headers.get('set-cookie') || '';
    assert.match(setCookieHeader, /kuberix_rt=/);
    assert.match(setCookieHeader, /HttpOnly/i);
    assert.match(setCookieHeader, /Max-Age=2592000/i);

    const { access_token: token } = (await longLogin.json()) as { access_token: string };
    const loginPayload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8')) as {
      iat: number;
      exp: number;
      rm: boolean;
    };
    assert.equal(loginPayload.rm, true);
    assert.ok(loginPayload.exp - loginPayload.iat <= 60 * 60 * 2); // short-lived access JWT

    // Refresh cookie restores a fresh access token (#13)
    const rtCookie = setCookieHeader.split(';')[0];
    const refreshRes = await fetch(`${base}/api/auth/refresh`, {
      method: 'POST',
      headers: { Cookie: rtCookie },
    });
    assert.equal(refreshRes.status, 200);
    const refreshBody = (await refreshRes.json()) as { access_token: string };
    assert.ok(refreshBody.access_token);

    // Idempotency-Key deduplication on POST /api/expenses (#10) + Backdating (#28)
    const idemKey = 'idem-test-key-0001';
    const addExp1 = await fetch(`${base}/api/expenses/`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        'Idempotency-Key': idemKey,
      },
      body: JSON.stringify({
        category: 'food',
        amount: 180,
        description: '=SUM(A1:A2) Lunch',
        date: '2026-03-14',
      }),
    });
    assert.equal(addExp1.status, 200);
    const exp1Body = (await addExp1.json()) as { id: number; created_at: string };
    assert.ok(exp1Body.created_at.startsWith('2026-03-14'));

    const addExp2 = await fetch(`${base}/api/expenses/`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        'Idempotency-Key': idemKey,
      },
      body: JSON.stringify({
        category: 'food',
        amount: 180,
        description: '=SUM(A1:A2) Lunch',
        date: '2026-03-14',
      }),
    });
    assert.equal(addExp2.status, 200);
    assert.equal(addExp2.headers.get('x-idempotent-replay'), 'true');
    assert.equal(((await addExp2.json()) as { id: number }).id, exp1Body.id);

    // Server-synced budgets preserve 0 and null + custom categories (#19, #20)
    const putBudget = await fetch(`${base}/api/budgets`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        overall_limit: 0,
        category_limits: { food: 0, travel: 2500 },
        custom_categories: ['pets', 'subscriptions'],
      }),
    });
    assert.equal(putBudget.status, 200);
    const savedBudget = (await putBudget.json()) as {
      overall_limit: number;
      category_limits: Record<string, number>;
      custom_categories: string[];
    };
    assert.equal(savedBudget.overall_limit, 0);
    assert.equal(savedBudget.category_limits.food, 0);
    assert.deepEqual(savedBudget.custom_categories, ['pets', 'subscriptions']);

    // Pagination headers on /api/expenses (#17)
    const expList = await fetch(`${base}/api/expenses/`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(expList.status, 200);
    assert.equal(expList.headers.get('x-total-count'), '1');
    assert.equal(expList.headers.get('x-has-more'), 'false');

    // Email verification flow (#2): fails closed 503 when Brevo is unconfigured, succeeds 200 when configured
    const reqVerifyUnconfigured = await fetch(`${base}/api/auth/verify-contact/request`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(reqVerifyUnconfigured.status, 503);
    const prevKey = process.env.BREVO_API_KEY;
    const prevSender = process.env.BREVO_SENDER_EMAIL;
    process.env.BREVO_API_KEY = 'test-key-present';
    process.env.BREVO_SENDER_EMAIL = 'noreply@example.com';
    try {
      const reqVerify = await fetch(`${base}/api/auth/verify-contact/request`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      assert.equal(reqVerify.status, 200);
    } finally {
      if (prevKey === undefined) delete process.env.BREVO_API_KEY;
      else process.env.BREVO_API_KEY = prevKey;
      if (prevSender === undefined) delete process.env.BREVO_SENDER_EMAIL;
      else process.env.BREVO_SENDER_EMAIL = prevSender;
    }
    // Inject a known verification OTP for confirmation check
    const userId = store.users.find((u) => u.email === 'e2e@example.com')!.user_id;
    store.emailVerificationOtps.push({
      id: store.nextId('emailOtp'),
      user_id: userId,
      email: 'e2e@example.com',
      otp_hash: hashResetOtp(userId, '246810'),
      attempts: 0,
      used: false,
      expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
      created_at: new Date().toISOString(),
    });
    const confirmVerify = await fetch(`${base}/api/auth/verify-contact/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ otp: '246810' }),
    });
    assert.equal(confirmVerify.status, 200);
    assert.equal(((await confirmVerify.json()) as { user: { email_verified: boolean } }).user.email_verified, true);

    // Full-history CSV export after email verification escapes spreadsheet formulas and sets no-store (#28)
    const csvRes = await fetch(`${base}/api/transactions/export.csv`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(csvRes.status, 200);
    assert.equal(csvRes.headers.get('cache-control'), 'no-store');
    const csvText = await csvRes.text();
    assert.match(csvText, /'=SUM\(A1:A2\) Lunch/);
    assert.match(csvText, /2026-03-14/);

    // Parallel OTP password-reset race protection (#9) — only ONE of two concurrent requests may succeed!
    const raceUser = await fetch(`${base}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Race User',
        email: 'race@example.com',
        phone: '+919876500444',
        password: 'Test@1234',
        remember_me: false,
      }),
    });
    assert.equal(raceUser.status, 201);
    const raceBody = (await raceUser.json()) as { access_token: string; user: { user_id: string } };
    store.passwordResetOtps.push({
      id: store.nextId('otp'),
      user_id: raceBody.user.user_id,
      email: 'race@example.com',
      otp_hash: hashResetOtp(raceBody.user.user_id, '777888'),
      attempts: 0,
      used: false,
      expires_at: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
      created_at: new Date().toISOString(),
    });
    const [r1, r2] = await Promise.all([
      fetch(`${base}/api/auth/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: 'race@example.com', otp: '777888', new_password: 'NewPass@1' }),
      }),
      fetch(`${base}/api/auth/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: 'race@example.com', otp: '777888', new_password: 'NewPass@2' }),
      }),
    ]);
    const statuses = [r1.status, r2.status].sort();
    assert.deepEqual(statuses, [200, 400]);

    // Password change preserves remember_me=false (never silently upgrades to 30d) and revokes old JWT (#8, #13)
    const loginShort = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'race@example.com', password: r1.status === 200 ? 'NewPass@1' : 'NewPass@2', remember_me: false }),
    });
    assert.equal(loginShort.status, 200);
    const { access_token: shortTok } = (await loginShort.json()) as { access_token: string };
    const pwRes = await fetch(`${base}/api/auth/password`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${shortTok}` },
      body: JSON.stringify({
        current_password: r1.status === 200 ? 'NewPass@1' : 'NewPass@2',
        new_password: 'Rotated@99',
      }),
    });
    assert.equal(pwRes.status, 200);
    const pwCookie = pwRes.headers.get('set-cookie') || '';
    assert.ok(!pwCookie.includes('Max-Age=2592000'));
    const { access_token: rotatedShort } = (await pwRes.json()) as { access_token: string };
    const rotPayload = JSON.parse(Buffer.from(rotatedShort.split('.')[1], 'base64url').toString('utf8')) as { rm?: boolean };
    assert.equal(rotPayload.rm, false);

    // Old token fails 401; rotated token succeeds 200
    assert.equal((await fetch(`${base}/api/auth/me`, { headers: { Authorization: `Bearer ${shortTok}` } })).status, 401);
    assert.equal((await fetch(`${base}/api/auth/me`, { headers: { Authorization: `Bearer ${rotatedShort}` } })).status, 200);

    // Lazy profile photo endpoint (#4)
    const photoGet = await fetch(`${base}/api/auth/profile-photo`, {
      headers: { Authorization: `Bearer ${rotatedShort}` },
    });
    assert.equal(photoGet.status, 200);
    assert.deepEqual(await photoGet.json(), { profile_photo: null });

    // Logout revokes access & clears refresh cookie
    const logoutRes = await fetch(`${base}/api/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(logoutRes.status, 200);
    assert.equal((await fetch(`${base}/api/auth/me`, { headers: { Authorization: `Bearer ${token}` } })).status, 401);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('commitMutation rolls back in-memory state when persistence fails', () => {
  const tmpFile = path.join(os.tmpdir(), `kuberix-not-a-dir-${process.pid}-${Date.now()}`);
  fs.writeFileSync(tmpFile, 'blocker', 'utf8');
  try {
    const badTarget = path.join(tmpFile, 'nested.json');
    const script = `
      const s = await import('./server/store.ts');
      await s.initStorePersistence();
      const res = await s.commitMutation(() => {
        s.store.expenses.push({
          id: s.store.nextId('expense'),
          user_id: 'SBTEST',
          amount: 99,
          category: 'food',
          description: 'Poison',
          created_at: new Date().toISOString(),
        });
      });
      if (res.ok !== false || s.store.expenses.length !== 0) {
        console.error('Rollback failed', res, s.store.expenses.length);
        process.exit(1);
      }
      console.log('ROLLBACK_OK');
    `;
    const out = execFileSync(process.execPath, ['--experimental-strip-types', '-e', script], {
      cwd: process.cwd(),
      env: { ...process.env, KUBERIX_PERSIST: '1', KUBERIX_DATA_FILE: badTarget, DATABASE_URL: '' },
      encoding: 'utf8',
    });
    assert.match(out, /ROLLBACK_OK/);
  } finally {
    fs.rmSync(tmpFile, { force: true });
  }
});

test('corrupt JSON store is quarantined instead of silently overwritten', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kuberix-corrupt-'));
  const dataFile = path.join(tmpDir, 'store.json');
  fs.writeFileSync(dataFile, '{corrupt json', 'utf8');
  try {
    const script = `
      const s = await import('./server/store.ts');
      await s.initStorePersistence();
      console.log('BOOT_OK:' + s.store.users.length);
    `;
    const out = execFileSync(process.execPath, ['--experimental-strip-types', '-e', script], {
      cwd: process.cwd(),
      env: { ...process.env, KUBERIX_PERSIST: '1', KUBERIX_DATA_FILE: dataFile, DATABASE_URL: '', ALLOW_DB_FALLBACK: '1' },
      encoding: 'utf8',
    });
    assert.match(out, /BOOT_OK:0/);
    const files = fs.readdirSync(tmpDir);
    assert.ok(files.some((f) => f.startsWith('store.json.corrupt-')));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('production boot fails closed without DATABASE_URL and never poisons initialization state', () => {
  const script = `
    import { initStorePersistence } from './server/store.ts';
    let firstFailed = false;
    let secondFailed = false;
    try { await initStorePersistence(); } catch { firstFailed = true; }
    try { await initStorePersistence(); } catch { secondFailed = true; }
    if (!firstFailed || !secondFailed) { process.exit(2); }
    console.log('NO_POISON_OK');
  `;
  const out = execFileSync(process.execPath, ['--experimental-strip-types', '-e', script], {
    cwd: process.cwd(),
    env: { ...process.env, NODE_ENV: 'production', DATABASE_URL: '', ALLOW_DB_FALLBACK: '', KUBERIX_PERSIST: '1' },
    encoding: 'utf8',
  });
  assert.match(out, /NO_POISON_OK/);
});

test('UUID ids, duplicate-id reassignment, and orphan cleanup on restore', () => {
  const s = new InMemoryStore();
  const a = s.nextId('expense'); const b = s.nextId('expense');
  assert.notEqual(a, b);
  assert.match(String(a), /^[0-9a-f-]{36}$/);
  s.restore({
    users: [{ id: 1, user_id: 'u1', name: 'A', email: 'a@x.in', phone: null, password_hash: 'h', profile_photo: null, created_at: new Date().toISOString() }],
    expenses: [
      { id: 5, user_id: 'u1', amount: 1, category: 'Food', description: null, created_at: new Date().toISOString() },
      { id: 5, user_id: 'u1', amount: 2, category: 'Food', description: null, created_at: new Date().toISOString() },
      { id: 6, user_id: 'ghost', amount: 3, category: 'Food', description: null, created_at: new Date().toISOString() },
    ],
  });
  assert.equal(s.expenses.length, 2);
  assert.notEqual(String(s.expenses[0].id), String(s.expenses[1].id));
});

test('scoped Auto-Track token is restricted to ingest, survives 60m access expiry design, and revokes on logout', async () => {
  process.env.KUBERIX_PERSIST = '0';
  store.reset();
  const app = await createConfiguredApp({ skipFrontend: true });
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  try {
    const addr = server.address() as AddressInfo;
    const base = `http://127.0.0.1:${addr.port}`;

    const regRes = await fetch(`${base}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'AutoTrack Tester',
        email: 'autotrack.scope@example.com',
        phone: '+919811223344',
        password: 'Kuberix@2026!',
        remember_me: true,
      }),
    });
    assert.equal(regRes.status, 201);
    const regBody = (await regRes.json()) as { access_token: string; user: { user_id: string } };
    const token = regBody.access_token;

    // Mint scoped Auto-Track token (verified unit-level claim separation too)
    const atRes = await fetch(`${base}/api/auth/autotrack-token`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(atRes.status, 200);
    const atBody = (await atRes.json()) as { autotrack_token: string; scoped_to: string[] };
    assert.ok(atBody.autotrack_token);
    assert.equal(verifyBearerToken(atBody.autotrack_token), null);
    const decodedAt = verifyAutoTrackToken(atBody.autotrack_token);
    assert.ok(decodedAt);
    assert.equal(decodedAt.rm, true);
    assert.equal(decodedAt.scope, 'autotrack');

    // Scoped token CANNOT read profile or notification logs
    const meBlocked = await fetch(`${base}/api/auth/me`, {
      headers: { Authorization: `Bearer ${atBody.autotrack_token}` },
    });
    assert.equal(meBlocked.status, 401);
    const logsBlocked = await fetch(`${base}/api/notifications/logs`, {
      headers: { Authorization: `Bearer ${atBody.autotrack_token}` },
    });
    assert.equal(logsBlocked.status, 401);

    // Scoped token CAN ingest payment notifications
    const ingestOk = await fetch(`${base}/api/notifications/ingest`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${atBody.autotrack_token}`,
      },
      body: JSON.stringify({
        package_name: 'com.google.android.apps.nbu.paisa.user',
        app_name: 'GPay',
        title: 'Paid to Coffee Shop',
        text: 'Rs. 180.00 debited from A/c XX4021 via UPI Ref 987654321098.',
        timestamp_ms: Date.now(),
      }),
    });
    assert.equal(ingestOk.status, 200);
    const ingestData = (await ingestOk.json()) as { status: string };
    assert.equal(ingestData.status, 'created');

    // Dashboard returns all-time savings & current-month expenses even when queried for a past month
    const dashPast = await fetch(`${base}/api/dashboard/?month=2025-01`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(dashPast.status, 200);
    const dashBody = (await dashPast.json()) as {
      total_expenses: number;
      current_month_expenses: number;
      all_time_savings: number;
    };
    assert.equal(dashBody.total_expenses, 0);
    assert.equal(dashBody.current_month_expenses, 180);
    assert.equal(dashBody.all_time_savings, -180);

    // Advisor validates month=all vs invalid month and does not send deprecated Google Font CSP sources
    const csp = dashPast.headers.get('content-security-policy') || '';
    assert.ok(!csp.includes('fonts.googleapis.com'));
    assert.ok(!csp.includes('fonts.gstatic.com'));

    const advInvalid = await fetch(`${base}/api/insights/advisor/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ question: 'How much did I spend?', month: 'bad-month' }),
    });
    assert.equal(advInvalid.status, 400);

    const advAll = await fetch(`${base}/api/insights/advisor/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ question: 'Summary please', month: 'all' }),
    });
    assert.equal(advAll.status, 200);

    // Logout with autotrack_token revokes it immediately on the server
    const logoutRes = await fetch(`${base}/api/auth/logout`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ autotrack_token: atBody.autotrack_token }),
    });
    assert.equal(logoutRes.status, 200);

    const ingestRevoked = await fetch(`${base}/api/notifications/ingest`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${atBody.autotrack_token}`,
      },
      body: JSON.stringify({
        app_name: 'GPay',
        text: 'Rs. 100 paid to Chai',
        timestamp_ms: Date.now(),
      }),
    });
    assert.equal(ingestRevoked.status, 401);

    // Also verify manual createAutoTrackToken helper respects rm=false short session cap
    const shortAt = createAutoTrackToken({ sub: regBody.user.user_id, rm: false });
    const parsedShort = verifyAutoTrackToken(shortAt.token);
    assert.ok(parsedShort && parsedShort.rm === false);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('CSV export gate matches email verification + no-store, single active Auto-Track JTI replaces/revokes, and OTP counterparty leaks are stripped/scrubbed', async () => {
  process.env.KUBERIX_PERSIST = '0';
  store.reset();
  const prevBrevoKey = process.env.BREVO_API_KEY;
  const prevBrevoSender = process.env.BREVO_SENDER_EMAIL;
  process.env.BREVO_API_KEY = 'test-key-present';
  process.env.BREVO_SENDER_EMAIL = 'noreply@example.com';

  const app = await createConfiguredApp({ skipFrontend: true });
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  try {
    const addr = server.address() as AddressInfo;
    const base = `http://127.0.0.1:${addr.port}`;

    const regRes = await fetch(`${base}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Security Gate User',
        email: 'gate.test@example.com',
        phone: '+919822334455',
        password: 'Kuberix@2026!',
        remember_me: true,
      }),
    });
    assert.equal(regRes.status, 201);
    const { access_token: token, user } = (await regRes.json()) as {
      access_token: string;
      user: { user_id: string };
    };

    // 1. Unverified user must be blocked 403 on CSV export just like JSON export/delete
    const csvBlocked = await fetch(`${base}/api/transactions/export.csv`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(csvBlocked.status, 403);
    const blockedBody = (await csvBlocked.json()) as { code?: string };
    assert.equal(blockedBody.code, 'email_unverified');

    const jsonBlocked = await fetch(`${base}/api/auth/export`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(jsonBlocked.status, 403);

    // Mark user verified, verify CSV export succeeds with Cache-Control: no-store
    const stored = store.users.find((u) => u.user_id === user.user_id)!;
    stored.email_verified = true;

    const csvOk = await fetch(`${base}/api/transactions/export.csv`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(csvOk.status, 200);
    assert.equal(csvOk.headers.get('cache-control'), 'no-store');

    const jsonOk = await fetch(`${base}/api/auth/export`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(jsonOk.status, 200);
    assert.equal(jsonOk.headers.get('cache-control'), 'no-store');

    // 2. Multi-device Auto-Track JTIs: minting on device B keeps device A active; per-device DELETE revokes only that token
    const mintA = await fetch(`${base}/api/auth/autotrack-token`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(mintA.status, 200);
    const tokenA = ((await mintA.json()) as { autotrack_token: string }).autotrack_token;

    const mintB = await fetch(`${base}/api/auth/autotrack-token`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(mintB.status, 200);
    const tokenB = ((await mintB.json()) as { autotrack_token: string }).autotrack_token;

    // Device A stays active after Device B mints its own token
    const useA = await fetch(`${base}/api/notifications/ingest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ app_name: 'GPay', text: 'Rs. 120 paid to Tea Stall', timestamp_ms: Date.now() }),
    });
    assert.equal(useA.status, 200);

    // Revoking token A explicitly leaves token B active (and DELETE sets Cache-Control: no-store)
    const delA = await fetch(`${base}/api/auth/autotrack-token`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ autotrack_token: tokenA }),
    });
    assert.equal(delA.status, 200);
    assert.equal(delA.headers.get('cache-control'), 'no-store');
    const useAAfterDel = await fetch(`${base}/api/notifications/ingest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ app_name: 'GPay', text: 'Rs. 130 paid to Tea Stall', timestamp_ms: Date.now() }),
    });
    assert.equal(useAAfterDel.status, 401);

    // Token B still works cleanly and safely strips OTP patterns from counterparty & description
    const useB = await fetch(`${base}/api/notifications/ingest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenB}` },
      body: JSON.stringify({
        package_name: 'com.google.android.apps.messaging',
        app_name: 'Messages',
        title: 'HDFC Bank Alert',
        text: 'Rs. 640.00 paid to Swiggy OTP is 849201, code 1234. Do not share with anyone.',
        timestamp_ms: Date.now(),
      }),
    });
    assert.equal(useB.status, 200);
    const useBJson = (await useB.json()) as {
      status: string;
      transaction: { description: string };
    };
    assert.equal(useBJson.status, 'created');
    assert.ok(!useBJson.transaction.description.includes('849201'));
    assert.ok(!useBJson.transaction.description.includes('1234'));
    assert.ok(!/otp|do not share|code/i.test(useBJson.transaction.description));

    // SMS with OTP and no clean merchant falls back to bank/app label only (never SMS text)
    const fallbackOtpSms = await fetch(`${base}/api/notifications/ingest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenB}` },
      body: JSON.stringify({
        package_name: 'com.google.android.apps.messaging',
        app_name: 'Messages',
        title: 'Bank SMS',
        text: 'INR 350.00 debited from HDFC Bank A/c XX4021 for OTP is 998877 verification code 4455 do not share.',
        timestamp_ms: Date.now(),
      }),
    });
    assert.equal(fallbackOtpSms.status, 200);
    const fallbackJson = (await fallbackOtpSms.json()) as { transaction: { description: string } };
    assert.ok(!fallbackJson.transaction.description.includes('998877'));
    assert.ok(!fallbackJson.transaction.description.includes('4455'));
    assert.ok(!/otp|do not share/i.test(fallbackJson.transaction.description));

    // Even include_raw=1 returns redacted raw_text cleanly (never raw OTPs)
    const logsRawRes = await fetch(`${base}/api/notifications/logs?include_raw=1`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(logsRawRes.status, 200);
    const logsBody = (await logsRawRes.json()) as {
      logs: Array<{ raw_text: string; counterparty: string | null }>;
    };
    for (const row of logsBody.logs) {
      assert.ok(!row.raw_text.includes('849201'));
      assert.ok(!row.raw_text.includes('998877'));
      assert.ok(!/do\s+not\s+share/i.test(row.raw_text));
      assert.ok(!/\b(849201|998877|1234|4455)\b/.test(row.counterparty || ''));
    }

    // Legacy store scrubber clears historical leaks across notifications, expenses (category + description), incomes, and budgets (custom_categories + category_limits)
    store.expenses.push({
      id: store.nextId('expense'),
      user_id: user.user_id,
      amount: 250,
      category: 'Swiggy OTP is 556677',
      description: 'Swiggy OTP is 556677 code 9876 Do not share (via Messages) [Auto]',
      created_at: new Date().toISOString(),
    });
    store.incomes.push({
      id: store.nextId('income'),
      user_id: user.user_id,
      amount: 500,
      source: 'UPI • OTP is 112233 Do not share',
      note: 'Auto-tracked code 1122',
      created_at: new Date().toISOString(),
    });
    store.budgets.push({
      id: store.nextId('budget'),
      user_id: user.user_id,
      overall_limit: 10000,
      category_limits: { 'swiggy otp is 556677': 1500, food: 3000 },
      custom_categories: ['swiggy otp is 556677', 'pets'],
      updated_at: new Date().toISOString(),
    });
    store.notifications.push({
      id: store.nextId('notification'),
      user_id: user.user_id,
      package_name: 'com.android.mms',
      app_name: 'Messages',
      source_kind: 'sms',
      title: 'OTP is 556677',
      raw_text: 'Rs. 250 paid to Swiggy OTP is 556677 code 9876 do not share with anyone',
      fingerprint: 'legacy-fp',
      utr_ref: null,
      tx_type: 'expense',
      amount: 250,
      category: 'Swiggy OTP is 556677',
      counterparty: 'Swiggy OTP is 556677 Do not share',
      status: 'created',
      dedup_reason: null,
      linked_tx_id: null,
      linked_capture_id: null,
      received_at: new Date().toISOString(),
    });
    const scrubbed = scrubOtpLeaksInStore(store);
    assert.ok(
      scrubbed.expensesUpdated >= 1 &&
        scrubbed.expenseCategoriesUpdated >= 1 &&
        scrubbed.expenseDescriptionsUpdated >= 1 &&
        scrubbed.incomesUpdated >= 1 &&
        scrubbed.budgetsUpdated >= 1 &&
        scrubbed.budgetCategoriesCleaned >= 1 &&
        scrubbed.budgetLimitsCleaned >= 1 &&
        scrubbed.notificationsUpdated >= 1,
    );
    const cleanExp = store.expenses.find((e) => e.amount === 250)!;
    assert.equal(cleanExp.category, 'other');
    assert.ok(!cleanExp.description!.includes('556677') && !/otp|do not share|9876/i.test(cleanExp.description!));
    const cleanInc = store.incomes.find((i) => i.amount === 500)!;
    assert.equal(cleanInc.source, 'Other');
    assert.ok(!/1122|code|otp/i.test(cleanInc.note || ''));
    const cleanBudget = store.budgets.find((b) => b.user_id === user.user_id)!;
    assert.deepEqual(cleanBudget.custom_categories, ['pets']);
    assert.equal(cleanBudget.category_limits['swiggy otp is 556677'], undefined);
    assert.equal(cleanBudget.category_limits.other, 1500);

    // Export scanner confirms zero remaining OTP leaks across all tables
    const exportScan = scanOtpLeaksInExports(store.snapshot());
    assert.equal(exportScan.clean, true);
    assert.equal(exportScan.findings.length, 0);

    // CLI --dry-run test against isolated file store verifies ZERO writes happen
    const dryTmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kuberix-dryrun-'));
    try {
      const dryFile = path.join(dryTmpDir, 'store.json');
      fs.writeFileSync(
        dryFile,
        JSON.stringify({
          version: 1,
          users: [
            {
              id: 'u1',
              user_id: 'SBDRY1',
              name: 'Dry',
              email: 'dry@example.com',
              phone: null,
              password_hash: 'h',
              profile_photo: null,
              created_at: new Date().toISOString(),
            },
          ],
          expenses: [
            {
              id: 'e1',
              user_id: 'SBDRY1',
              amount: 100,
              category: 'Vendor OTP is 432199',
              description: 'Vendor OTP is 432199 Do not share',
              created_at: new Date().toISOString(),
            },
          ],
          incomes: [],
          watchlist: [],
          holdings: [],
          notifications: [],
          passwordResetOtps: [],
          emailVerificationOtps: [],
          budgets: [
            {
              id: 'b1',
              user_id: 'SBDRY1',
              overall_limit: 5000,
              category_limits: { 'vendor otp is 432199': 500 },
              custom_categories: ['vendor otp is 432199'],
              updated_at: new Date().toISOString(),
            },
          ],
        }),
        'utf8',
      );
      const beforeText = fs.readFileSync(dryFile, 'utf8');
      let dryOut = '';
      let dryExit = 0;
      try {
        dryOut = execFileSync(
          process.execPath,
          [path.resolve('node_modules/tsx/dist/cli.mjs'), 'server/cleanup-otp-leaks.ts', '--dry-run'],
          {
            cwd: process.cwd(),
            env: { ...process.env, KUBERIX_PERSIST: '1', KUBERIX_DATA_FILE: dryFile, DATABASE_URL: '' },
            encoding: 'utf8',
          },
        );
      } catch (err) {
        const e = err as { status?: number; stdout?: string };
        dryExit = e.status ?? 1;
        dryOut = String(e.stdout || '');
      }
      assert.equal(dryExit, 2);
      assert.match(dryOut, /DRY RUN \(zero writes made\): would update .*\(categories=1, descriptions=1\).*\(custom_categories=1, category_limits=1\)/);
      assert.equal(fs.readFileSync(dryFile, 'utf8'), beforeText);
    } finally {
      fs.rmSync(dryTmpDir, { recursive: true, force: true });
    }

    // Disable via DELETE revokes active token B immediately
    const delAt = await fetch(`${base}/api/auth/autotrack-token`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(delAt.status, 200);
    const useBAfterDel = await fetch(`${base}/api/notifications/ingest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenB}` },
      body: JSON.stringify({ app_name: 'GPay', text: 'Rs. 90 paid to Cafe', timestamp_ms: Date.now() }),
    });
    assert.equal(useBAfterDel.status, 401);

    // Category "constructor" or "#invalid" must never corrupt analytics or lock out budgets
    const expCtor = await fetch(`${base}/api/expenses`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ amount: 250, category: 'constructor', description: 'Safe sum test' }),
    });
    assert.equal(expCtor.status, 200);
    const expHash = await fetch(`${base}/api/expenses`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ amount: 150, category: '#hash-cat', description: 'Budget safe test' }),
    });
    assert.equal(expHash.status, 200);
    const dashAfter = (await (await fetch(`${base}/api/dashboard`, { headers: { Authorization: `Bearer ${token}` } })).json()) as {
      expense_categories: Array<{ category: string; amount: number }>;
    };
    const ctorBucket = dashAfter.expense_categories.find((c) => c.category === 'constructor');
    assert.equal(typeof ctorBucket?.amount, 'number');
    assert.equal(ctorBucket?.amount, 250);
    const budgetGetAfter = (await (await fetch(`${base}/api/budgets`, { headers: { Authorization: `Bearer ${token}` } })).json()) as {
      custom_categories: string[];
    };
    assert.ok(!budgetGetAfter.custom_categories.includes('#hash-cat'));

    // Hidden JSON export is blocked (it would be a blank, unusable backup)
    const maskedExportRes = await fetch(`${base}/api/auth/export?hide_balances=1`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(maskedExportRes.status, 409);
    assert.equal(((await maskedExportRes.json()) as { code?: string }).code, 'balances_hidden');

    // Search by IST YYYY-MM-DD date works on /api/transactions
    const todayIst = new Date(Date.now() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const searchByDate = (await (
      await fetch(`${base}/api/transactions?q=${todayIst}`, { headers: { Authorization: `Bearer ${token}` } })
    ).json()) as { total: number };
    assert.ok(searchByDate.total >= 1);

    // Disabled Invest endpoints return 410 Gone
    const holdingsGone = await fetch(`${base}/api/holdings`, { headers: { Authorization: `Bearer ${token}` } });
    assert.equal(holdingsGone.status, 410);

    // Mint C then logout WITHOUT sending C in logout body -> active record cleared, C fails 401!
    const mintC = await fetch(`${base}/api/auth/autotrack-token`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    const tokenC = ((await mintC.json()) as { autotrack_token: string }).autotrack_token;
    const logoutWithoutBody = await fetch(`${base}/api/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(logoutWithoutBody.status, 200);
    const useCAfterLogout = await fetch(`${base}/api/notifications/ingest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenC}` },
      body: JSON.stringify({ app_name: 'GPay', text: 'Rs. 90 paid to Cafe', timestamp_ms: Date.now() }),
    });
    assert.equal(useCAfterLogout.status, 401);

    // Cross-site Origin on state-changing API requests is rejected 403
    const csrfLogout = await fetch(`${base}/api/auth/logout`, {
      method: 'POST',
      headers: { Origin: 'https://evil.example' },
    });
    assert.equal(csrfLogout.status, 403);

    // Pre-auth 3DS OTP SMS with "payment of" must be ignored, not logged as expense
    const preAuthOtp = processAndIngestNotification(
      store,
      user.user_id,
      'com.google.android.apps.messaging',
      'Messages',
      'HDFC Bank',
      'Use 458912 as OTP for payment of Rs. 1,299 on Flipkart. Do not share.',
      Date.now(),
    );
    assert.equal(preAuthOtp.status, 'ignored');
  } finally {
    if (prevBrevoKey === undefined) delete process.env.BREVO_API_KEY;
    else process.env.BREVO_API_KEY = prevBrevoKey;
    if (prevBrevoSender === undefined) delete process.env.BREVO_SENDER_EMAIL;
    else process.env.BREVO_SENDER_EMAIL = prevBrevoSender;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('cleanup CLI typo guard, asset_symbol scrub, dry-run exit codes, and 0600 backup safety', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kuberix-cleanup-hardening-'));
  const tsxCli = path.resolve('node_modules/tsx/dist/cli.mjs');
  const runCli = (args: string[], storeFile: string) => {
    try {
      const stdout = execFileSync(process.execPath, [tsxCli, 'server/cleanup-otp-leaks.ts', ...args], {
        cwd: process.cwd(),
        env: { ...process.env, KUBERIX_PERSIST: '1', KUBERIX_DATA_FILE: storeFile, DATABASE_URL: '' },
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      return { status: 0, stdout, stderr: '' };
    } catch (err) {
      const e = err as { status?: number; stdout?: string; stderr?: string };
      return { status: e.status ?? 1, stdout: String(e.stdout || ''), stderr: String(e.stderr || '') };
    }
  };

  try {
    const storeFile = path.join(tmpDir, 'store.json');
    const backupFile = path.join(tmpDir, 'existing-backup.json');
    fs.writeFileSync(
      storeFile,
      JSON.stringify({
        version: 1,
        users: [
          {
            id: 'u1',
            user_id: 'SBCLEAN1',
            name: 'Cleaner',
            email: 'clean@example.com',
            phone: null,
            password_hash: 'h',
            profile_photo: null,
            created_at: new Date().toISOString(),
          },
        ],
        expenses: [
          {
            id: 'e1',
            user_id: 'SBCLEAN1',
            amount: 99,
            category: 'food',
            description: 'Glued OTP123456789 and spaced 123 456',
            created_at: new Date().toISOString(),
          },
        ],
        incomes: [],
        holdings: [
          {
            id: 'h1',
            user_id: 'SBCLEAN1',
            asset_name: 'Nifty ETF',
            asset_symbol: 'OTP123456',
            asset_type: 'ETF',
            quantity: 1,
            average_buy_price: 200,
            created_at: new Date().toISOString(),
          },
        ],
        watchlist: [
          {
            id: 'w1',
            user_id: 'SBCLEAN1',
            asset_name: 'Bank Watch',
            asset_symbol: '458912',
            asset_type: 'Stock',
            created_at: new Date().toISOString(),
          },
        ],
        notifications: [],
        passwordResetOtps: [],
        emailVerificationOtps: [],
        budgets: [],
      }),
      'utf8',
    );
    const originalStore = fs.readFileSync(storeFile, 'utf8');

    // 1. Typo & unknown flags MUST exit 2 without mutating the store
    for (const badArgs of [['--dryrun'], ['--bogus-flag'], ['positional'], ['--backup']]) {
      const res = runCli(badArgs, storeFile);
      assert.equal(res.status, 2, `Expected exit 2 for ${badArgs.join(' ')}`);
      assert.match(res.stderr, /Unknown or invalid argument|Missing file path/);
      assert.equal(fs.readFileSync(storeFile, 'utf8'), originalStore);
    }

    // 2. --help exits 0 without touching the store
    const helpRes = runCli(['--help'], storeFile);
    assert.equal(helpRes.status, 0);
    assert.match(helpRes.stdout, /Usage: tsx server\/cleanup-otp-leaks\.ts/);
    assert.equal(fs.readFileSync(storeFile, 'utf8'), originalStore);

    // 3. Exact --dry-run on dirty store exits 2 (never false 0) and makes zero writes
    const dryDirty = runCli(['--dry-run'], storeFile);
    assert.equal(dryDirty.status, 2);
    assert.match(dryDirty.stdout, /holdings\.asset_symbol/);
    assert.match(dryDirty.stdout, /watchlist\.asset_symbol/);
    assert.match(dryDirty.stdout, /CLEAN \(0 remaining leaks\)/);
    assert.equal(fs.readFileSync(storeFile, 'utf8'), originalStore);

    // 4. Pre-existing 0644 backup file MUST be tightened to 0600 on real cleanup
    fs.writeFileSync(backupFile, '{"old":true}\n', { mode: 0o644 });
    fs.chmodSync(backupFile, 0o644);
    assert.equal(fs.statSync(backupFile).mode & 0o777, 0o644);

    const realRun = runCli(['--backup', backupFile, '--verify-exports'], storeFile);
    assert.equal(realRun.status, 0, realRun.stdout + realRun.stderr);
    assert.match(realRun.stdout, /CLEAN \(0 OTP patterns remaining\)/);
    assert.equal(fs.statSync(backupFile).mode & 0o777, 0o600);

    // Verify holdings.asset_symbol & watchlist.asset_symbol were scrubbed cleanly
    const cleanedSnap = JSON.parse(fs.readFileSync(storeFile, 'utf8')) as {
      holdings: Array<{ asset_symbol: string }>;
      watchlist: Array<{ asset_symbol: string | null }>;
    };
    assert.equal(cleanedSnap.holdings[0].asset_symbol, 'ASSET');
    assert.equal(cleanedSnap.watchlist[0].asset_symbol, null);

    // 5. Re-running real cleanup on clean store skips creating a new backup, and --dry-run exits 0
    const noopBackup = path.join(tmpDir, 'should-not-exist.json');
    const noopRun = runCli(['--backup', noopBackup, '--verify-exports'], storeFile);
    assert.equal(noopRun.status, 0);
    assert.match(noopRun.stdout, /Skipping backup and write/);
    assert.equal(fs.existsSync(noopBackup), false);

    const dryClean = runCli(['--dry-run'], storeFile);
    assert.equal(dryClean.status, 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('strict OTP variants (glued/bare/spaced/9-digit) are detected and bare codes never create false expenses', () => {
  process.env.KUBERIX_PERSIST = '0';
  store.reset();
  const dirtyCases = [
    'OTP123456',
    'code:458912',
    'code458912',
    'PIN1234',
    'CVV123',
    '458912',
    '123456789',
    '123 456',
    '123-456',
    '1 2 3 4 5 6',
    '123 456 789',
    'OTP 123456789',
    'G-458912',
    '<#> 458912 AbCdEfGhIjK',
    'Use 458912 for payment of Rs. 1,299',
  ];
  for (const sample of dirtyCases) {
    const scan = scanOtpLeaksInExports({
      expenses: [{ id: '1', user_id: 'u1', amount: 10, category: 'food', description: sample, created_at: new Date().toISOString() }],
      incomes: [],
      budgets: [],
      notifications: [],
      holdings: [],
      watchlist: [],
    });
    assert.equal(scan.clean, false, `Scanner false-CLEAN on "${sample}"`);
  }

  // Legitimate non-OTP texts must NOT trigger false positives
  const safeCases = [
    'Rs. 1,234.56 lunch at cafe',
    'Rent paid 2026-12-12',
    'Delivery to pincode 560001',
    'Order #12345 from Swiggy',
    '2026',
    'Laptop stand',
    'Coffee Shop (via Google Pay) [Auto]',
  ];
  for (const safe of safeCases) {
    const scan = scanOtpLeaksInExports({
      expenses: [{ id: '1', user_id: 'u1', amount: 10, category: 'food', description: safe, created_at: new Date().toISOString() }],
      incomes: [],
      budgets: [],
      notifications: [],
      holdings: [],
      watchlist: [],
    });
    assert.equal(scan.clean, true, `False positive on safe text "${safe}"`);
  }

  // Bare / glued / spaced / 9-digit pre-auth alerts near an amount MUST be ignored (no expense created)
  const bareAlertTexts = [
    'Use 458912 for payment of Rs. 1,299 on Flipkart.',
    'Enter 123 456 to approve Rs. 2,499 spent at Myntra.',
    '123456789 is valid for 5 mins to authorize Rs. 999 debit on HDFC card.',
    '458912 - Rs. 750 payment to Amazon.',
    'G-458912: confirm Rs. 500 payment to Zomato.',
    'OTP123456789 for Rs. 600 payment at Swiggy.',
    '458912',
  ];
  for (const text of bareAlertTexts) {
    const res = processAndIngestNotification(
      store,
      'SB_BARE_TEST',
      'com.google.android.apps.messaging',
      'Messages',
      'Bank Alert',
      text,
      Date.now(),
    );
    assert.equal(res.status, 'ignored', `Bare/variant OTP alert wrongly recorded as ${res.status}: "${text}"`);
  }
  assert.equal(store.expenses.length, 0);
});

test('write-side OTP block, pending-email anti-squat, phone verification, Brevo fail-closed, parallel refresh, and DELETE no-store', async () => {
  process.env.KUBERIX_PERSIST = '0';
  store.reset();
  const prevBrevoKey = process.env.BREVO_API_KEY;
  const prevBrevoSender = process.env.BREVO_SENDER_EMAIL;
  const prevRealEmail = process.env.KUBERIX_TEST_REAL_EMAIL;
  const prevBrevoUrl = process.env.KUBERIX_TEST_BREVO_URL;
  process.env.BREVO_API_KEY = 'test-key-present';
  process.env.BREVO_SENDER_EMAIL = 'noreply@example.com';

  // Local mock Brevo server we can toggle between 201 and 500
  let brevoStatus = 201;
  const brevoServer = http.createServer((_req, res) => {
    res.writeHead(brevoStatus, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(brevoStatus >= 400 ? { message: 'provider down' } : { messageId: 'ok' }));
  });
  await new Promise<void>((resolve) => brevoServer.listen(0, '127.0.0.1', () => resolve()));
  const brevoAddr = brevoServer.address() as AddressInfo;
  process.env.KUBERIX_TEST_REAL_EMAIL = '1';
  process.env.KUBERIX_TEST_BREVO_URL = `http://127.0.0.1:${brevoAddr.port}/v3/smtp/email`;

  const app = await createConfiguredApp({ skipFrontend: true });
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  try {
    const addr = server.address() as AddressInfo;
    const base = `http://127.0.0.1:${addr.port}`;

    // 1. Brevo failure during register reports verification_email_sent: false (never lies true)
    brevoStatus = 500;
    const regFailEmail = await fetch(`${base}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Alice Hardened',
        email: 'alice.hard@example.com',
        phone: '+919800112233',
        password: 'Kuberix@2026!',
        remember_me: true,
      }),
    });
    assert.equal(regFailEmail.status, 201);
    const regFailBody = (await regFailEmail.json()) as {
      access_token: string;
      verification_email_sent: boolean;
      user: { user_id: string; phone_verified: boolean };
    };
    assert.equal(regFailBody.verification_email_sent, false);
    assert.equal(regFailBody.user.phone_verified, false);
    const aliceToken = regFailBody.access_token;
    const aliceCookie = (regFailEmail.headers.get('set-cookie') || '').split(';')[0];

    // Brevo failure: verify-contact/profile fail closed 502; forgot-password stays uniform 200 (no enumeration oracle)
    const reqFail = await fetch(`${base}/api/auth/verify-contact/request`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    assert.equal(reqFail.status, 502);

    const forgotFail = await fetch(`${base}/api/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'alice.hard@example.com' }),
    });
    assert.equal(forgotFail.status, 200);

    const profileEmailFail = await fetch(`${base}/api/auth/profile`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${aliceToken}` },
      body: JSON.stringify({
        name: 'Alice Renamed On Failure',
        email: 'alice.new@example.com',
        phone: '+919800112233',
        current_password: 'Kuberix@2026!',
      }),
    });
    assert.equal(profileEmailFail.status, 502);
    const failProfileBody = (await profileEmailFail.json()) as {
      access_token?: string;
      verification_email_sent?: boolean;
    };
    assert.equal(failProfileBody.verification_email_sent, false);
    // Pending email was reverted cleanly on Brevo failure
    const aliceRec = store.users.find((u) => u.user_id === regFailBody.user.user_id)!;
    assert.equal(aliceRec.pending_email, null);
    assert.equal(aliceRec.name, 'Alice Hardened'); // name rolled back on 502
    let currentAliceToken = failProfileBody.access_token || aliceToken;

    // 2. Write-side OTP block rejects OTP payloads with 422 across all write endpoints
    const blockedWrites = [
      fetch(`${base}/api/expenses`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${currentAliceToken}` },
        body: JSON.stringify({ amount: 50, category: 'food', description: 'OTP123456 do not share' }),
      }),
      fetch(`${base}/api/income`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${currentAliceToken}` },
        body: JSON.stringify({ amount: 100, source: 'Salary', note: '123 456' }),
      }),
      fetch(`${base}/api/budgets`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${currentAliceToken}` },
        body: JSON.stringify({ overall_limit: 5000, custom_categories: ['OTP123456'] }),
      }),
      fetch(`${base}/api/imports/commit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${currentAliceToken}` },
        body: JSON.stringify({
          transactions: [{ type: 'expense', amount: 120, category: 'food', description: '458912' }],
        }),
      }),
      fetch(`${base}/api/auth/profile`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${currentAliceToken}` },
        body: JSON.stringify({
          name: 'OTP123456',
          email: 'alice.hard@example.com',
          phone: '+919800112233',
        }),
      }),
    ];
    for (const resp of await Promise.all(blockedWrites)) {
      assert.equal(resp.status, 422);
    }

    // Also test PUT /expenses/:id and PUT /income/:id + DELETE Cache-Control: no-store
    const goodExp = await (
      await fetch(`${base}/api/expenses`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${currentAliceToken}` },
        body: JSON.stringify({ amount: 75, category: 'food', description: 'Chai' }),
      })
    ).json() as { id: string };
    const putOtpExp = await fetch(`${base}/api/expenses/${goodExp.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${currentAliceToken}` },
      body: JSON.stringify({ description: 'code:998877' }),
    });
    assert.equal(putOtpExp.status, 422);
    const delExp = await fetch(`${base}/api/expenses/${goodExp.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${currentAliceToken}` },
    });
    assert.equal(delExp.status, 200);
    assert.equal(delExp.headers.get('cache-control'), 'no-store');

    // 3. Pending-email anti-squat + phone verification with Brevo healthy
    brevoStatus = 201;
    const changeReq = await fetch(`${base}/api/auth/profile`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${currentAliceToken}` },
      body: JSON.stringify({
        name: 'Alice Hardened',
        email: 'alice.verified@example.com',
        phone: '+919800998877',
        current_password: 'Kuberix@2026!',
      }),
    });
    assert.equal(changeReq.status, 200);
    const changeBody = (await changeReq.json()) as {
      access_token: string;
      email: string;
      phone: string;
      pending_email: string;
      pending_phone: string;
      verification_email_sent: boolean;
    };
    assert.equal(changeBody.verification_email_sent, true);
    assert.equal(changeBody.email, 'alice.hard@example.com');
    assert.equal(changeBody.phone, '+919800112233'); // phone NOT applied before verification!
    assert.equal(changeBody.pending_email, 'alice.verified@example.com');
    assert.equal(changeBody.pending_phone, '+919800998877');
    currentAliceToken = changeBody.access_token;

    // Attacker trying to squat pending email or pending phone via /register gets 409 (NOT 201)
    const squatEmail = await fetch(`${base}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Squatter',
        email: 'alice.verified@example.com',
        phone: '+919800556677',
        password: 'Kuberix@2026!',
      }),
    });
    assert.equal(squatEmail.status, 409);

    const squatPhone = await fetch(`${base}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Squatter 2',
        email: 'squat2@example.com',
        phone: '+919800998877',
        password: 'Kuberix@2026!',
      }),
    });
    assert.equal(squatPhone.status, 409);

    // Inject known OTP bound to pending_email and confirm -> applies BOTH email & phone + marks verified
    store.emailVerificationOtps.push({
      id: store.nextId('emailOtp'),
      user_id: aliceRec.user_id,
      email: 'alice.verified@example.com',
      otp_hash: hashResetOtp(aliceRec.user_id, '654321'),
      attempts: 0,
      used: false,
      expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
      created_at: new Date(Date.now() + 1000).toISOString(),
    });
    const confirmChange = await fetch(`${base}/api/auth/verify-contact/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${currentAliceToken}` },
      body: JSON.stringify({ otp: '654321' }),
    });
    assert.equal(confirmChange.status, 200);
    const confirmBody = (await confirmChange.json()) as {
      access_token: string;
      user: { email: string; phone: string; email_verified: boolean; phone_verified: boolean; pending_email: string | null; pending_phone: string | null };
    };
    assert.equal(confirmBody.user.email, 'alice.verified@example.com');
    assert.equal(confirmBody.user.phone, '+919800998877');
    assert.equal(confirmBody.user.email_verified, true);
    assert.equal(confirmBody.user.phone_verified, false); // email OTP never proves phone ownership
    assert.equal(confirmBody.user.pending_email, null);
    assert.equal(confirmBody.user.pending_phone, null);

    // 4. Parallel multi-tab refresh: two concurrent tabs with the same cookie BOTH get 200 (no logout!)
    const loginForRefresh = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'alice.verified@example.com', password: 'Kuberix@2026!', remember_me: true }),
    });
    assert.equal(loginForRefresh.status, 200);
    const rt0 = (loginForRefresh.headers.get('set-cookie') || '').split(';')[0];
    assert.ok(rt0.startsWith('kuberix_rt='));

    const [tab1, tab2] = await Promise.all([
      fetch(`${base}/api/auth/refresh`, { method: 'POST', headers: { Cookie: rt0 } }),
      fetch(`${base}/api/auth/refresh`, { method: 'POST', headers: { Cookie: rt0 } }),
    ]);
    assert.equal(tab1.status, 200);
    assert.equal(tab2.status, 200);
    const rt1 = (tab1.headers.get('set-cookie') || tab2.headers.get('set-cookie') || '').split(';')[0];
    assert.ok(rt1.startsWith('kuberix_rt='));

    // Rotate rt1 -> rt2, then replaying old ancestor rt0 MUST trigger theft detection (401 + family revoked)
    const rot2 = await fetch(`${base}/api/auth/refresh`, { method: 'POST', headers: { Cookie: rt1 } });
    assert.equal(rot2.status, 200);
    const rt2 = (rot2.headers.get('set-cookie') || '').split(';')[0];

    const stolenReplay = await fetch(`${base}/api/auth/refresh`, { method: 'POST', headers: { Cookie: rt0 } });
    assert.equal(stolenReplay.status, 401);
    // Entire family is now revoked, so even rt2 is rejected
    const afterTheft = await fetch(`${base}/api/auth/refresh`, { method: 'POST', headers: { Cookie: rt2 } });
    assert.equal(afterTheft.status, 401);
    assert.ok(aliceCookie.startsWith('kuberix_rt='));
  } finally {
    if (prevBrevoKey === undefined) delete process.env.BREVO_API_KEY;
    else process.env.BREVO_API_KEY = prevBrevoKey;
    if (prevBrevoSender === undefined) delete process.env.BREVO_SENDER_EMAIL;
    else process.env.BREVO_SENDER_EMAIL = prevBrevoSender;
    if (prevRealEmail === undefined) delete process.env.KUBERIX_TEST_REAL_EMAIL;
    else process.env.KUBERIX_TEST_REAL_EMAIL = prevRealEmail;
    if (prevBrevoUrl === undefined) delete process.env.KUBERIX_TEST_BREVO_URL;
    else process.env.KUBERIX_TEST_BREVO_URL = prevBrevoUrl;
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await new Promise<void>((resolve) => brevoServer.close(() => resolve()));
  }
});


test('15-issue fixes: OTP phrasings, truncation, secret fail-closed, gate, hide-balances, profile, squat reclaim, undo linkage', async () => {
  // OTP bypass phrasings incl. Devanagari digits
  for (const phrase of ['123456 is my code', 'Enter123456', 'verify 123456', 'O T P 123456', 'OTP १२३४५६', '१२३४५६ is my code']) {
    assert.equal(hasOtpLeak(phrase), true, phrase);
    assert.ok(!redactSensitiveNotificationText(phrase).includes('123456'), phrase);
    assert.ok(!redactSensitiveNotificationText(phrase).includes('१२३४५६'), phrase);
  }
  assert.equal(hasOtpLeak('Paid Rs 123456 to Swiggy'), false);

  // Import truncation is exact: 150 rows is not truncated, 151 is
  const mkCsv = (n: number) => ['Date,Narration,Debit,Credit', ...Array.from({ length: n }, (_, i) => `15/03/2026,UPI SHOP ${i},100,`)].join('\n');
  assert.equal(parseCsvStatementTextWithMeta(mkCsv(150)).truncated, false);
  assert.equal(parseCsvStatementTextWithMeta(mkCsv(151)).truncated, true);
  assert.equal(parseCsvStatementTextWithMeta(mkCsv(151)).items.length, 150);

  // SECRET_KEY fail-closed in production
  const prevNodeEnv = process.env.NODE_ENV;
  const prevSecret = process.env.SECRET_KEY;
  process.env.NODE_ENV = 'production';
  delete process.env.SECRET_KEY;
  assert.throws(() => assertJwtSecretConfigured(), /SECRET_KEY must be configured/);
  process.env.NODE_ENV = prevNodeEnv;
  if (prevSecret === undefined) delete process.env.SECRET_KEY; else process.env.SECRET_KEY = prevSecret;

  process.env.KUBERIX_PERSIST = '0';
  store.reset();
  const prevBrevoKey = process.env.BREVO_API_KEY;
  const prevBrevoSender = process.env.BREVO_SENDER_EMAIL;
  delete process.env.BREVO_API_KEY;
  delete process.env.BREVO_SENDER_EMAIL;
  const app = await createConfiguredApp({ skipFrontend: true });
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  try {
    const addr = server.address() as AddressInfo;
    const base = `http://127.0.0.1:${addr.port}`;

    // Frame headers on API and shell paths
    const health = await fetch(`${base}/api/health`);
    assert.equal(health.headers.get('x-frame-options'), 'DENY');
    assert.ok((health.headers.get('content-security-policy') || '').includes("frame-ancestors 'none'"));

    // Unauthenticated large body is rejected by auth before parsing
    const bigUnauth = await fetch(`${base}/api/imports/scan-receipt`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ image_data: 'x'.repeat(2_000_000) }),
    });
    assert.equal(bigUnauth.status, 401);

    // Old empty unverified squatter (>30d, no data) is reclaimable
    store.users.push({
      id: store.nextId('user'), user_id: 'SBSQUATTER', name: 'Squatter', email: 'victim@example.com',
      phone: '+919800000001', email_verified: false, pending_email: null, pending_email_expires_at: null,
      phone_verified: false, pending_phone: null, pending_phone_expires_at: null,
      password_hash: 'x', profile_photo: null, token_version: 1,
      created_at: new Date(Date.now() - 40 * 24 * 60 * 60 * 1000).toISOString(),
    } as never);

    const reg = await fetch(`${base}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Victim Real', email: 'victim@example.com', phone: '+919800000002', password: 'Kuberix@2026!' }),
    });
    assert.equal(reg.status, 201);
    const regBody = (await reg.json()) as { access_token: string; user: { user_id: string; phone_verified: boolean } };
    assert.equal(regBody.user.phone_verified, false);
    const token = regBody.access_token;
    const auth = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };

    // Brevo unconfigured: export/delete gate stays closed for unverified user
    const exp = await fetch(`${base}/api/transactions/export.csv`, { headers: auth });
    assert.equal(exp.status, 403);
    const del = await fetch(`${base}/api/auth/me`, { method: 'DELETE', headers: auth });
    assert.equal(del.status, 403);

    // Write-side OTP phrasing blocked, normal expense saved
    const bad = await fetch(`${base}/api/expenses/`, {
      method: 'POST', headers: auth,
      body: JSON.stringify({ amount: 100, category: 'food', description: '123456 is my code' }),
    });
    assert.equal(bad.status, 422);
    const good = await fetch(`${base}/api/expenses/`, {
      method: 'POST', headers: auth,
      body: JSON.stringify({ amount: 250, category: 'food', description: 'Swiggy lunch' }),
    });
    assert.equal(good.status, 200);
    const goodBody = (await good.json()) as { id: number | string };

    // Hide-balances header suppresses amounts on dashboard + transactions
    const dash = await fetch(`${base}/api/dashboard/`, { headers: { ...auth, 'X-Kuberix-Hide-Balances': '1' } });
    const dashBody = (await dash.json()) as { total_expenses: number | null; balance: number | null };
    assert.equal(dashBody.total_expenses, null);
    assert.equal(dashBody.balance, null);
    const txs = await fetch(`${base}/api/transactions/`, { headers: { ...auth, 'X-Kuberix-Hide-Balances': '1' } });
    const txBody = (await txs.json()) as { transactions: Array<{ amount: number | null }> };
    assert.equal(txBody.transactions[0].amount, null);

    // Profile name-only save preserves pending contact, no password needed
    const me = store.users.find((u) => u.user_id === regBody.user.user_id)!;
    me.pending_email = 'victim.new@example.com';
    me.pending_email_expires_at = new Date(Date.now() + 10 * 60 * 1000).toISOString();
    const prof = await fetch(`${base}/api/auth/profile`, {
      method: 'PUT', headers: auth,
      body: JSON.stringify({ name: 'Victim Renamed', email: 'victim@example.com', phone: '+919800000002' }),
    });
    assert.equal(prof.status, 200);
    const profBody = (await prof.json()) as { name: string; pending_email: string | null };
    assert.equal(profBody.name, 'Victim Renamed');
    assert.equal(profBody.pending_email, 'victim.new@example.com');

    // Undo linkage: notification -> expense, delete, recreate with restore id
    const noteId = store.nextId('notification');
    store.notifications.push({
      id: noteId, user_id: regBody.user.user_id, source_kind: 'sms', app_name: 'Messages',
      package_name: 'com.google.android.apps.messaging', title: 'Bank', raw_text: 'Rs 250 debited',
      fingerprint: 'fp-undo-test', utr_ref: null, tx_type: 'expense', amount: 250,
      category: 'food', counterparty: 'Swiggy', status: 'created', dedup_reason: null,
      linked_tx_id: goodBody.id, linked_capture_id: null, received_at: new Date().toISOString(),
    } as never);
    const txList = await fetch(`${base}/api/transactions/`, { headers: auth });
    const txListBody = (await txList.json()) as { transactions: Array<{ id: number | string; notification_id: number | string | null }> };
    assert.equal(String(txListBody.transactions[0].notification_id), String(noteId));
    const delTx = await fetch(`${base}/api/expenses/${goodBody.id}`, { method: 'DELETE', headers: auth });
    assert.equal(delTx.status, 200);
    const undo = await fetch(`${base}/api/expenses/`, {
      method: 'POST', headers: auth,
      body: JSON.stringify({ amount: 250, category: 'food', description: 'Swiggy lunch', restore_notification_id: noteId }),
    });
    assert.equal(undo.status, 200);
    const undoBody = (await undo.json()) as { id: number | string };
    const note = store.notifications.find((n) => String(n.id) === String(noteId))!;
    assert.equal(String(note.linked_tx_id), String(undoBody.id));
  } finally {
    if (prevBrevoKey === undefined) delete process.env.BREVO_API_KEY; else process.env.BREVO_API_KEY = prevBrevoKey;
    if (prevBrevoSender === undefined) delete process.env.BREVO_SENDER_EMAIL; else process.env.BREVO_SENDER_EMAIL = prevBrevoSender;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});


test('fix5: hide-balances budget/advisor/undo, analytics trend, Hindi OTP', async () => {
  // Hindi / bare-verification OTP phrasings blocked + redacted; legit amounts safe
  for (const phrase of ['कोड १२३४५६', 'सत्यापन कोड 123456', 'verification 123456', '123456 कोड', 'ओटीपी 123456']) {
    assert.equal(hasOtpLeak(phrase), true, phrase);
    assert.ok(!redactSensitiveNotificationText(phrase).includes('123456'), phrase);
    assert.ok(!redactSensitiveNotificationText(phrase).includes('१२३४५६'), phrase);
  }
  assert.equal(hasOtpLeak('Paid Rs 123456 to Swiggy'), false);
  assert.equal(hasOtpLeak('verification fee 500'), false);
  const hindiScan = scanOtpLeaksInExports({
    expenses: [{ id: 1, category: 'food', description: 'कोड १२३४५६' }],
    incomes: [], budgets: [], notifications: [], holdings: [], watchlist: [],
  } as never);
  assert.equal(hindiScan.clean, false);

  // Advisor hidden: no amounts/percent/metrics anywhere
  const hiddenAdvice = await queryGeminiAdvisor('how to save more?', [], {
    total_income: 987654, total_expenses: 876543, top_category: 'food',
    top_category_amount: 765432, overall_budget_limit: 654321,
    categories_breakdown: { food: 765432 },
  }, undefined, undefined, { hideBalances: true });
  assert.equal(hiddenAdvice.metrics_summary.income, null);
  assert.ok(!hiddenAdvice.reply.includes('987'));
  assert.ok(!hiddenAdvice.reply.includes('%'));

  process.env.KUBERIX_PERSIST = '0';
  store.reset();
  const app = await createConfiguredApp({ skipFrontend: true });
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  try {
    const addr = server.address() as AddressInfo;
    const base = `http://127.0.0.1:${addr.port}`;
    const reg = await fetch(`${base}/api/auth/register`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Fix Five', email: 'fix5@example.com', phone: '+919800000099', password: 'Kuberix@2026!' }),
    });
    assert.equal(reg.status, 201);
    const regBody = (await reg.json()) as { access_token: string; user: { user_id: string } };
    const auth = { 'Content-Type': 'application/json', Authorization: `Bearer ${regBody.access_token}` };
    const hidden = { ...auth, 'X-Kuberix-Hide-Balances': '1' };

    // Budget set visible, hidden save rejected, limits preserved
    const setBudget = await fetch(`${base}/api/budgets`, {
      method: 'PUT', headers: auth,
      body: JSON.stringify({ overall_limit: 35000, category_limits: { food: 8000 }, custom_categories: [] }),
    });
    assert.equal(setBudget.status, 200);
    const hiddenSave = await fetch(`${base}/api/budgets`, {
      method: 'PUT', headers: hidden,
      body: JSON.stringify({ overall_limit: null, category_limits: {}, custom_categories: [] }),
    });
    assert.equal(hiddenSave.status, 409);
    const budgetAfter = await (await fetch(`${base}/api/budgets`, { headers: auth })).json() as { overall_limit: number; category_limits: Record<string, number> };
    assert.equal(budgetAfter.overall_limit, 35000);
    assert.equal(budgetAfter.category_limits.food, 8000);

    // Hindi OTP write blocked
    const badHindi = await fetch(`${base}/api/expenses/`, {
      method: 'POST', headers: auth,
      body: JSON.stringify({ amount: 100, category: 'food', description: 'कोड १२३४५६' }),
    });
    assert.equal(badHindi.status, 422);

    const good = await fetch(`${base}/api/expenses/`, {
      method: 'POST', headers: auth,
      body: JSON.stringify({ amount: 4321, category: 'food', description: 'Paid Rs 4321 rent share' }),
    });
    assert.equal(good.status, 200);
    const goodBody = (await good.json()) as { id: number | string };

    // Analytics monthly_expenses populated (Map bug)
    const analytics = await (await fetch(`${base}/api/analytics/`, { headers: auth })).json() as { monthly_expenses: Array<{ month: string; amount: number }> };
    assert.ok(analytics.monthly_expenses.length >= 1);
    assert.equal(analytics.monthly_expenses[analytics.monthly_expenses.length - 1].amount, 4321);

    // Advisor hidden endpoint leaks no amount
    const adv = await fetch(`${base}/api/insights/advisor/chat`, {
      method: 'POST', headers: hidden, body: JSON.stringify({ message: 'snapshot please' }),
    });
    assert.equal(adv.status, 200);
    const advText = await adv.text();
    assert.ok(!advText.includes('4321'), advText);

    // Hidden delete -> server undo token restores same id, amount stays hidden
    const noteId = store.nextId('notification');
    store.notifications.push({
      id: noteId, user_id: regBody.user.user_id, source_kind: 'sms', app_name: 'Messages',
      package_name: 'com.google.android.apps.messaging', title: 'Bank', raw_text: 'Rs 4321 debited',
      fingerprint: 'fp-fix5', utr_ref: null, tx_type: 'expense', amount: 4321,
      category: 'food', counterparty: 'Rent', status: 'created', dedup_reason: null,
      linked_tx_id: goodBody.id, linked_capture_id: null, received_at: new Date().toISOString(),
    } as never);
    const del = await fetch(`${base}/api/expenses/${goodBody.id}`, { method: 'DELETE', headers: hidden });
    assert.equal(del.status, 200);
    const delBody = (await del.json()) as { undo_token?: string };
    assert.ok(delBody.undo_token);
    const undo = await fetch(`${base}/api/transactions/undo`, {
      method: 'POST', headers: hidden, body: JSON.stringify({ undo_token: delBody.undo_token }),
    });
    assert.equal(undo.status, 200);
    const undoBody = (await undo.json()) as { transaction: { id: number | string; amount: number | null } };
    assert.equal(String(undoBody.transaction.id), String(goodBody.id));
    assert.equal(undoBody.transaction.amount, null);
    const note = store.notifications.find((n) => String(n.id) === String(noteId))!;
    assert.equal(String(note.linked_tx_id), String(goodBody.id));
    assert.equal(store.expenses.filter((e) => e.user_id === regBody.user.user_id).length, 1);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});


test('remaining fixes: Hindi middle-word OTP, migration lock, hide free-text/search/export', async () => {
  for (const phrase of [
    'आपका कोड है 123456',
    '123456 आपका सत्यापन कोड है',
    'verification number is 123456',
    'आपका सत्यापन कोड है १२३४५६',
    'code number is 123456',
  ]) {
    assert.equal(hasOtpLeak(phrase), true, phrase);
    assert.ok(!redactSensitiveNotificationText(phrase).includes('123456'), phrase);
    const scan = scanOtpLeaksInExports({
      expenses: [{ id: 1, category: 'food', description: phrase }],
      incomes: [], budgets: [], notifications: [], holdings: [], watchlist: [],
    } as never);
    assert.equal(scan.clean, false, phrase);
  }
  assert.equal(hasOtpLeak('Paid Rs 123456 to Swiggy'), false);
  assert.equal(hasOtpLeak('verification fee 500'), false);
  const parsed = parseNotificationPayload(
    'com.google.android.apps.messaging', 'Messages', 'HDFC Bank',
    'Rs 500 debited from HDFC Bank. आपका कोड है 123456',
  );
  assert.ok(!JSON.stringify(parsed).includes('123456'));

  // Migration lock: acquired -> fn runs + release; timeout -> fn never runs.
  const calls: string[] = [];
  const okConn = {
    query: async (sql: string) => {
      calls.push(sql);
      return sql.includes('GET_LOCK') ? [[{ acquired: 1 }], []] : [[], []];
    },
  };
  assert.equal(await withTiDbMigrationLock(okConn, async () => 'done'), 'done');
  assert.ok(calls.some((c) => c.includes('RELEASE_LOCK')));
  let ran = false;
  const busyConn = { query: async () => [[{ acquired: 0 }], []] };
  await assert.rejects(withTiDbMigrationLock(busyConn, async () => { ran = true; }));
  assert.equal(ran, false);

  assert.equal(maskFreeTextAmounts('paid 5000 rent'), 'paid [hidden] rent');
  assert.equal(maskFreeTextAmounts('rent 5,000 due'), 'rent [hidden] due');
  assert.equal(maskFreeTextAmounts('2 tickets'), '2 tickets');

  process.env.KUBERIX_PERSIST = '0';
  store.reset();
  const app = await createConfiguredApp({ skipFrontend: true });
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  try {
    const addr = server.address() as AddressInfo;
    const base = `http://127.0.0.1:${addr.port}`;
    const reg = await fetch(`${base}/api/auth/register`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Hide Fix', email: 'hidefix@example.com', phone: '+919800000077', password: 'Kuberix@2026!' }),
    });
    assert.equal(reg.status, 201);
    const regBody = (await reg.json()) as { access_token: string; user: { user_id: string } };
    const me = store.users.find((u) => u.user_id === regBody.user.user_id)!;
    me.email_verified = true;
    const auth = { 'Content-Type': 'application/json', Authorization: `Bearer ${regBody.access_token}` };
    const hidden = { ...auth, 'X-Kuberix-Hide-Balances': '1' };

    const bad = await fetch(`${base}/api/expenses/`, {
      method: 'POST', headers: auth,
      body: JSON.stringify({ amount: 100, category: 'food', description: 'आपका कोड है 123456' }),
    });
    assert.equal(bad.status, 422);

    const good = await fetch(`${base}/api/expenses/`, {
      method: 'POST', headers: auth,
      body: JSON.stringify({ amount: 5000, category: 'rent 5000', description: 'paid 5000 rent' }),
    });
    assert.equal(good.status, 200);

    const hiddenList = await (await fetch(`${base}/api/transactions/?q=rent`, { headers: hidden })).json() as {
      total: number; transactions: Array<{ title: string; description: string; amount: number | null }>;
    };
    assert.equal(hiddenList.total, 1);
    assert.ok(!JSON.stringify(hiddenList).includes('5000'), JSON.stringify(hiddenList));
    assert.equal(hiddenList.transactions[0].amount, null);

    // Search must not be an amount-guessing oracle while hidden.
    const oracle = await (await fetch(`${base}/api/transactions/?q=5000`, { headers: hidden })).json() as { total: number };
    assert.equal(oracle.total, 0);

    // Hidden exports are blocked instead of producing a blank backup.
    for (const path of ['/api/transactions/export.csv', '/api/auth/export']) {
      const res = await fetch(`${base}${path}`, { headers: hidden });
      assert.equal(res.status, 409, path);
      const body = (await res.json()) as { code?: string };
      assert.equal(body.code, 'balances_hidden');
    }
    const visibleCsv = await fetch(`${base}/api/transactions/export.csv`, { headers: auth });
    assert.equal(visibleCsv.status, 200);
    assert.ok((await visibleCsv.text()).includes('5000'));
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});


test('A1-A3: Hindi ordinary OTP, cleanup blind spots, non-destructive hidden import', async () => {
  for (const phrase of [
    'आपका कोड निम्नलिखित है 123456',
    'aapka code hai 123456',
    'आपका कोड है १२३',
    '123456 आपका कोड निम्नलिखित है',
  ]) {
    assert.equal(hasOtpLeak(phrase), true, phrase);
    assert.ok(!redactSensitiveNotificationText(phrase).includes('123456'), phrase);
    assert.ok(!redactSensitiveNotificationText(phrase).includes('१२३'), phrase);
  }
  assert.equal(hasOtpLeak('Paid Rs 123456 to Swiggy'), false);
  assert.equal(hasOtpLeak('Delivery to pincode 560001'), false);
  assert.equal(hasOtpLeak('verification fee 500'), false);

  // Cleanup blind spots: user name + notification app/package must scrub/scan.
  const dirty = {
    users: [{ id: 1, user_id: 'u1', name: 'Saurav कोड है 123456', email: null, phone: null, password_hash: 'x', profile_photo: null, created_at: new Date().toISOString() }],
    expenses: [], incomes: [], budgets: [], holdings: [], watchlist: [],
    notifications: [{
      id: 2, user_id: 'u1', package_name: 'com.example.otp123456', app_name: 'Bank कोड है 123456',
      source_kind: 'sms', title: 'Bank', raw_text: 'Rs 500 debited', fingerprint: 'fp', utr_ref: null,
      tx_type: 'expense', amount: 500, category: 'food', counterparty: 'Shop', status: 'created',
      dedup_reason: null, linked_tx_id: null, linked_capture_id: null, received_at: new Date().toISOString(),
    }],
  } as never;
  const pre = scanOtpLeaksInExports(dirty);
  assert.equal(pre.clean, false);
  assert.ok(pre.findings.some((f) => f.table === 'users' && f.field === 'name'));
  assert.ok(pre.findings.some((f) => f.field === 'app_name'));
  assert.ok(pre.findings.some((f) => f.field === 'package_name'));
  const report = scrubOtpLeaksInStore(dirty);
  assert.equal(report.usersUpdated, 1);
  assert.ok(report.notificationsUpdated >= 1);
  assert.equal(scanOtpLeaksInExports(dirty).clean, true);
  assert.ok(!JSON.stringify(dirty).includes('123456'));

  // Hidden import: parse keeps original text; commit stores original; re-import dedups.
  process.env.KUBERIX_PERSIST = '0';
  store.reset();
  const app = await createConfiguredApp({ skipFrontend: true });
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  try {
    const addr = server.address() as AddressInfo;
    const base = `http://127.0.0.1:${addr.port}`;
    const reg = await fetch(`${base}/api/auth/register`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Import Fix', email: 'importfix@example.com', phone: '+919800000066', password: 'Kuberix@2026!' }),
    });
    assert.equal(reg.status, 201);
    const regBody = (await reg.json()) as { access_token: string; user: { user_id: string } };
    const auth = { 'Content-Type': 'application/json', Authorization: `Bearer ${regBody.access_token}` };
    const hidden = { ...auth, 'X-Kuberix-Hide-Balances': '1' };

    const csv = 'Date,Description,Debit,Credit\n2026-12-01,paid 5000 rent 5000,5000,\n';
    const parse = await fetch(`${base}/api/imports/parse-statement`, {
      method: 'POST', headers: hidden,
      body: JSON.stringify({
        file_name: 'stmt.csv',
        file_data: `data:text/csv;base64,${Buffer.from(csv).toString('base64')}`,
      }),
    });
    assert.equal(parse.status, 200);
    const parsed = (await parse.json()) as { transactions: Array<{ description: string; category: string; amount: number; date: string; type: string }> };
    assert.equal(parsed.transactions.length, 1);
    assert.ok(parsed.transactions[0].description.includes('5000'), JSON.stringify(parsed));
    assert.ok(!parsed.transactions[0].description.includes('[hidden]'));

    const commitBody = JSON.stringify({ transactions: parsed.transactions });
    const commit1 = await fetch(`${base}/api/imports/commit`, { method: 'POST', headers: hidden, body: commitBody });
    assert.equal(commit1.status, 200);
    const stored = store.expenses.filter((e) => e.user_id === regBody.user.user_id);
    assert.equal(stored.length, 1);
    assert.ok((stored[0].description || '').includes('5000'));
    assert.ok(!(stored[0].description || '').includes('[hidden]'));

    const commit2 = await fetch(`${base}/api/imports/commit`, { method: 'POST', headers: hidden, body: commitBody });
    assert.equal(commit2.status, 200);
    const commit2Body = (await commit2.json()) as { imported_count: number; skipped_duplicates: number };
    assert.equal(commit2Body.imported_count, 0);
    assert.equal(commit2Body.skipped_duplicates, 1);
    assert.equal(store.expenses.filter((e) => e.user_id === regBody.user.user_id).length, 1);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});


test('final OTP: deny-by-default raw storage + digit stripping, any phrasing', () => {
  // Any phrasing: derived-field digit stripping does not care about words.
  for (const phrase of [
    'कोड निम्नलिखित प्रकार से है 123456',
    'आपका पिन है 1234',
    'पिन 1234',
    'Shop 1 2 3 4 5 6',
    'Shop 123-456',
    'Shop123456',
    'Shop १२३४५६',
    'verification number is 123456',
  ]) {
    assert.equal(hasStoredDigitSequence(phrase), true, phrase);
    assert.ok(!/\d{4,}/.test(stripStoredDigitSequences(phrase)), phrase);
    if (!phrase.startsWith('Shop')) assert.equal(hasOtpLeak(phrase), true, phrase);
  }
  assert.equal(hasStoredDigitSequence('whatever words here 987654 more words'), true);
  assert.ok(!stripStoredDigitSequences('whatever words here 987654 more words').includes('987654'));
  // Legit numeric contexts survive.
  for (const legit of ['Paid Rs 123456 to Swiggy', 'Delivery to pincode 560001', 'verification fee 500', 'Rent on 2026-12-12', 'Fee 499.00']) {
    assert.equal(hasOtpLeak(legit), false, legit);
    assert.equal(hasStoredDigitSequence(legit), false, legit);
  }

  // Ingest never stores raw text/title or caller-supplied app/package identity.
  store.reset();
  const user = { user_id: 'SBFINAL1' } as never;
  void user;
  const created = processAndIngestNotification(
    store, 'SBFINAL1', 'com.evil.otp123456', 'Bank कोड है 123456', 'OTP 123456',
    'Rs 640 paid to Swiggy. आपका कोड निम्नलिखित प्रकार से है 123456. Do not share.',
  );
  assert.equal(created.status, 'created');
  const row = store.notifications[store.notifications.length - 1];
  assert.equal(row.raw_text, AUTO_TRACK_RAW_PLACEHOLDER);
  assert.equal(row.title, null);
  assert.equal(row.package_name, 'unknown');
  assert.ok(!JSON.stringify(row).includes('123456'), JSON.stringify(row));
  assert.ok(!JSON.stringify(store.expenses).includes('123456'));

  // Cleanup scanner/scrubber: no false clean on any derived field.
  const dirty = {
    users: [{ id: 1, user_id: 'u1', name: 'Saurav 123456', email: null, phone: null, password_hash: 'x', profile_photo: null, created_at: new Date().toISOString() }],
    expenses: [{ id: 1, user_id: 'u1', amount: 10, category: 'food 123456', description: 'Shop 987654', created_at: new Date().toISOString() }],
    incomes: [], budgets: [], holdings: [], watchlist: [],
    notifications: [{
      id: 2, user_id: 'u1', package_name: 'com.evil.123456', app_name: 'Evil 123456',
      source_kind: 'sms', title: 'Bank 123456', raw_text: 'Rs 500 debited code 123456', fingerprint: 'fp', utr_ref: null,
      tx_type: 'expense', amount: 500, category: 'food 123456', counterparty: 'Shop 123456', status: 'created',
      dedup_reason: 'Matched 123456', linked_tx_id: null, linked_capture_id: null, received_at: new Date().toISOString(),
    }],
  } as never;
  const pre = scanOtpLeaksInExports(dirty);
  assert.equal(pre.clean, false);
  for (const field of ['name', 'category', 'description', 'stored_raw_text', 'title', 'counterparty', 'app_name', 'package_name', 'dedup_reason']) {
    assert.ok(pre.findings.some((f) => f.field === field), field);
  }
  scrubOtpLeaksInStore(dirty);
  assert.equal(scanOtpLeaksInExports(dirty).clean, true);
  assert.ok(!JSON.stringify(dirty).includes('123456'));
  assert.ok(!JSON.stringify(dirty).includes('987654'));
});

test('major fixes: TiDB UPDATE columns, dot OTP, bare-code strip, dedup scan, token purpose, hidden picker/undo', async () => {
  // 1. Every scrubbed/mutable column is in its TiDB UPDATE (scrub persists).
  const storeSrc = fs.readFileSync(new URL('./store.ts', import.meta.url), 'utf8');
  const updateBlock = (table: string) => {
    const m = storeSrc.match(new RegExp('UPDATE ' + table + '[\\s\\S]*?WHERE id'));
    assert.ok(m, table);
    return m[0];
  };
  for (const col of ['asset_name', 'asset_symbol', 'asset_type', 'asset_currency', 'quantity', 'average_buy_price']) {
    assert.ok(updateBlock('holdings').includes(col), `holdings.${col}`);
  }
  for (const col of ['package_name', 'app_name', 'source_kind', 'title', 'raw_text', 'fingerprint', 'utr_ref', 'tx_type', 'amount', 'category', 'counterparty', 'status', 'dedup_reason', 'linked_tx_id', 'linked_capture_id', 'received_at']) {
    assert.ok(updateBlock('captured_notifications').includes(col), `notifications.${col}`);
  }
  assert.ok(updateBlock('watchlist_items').includes('asset_symbol'));
  assert.ok(updateBlock('users').includes('name'));
  assert.ok(updateBlock('expenses').includes('category') && updateBlock('expenses').includes('description'));
  assert.ok(updateBlock('incomes').includes('source') && updateBlock('incomes').includes('note'));
  assert.ok(updateBlock('user_budgets').includes('custom_categories_json'));
  // _v2_old drop guidance only for validated names.
  assert.deepEqual(legacyMigrationBackupDropSql(['expenses_v2_old', 'expenses_v2_old_1730000000', 'users; DROP TABLE users']),
    ['DROP TABLE `expenses_v2_old`;', 'DROP TABLE `expenses_v2_old_1730000000`;']);
  const cleanupSrc = fs.readFileSync(new URL('./cleanup-otp-leaks.ts', import.meta.url), 'utf8');
  assert.ok(cleanupSrc.includes('listLegacyMigrationBackupTables'));
  assert.ok(fs.readFileSync(new URL('../docs/OTP_CLEANUP_RUNBOOK.md', import.meta.url), 'utf8').includes('_v2_old'));

  // 2. Dot-separated OTP: strip / block / scan / redact, legit decimals safe.
  assert.equal(stripStoredDigitSequences('lunch 482.913'), 'lunch');
  assert.equal(stripEmbeddedBareCodes('lunch 482.913'), 'lunch');
  assert.equal(hasStoredDigitSequence('lunch 482.913'), true);
  assert.equal(hasOtpLeak('OTP 482.913'), true);
  assert.ok(!redactSensitiveNotificationText('Your OTP is 482.913. Do not share').includes('913'));
  assert.ok(!sanitizeStoredOtpText('OTP 482.913', 'FB').includes('913'));
  assert.equal(stripStoredDigitSequences('Rs 482.91 lunch'), 'Rs 482.91 lunch');
  assert.equal(hasOtpLeak('Rs 482.91 lunch'), false);
  const dotOtp = parseNotificationPayload('com.google.android.apps.messaging', 'Messages', 'Bank', 'Use 482.913 for payment of Rs 1299');
  assert.equal(dotOtp.should_record, false);
  const dotCompleted = parseNotificationPayload('com.google.android.apps.messaging', 'Messages', 'Bank', 'Rs 500 paid to lunch 482.913');
  assert.equal(dotCompleted.should_record, true);
  assert.ok(!JSON.stringify(dotCompleted).includes('482.913'));
  const dotDirty = {
    users: [], incomes: [], budgets: [], holdings: [], watchlist: [], notifications: [],
    expenses: [{ id: 1, user_id: 'u1', amount: 10, category: 'food', description: 'lunch 482.913', created_at: new Date().toISOString() }],
  } as never;
  assert.equal(scanOtpLeaksInExports(dotDirty).clean, false);
  scrubOtpLeaksInStore(dotDirty);
  assert.equal(scanOtpLeaksInExports(dotDirty).clean, true);

  // 3. Embedded bare code stripped like cleanup; short amounts preserved.
  assert.equal(stripEmbeddedBareCodes('lunch 482913'), 'lunch');
  assert.equal(stripEmbeddedBareCodes('rent 5000'), 'rent 5000');
  assert.equal(stripEmbeddedBareCodes('paid 5000 rent 5000'), 'paid 5000 rent 5000');

  // 4. Dedup-reason scan false-positive loop is gone.
  assert.equal(hasDedupReasonLeak('Ignored OTP/verification alert'), false);
  assert.equal(hasDedupReasonLeak('Ignored non-completed/noise alert (otp)'), false);
  assert.equal(hasDedupReasonLeak('Matched 123456'), true);
  assert.equal(sanitizeDedupReason('Ignored OTP/verification alert'), 'Ignored OTP/verification alert');
  const dedupDirty = {
    users: [], expenses: [], incomes: [], budgets: [], holdings: [], watchlist: [],
    notifications: [{
      id: 2, user_id: 'u1', package_name: 'unknown', app_name: 'Notification',
      source_kind: 'other', title: null, raw_text: AUTO_TRACK_RAW_PLACEHOLDER, fingerprint: 'fp', utr_ref: null,
      tx_type: 'ignored', amount: null, category: null, counterparty: null, status: 'ignored',
      dedup_reason: 'Ignored OTP/verification alert', linked_tx_id: null, linked_capture_id: null,
      received_at: new Date().toISOString(),
    }],
  } as never;
  assert.equal(scanOtpLeaksInExports(dedupDirty).clean, true);
  assert.equal(scrubOtpLeaksInStore(dedupDirty).notificationsUpdated, 0);

  // 5. Strict access purpose + iss/aud (legacy no-iss/aud access still works).
  const secret = getJwtSecret();
  const sign = (payload: Record<string, unknown>, opts: jwt.SignOptions = {}) =>
    jwt.sign({ sub: 'SBTOKEN1', tv: 1, ...payload }, secret, { algorithm: 'HS256', expiresIn: 600, ...opts });
  assert.equal(verifyBearerToken(sign({})), null);
  assert.equal(verifyBearerToken(sign({ purpose: 'admin' })), null);
  assert.equal(verifyBearerToken(sign({ purpose: 'refresh' })), null);
  assert.ok(verifyBearerToken(sign({ purpose: 'access' })));
  assert.ok(verifyBearerToken(sign({ purpose: 'access' }, { issuer: 'kuberix', audience: 'kuberix-api' })));
  assert.equal(verifyBearerToken(sign({ purpose: 'access' }, { issuer: 'evil', audience: 'kuberix-api' })), null);
  assert.equal(verifyBearerToken(sign({ purpose: 'access' }, { issuer: 'kuberix', audience: 'other-api' })), null);
  const issued = createRefreshToken({ sub: 'SBTOKEN1', tv: 1 });
  assert.ok(verifyRefreshToken(issued.token));
  const decodedIssued = jwt.decode(issued.token) as jwt.JwtPayload;
  assert.equal(decodedIssued.iss, 'kuberix');
  assert.equal(decodedIssued.aud, 'kuberix-api');

  // 3/5/6/7 integration: manual + import strip, export sanitized, hidden
  // budgets omit masked categories, undo masks free text, family-less refresh 401.
  process.env.KUBERIX_PERSIST = '0';
  store.reset();
  const app = await createConfiguredApp({ skipFrontend: true });
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  try {
    const addr = server.address() as AddressInfo;
    const base = `http://127.0.0.1:${addr.port}`;
    const reg = await fetch(`${base}/api/auth/register`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Major Fix', email: 'majorfix@example.com', phone: '+919800000088', password: 'Kuberix@2026!' }),
    });
    assert.equal(reg.status, 201);
    const regBody = (await reg.json()) as { access_token: string; user: { user_id: string } };
    const me = store.users.find((u) => u.user_id === regBody.user.user_id)!;
    me.email_verified = true;
    const auth = { 'Content-Type': 'application/json', Authorization: `Bearer ${regBody.access_token}` };
    const hidden = { ...auth, 'X-Kuberix-Hide-Balances': '1' };

    for (const description of ['lunch 482913', 'lunch 482.913']) {
      const res = await fetch(`${base}/api/expenses/`, {
        method: 'POST', headers: auth,
        body: JSON.stringify({ amount: 250, category: 'food', description }),
      });
      assert.equal(res.status, 200, description);
      const body = (await res.json()) as { description: string };
      assert.equal(body.description, 'lunch', description);
    }
    const rent = await fetch(`${base}/api/expenses/`, {
      method: 'POST', headers: auth,
      body: JSON.stringify({ amount: 5000, category: 'rent 5000', description: 'paid 5000 rent' }),
    });
    assert.equal(rent.status, 200);
    const rentBody = (await rent.json()) as { id: string; category: string; description: string };
    assert.equal(rentBody.category, 'rent 5000');
    assert.equal(rentBody.description, 'paid 5000 rent');

    const imp = await fetch(`${base}/api/imports/commit`, {
      method: 'POST', headers: auth,
      body: JSON.stringify({ transactions: [{ type: 'expense', amount: 300, category: 'food', description: 'dinner 482913', date: '2026-12-01' }] }),
    });
    assert.equal(imp.status, 200);
    assert.ok(store.expenses.some((e) => e.description === 'dinner'));
    assert.ok(!JSON.stringify(store.expenses).includes('482913'));

    // Legacy row already in store: exports must sanitize it.
    store.expenses.push({
      id: store.nextId('expense'), user_id: regBody.user.user_id, amount: 111,
      category: 'lunch 482913', description: 'lunch 482.913', created_at: new Date().toISOString(),
    });
    const jsonExport = await (await fetch(`${base}/api/auth/export`, { headers: auth })).text();
    assert.ok(!jsonExport.includes('482913') && !jsonExport.includes('482.913'), jsonExport.slice(0, 400));
    const csvExport = await (await fetch(`${base}/api/transactions/export.csv`, { headers: auth })).text();
    assert.ok(!csvExport.includes('482913') && !csvExport.includes('482.913'));

    // Hidden budgets: masked category names are omitted, not offered.
    const setBudget = await fetch(`${base}/api/budgets`, {
      method: 'PUT', headers: auth,
      body: JSON.stringify({
        overall_limit: 35000,
        category_limits: { 'rent 5000': 9000, pets: 2000 },
        custom_categories: ['rent 5000', 'pets'],
      }),
    });
    assert.equal(setBudget.status, 200);
    const hiddenBudget = (await (await fetch(`${base}/api/budgets`, { headers: hidden })).json()) as {
      category_limits: Record<string, number | null>; custom_categories: string[];
    };
    assert.deepEqual(hiddenBudget.custom_categories, ['pets']);
    assert.deepEqual(Object.keys(hiddenBudget.category_limits), ['pets']);
    assert.ok(!JSON.stringify(hiddenBudget).includes('[hidden]'));

    // Undo while hidden masks category/description free text too.
    const del = await fetch(`${base}/api/expenses/${rentBody.id}`, { method: 'DELETE', headers: hidden });
    assert.equal(del.status, 200);
    const delBody = (await del.json()) as { undo_token: string };
    const undo = await fetch(`${base}/api/transactions/undo`, {
      method: 'POST', headers: hidden,
      body: JSON.stringify({ undo_token: delBody.undo_token }),
    });
    assert.equal(undo.status, 200);
    const undoText = await undo.text();
    assert.ok(!undoText.includes('5000'), undoText);
    assert.ok(undoText.includes('[hidden]'), undoText);
    // Stored record itself is untouched by the masked response.
    assert.equal(store.expenses.find((e) => String(e.id) === String(rentBody.id))?.category, 'rent 5000');

    // Legacy family-less refresh token (no live session) cannot resurrect.
    const legacyRefresh = jwt.sign(
      { sub: regBody.user.user_id, tv: me.token_version ?? 1, purpose: 'refresh', jti: 'legacyfamilyless1' },
      secret,
      { algorithm: 'HS256', expiresIn: 3600 },
    );
    const refreshRes = await fetch(`${base}/api/auth/refresh`, {
      method: 'POST', headers: { Cookie: `kuberix_rt=${legacyRefresh}` },
    });
    assert.equal(refreshRes.status, 401);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('live-fix: advisor honours one-sentence brevity in fallback', () => {
  const reply = generateFallbackFinancialAdvice('Summarise my month in one sentence', {
    total_income: 10000,
    total_expenses: 12000,
    top_category: 'food',
    top_category_amount: 5000,
    overall_budget_limit: 0,
    categories_breakdown: { food: 5000 },
  });
  assert.ok(!reply.includes('\n'));
  assert.ok(reply.endsWith('not financial advice.')); assert.ok(!reply.includes('. '));
  assert.ok(reply.includes('-₹2,000.00'));
});


test('row-level DB: two instances interleave without stale overwrite or resurrection', async () => {
  // Minimal fake TiDB pool implementing exactly the SQL shapes store.ts
  // emits for load / change-log refresh / version-checked delta commit.
  type FakeRow = Record<string, unknown>;
  const tables = new Map<string, Map<string, FakeRow>>();
  const table = (name: string) => {
    if (!tables.has(name)) tables.set(name, new Map());
    return tables.get(name)!;
  };
  const changes: Array<{ seq: number; table_name: string; row_id: string; action: string; row_version: number }> = [];
  let seq = 0;
  const query = async (input: unknown, params: unknown[] = []) => {
    const sql = typeof input === 'string' ? input : String((input as { sql: string }).sql);
    if (sql.includes('GET_LOCK')) return [[{ acquired: 1 }], []];
    if (sql.includes('RELEASE_LOCK')) return [[{ released: 1 }], []];
    if (sql.includes('MAX(seq)')) return [[{ max_seq: seq }], []];
    if (sql.includes('MIN(seq)')) return [[{ min_seq: changes.length ? changes[0].seq : null }], []];
    if (sql.startsWith('SELECT seq, table_name')) {
      return [changes.filter((c) => c.seq > Number(params[0])).map((c) => ({ ...c })), []];
    }
    const selectAll = sql.match(/^SELECT \* FROM (\w+) ORDER BY id ASC$/);
    if (selectAll) return [[...table(selectAll[1]).values()].map((r) => ({ ...r })), []];
    const selectOne = sql.match(/^SELECT \* FROM (\w+) WHERE id = \?$/);
    if (selectOne) {
      const row = table(selectOne[1]).get(String(params[0]));
      return [row ? [{ ...row }] : [], []];
    }
    if (sql.startsWith('INSERT INTO store_changes')) {
      seq += 1;
      changes.push({ seq, table_name: String(params[0]), row_id: String(params[1]), action: String(params[2]), row_version: Number(params[3]) });
      return [{ insertId: seq, affectedRows: 1 }, []];
    }
    const insert = sql.match(/^INSERT INTO (\w+) \(([^)]+)\) VALUES/);
    if (insert) {
      const cols = insert[2].split(',').map((c) => c.trim());
      const row: FakeRow = {};
      cols.forEach((col, i) => { row[col] = params[i]; });
      if (table(insert[1]).has(String(row.id))) throw Object.assign(new Error('dup'), { code: 'ER_DUP_ENTRY', sqlState: '23000' });
      table(insert[1]).set(String(row.id), row);
      return [{ affectedRows: 1 }, []];
    }
    const update = sql.match(/^UPDATE (\w+) SET (.+) WHERE id = \? AND user_id = \? AND row_version = \?$/);
    if (update) {
      const assignments = update[2].split(',').map((a) => a.trim());
      const id = String(params[params.length - 3]);
      const userId = String(params[params.length - 2]);
      const expected = Number(params[params.length - 1]);
      const row = table(update[1]).get(id);
      if (!row || String(row.user_id) !== userId || Number(row.row_version || 1) !== expected) {
        return [{ affectedRows: 0 }, []];
      }
      let paramIdx = 0;
      for (const assignment of assignments) {
        if (assignment.startsWith('row_version = row_version + 1')) {
          row.row_version = expected + 1;
        } else {
          const col = assignment.split('=')[0].trim();
          row[col] = params[paramIdx];
          paramIdx += 1;
        }
      }
      return [{ affectedRows: 1 }, []];
    }
    const del = sql.match(/^DELETE FROM (\w+) WHERE id = \? AND user_id = \? AND row_version = \?$/);
    if (del) {
      const row = table(del[1]).get(String(params[0]));
      if (!row || String(row.user_id) !== String(params[1]) || Number(row.row_version || 1) !== Number(params[2])) {
        return [{ affectedRows: 0 }, []];
      }
      table(del[1]).delete(String(params[0]));
      return [{ affectedRows: 1 }, []];
    }
    throw new Error(`fake pool: unhandled SQL ${sql}`);
  };
  const conn = {
    query, beginTransaction: async () => {}, commit: async () => {},
    rollback: async () => {}, release: () => {}, destroy: () => {},
  };
  const pool = { query, getConnection: async () => conn, end: async () => {} };

  const now = '2026-12-12 10:00:00';
  table('users').set('u1', {
    id: 'u1', user_id: 'SBROWTEST1', name: 'Row Test', email: 'row@example.com', phone: null,
    email_verified: 1, pending_email: null, password_hash: 'hash-v1', profile_photo: null,
    token_version: 1, auth_state_json: '{}', row_version: 1, created_at: now,
  });
  table('expenses').set('e1', { id: 'e1', user_id: 'SBROWTEST1', amount: '100.00', category: 'food', description: 'lunch', row_version: 1, created_at: now });
  table('expenses').set('e2', { id: 'e2', user_id: 'SBROWTEST1', amount: '50.00', category: 'food', description: 'snack', row_version: 1, created_at: now });
  for (let i = 0; i < 50; i += 1) {
    table('expenses').set(`filler-${i}`, { id: `filler-${i}`, user_id: 'SBROWTEST1', amount: '1.00', category: 'other', description: 'filler', row_version: 1, created_at: now });
  }

  try {
    await __storeTestHooks.loadFromMysql(pool as never);
    assert.equal(store.expenses.length, 52);
    const staleSnapshot = __storeTestHooks.snapshotSyncState();

    // Instance A: update + delete + insert + password/token change in one
    // mutation. Delta must touch exactly those 4 rows, not all 53.
    const a = await commitMutation(() => {
      store.expenses.find((e) => e.id === 'e1')!.amount = 200;
      store.expenses = store.expenses.filter((e) => e.id !== 'e2');
      store.incomes.push({ id: 'i1', user_id: 'SBROWTEST1', amount: 1000, source: 'Salary', note: null, created_at: new Date().toISOString() });
      const user = store.users[0];
      user.password_hash = 'hash-v2';
      user.token_version = 2;
    });
    assert.equal(a.ok, true);
    assert.equal(__storeTestHooks.lastDelta()?.touchedRows, 4);
    assert.equal(table('expenses').get('e1')?.amount, 200);
    assert.equal(table('expenses').get('e1')?.row_version, 2);
    assert.equal(table('expenses').has('e2'), false);
    assert.equal(table('incomes').has('i1'), true);
    assert.equal(table('users').get('u1')?.password_hash, 'hash-v2');

    // Instance B starts stale: normal commit refreshes from the change log
    // first, so it decides on A's state and cannot resurrect e2.
    __storeTestHooks.restoreSyncState(staleSnapshot);
    assert.equal(store.expenses.find((e) => e.id === 'e1')?.amount, 100);
    let seenByB = 0;
    const b = await commitMutation(() => {
      seenByB = store.expenses.find((e) => e.id === 'e1')!.amount;
      store.expenses.find((e) => e.id === 'e1')!.amount = 300;
    });
    assert.equal(b.ok, true);
    assert.equal(seenByB, 200);
    assert.equal(store.expenses.some((e) => e.id === 'e2'), false);
    assert.equal(store.incomes.some((i) => i.id === 'i1'), true);
    assert.equal(table('expenses').get('e1')?.row_version, 3);

    // Stale B with refresh bypassed: version check rejects the overwrite,
    // local journal rolls back, then authoritative state is replayed.
    __storeTestHooks.restoreSyncState(staleSnapshot);
    __storeTestHooks.skipNextRefresh();
    const conflict = await commitMutation(() => {
      store.expenses.find((e) => e.id === 'e1')!.amount = 999;
    });
    assert.equal(conflict.ok, false);
    assert.equal(table('expenses').get('e1')?.amount, 300);
    assert.equal(store.expenses.find((e) => e.id === 'e1')?.amount, 300);
    assert.equal(store.expenses.some((e) => e.id === 'e2'), false);

    // Stale B modifying a row A deleted: no resurrection in DB or memory.
    __storeTestHooks.restoreSyncState(staleSnapshot);
    __storeTestHooks.skipNextRefresh();
    const resurrect = await commitMutation(() => {
      store.expenses.find((e) => e.id === 'e2')!.amount = 777;
    });
    assert.equal(resurrect.ok, false);
    assert.equal(table('expenses').has('e2'), false);
    assert.equal(store.expenses.some((e) => e.id === 'e2'), false);
  } finally {
    resetStorePersistenceForTests();
    store.reset();
    process.env.KUBERIX_PERSIST = '0';
  }
});
