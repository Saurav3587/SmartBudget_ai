import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import type { AddressInfo } from 'node:net';
import {
  createAccessToken,
  hashPassword,
  hashResetOtp,
  isValidEmail,
  normalizePhone,
  phoneEquals,
  validatePasswordComplexity,
  verifyBearerToken,
  verifyPassword,
} from './security.ts';
import { categorizeNarration, MAX_MONEY_AMOUNT, normalizeDateStr, parseCsvStatementText } from './imports.ts';
import { parseNotificationPayload, processAndIngestNotification, redactSensitiveNotificationText } from './notifications.ts';
import { generateFallbackFinancialAdvice } from './advisor.ts';
import { InMemoryStore, store } from './store.ts';
import { createConfiguredApp } from '../server.ts';

test('password complexity validation enforces 8-64 chars with letters, digits, and symbols', () => {
  assert.equal(validatePasswordComplexity('Abc123!@'), null);
  assert.equal(validatePasswordComplexity('ValidLongPassword@2026'), null);
  assert.ok(validatePasswordComplexity('short1!'));
  assert.ok(validatePasswordComplexity('A1!a'.repeat(17)));
  assert.ok(validatePasswordComplexity('abcdefgh'));
  assert.ok(validatePasswordComplexity('Abcdefg1'));
});

test('bcrypt password hashing and JWT verification round-trip', async () => {
  const hash = await hashPassword('Kuber1x!');
  assert.equal(await verifyPassword('Kuber1x!', hash), true);
  assert.equal(await verifyPassword('Wrong123!', hash), false);

  const token = createAccessToken({ sub: 'SB12345678', email: 'test@kuberix.app', phone: '9876543210' });
  const decoded = verifyBearerToken(token);
  assert.ok(decoded);
  assert.equal(decoded.user_id, 'SB12345678');
  assert.equal(decoded.email, 'test@kuberix.app');

  const otpA = hashResetOtp('SBUSER1', '123456');
  const otpB = hashResetOtp('SBUSER2', '123456');
  assert.notEqual(otpA, otpB);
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

test('notification auto-track parses UPI alerts and deduplicates dual SMS + UPI alerts within 5 min', () => {
  const db = new InMemoryStore();
  const baseTime = Date.parse('2026-04-01T10:00:00Z');

  const otp = parseNotificationPayload('com.google.android.apps.messaging', 'Messages', 'HDFC', 'Your OTP is 458912 for Rs 500. Do not share.');
  assert.equal(otp.should_record, false);

  const first = processAndIngestNotification(
    db,
    'SBUSER001',
    'com.phonepe.app',
    'PhonePe',
    'Payment Successful',
    'Paid ₹450 to Swiggy via UPI Ref 412345678901',
    baseTime
  );
  assert.equal(first.status, 'created');
  assert.equal(db.expenses.length, 1);
  assert.equal(db.expenses[0].amount, 450);
  assert.equal(db.expenses[0].category, 'food');

  const second = processAndIngestNotification(
    db,
    'SBUSER001',
    'com.google.android.apps.messaging',
    'Messages',
    'HDFC Bank',
    'A/c XX1234 debited by Rs.450.00 on 01-Apr-26 Ref 412345678901 Avl Bal Rs.25,000',
    baseTime + 30_000
  );
  assert.equal(second.status, 'deduplicated');
  assert.equal(db.expenses.length, 1);

  const redacted = redactSensitiveNotificationText(
    'Acct XX1234 debited Rs.450 via Ref 412345678901 Avl Bal INR 18,450.00'
  );
  assert.ok(!redacted.includes('18,450'));
  assert.ok(!redacted.includes('XX1234'));
  assert.match(redacted, /412345678901/);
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

test('express server handles health, Capacitor CORS, remember_me auth, and user isolation', async () => {
  process.env.KUBERIX_PERSIST = '0';
  store.reset();

  const app = await createConfiguredApp({ skipFrontend: true });
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  try {
    const port = (server.address() as AddressInfo).port;
    const base = `http://127.0.0.1:${port}`;

    const healthGet = await fetch(`${base}/api/health`);
    assert.equal(healthGet.status, 200);
    assert.equal((await healthGet.json()).status, 'healthy');

    const healthHead = await fetch(`${base}/api/health`, { method: 'HEAD' });
    assert.equal(healthHead.status, 200);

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

    const reg = await fetch(`${base}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Kuberix Test',
        email: 'e2e@example.com',
        phone: '+919876500111',
        password: 'Test@1234',
      }),
    });
    assert.equal(reg.status, 201);

    const longLogin = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: '9876500111', password: 'Test@1234', remember_me: true }),
    });
    assert.equal(longLogin.status, 200);
    const { access_token: token } = (await longLogin.json()) as { access_token: string };

    const addExp = await fetch(`${base}/api/expenses/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ category: 'food', amount: 180, description: 'Lunch' }),
    });
    assert.equal(addExp.status, 200);

    const dash = await fetch(`${base}/api/dashboard/`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(dash.status, 200);
    assert.equal((await dash.json()).total_expenses, 180);

    // Holdings & Watchlist CRUD + user isolation
    const addHold = await fetch(`${base}/api/holdings/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        asset_name: 'Reliance Industries',
        asset_symbol: 'RELIANCE.NS',
        asset_type: 'Stock',
        quantity: 2,
        average_buy_price: 2500,
      }),
    });
    assert.equal(addHold.status, 201);
    const createdHold = (await addHold.json()) as { id: number; asset_symbol: string };
    assert.equal(createdHold.asset_symbol, 'RELIANCE.NS');

    const updHold = await fetch(`${base}/api/holdings/${createdHold.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ quantity: 5, average_buy_price: 2450 }),
    });
    assert.equal(updHold.status, 200);
    assert.equal((await updHold.json()).quantity, 5);

    const addWl = await fetch(`${base}/api/watchlist/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        asset_name: 'Tata Consultancy',
        asset_type: 'Stock',
        asset_symbol: 'TCS.NS',
      }),
    });
    assert.equal(addWl.status, 200);

    // Signup remember_me issues a 30-day JWT
    const regLong = await fetch(`${base}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Long Session User',
        email: 'longsession@example.com',
        phone: '+919876500222',
        password: 'Test@1234',
        remember_me: true,
      }),
    });
    assert.equal(regLong.status, 201);
    const { access_token: regLongToken } = (await regLong.json()) as { access_token: string };
    const regPayload = JSON.parse(Buffer.from(regLongToken.split('.')[1], 'base64url').toString('utf8')) as {
      iat: number;
      exp: number;
      tv: number;
    };
    assert.equal(regPayload.exp - regPayload.iat, 60 * 60 * 24 * 30);
    assert.equal(regPayload.tv, 1);

    // Password change revokes old JWTs and rotates token_version
    const pwChange = await fetch(`${base}/api/auth/password`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regLongToken}` },
      body: JSON.stringify({ current_password: 'Test@1234', new_password: 'New@1234' }),
    });
    assert.equal(pwChange.status, 200);
    const { access_token: rotatedToken } = (await pwChange.json()) as { access_token: string };
    assert.ok(rotatedToken);

    const staleCall = await fetch(`${base}/api/auth/me`, {
      headers: { Authorization: `Bearer ${regLongToken}` },
    });
    assert.equal(staleCall.status, 401);

    const freshCall = await fetch(`${base}/api/auth/me`, {
      headers: { Authorization: `Bearer ${rotatedToken}` },
    });
    assert.equal(freshCall.status, 200);
    const freshUser = (await freshCall.json()) as { user_id: string };

    // OTP password reset also revokes all existing JWTs
    store.passwordResetOtps.push({
      id: store.nextId('otp'),
      user_id: freshUser.user_id,
      email: 'longsession@example.com',
      otp_hash: hashResetOtp(freshUser.user_id, '654321'),
      attempts: 0,
      used: false,
      expires_at: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
      created_at: new Date().toISOString(),
    });
    const otpReset = await fetch(`${base}/api/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: 'longsession@example.com',
        otp: '654321',
        new_password: 'Reset@12',
      }),
    });
    assert.equal(otpReset.status, 200);

    const revokedAfterReset = await fetch(`${base}/api/auth/me`, {
      headers: { Authorization: `Bearer ${rotatedToken}` },
    });
    assert.equal(revokedAfterReset.status, 401);

    // Ghost JWT (user_id absent from store) must be rejected on all protected routes
    const ghostToken = createAccessToken({ sub: 'SBGHOST99', email: 'ghost@example.com' });
    const ghostTx = await fetch(`${base}/api/transactions/`, {
      headers: { Authorization: `Bearer ${ghostToken}` },
    });
    assert.equal(ghostTx.status, 401);

    // Changing email/phone via PUT /auth/profile requires current_password and rotates JWT
    const noPwProfile = await fetch(`${base}/api/auth/profile`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        name: 'Kuberix Test',
        email: 'hijacked@example.com',
        phone: '+919876500111',
      }),
    });
    assert.equal(noPwProfile.status, 400);

    const wrongPwProfile = await fetch(`${base}/api/auth/profile`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        name: 'Kuberix Test',
        email: 'hijacked@example.com',
        phone: '+919876500111',
        current_password: 'WrongPassword1!',
      }),
    });
    assert.equal(wrongPwProfile.status, 403);

    const validProfileSwap = await fetch(`${base}/api/auth/profile`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        name: 'Kuberix Updated',
        email: 'updated-e2e@example.com',
        phone: '+919876500111',
        current_password: 'Test@1234',
      }),
    });
    assert.equal(validProfileSwap.status, 200);
    const profileJson = (await validProfileSwap.json()) as { email: string; access_token?: string };
    assert.equal(profileJson.email, 'updated-e2e@example.com');
    assert.ok(profileJson.access_token);
    const activeToken = profileJson.access_token;

    const oldTokenAfterSwap = await fetch(`${base}/api/transactions/`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(oldTokenAfterSwap.status, 401);

    // Multi-currency holdings preserve asset_currency (USD stays USD)
    const usdHold = await fetch(`${base}/api/holdings/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${activeToken}` },
      body: JSON.stringify({
        asset_name: 'Apple Inc',
        asset_symbol: 'AAPL',
        asset_type: 'Stock',
        asset_currency: 'USD',
        quantity: 2,
        average_buy_price: 210,
      }),
    });
    assert.equal(usdHold.status, 201);
    assert.equal((await usdHold.json()).asset_currency, 'USD');

    // Pagination on /api/transactions/ and strict 100kb JSON body cap on regular endpoints
    const addSecondExp = await fetch(`${base}/api/expenses/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${activeToken}` },
      body: JSON.stringify({ category: 'bills', amount: 300, description: 'Internet' }),
    });
    assert.equal(addSecondExp.status, 200);

    const pagedTx = await fetch(`${base}/api/transactions/?limit=1&offset=0`, {
      headers: { Authorization: `Bearer ${activeToken}` },
    });
    assert.equal(pagedTx.status, 200);
    const pagedData = (await pagedTx.json()) as {
      total: number;
      has_more: boolean;
      transactions: unknown[];
    };
    assert.equal(pagedData.transactions.length, 1);
    assert.equal(pagedData.has_more, true);
    assert.ok(pagedData.total >= 2);

    const oversizedBody = await fetch(`${base}/api/expenses/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${activeToken}` },
      body: JSON.stringify({ category: 'food', amount: 10, description: 'x'.repeat(150_000) }),
    });
    assert.equal(oversizedBody.status, 413);

    // Security headers and disabled x-powered-by
    assert.equal(healthGet.headers.get('x-powered-by'), null);
    assert.equal(healthGet.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(healthGet.headers.get('x-frame-options'), 'DENY');

    // Reject extreme money amounts and oversized emails
    const hugeExp = await fetch(`${base}/api/expenses/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${activeToken}` },
      body: JSON.stringify({ category: 'food', amount: 1e308, description: 'Overflow' }),
    });
    assert.equal(hugeExp.status, 422);

    const longEmailReg = await fetch(`${base}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Long Email',
        email: `${'a'.repeat(145)}@example.com`,
        phone: '+919876500333',
        password: 'Test@1234',
      }),
    });
    assert.equal(longEmailReg.status, 400);

    // Income note persistence + PUT /income/:id
    const addInc = await fetch(`${base}/api/income/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${activeToken}` },
      body: JSON.stringify({ amount: 5000, source: 'Freelance', note: 'Client retainer' }),
    });
    assert.equal(addInc.status, 200);
    const createdInc = (await addInc.json()) as { id: number; note?: string };
    assert.equal(createdInc.note, 'Client retainer');

    const updInc = await fetch(`${base}/api/income/${createdInc.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${activeToken}` },
      body: JSON.stringify({ amount: 5500, source: 'Salary', note: 'Updated bonus' }),
    });
    assert.equal(updInc.status, 200);
    const updatedIncJson = (await updInc.json()) as { amount: number; source: string; note?: string };
    assert.equal(updatedIncJson.amount, 5500);
    assert.equal(updatedIncJson.note, 'Updated bonus');

    // Statement commit deduplication and date check
    const firstCommit = await fetch(`${base}/api/imports/commit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${activeToken}` },
      body: JSON.stringify({
        transactions: [
          { type: 'expense', amount: 275, category: 'food', description: 'Cafe Order', date: '2026-04-02' },
        ],
      }),
    });
    assert.equal(firstCommit.status, 200);
    assert.equal((await firstCommit.json()).expense_count, 1);

    const secondCommit = await fetch(`${base}/api/imports/commit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${activeToken}` },
      body: JSON.stringify({
        transactions: [
          { type: 'expense', amount: 275, category: 'food', description: 'Cafe Order', date: '2026-04-02' },
        ],
      }),
    });
    assert.equal(secondCommit.status, 200);
    const dupBody = (await secondCommit.json()) as { expense_count: number; skipped_duplicates: number };
    assert.equal(dupBody.expense_count, 0);
    assert.equal(dupBody.skipped_duplicates, 1);

    // Export JSON, logout token revocation, and account deletion
    const exportRes = await fetch(`${base}/api/auth/export`, {
      headers: { Authorization: `Bearer ${activeToken}` },
    });
    assert.equal(exportRes.status, 200);
    const exported = (await exportRes.json()) as { user: { email: string }; expenses: unknown[]; incomes: unknown[] };
    assert.equal(exported.user.email, 'updated-e2e@example.com');
    assert.ok(exported.expenses.length >= 2);
    assert.ok(exported.incomes.length >= 1);

    const logoutRes = await fetch(`${base}/api/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${activeToken}` },
    });
    assert.equal(logoutRes.status, 200);

    const afterLogout = await fetch(`${base}/api/auth/me`, {
      headers: { Authorization: `Bearer ${activeToken}` },
    });
    assert.equal(afterLogout.status, 401);

    // Login again with canonical phone and delete account completely
    const relogin = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: '9876500111', password: 'Test@1234' }),
    });
    assert.equal(relogin.status, 200);
    const { access_token: delToken } = (await relogin.json()) as { access_token: string };

    const delAcct = await fetch(`${base}/api/auth/me`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${delToken}` },
      body: JSON.stringify({ current_password: 'Test@1234' }),
    });
    assert.equal(delAcct.status, 200);

    const afterDelete = await fetch(`${base}/api/auth/me`, {
      headers: { Authorization: `Bearer ${delToken}` },
    });
    assert.equal(afterDelete.status, 401);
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

test('production boot fails closed without DATABASE_URL unless ALLOW_DB_FALLBACK=1', () => {
  const script = `
    import { initStorePersistence } from './server/store.ts';
    initStorePersistence().then(
      () => { process.exit(2); },
      () => { console.log('FAIL_CLOSED_OK'); }
    );
  `;
  const out = execFileSync(process.execPath, ['--experimental-strip-types', '-e', script], {
    cwd: process.cwd(),
    env: { ...process.env, NODE_ENV: 'production', DATABASE_URL: '', ALLOW_DB_FALLBACK: '', KUBERIX_PERSIST: '1' },
    encoding: 'utf8',
  });
  assert.match(out, /FAIL_CLOSED_OK/);
});
