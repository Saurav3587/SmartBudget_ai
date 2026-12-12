import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanCategoryInput,
  isMaskedCategoryName,
  usableCustomCategories,
  formatCurrency,
  formatDate,
  formatMonthLabel,
  isValidMonthKey,
  maskAmountsInText,
  maskCurrency,
  parseVoiceCommand,
  redactSensitiveText,
  renderAdvisorText,
  titleCaseCategory,
  validatePasswordRule,
} from '../src/utils/format';

test('currency formatting preserves fractional paise and masks values cleanly', () => {
  assert.equal(formatCurrency(1250), '₹1,250');
  assert.equal(formatCurrency(485.5), '₹485.50');
  assert.equal(formatCurrency(NaN), '₹0');
  assert.equal(maskCurrency(485.5, true), '••••');
  assert.equal(maskCurrency(485.5, false), '₹485.50');
});

test('month keys and calendar dates validate strictly without shifting calendar days', () => {
  assert.equal(isValidMonthKey('2026-12'), true);
  assert.equal(isValidMonthKey('2026-13'), false);
  assert.equal(isValidMonthKey('all'), false);
  assert.equal(formatMonthLabel('all'), 'All Time');
  assert.equal(formatMonthLabel('invalid'), 'Invalid month');
  assert.match(formatDate('2026-04-05'), /5 Apr 2026/);
});

test('category cleanup and title-casing preserve Devanagari labels cleanly', () => {
  assert.equal(cleanCategoryInput('  Health & Fitness!  '), 'Health & Fitness');
  assert.equal(cleanCategoryInput('किराना और चाय'), 'किराना और चाय');
  assert.equal(titleCaseCategory('health & fitness'), 'Health & Fitness');
  assert.equal(titleCaseCategory('किराना'), 'किराना');
});

test('password rules match backend 8-64 complexity policy', () => {
  assert.equal(validatePasswordRule('Kuberix@2026'), null);
  assert.ok(validatePasswordRule('short@1'));
  assert.ok(validatePasswordRule('OnlyLetters!'));
  assert.ok(validatePasswordRule('NoSpecial123'));
  assert.ok(validatePasswordRule('A1!a'.repeat(17)));
});

test('redaction masks OTPs, card numbers, references, phone numbers, and balances', () => {
  const sample =
    'Your OTP is 482910 for Rs. 1,250.00 debited from A/c XX4021 Ref No 412345678901 Avl Bal Rs. 24,510 call 9876543210';
  const redacted = redactSensitiveText(sample, false);
  assert.ok(!redacted.includes('482910'));
  assert.ok(!redacted.includes('412345678901'));
  assert.ok(!redacted.includes('9876543210'));
  assert.ok(!redacted.includes('24,510'));

  const hidden = maskAmountsInText('Spent ₹350 and Rs. 1,200 plus 500 rupees');
  assert.ok(!hidden.includes('350') && !hidden.includes('1,200') && !hidden.includes('500'));
});

test('voice parser categorizes expenses, income, and custom categories', () => {
  const food = parseVoiceCommand('Spent 320 on Swiggy lunch');
  assert.deepEqual(food, {
    type: 'expense',
    amount: 320,
    category: 'Food',
    description: 'Spent 320 on Swiggy lunch',
  });

  const income = parseVoiceCommand('Received 12000 freelance payment');
  assert.deepEqual(income, {
    type: 'income',
    amount: 12000,
    category: 'Freelance',
    description: 'Received 12000 freelance payment',
  });

  const custom = parseVoiceCommand('Paid 799 for Pets supplies', ['Pets']);
  assert.equal(custom?.category, 'Pets');
  assert.equal(parseVoiceCommand('No numbers here'), null);
});

test('advisor markdown renderer masks amounts and neutralizes unsafe links', () => {
  const nodes = renderAdvisorText('Total spend **₹5,000** — [click](javascript:alert(1)) [docs](https://kuberix.app)', true);
  const serialized = JSON.stringify(nodes);
  assert.ok(!serialized.includes('5,000'));
  assert.ok(!serialized.includes('javascript:alert(1)'));
  assert.ok(serialized.includes('https://kuberix.app'));
});


test('hide-balances masked categories never reach the picker', () => {
  assert.equal(isMaskedCategoryName('rent [hidden]'), true);
  assert.equal(isMaskedCategoryName('[hidden]'), true);
  assert.equal(isMaskedCategoryName('rent ••••'), true);
  assert.equal(isMaskedCategoryName('rent 5000'), false);
  assert.equal(isMaskedCategoryName('pets'), false);
  assert.deepEqual(usableCustomCategories(['rent [hidden]', 'pets', '[hidden]', 'किराना']), ['Pets', 'किराना']);
  assert.deepEqual(usableCustomCategories(undefined), []);
});

test('live-fix: category case variants dedupe and merge', async () => {
  const { dedupeCategoryNames, canonicalCategoryName, mergeCategoryAmounts } = await import(
    '../src/utils/format'
  );
  assert.deepEqual(dedupeCategoryNames(['Food', 'food', 'FOOD', 'travel']), ['Food', 'Travel']);
  assert.equal(canonicalCategoryName('food', ['Food', 'Bills']), 'Food');
  assert.equal(canonicalCategoryName('pets'), 'Pets');
  assert.deepEqual(
    mergeCategoryAmounts([
      { category: 'food', amount: 100 },
      { category: 'Food', amount: 50 },
      { category: 'travel', amount: 20 },
    ]),
    [
      { category: 'Food', amount: 150 },
      { category: 'Travel', amount: 20 },
    ],
  );
  assert.deepEqual(usableCustomCategories(['rent [hidden]', 'pets', 'PETS']), ['Pets']);
});
