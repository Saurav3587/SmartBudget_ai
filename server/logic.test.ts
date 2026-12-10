import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createAccessToken,
  hashPassword,
  normalizePhone,
  validatePasswordComplexity,
  verifyBearerToken,
  verifyPassword,
} from './security.ts';
import { categorizeNarration, normalizeDateStr, parseCsvStatementText } from './imports.ts';
import { parseNotificationPayload, processAndIngestNotification } from './notifications.ts';
import { generateFallbackFinancialAdvice } from './advisor.ts';
import { InMemoryStore } from './store.ts';

test('password complexity validation enforces 8-12 chars with letters, digits, and symbols', () => {
  assert.equal(validatePasswordComplexity('Abc123!@'), null);
  assert.ok(validatePasswordComplexity('short1!'));
  assert.ok(validatePasswordComplexity('Toolongpassword1!'));
  assert.ok(validatePasswordComplexity('abcdefgh'));
  assert.ok(validatePasswordComplexity('Abcdefg1'));
});

test('bcrypt password hashing and JWT verification round-trip', () => {
  const hash = hashPassword('Kuber1x!');
  assert.equal(verifyPassword('Kuber1x!', hash), true);
  assert.equal(verifyPassword('Wrong123!', hash), false);

  const token = createAccessToken({ sub: 'SB12345678', email: 'test@kuberix.app', phone: '9876543210' });
  const decoded = verifyBearerToken(token);
  assert.ok(decoded);
  assert.equal(decoded.user_id, 'SB12345678');
  assert.equal(decoded.email, 'test@kuberix.app');
});

test('phone normalization accepts valid Indian numbers and rejects invalid ones', () => {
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

  // Noise OTP should be ignored
  const otp = parseNotificationPayload('com.google.android.apps.messaging', 'Messages', 'HDFC', 'Your OTP is 458912 for Rs 500. Do not share.');
  assert.equal(otp.should_record, false);

  // First alert from PhonePe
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

  // Matching bank SMS alert 30 seconds later should deduplicate instead of double-counting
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
