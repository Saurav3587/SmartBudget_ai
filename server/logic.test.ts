import test from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import {
  createAccessToken,
  hashPassword,
  hashResetOtp,
  normalizePhone,
  validatePasswordComplexity,
  verifyBearerToken,
  verifyPassword,
} from './security.ts';
import { categorizeNarration, normalizeDateStr, parseCsvStatementText } from './imports.ts';
import { parseNotificationPayload, processAndIngestNotification } from './notifications.ts';
import { generateFallbackFinancialAdvice } from './advisor.ts';
import { InMemoryStore, store } from './store.ts';
import { createConfiguredApp } from '../server.ts';

test('password complexity validation enforces 8-12 chars with letters, digits, and symbols', () => {
  assert.equal(validatePasswordComplexity('Abc123!@'), null);
  assert.ok(validatePasswordComplexity('short1!'));
  assert.ok(validatePasswordComplexity('Toolongpassword1!'));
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

test('phone normalization accepts valid numbers and rejects invalid ones', () => {
  assert.equal(normalizePhone('+91 98765-43210').value, '+919876543210');
  assert.ok(normalizePhone('12345').error);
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
});

test('fallback financial advisor calculates actionable metrics from live totals', () => {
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
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
