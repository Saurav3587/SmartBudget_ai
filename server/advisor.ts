export interface AdvisorMetrics {
  total_income: number;
  total_expenses: number;
  top_category: string;
  top_category_amount: number;
  overall_budget_limit: number;
  categories_breakdown: Record<string, number>;
}

export interface ChatTurn {
  role: string;
  content: string;
}

export function formatInr(val: number): string {
  const num = Number.isFinite(val) ? Math.round(val * 100) / 100 : 0;
  return `₹${num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function titleCase(str: string): string {
  return (str || '')
    .split(/\s+/)
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1).toLowerCase() : ''))
    .join(' ');
}

const ADVISOR_DISCLAIMER = '\n\n*Educational estimates only — not registered financial advice.*';

export function wantsBriefReply(query: string): boolean {
  return /\b(one|single|1)\s+(sentence|line)\b|\bbrief(ly)?\b|\bshort(ly)?\b|\bin\s+brief\b|\btl;?dr\b|एक\s*(लाइन|वाक्य)|संक्षेप/i.test(
    query || '',
  );
}

export function generateFallbackFinancialAdvice(query: string, metrics: AdvisorMetrics): string {
  const q = (query || '').toLowerCase().trim();
  if (wantsBriefReply(query)) {
    const inc = Number(metrics.total_income || 0);
    const exp = Number(metrics.total_expenses || 0);
    const saved = inc - exp;
    const rate = inc > 0 ? Math.round((Math.max(0, saved) / inc) * 1000) / 10 : 0;
    return (
      `You recorded ${formatInr(inc)} income and ${formatInr(exp)} expenses, ` +
      `leaving ${saved < 0 ? `-${formatInr(Math.abs(saved))}` : formatInr(saved)} ` +
      `(${rate}% savings rate) — educational estimate, not financial advice.`
    );
  }
  const totalIncome = Number(metrics.total_income || 0);
  const totalExpenses = Number(metrics.total_expenses || 0);
  const netSavings = Math.max(0, totalIncome - totalExpenses);
  const savingsRate = totalIncome > 0 ? Math.round((netSavings / totalIncome) * 1000) / 10 : 0;

  const topCat = metrics.top_category || 'discretionary spending';
  const topCatAmount = Number(metrics.top_category_amount || 0);
  const topCatPct = totalExpenses > 0 ? Math.round((topCatAmount / totalExpenses) * 1000) / 10 : 0;

  const overallLimit = Number(metrics.overall_budget_limit || 0);
  const remainingBudget = Math.max(0, overallLimit - totalExpenses);
  const utilizationPct = overallLimit > 0 ? Math.round((totalExpenses / overallLimit) * 1000) / 10 : 0;

  if (['save', 'cut', 'reduce', 'less', 'more money', 'trim'].some((k) => q.includes(k))) {
    if (topCatAmount > 0) {
      const potential15Cut = Math.round(topCatAmount * 0.15);
      return (
        `Based on your current records, your biggest outflow is **${titleCase(topCat)}** at ` +
        `**${formatInr(topCatAmount)}** (${topCatPct}% of total spending).\n\n` +
        `**Action Plan to Save More:**\n` +
        `• Target a 15% reduction in **${titleCase(topCat)}**, which puts **${formatInr(potential15Cut)}** back into your wallet this month.\n` +
        `• Set a weekly cap of **${formatInr(topCatAmount / 4.5)}** for this category.\n` +
        `• Your current net savings stand at **${formatInr(netSavings)}** (${savingsRate}% savings rate).` +
        ADVISOR_DISCLAIMER
      );
    }
    return (
      `To boost your monthly savings, track all recurring discretionary costs. ` +
      `Currently your net savings stand at **${formatInr(netSavings)}** (${savingsRate}% savings rate). ` +
      `Aim to divert at least 20% of your earnings to savings on salary day before spending!` +
      ADVISOR_DISCLAIMER
    );
  }

  if (['budget', 'pace', 'limit', 'threshold', 'runway'].some((k) => q.includes(k))) {
    if (overallLimit <= 0) {
      return (
        `**Budget Pacing:** No monthly budget limit is set yet, so I cannot measure pacing against a cap.\n\n` +
        `• Total Outflows Recorded: **${formatInr(totalExpenses)}**\n` +
        `• Set an overall limit in Budgets and I will track your runway against it.` +
        ADVISOR_DISCLAIMER
      );
    }
    const status =
      utilizationPct <= 70
        ? 'Pacing safely'
        : utilizationPct <= 90
          ? 'Approaching limit'
          : 'Budget threshold exceeded';
    return (
      `**Budget Pacing Status: ${status} (${utilizationPct}% used)**\n\n` +
      `• Monthly Budget Cap: **${formatInr(overallLimit)}**\n` +
      `• Total Outflows Recorded: **${formatInr(totalExpenses)}**\n` +
      `• Remaining Runway: **${formatInr(remainingBudget)}**\n\n` +
      (utilizationPct <= 70
        ? "You're in the green zone! Keep daily discretionary spending steady."
        : 'Consider pausing non-essential purchases until next month.') +
      ADVISOR_DISCLAIMER
    );
  }

  if (['emergency', 'safety', 'buffer', 'reserve', 'rainy day'].some((k) => q.includes(k))) {
    if (totalExpenses <= 0 && totalIncome <= 0) {
      return (
        `**Emergency Fund Blueprint:**\n\n` +
        `Log your monthly expenses first so I can calculate your exact 3-month and 6-month reserve targets.\n\n` +
        `*Educational estimates only — not registered financial advice.*`
      );
    }
    const monthlyBase = totalExpenses > 0 ? totalExpenses : totalIncome * 0.7;
    return (
      `**Emergency Fund Blueprint:**\n\n` +
      `Based on your monthly expense pace of **${formatInr(monthlyBase)}**:\n` +
      `• **3-Month Baseline Buffer:** ${formatInr(monthlyBase * 3)} (covers essentials like rent, utilities, food)\n` +
      `• **6-Month Complete Buffer:** ${formatInr(monthlyBase * 6)} (maximum peace-of-mind safety net)\n\n` +
      `Keep this in a liquid high-yield savings account or overnight debt fund, separate from your daily checking account.\n\n` +
      `*Educational estimates only — not registered financial advice.*`
    );
  }

  if (['50/30/20', 'rule', 'split', 'formula', 'allocation'].some((k) => q.includes(k))) {
    if (totalIncome <= 0) {
      return (
        `**50/30/20 Wealth Allocation Framework:**\n\n` +
        `No income entries recorded for this month yet. Log your monthly income first to calculate your 50% Needs / 30% Wants / 20% Savings split.\n\n` +
        `*Educational estimates only — not registered financial advice.*`
      );
    }
    return (
      `**50/30/20 Wealth Allocation Framework** for **${formatInr(totalIncome)}** monthly income:\n\n` +
      `• **50% Needs (${formatInr(totalIncome * 0.5)}):** Rent, groceries, utilities, loan repayments, transport\n` +
      `• **30% Wants (${formatInr(totalIncome * 0.3)}):** Dining out, entertainment, shopping, subscriptions\n` +
      `• **20% Savings & Wealth (${formatInr(totalIncome * 0.2)}):** Emergency fund, SIPs, retirement investments\n\n` +
      `Your current savings rate is **${savingsRate}%**.\n\n` +
      `*Educational estimates only — not registered financial advice.*`
    );
  }

  if (['top', 'category', 'dining', 'food', 'highest'].some((k) => q.includes(k))) {
    return (
      `**Top Expense Analysis:**\n\n` +
      `• Category: **${titleCase(topCat)}**\n` +
      `• Total Outflow: **${formatInr(topCatAmount)}**\n` +
      `• Share of Total Expenses: **${topCatPct}%**\n\n` +
      (topCatPct >= 50
        ? 'Since this represents over half your expenses, trimming 10-20% here will have the highest immediate impact on your wealth building.'
        : 'Maintain a steady tracking habit here to prevent category creep.') +
      ADVISOR_DISCLAIMER
    );
  }

  return (
    `**Kuberix Wealth Snapshot:**\n\n` +
    `• **Income Recorded:** ${formatInr(totalIncome)}\n` +
    `• **Total Expenses:** ${formatInr(totalExpenses)}\n` +
    `• **Net Savings:** ${formatInr(netSavings)} (${savingsRate}% savings rate)\n` +
    `• **Top Spending Center:** ${titleCase(topCat)} (${formatInr(topCatAmount)})\n\n` +
    `You can ask me how to save ₹5,000 more, calculate your 50/30/20 split, or assess your emergency fund runway!\n\n` +
    `*Educational estimates only — not registered financial advice.*`
  );
}

export async function queryGeminiAdvisor(
  userMessage: string,
  conversationHistory: ChatTurn[],
  metrics: AdvisorMetrics,
  signal?: AbortSignal,
  onBeforeAi?: () => Promise<boolean>,
  options?: { hideBalances?: boolean },
): Promise<{
  reply: string;
  source: string;
  metrics_summary: { income: number | null; expenses: number | null; savings_rate: number | null };
  balances_hidden?: boolean;
}> {
  // Hide-balances: never put amounts/percentages/metrics on the wire or into
  // the Gemini prompt. Return generic guidance only (no AI quota consumed).
  if (options?.hideBalances) {
    return {
      reply:
        '**Balances are hidden.**\n\n' +
        'Show balances to get advice based on your actual income, spending and budget. ' +
        'Meanwhile, general habits that help: track every expense, set a monthly budget cap, ' +
        'review your top spending category weekly, and move savings aside on salary day.' +
        ADVISOR_DISCLAIMER,
      source: 'balances_hidden',
      metrics_summary: { income: null, expenses: null, savings_rate: null },
      balances_hidden: true,
    };
  }
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  const saneMoney = (v: unknown): number => {
    const n = Number(v || 0);
    return Number.isFinite(n) && n > 0 ? Math.min(n, 1_000_000_000_000) : 0;
  };
  metrics = {
    total_income: saneMoney(metrics.total_income),
    total_expenses: saneMoney(metrics.total_expenses),
    top_category: String(metrics.top_category || 'discretionary').slice(0, 60),
    top_category_amount: saneMoney(metrics.top_category_amount),
    overall_budget_limit: saneMoney(metrics.overall_budget_limit),
    categories_breakdown: Object.fromEntries(
      Object.entries(metrics.categories_breakdown || {})
        .slice(0, 20)
        .map(([k, v]) => [String(k).slice(0, 40), saneMoney(v)]),
    ),
  };
  userMessage = String(userMessage || '').slice(0, 2000);
  const totalIncome = Number(metrics.total_income || 0);
  const totalExpenses = Number(metrics.total_expenses || 0);
  const netSavings = Math.max(0, totalIncome - totalExpenses);
  const savingsRate = totalIncome > 0 ? Math.round((netSavings / totalIncome) * 1000) / 10 : 0;

  const summary = {
    income: totalIncome,
    expenses: totalExpenses,
    savings_rate: savingsRate,
  };

  if (!apiKey) {
    return {
      reply: generateFallbackFinancialAdvice(userMessage, metrics),
      source: 'rules_engine',
      metrics_summary: summary,
    };
  }

  if (onBeforeAi && !(await onBeforeAi())) {
    throw new Error('AI_QUOTA_EXCEEDED');
  }

  const systemInstruction =
    'You are Kuberix AI Advisor, a knowledgeable, encouraging, and highly practical personal wealth and financial intelligence mentor. ' +
    'You are embedded inside the Kuberix financial app.\n' +
    'Guidelines:\n' +
    '1. Always use Indian Rupee (₹) by default with clean formatting (e.g. ₹15,000).\n' +
    "2. Directly incorporate the user's live financial data provided below into your answers.\n" +
    '3. Provide actionable, concise advice. Use short paragraphs and clear bullet points.\n' +
    '4. Tone is empowering, respectful, concise, and focused on building sustainable wealth. Never invent missing income/expense figures.\n' +
    '5. End with a short reminder that outputs are educational suggestions, not licensed financial advice.\n' +
    '6. Obey any length/format the user asks for (e.g. "in one sentence" = exactly one sentence before the reminder, no bullets).\n\n' +
    `--- USER'S LIVE FINANCIAL CONTEXT ---\n` +
    `• Monthly Income: ${formatInr(totalIncome)}\n` +
    `• Monthly Expenses: ${formatInr(totalExpenses)}\n` +
    `• Net Liquid Savings: ${formatInr(netSavings)} (Savings Rate: ${savingsRate}%)\n` +
    `• Highest Expense Category: ${titleCase(metrics.top_category || 'None')} (${formatInr(metrics.top_category_amount || 0)})\n` +
    `• Overall Monthly Budget Threshold: ${metrics.overall_budget_limit > 0 ? formatInr(metrics.overall_budget_limit) : 'not set'}\n` +
    `• Category Breakdown: ${JSON.stringify(metrics.categories_breakdown || {})}\n` +
    '------------------------------------';

  const rawHistory = (Array.isArray(conversationHistory) ? conversationHistory : [])
    .slice(-6)
    .filter((m) => (m.content || '').trim())
    .map((m) => ({
      role: m.role === 'user' ? ('user' as const) : ('model' as const),
      text: m.content.trim().slice(0, 1000),
    }));

  // Enforce strict user -> model alternation required by Gemini generateContent.
  const contents: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> = [];
  for (const turn of rawHistory) {
    if (contents.length === 0 && turn.role !== 'user') continue;
    const prev = contents[contents.length - 1];
    if (prev && prev.role === turn.role) {
      prev.parts[0].text = `${prev.parts[0].text}\n${turn.text}`.slice(0, 1500);
    } else {
      contents.push({ role: turn.role, parts: [{ text: turn.text }] });
    }
  }
  const lastTurn = contents[contents.length - 1];
  if (lastTurn && lastTurn.role === 'user') {
    lastTurn.parts[0].text = `${lastTurn.parts[0].text}\n${userMessage}`.slice(0, 2000);
  } else {
    contents.push({
      role: 'user',
      parts: [{ text: userMessage }],
    });
  }

  const body = {
    contents,
    systemInstruction: { parts: [{ text: systemInstruction }] },
    generationConfig: {
      temperature: 0.4,
      maxOutputTokens: wantsBriefReply(userMessage) ? 140 : 700,
    },
  };

  const modelsToTry = ['gemini-2.5-flash-lite', 'gemini-2.5-flash'];

  for (const modelName of modelsToTry) {
    if (signal?.aborted) break;
    const controller = new AbortController();
    const onAbort = () => controller.abort();
    signal?.addEventListener('abort', onAbort, { once: true });
    const timeout = setTimeout(() => controller.abort(), 12_000);
    try {
      const resp = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey,
          },
          body: JSON.stringify(body),
          signal: controller.signal,
        }
      );
      if (resp.ok) {
        const json = (await resp.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const text = json.candidates?.[0]?.content?.parts?.[0]?.text;
        if (text) {
          const reply = /educational|not (registered |licensed )?financial advice/i.test(text)
            ? text
            : text + ADVISOR_DISCLAIMER;
          return {
            reply,
            source: `gemini (${modelName})`,
            metrics_summary: summary,
          };
        }
      } else if (resp.status === 400 || resp.status === 401 || resp.status === 403) {
        break;
      }
    } catch {
      if (signal?.aborted) break;
      // Try next model or fall back to deterministic engine
    } finally {
      clearTimeout(timeout);
      signal?.removeEventListener('abort', onAbort);
    }
  }

  return {
    reply: generateFallbackFinancialAdvice(userMessage, metrics),
    source: 'rules_engine',
    metrics_summary: summary,
  };
}
