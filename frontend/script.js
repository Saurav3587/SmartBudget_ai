const API_URL =
  window.location.protocol.startsWith("http") &&
  (window.location.port === "8000" || window.location.port === "5000")
    ? window.location.origin
    : "http://127.0.0.1:8000";

/* =========================
   GLOBAL VARIABLES
========================= */

let token = localStorage.getItem("smartbudget_token");

let currentUser = JSON.parse(
  localStorage.getItem("smartbudget_user") || "null",
);

let expenseChart = null;
let incomeExpenseChart = null;
let categoryAnalyticsChart = null;
let monthlyComparisonChart = null;
let transactionsData = [];
let currentTransactionFilter = "all";

let selectedRiskProfile = "balanced";

let editingExpenseId = null;
let expensesData = [];

let watchlistData = [];
let assetSearchTimer = null;
let marketSearchResults = [];

let holdingsData = [];
let editingHoldingId = null;

let selectedAsset = null;

let stockPriceChart = null;
let selectedStockDetails = null;

let watchlistRefreshTimer = null;
let stockDetailsRefreshTimer = null;

let lastMarketUpdateTime = null;
let currentStockChartPeriod = "1mo";

/* =========================
   INITIALIZATION
========================= */
/* =========================================================
   LOGIN FORM SETUP
========================================================= */

function setupLoginForm() {
  const loginForm = document.getElementById("loginForm");

  if (!loginForm) {
    return;
  }

  loginForm.addEventListener("submit", async function (event) {
    event.preventDefault();

    const email = document.getElementById("loginEmail")?.value.trim();

    const password = document.getElementById("loginPassword")?.value;

    if (!email || !password) {
      showToast("Please enter email and password");

      return;
    }

    try {
      const response = await fetch(`${API_URL}/api/auth/login`, {
        method: "POST",

        headers: {
          "Content-Type": "application/json",
        },

        body: JSON.stringify({
          email,
          password,
        }),
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        showToast(data.detail || "Login failed");

        return;
      }

      /*
                    Save authentication data
                */

      token = data.access_token;

      currentUser = data.user;

      localStorage.setItem("smartbudget_token", token);

      localStorage.setItem("smartbudget_user", JSON.stringify(currentUser));

      showToast("Login successful");

      await showApp();
    } catch (error) {
      console.error("Login error:", error);

      showToast("Unable to connect to server");
    }
  });
}

/* =========================================================
   AUTH PAGE HELPERS
========================================================= */

function showRegister() {
  document.getElementById("authLogin")?.classList.add("hidden");
  document.getElementById("authRegister")?.classList.remove("hidden");
  document.getElementById("tabSignUp")?.classList.add("active");
  document.getElementById("tabSignIn")?.classList.remove("active");
}

function showLogin() {
  document.getElementById("authRegister")?.classList.add("hidden");
  document.getElementById("authLogin")?.classList.remove("hidden");
  document.getElementById("tabSignIn")?.classList.add("active");
  document.getElementById("tabSignUp")?.classList.remove("active");
}

function toggleAuthPassword(inputId, btn) {
  const input = document.getElementById(inputId);
  if (!input) return;
  if (input.type === "password") {
    input.type = "text";
    if (btn) btn.textContent = "🙈";
  } else {
    input.type = "password";
    if (btn) btn.textContent = "👁";
  }
}

function authHeaders() {
  const headers = {
    "Content-Type": "application/json",
  };

  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }

  return headers;
}

/* =========================================================
   REGISTER FORM
========================================================= */

function setupRegisterForm() {
  const registerForm = document.getElementById("registerForm");

  if (!registerForm) {
    return;
  }

  registerForm.addEventListener("submit", async (event) => {
    event.preventDefault();

    const name = document.getElementById("registerName")?.value.trim() || "";
    const email = document.getElementById("registerEmail")?.value.trim() || "";
    const password = document.getElementById("registerPassword")?.value || "";

    if (!name || !email || !password) {
      showToast("Please complete all registration fields");
      return;
    }

    try {
      const response = await fetch(`${API_URL}/api/auth/register`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          name,
          email,
          password,
        }),
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        showToast(data.detail || "Registration failed");
        return;
      }

      token = data.access_token;
      currentUser = data.user;

      localStorage.setItem("smartbudget_token", token);

      localStorage.setItem("smartbudget_user", JSON.stringify(currentUser));

      showToast("Account created successfully! 🎉");

      await showApp();
    } catch (error) {
      console.error("Registration error:", error);

      showToast("Cannot connect to server");
    }
  });
}

/* =========================================================
   ADD INCOME FORM
========================================================= */

function setupIncomeForm() {
  const incomeForm = document.getElementById("incomeForm");

  if (!incomeForm) {
    return;
  }

  incomeForm.addEventListener("submit", async (event) => {
    event.preventDefault();

    const amount = Number(document.getElementById("incomeAmount")?.value);
    const source = document.getElementById("incomeSource")?.value?.trim() || "Salary";

    if (!Number.isFinite(amount) || amount <= 0) {
      showToast("Please enter a valid income");
      return;
    }

    try {
      const response = await fetch(`${API_URL}/api/income/`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({
          amount,
          source,
        }),
      });

      const data = await response.json().catch(() => ({}));

      if (response.status === 401) {
        logout();
        showToast("Session expired. Please login again.");
        return;
      }

      if (!response.ok) {
        showToast(data.detail || "Failed to add income");
        return;
      }

      incomeForm.reset();
      closeIncomeModal();

      showToast("Income added successfully 💰");

      await Promise.allSettled([loadDashboard(), loadInsights()]);

      const analyticsPage = document.getElementById("analyticsPage");

      if (analyticsPage && !analyticsPage.classList.contains("hidden")) {
        await loadAnalytics();
      }

      const transactionsPage = document.getElementById("transactionsPage");

      if (transactionsPage && !transactionsPage.classList.contains("hidden")) {
        await loadTransactions();
      }
    } catch (error) {
      console.error("Income error:", error);

      showToast("Something went wrong");
    }
  });
}

/* =========================================================
   ADD EXPENSE FORM
========================================================= */

function setupExpenseForm() {
  const expenseForm = document.getElementById("expenseForm");

  if (!expenseForm) {
    return;
  }

  expenseForm.addEventListener("submit", async (event) => {
    event.preventDefault();

    const category = document.getElementById("expenseCategory")?.value || "";

    const amount = Number(document.getElementById("expenseAmount")?.value);

    const description =
      document.getElementById("expenseDescription")?.value.trim() || "";

    if (!category || !Number.isFinite(amount) || amount <= 0) {
      showToast("Please enter valid expense details");
      return;
    }

    try {
      const response = await fetch(`${API_URL}/api/expenses/`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({
          category,
          amount,
          description,
        }),
      });

      const data = await response.json().catch(() => ({}));

      if (response.status === 401) {
        logout();
        showToast("Session expired. Please login again.");
        return;
      }

      if (!response.ok) {
        showToast(data.detail || "Failed to add expense");
        return;
      }

      expenseForm.reset();
      closeExpenseModal();

      showToast("Expense added successfully");

      await Promise.allSettled([
        loadDashboard(),
        loadExpenses(),
        loadInsights(),
      ]);

      const analyticsPage = document.getElementById("analyticsPage");

      if (analyticsPage && !analyticsPage.classList.contains("hidden")) {
        await loadAnalytics();
      }

      const transactionsPage = document.getElementById("transactionsPage");

      if (transactionsPage && !transactionsPage.classList.contains("hidden")) {
        await loadTransactions();
      }
    } catch (error) {
      console.error("Add expense error:", error);

      showToast("Something went wrong");
    }
  });
}

/* =========================================================
   AI SPENDING INSIGHTS
========================================================= */

async function loadInsights() {
  const insightsContent = document.getElementById("insightsContent");

  if (!insightsContent) {
    return;
  }

  const monthFilter = document.getElementById("monthFilter");

  const month = monthFilter?.value || "";

  if (!month || !/^\d{4}-\d{2}$/.test(month)) {
    insightsContent.innerHTML = `
            <div class="insight-item">
                <div class="insight-icon">📅</div>
                <h3>Select a Valid Month</h3>
                <p>Please select a month to view your spending insights.</p>
            </div>
        `;
    return;
  }

  if (token === "demo_guest_token") {
    insightsContent.innerHTML = `
      <div class="insight-item">
        <div class="insight-icon">💡</div>
        <h3>High Savings Rate</h3>
        <p>You retained 61.8% of your income this month (₹52,600). Excellent financial health!</p>
      </div>
      <div class="insight-item">
        <div class="insight-icon">📊</div>
        <h3>Dining Spend Alert</h3>
        <p>Dining & restaurant expenses are 18% higher than usual this week.</p>
      </div>
    `;
    return;
  }

  try {
    const response = await fetch(
      `${API_URL}/api/insights/?month=${encodeURIComponent(month)}`,
      {
        headers: authHeaders(),
      },
    );

    if (response.status === 401) {
      logout();
      showToast("Session expired. Please login again.");
      return;
    }

    if (!response.ok) {
      const errorText = await response.text();

      throw new Error(errorText || `Request failed: ${response.status}`);
    }

    const data = await response.json();

    const insights = Array.isArray(data.insights) ? data.insights : [];

    if (!insights.length) {
      insightsContent.innerHTML = `
                <div class="insight-item">
                    <div class="insight-icon">📊</div>
                    <h3>No Insights Yet</h3>
                    <p>
                        Add some income or expenses to receive
                        spending insights.
                    </p>
                </div>
            `;
      return;
    }

    insightsContent.innerHTML = insights
      .map(
        (insight) => `
                    <div class="insight-item">
                        <div class="insight-icon">
                            ${escapeHtml(insight.icon || "💡")}
                        </div>

                        <h3>
                            ${escapeHtml(insight.title || "Smart Insight")}
                        </h3>

                        <p>
                            ${escapeHtml(insight.message || "")}
                        </p>
                    </div>
                `,
      )
      .join("");
  } catch (error) {
    console.error("Insights error:", error);

    insightsContent.innerHTML = `
            <div class="insight-item">
                <div class="insight-icon">⚠️</div>
                <h3>Unable to Load Insights</h3>
                <p>
                    Please check your backend connection
                    and try again.
                </p>
            </div>
        `;
  }
}

/* =========================================================
   DASHBOARD EXPENSE CHART
========================================================= */

function updateChart(categories = []) {
  const canvas = document.getElementById("expenseChart");

  if (!canvas) {
    return;
  }

  if (expenseChart) {
    expenseChart.destroy();
    expenseChart = null;
  }

  const hasData = Array.isArray(categories) && categories.length > 0;

  expenseChart = new Chart(canvas.getContext("2d"), {
    type: "doughnut",

    data: {
      labels: hasData
        ? categories.map((item) => item.category)
        : ["No Expenses"],

      datasets: [
        {
          data: hasData
            ? categories.map((item) => Number(item.amount) || 0)
            : [1],

          backgroundColor: hasData
            ? [
                "#f59e0b",
                "#10b981",
                "#3b82f6",
                "#8b5cf6",
                "#ec4899",
                "#06b6d4",
                "#f97316",
                "#14b8a6",
              ]
            : ["rgba(0, 0, 0, 0.06)"],

          borderWidth: 0,

          spacing: hasData ? 4 : 0,
        },
      ],
    },

    options: {
      responsive: true,

      maintainAspectRatio: false,

      cutout: "72%",

      plugins: {
        legend: {
          display: hasData,

          position: "bottom",

          labels: {
            color: "#475569",

            padding: 16,

            usePointStyle: true,

            font: {
              family: "'Plus Jakarta Sans', sans-serif",
              size: 11,
              weight: "600",
            },
          },
        },
      },
    },
  });
}

document.addEventListener("DOMContentLoaded", async () => {
  updateDate();
  updateGreeting();

  setupLoginForm();
  setupRegisterForm();

  setupIncomeForm();
  setupExpenseForm();
  setupEditExpenseForm();

  setupMonthFilter();

  if (token && currentUser) {
    await showApp();
  } else {
    showLogin();
  }
});

/* =========================
   MONTH FILTER
========================= */

function setupMonthFilter() {
  const monthFilter = document.getElementById("monthFilter");

  if (!monthFilter) {
    return;
  }

  if (!monthFilter.value) {
    const today = new Date();

    monthFilter.value = `${today.getFullYear()}-${String(
      today.getMonth() + 1,
    ).padStart(2, "0")}`;
  }

  monthFilter.addEventListener("change", async () => {
    await Promise.allSettled([loadDashboard(), loadExpenses(), loadInsights()]);

    const analyticsPage = document.getElementById("analyticsPage");

    if (analyticsPage && !analyticsPage.classList.contains("hidden")) {
      await loadAnalytics();
    }

    const transactionsPage = document.getElementById("transactionsPage");

    if (transactionsPage && !transactionsPage.classList.contains("hidden")) {
      await loadTransactions();
    }

    const smartInvestPage = document.getElementById("smartInvestPage");

    if (smartInvestPage && !smartInvestPage.classList.contains("hidden")) {
      await loadSmartInvest();
    }
  });
}

function enterDemoMode() {
  token = "demo_guest_token";
  currentUser = {
    id: 1,
    name: "Saurav Kumar",
    email: "saurav@smartbudget.ai",
  };
  localStorage.setItem("smartbudget_token", token);
  localStorage.setItem("smartbudget_user", JSON.stringify(currentUser));
  showApp();
  showToast("Welcome to SmartBudget AI Live Demo 🚀");
}

function showLoginScreenFromApp() {
  document.getElementById("app")?.classList.add("hidden");
  document.getElementById("authPage")?.classList.remove("hidden");
  showLogin();
}

/* =========================
   SHOW APP
========================= */

async function showApp() {
  document.getElementById("authPage")?.classList.add("hidden");

  document.getElementById("app")?.classList.remove("hidden");

  updateUserUI();

  showDashboard();

  await Promise.allSettled([loadDashboard(), loadExpenses(), loadInsights()]);
}

/* =========================
   UPDATE USER UI
========================= */

function updateUserUI() {
  if (!currentUser || !currentUser.name) {
    return;
  }

  const firstName = currentUser.name.split(" ")[0];
  const initial = currentUser.name.charAt(0).toUpperCase();

  setText("userName", firstName);
  setText("sidebarName", currentUser.name);
  setText("userInitial", initial);
  setText("profileInitial", initial);

  if (currentUser.email) {
    setText("profileEmail", currentUser.email);
  }
}

/* =========================
   LOAD DASHBOARD
========================= */

async function loadDashboard() {
  if (token === "demo_guest_token") {
    currentRawBalance = "₹1,28,450";
    if (!isBalanceHidden) {
      setText("balance", currentRawBalance);
    } else {
      setText("balance", "₹ ••••••");
    }
    setText("totalIncome", "₹85,000");
    setText("totalExpenses", "₹32,400");
    setText("savings", "₹52,600");
    const demoCategories = [
      { category: "Housing & Rent", amount: 16000 },
      { category: "Food & Dining", amount: 8400 },
      { category: "Shopping", amount: 4500 },
      { category: "Utilities", amount: 3500 },
    ];
    updateChart(demoCategories);
    if (typeof checkNewbieGuide === "function") {
      checkNewbieGuide(demoCategories.length);
    }
    return;
  }

  const monthFilter = document.getElementById("monthFilter");

  let url = `${API_URL}/api/dashboard/`;

  if (monthFilter && monthFilter.value) {
    url += `?month=${encodeURIComponent(monthFilter.value)}`;
  }

  try {
    const response = await fetch(url, {
      headers: authHeaders(),
    });

    if (response.status === 401) {
      logout();

      showToast("Session expired. Please login again.");

      return;
    }

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      console.error("Dashboard failed:", response.status, data);

      return;
    }

    currentRawBalance = formatCurrency(data.balance);
    if (!isBalanceHidden) {
      setText("balance", currentRawBalance);
    } else {
      setText("balance", "₹ ••••••");
    }

    setText("totalIncome", formatCurrency(data.total_income));

    setText("totalExpenses", formatCurrency(data.total_expenses));

    setText("savings", formatCurrency(data.savings));

    updateChart(data.expense_categories || []);

    const totalCategoriesCount = Array.isArray(data.expense_categories) ? data.expense_categories.length : 0;
    if (typeof checkNewbieGuide === "function") {
      checkNewbieGuide(totalCategoriesCount);
    }
  } catch (error) {
    console.error("Dashboard error:", error);
  }
}

/* =========================
   LOAD EXPENSES
========================= */

async function loadExpenses() {
  if (token === "demo_guest_token") {
    expensesData = [
      { id: 1, category: "Food", amount: 450, description: "Starbucks Coffee", date: new Date().toISOString().split("T")[0] },
      { id: 2, category: "Groceries", amount: 3200, description: "Weekly Grocery Market", date: new Date().toISOString().split("T")[0] },
      { id: 3, category: "Entertainment", amount: 649, description: "Netflix Premium", date: new Date().toISOString().split("T")[0] },
      { id: 4, category: "Bills", amount: 1450, description: "Electricity & WiFi", date: new Date().toISOString().split("T")[0] },
    ];
    const container = document.getElementById("expenseList");
    if (container) {
      container.innerHTML = expensesData.map(expense => `
        <div class="expense-item">
          <div class="expense-icon">${getCategoryIcon(expense.category)}</div>
          <div class="expense-info">
            <strong>${escapeHtml(expense.description || expense.category)}</strong>
            <small>${escapeHtml(expense.category)} · Today</small>
          </div>
          <div class="expense-amount">-₹${expense.amount.toLocaleString("en-IN")}</div>
        </div>
      `).join("");
    }
    return;
  }

  try {
    const monthFilter = document.getElementById("monthFilter");

    const selectedMonth = monthFilter ? monthFilter.value : "";

    let url = `${API_URL}/api/expenses/`;

    if (selectedMonth) {
      url += `?month=${encodeURIComponent(selectedMonth)}`;
    }

    const response = await fetch(url, {
      headers: authHeaders(),
    });

    if (response.status === 401) {
      logout();

      showToast("Session expired. Please login again.");

      return;
    }

    if (!response.ok) {
      console.error("Failed to load expenses:", response.status);

      return;
    }

    const expenses = await response.json();

    expensesData = Array.isArray(expenses) ? expenses : [];

    const container = document.getElementById("expenseList");

    if (!container) {
      return;
    }

    if (!expensesData.length) {
      container.innerHTML = `
        <div class="empty-state friendly-empty-state">
          <div class="empty-icon-bubble" aria-hidden="true">🧾</div>
          <h3>No Expenses Yet</h3>
          <p>You haven't logged any spending for this month.</p>
          <button type="button" class="empty-cta-btn expense" onclick="openExpenseModal()">+ Add First Expense</button>
        </div>
      `;
      return;
    }

    container.innerHTML = expensesData
      .slice(0, 6)
      .map(
        (expense) => `

                    <div class="expense-item">

                        <div class="expense-left">

                            <div class="category-icon">

                                ${getCategoryIcon(expense.category)}

                            </div>

                            <div class="expense-info">

                                <strong>
                                    ${escapeHtml(expense.category)}
                                </strong>

                                <small>
                                    ${escapeHtml(
                                      expense.description || "No description",
                                    )}
                                </small>

                            </div>

                        </div>


                        <div class="expense-right">

                            <div class="expense-amount">

                                -${formatCurrency(expense.amount)}

                            </div>

                            <div class="expense-actions">

                                <button
                                    class="edit-expense"
                                    type="button"
                                    onclick="openEditExpense(${expense.id})"
                                >
                                    Edit
                                </button>

                                <button
                                    class="delete-expense"
                                    type="button"
                                    onclick="deleteExpense(${expense.id})"
                                >
                                    Delete
                                </button>

                            </div>

                        </div>

                    </div>

                `,
      )
      .join("");
  } catch (error) {
    console.error("Expense error:", error);
  }
}
/* =========================================================
   SHOW ANALYTICS
========================================================= */

function showAnalytics() {
  stopWatchlistAutoRefresh();

  hideAllPages();

  document.getElementById("analyticsPage")?.classList.remove("hidden");

  updateActiveNavigation("analyticsNav");

  loadAnalytics();
}

/* =========================================================
   LOAD ANALYTICS
========================================================= */

async function loadAnalytics() {
  try {
    const monthFilter = document.getElementById("monthFilter");

    let url = `${API_URL}/api/analytics/`;

    if (monthFilter && monthFilter.value) {
      url += `?month=${encodeURIComponent(monthFilter.value)}`;
    }

    const response = await fetch(url, {
      headers: authHeaders(),
    });

    if (response.status === 401) {
      logout();

      showToast("Session expired. Please login again.");

      return;
    }

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      showToast(data.detail || "Failed to load analytics");

      return;
    }

    setText("analyticsTransactions", data.total_transactions ?? 0);

    setText("analyticsIncomeCount", data.income_transactions ?? 0);

    setText("analyticsExpenseCount", data.expense_transactions ?? 0);

    const highestCategory = data.highest_spending_category;

    setText("highestCategory", highestCategory?.category || "—");

    setText(
      "highestCategoryAmount",

      highestCategory
        ? formatCurrency(highestCategory.amount)
        : "No expenses yet",
    );

    setText("analyticsTotalIncome", formatCurrency(data.total_income));

    setText("analyticsTotalExpenses", formatCurrency(data.total_expenses));

    setText("analyticsSavings", formatCurrency(data.savings));

    updateSavingsRate(data.total_income, data.savings);

    updateIncomeExpenseChart(
      data.monthly_income || [],
      data.monthly_expenses || [],
    );

    updateCategoryAnalyticsChart(data.expense_categories || []);

    updateMonthlyComparison(data.monthly_comparison);
  } catch (error) {
    console.error("Analytics error:", error);

    showToast("Cannot connect to analytics");
  }
}

/* =========================================================
   SAVINGS RATE
========================================================= */

function updateSavingsRate(totalIncome, savings) {
  const income = Number(totalIncome || 0);

  const saved = Number(savings || 0);

  let savingsRate = 0;

  if (income > 0) {
    savingsRate = (saved / income) * 100;
  }

  savingsRate = Math.round(savingsRate * 10) / 10;

  setText("analyticsSavingsRate", `${savingsRate}%`);

  const message = document.getElementById("savingsRateMessage");

  if (!message) {
    return;
  }

  if (income <= 0) {
    message.textContent = "Add income to calculate your savings rate";
  } else if (savingsRate < 0) {
    message.textContent = "Your expenses are higher than your income";
  } else if (savingsRate === 0) {
    message.textContent = "No savings recorded this month";
  } else if (savingsRate < 20) {
    message.textContent = "You're saving, but there's room to improve";
  } else if (savingsRate < 40) {
    message.textContent = "Good progress — keep building your savings";
  } else {
    message.textContent = "Excellent savings performance this month";
  }
}

/* =========================================================
   INCOME VS EXPENSES CHART
========================================================= */

function updateIncomeExpenseChart(monthlyIncome = [], monthlyExpenses = []) {
  const canvas = document.getElementById("incomeExpenseChart");

  if (!canvas) {
    return;
  }

  if (incomeExpenseChart) {
    incomeExpenseChart.destroy();

    incomeExpenseChart = null;
  }

  canvas.removeAttribute("style");

  const labels = [
    ...monthlyIncome.map((item) => item.month),

    ...monthlyExpenses.map((item) => item.month),
  ];

  const uniqueLabels = [...new Set(labels)].sort();

  const incomeValues = uniqueLabels.map((month) => {
    const item = monthlyIncome.find((value) => value.month === month);

    return item ? Number(item.amount) || 0 : 0;
  });

  const expenseValues = uniqueLabels.map((month) => {
    const item = monthlyExpenses.find((value) => value.month === month);

    return item ? Number(item.amount) || 0 : 0;
  });

  incomeExpenseChart = new Chart(canvas.getContext("2d"), {
    type: "bar",

    data: {
      labels: uniqueLabels.length ? uniqueLabels : ["No Data"],

      datasets: [
        {
          label: "Income",

          data: uniqueLabels.length ? incomeValues : [0],

          backgroundColor: "rgba(16, 185, 129, 0.85)",

          borderRadius: 8,

          maxBarThickness: 44,
        },

        {
          label: "Expenses",

          data: uniqueLabels.length ? expenseValues : [0],

          backgroundColor: "rgba(244, 63, 94, 0.85)",

          borderRadius: 8,

          maxBarThickness: 44,
        },
      ],
    },

    options: {
      responsive: true,

      maintainAspectRatio: false,

      animation: false,

      plugins: {
        legend: {
          position: "top",

          labels: {
            color: "#475569",

            usePointStyle: true,

            padding: 16,

            font: {
              family: "'Plus Jakarta Sans', sans-serif",
              size: 11,
              weight: "600",
            },
          },
        },
      },

      scales: {
        x: {
          ticks: {
            color: "#64748b",
            font: { family: "'Plus Jakarta Sans', sans-serif", size: 10 },
          },

          grid: {
            display: false,
          },
        },

        y: {
          beginAtZero: true,

          ticks: {
            color: "#64748b",
            font: { family: "'Plus Jakarta Sans', sans-serif", size: 10 },

            callback: function (value) {
              return "₹" + Number(value).toLocaleString("en-IN");
            },
          },

          grid: {
            color: "rgba(0, 0, 0, 0.05)",
          },
        },
      },
    },
  });
}

/* =========================================================
   CATEGORY ANALYTICS CHART
========================================================= */

function updateCategoryAnalyticsChart(categories = []) {
  const canvas = document.getElementById("categoryAnalyticsChart");

  if (!canvas) {
    return;
  }

  if (categoryAnalyticsChart) {
    categoryAnalyticsChart.destroy();

    categoryAnalyticsChart = null;
  }

  canvas.removeAttribute("style");

  const hasData = Array.isArray(categories) && categories.length > 0;

  const emptyOverlay = document.getElementById("categoryChartEmptyState");
  if (emptyOverlay) {
    emptyOverlay.classList.toggle("hidden", hasData);
  }

  categoryAnalyticsChart = new Chart(canvas.getContext("2d"), {
    type: "doughnut",

    data: {
      labels: hasData
        ? categories.map((item) => item.category)
        : ["No Expenses"],

      datasets: [
        {
          data: hasData
            ? categories.map((item) => Number(item.amount) || 0)
            : [1],

          backgroundColor: hasData
            ? [
                "#f59e0b",
                "#10b981",
                "#3b82f6",
                "#8b5cf6",
                "#ec4899",
                "#06b6d4",
                "#f97316",
                "#14b8a6",
              ]
            : ["rgba(0, 0, 0, 0.06)"],

          borderWidth: 0,

          spacing: hasData ? 4 : 0,
        },
      ],
    },

    options: {
      responsive: true,

      maintainAspectRatio: false,

      animation: false,

      cutout: "68%",

      plugins: {
        legend: {
          display: hasData,

          position: "bottom",

          labels: {
            color: "#475569",

            padding: 14,

            usePointStyle: true,

            font: {
              family: "'Plus Jakarta Sans', sans-serif",
              size: 11,
              weight: "600",
            },
          },
        },
      },
    },
  });
}

/* =========================================================
   MONTHLY COMPARISON
========================================================= */

function updateMonthlyComparison(comparison) {
  if (!comparison) {
    setText("comparisonCurrentExpenses", formatCurrency(0));

    setText("comparisonPreviousExpenses", formatCurrency(0));

    setText("comparisonCurrentMonth", "—");

    setText("comparisonPreviousMonth", "—");

    setText("comparisonDifference", formatCurrency(0));

    setText("comparisonMessage", "No comparison available");

    setText("monthlyChangeBadge", "—");

    return;
  }

  const currentExpenses = Number(comparison.current_expenses || 0);

  const previousExpenses = Number(comparison.previous_expenses || 0);

  const difference = Number(comparison.difference || 0);

  const percentage = comparison.percentage_change;

  setText("comparisonCurrentExpenses", formatCurrency(currentExpenses));

  setText("comparisonPreviousExpenses", formatCurrency(previousExpenses));

  setText("comparisonCurrentMonth", formatMonthName(comparison.current_month));

  setText(
    "comparisonPreviousMonth",
    formatMonthName(comparison.previous_month),
  );

  setText("comparisonDifference", formatCurrency(Math.abs(difference)));

  const message = document.getElementById("comparisonMessage");

  const badge = document.getElementById("monthlyChangeBadge");

  if (difference > 0) {
    if (message) {
      message.textContent = "You spent more than last month";
    }

    if (badge) {
      badge.textContent =
        percentage == null
          ? "↑ Increased"
          : `↑ ${Math.abs(Number(percentage)).toFixed(1)}%`;

      badge.classList.remove("decrease", "neutral");

      badge.classList.add("increase");
    }
  } else if (difference < 0) {
    if (message) {
      message.textContent = "Great! You spent less than last month";
    }

    if (badge) {
      badge.textContent =
        percentage == null
          ? "↓ Decreased"
          : `↓ ${Math.abs(Number(percentage)).toFixed(1)}%`;

      badge.classList.remove("increase", "neutral");

      badge.classList.add("decrease");
    }
  } else {
    if (message) {
      message.textContent = "Your spending stayed the same";
    }

    if (badge) {
      badge.textContent = "0%";

      badge.classList.remove("increase", "decrease");

      badge.classList.add("neutral");
    }
  }

  updateMonthlyComparisonChart(comparison);
}

/* =========================================================
   FORMAT MONTH NAME
========================================================= */

function formatMonthName(month) {
  if (!month) {
    return "—";
  }

  const parts = String(month).split("-");

  if (parts.length !== 2) {
    return month;
  }

  const year = Number(parts[0]);

  const monthNumber = Number(parts[1]);

  if (
    !Number.isFinite(year) ||
    !Number.isFinite(monthNumber) ||
    monthNumber < 1 ||
    monthNumber > 12
  ) {
    return month;
  }

  const date = new Date(year, monthNumber - 1, 1);

  return date.toLocaleDateString("en-IN", {
    month: "long",

    year: "numeric",
  });
}

/* =========================================================
   MONTHLY COMPARISON CHART
========================================================= */

function updateMonthlyComparisonChart(comparison) {
  const canvas = document.getElementById("monthlyComparisonChart");

  if (!canvas || !comparison) {
    return;
  }

  if (monthlyComparisonChart) {
    monthlyComparisonChart.destroy();

    monthlyComparisonChart = null;
  }

  const previousExpenses = Number(comparison.previous_expenses || 0);

  const currentExpenses = Number(comparison.current_expenses || 0);

  monthlyComparisonChart = new Chart(canvas.getContext("2d"), {
    type: "bar",

    data: {
      labels: [
        formatMonthName(comparison.previous_month),

        formatMonthName(comparison.current_month),
      ],

      datasets: [
        {
          label: "Expenses",

          data: [previousExpenses, currentExpenses],

          backgroundColor: ["rgba(245, 158, 11, 0.7)", "rgba(217, 119, 6, 0.9)"],

          borderRadius: 10,

          borderSkipped: false,
        },
      ],
    },

    options: {
      responsive: true,

      maintainAspectRatio: false,

      animation: false,

      plugins: {
        legend: {
          display: false,
        },
      },

      scales: {
        x: {
          grid: {
            display: false,
          },

          ticks: {
            color: "#64748b",
            font: { family: "'Plus Jakarta Sans', sans-serif", size: 10 },
          },
        },

        y: {
          beginAtZero: true,

          ticks: {
            color: "#64748b",
            font: { family: "'Plus Jakarta Sans', sans-serif", size: 10 },

            callback: function (value) {
              return "₹" + Number(value).toLocaleString("en-IN");
            },
          },

          grid: {
            color: "rgba(0, 0, 0, 0.05)",
          },
        },
      },
    },
  });
}
/* =========================================================
   TRANSACTIONS PAGE
========================================================= */

function showTransactions() {
  stopWatchlistAutoRefresh();

  hideAllPages();

  document.getElementById("transactionsPage")?.classList.remove("hidden");

  updateActiveNavigation("transactionsNav");

  loadTransactions();
}

/* =========================================================
   LOAD TRANSACTIONS
========================================================= */

async function loadTransactions() {
  try {
    const monthFilter = document.getElementById("monthFilter");

    const selectedMonth = monthFilter ? monthFilter.value : "";

    let expenseUrl = `${API_URL}/api/expenses/`;

    let incomeUrl = `${API_URL}/api/income/`;

    if (selectedMonth) {
      const monthParam = `month=${encodeURIComponent(selectedMonth)}`;

      expenseUrl += `?${monthParam}`;

      incomeUrl += `?${monthParam}`;
    }

    const results = await Promise.allSettled([
      fetch(expenseUrl, {
        headers: authHeaders(),
      }),

      fetch(incomeUrl, {
        headers: authHeaders(),
      }),
    ]);

    let expenses = [];
    let incomes = [];

    /* EXPENSE RESPONSE */

    if (results[0].status === "fulfilled") {
      const response = results[0].value;

      if (response.status === 401) {
        logout();

        showToast("Session expired. Please login again.");

        return;
      }

      if (response.ok) {
        const data = await response.json();

        expenses = Array.isArray(data)
          ? data.map((expense) => ({
              ...expense,
              transactionType: "expense",
            }))
          : [];
      }
    }

    /* INCOME RESPONSE */

    if (results[1].status === "fulfilled") {
      const response = results[1].value;

      if (response.status === 401) {
        logout();

        showToast("Session expired. Please login again.");

        return;
      }

      if (response.ok) {
        const data = await response.json();

        incomes = Array.isArray(data)
          ? data.map((income) => ({
              ...income,
              transactionType: "income",
            }))
          : [];
      }
    }

    transactionsData = [...incomes, ...expenses];

    transactionsData.sort((a, b) => {
      const dateA = new Date(a.created_at || a.date || 0);

      const dateB = new Date(b.created_at || b.date || 0);

      return dateB - dateA;
    });

    updateTransactionSummary();

    renderTransactions();
  } catch (error) {
    console.error("Transaction loading error:", error);

    showToast("Failed to load transactions");
  }
}

/* =========================================================
   TRANSACTION SUMMARY
========================================================= */

function updateTransactionSummary() {
  const totalCount = transactionsData.length;

  const totalIncome = transactionsData
    .filter((transaction) => transaction.transactionType === "income")
    .reduce((total, transaction) => total + Number(transaction.amount || 0), 0);

  const totalExpenses = transactionsData
    .filter((transaction) => transaction.transactionType === "expense")
    .reduce((total, transaction) => total + Number(transaction.amount || 0), 0);

  setText("transactionTotalCount", totalCount);

  setText("transactionIncomeTotal", formatCurrency(totalIncome));

  setText("transactionExpenseTotal", formatCurrency(totalExpenses));
}

/* =========================================================
   FILTER TRANSACTIONS
========================================================= */

function filterTransactions() {
  renderTransactions();
}

/* =========================================================
   DATE KEY
========================================================= */

function getTransactionDateKey(transaction) {
  const rawDate = transaction.created_at || transaction.date;

  if (!rawDate) {
    return "";
  }

  const date = new Date(rawDate);

  if (Number.isNaN(date.getTime())) {
    return "";
  }

  const year = date.getFullYear();

  const month = String(date.getMonth() + 1).padStart(2, "0");

  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

/* =========================================================
   GET FILTERED TRANSACTIONS
========================================================= */

function getFilteredTransactions() {
  const searchInput = document.getElementById("transactionSearch");

  const typeFilter = document.getElementById("transactionTypeFilter");

  const categoryFilter = document.getElementById("transactionCategoryFilter");

  const startDateInput = document.getElementById("transactionStartDate");

  const endDateInput = document.getElementById("transactionEndDate");

  const searchTerm = searchInput ? searchInput.value.toLowerCase().trim() : "";

  const selectedType = typeFilter ? typeFilter.value : "all";

  const selectedCategory = categoryFilter ? categoryFilter.value : "all";

  const startDate = startDateInput ? startDateInput.value : "";

  const endDate = endDateInput ? endDateInput.value : "";

  return transactionsData.filter((transaction) => {
    /* TYPE */

    if (
      selectedType !== "all" &&
      transaction.transactionType !== selectedType
    ) {
      return false;
    }

    /* CATEGORY */

    if (selectedCategory !== "all") {
      if (transaction.transactionType !== "expense") {
        return false;
      }

      if (transaction.category !== selectedCategory) {
        return false;
      }
    }

    /* SEARCH */

    const searchableText = [
      transaction.category,

      transaction.description,

      transaction.source,

      transaction.name,

      transaction.transactionType,
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();

    if (searchTerm && !searchableText.includes(searchTerm)) {
      return false;
    }

    /* DATE */

    const transactionDate = getTransactionDateKey(transaction);

    if (startDate && transactionDate && transactionDate < startDate) {
      return false;
    }

    if (endDate && transactionDate && transactionDate > endDate) {
      return false;
    }

    return true;
  });
}

/* =========================================================
   RENDER TRANSACTIONS
========================================================= */

function renderTransactions() {
  const container = document.getElementById("transactionsList");

  if (!container) {
    return;
  }

  const filteredTransactions = getFilteredTransactions();

  setText(
    "transactionResultCount",
    `${filteredTransactions.length} ${
      filteredTransactions.length === 1 ? "transaction" : "transactions"
    }`,
  );

  if (!filteredTransactions.length) {
    container.innerHTML = `
      <div class="empty-state friendly-empty-state">
        <div class="empty-icon-bubble">💳</div>
        <h4>No Transactions Found</h4>
        <p>Start recording your daily expenses or income to track your cash flow.</p>
        <div class="empty-cta-group">
          <button type="button" class="empty-cta-btn income" onclick="openIncomeModal()">+ Add Income</button>
          <button type="button" class="empty-cta-btn expense" onclick="openExpenseModal()">− Add Expense</button>
        </div>
      </div>
    `;
    return;
  }

  container.innerHTML = filteredTransactions
    .map((transaction) => {
      const isIncome = transaction.transactionType === "income";

      const title = isIncome
        ? transaction.source || "Income"
        : transaction.category || "Expense";

      const description = isIncome
        ? "Income received"
        : transaction.description || "No description";

      const icon = isIncome ? "↗" : getCategoryIcon(transaction.category);

      const amount = Number(transaction.amount || 0);

      const date = formatTransactionDate(
        transaction.created_at || transaction.date,
      );

      /*
                    Expense rows can use the
                    existing expense edit/delete
                    endpoints.

                    Income rows remain read-only
                    here because the current UI
                    does not provide an Edit
                    Income modal.
                */

      const actions = isIncome
        ? ""
        : `

                            <div class="transaction-actions">

                                <button
                                    type="button"
                                    class="edit-transaction"
                                    onclick="openEditExpense(${transaction.id})"
                                >
                                    Edit
                                </button>

                                <button
                                    type="button"
                                    class="delete-transaction"
                                    onclick="deleteExpense(${transaction.id})"
                                >
                                    Delete
                                </button>

                            </div>
                        `;

      return `

                    <div class="transaction-item">

                        <div class="transaction-item-left">

                            <div
                                class="transaction-type-icon ${
                                  isIncome ? "income" : "expense"
                                }"
                            >

                                ${icon}

                            </div>


                            <div class="transaction-info">

                                <strong>

                                    ${escapeHtml(title)}

                                </strong>

                                <small>

                                    ${escapeHtml(description)}

                                </small>

                            </div>

                        </div>


                        <div class="transaction-item-right">

                            <span class="transaction-date">

                                ${date}

                            </span>


                            <strong
                                class="transaction-amount ${
                                  isIncome ? "income" : "expense"
                                }"
                            >

                                ${isIncome ? "+" : "-"}${formatCurrency(amount)}

                            </strong>


                            ${actions}

                        </div>

                    </div>
                `;
    })
    .join("");
}

/* =========================================================
   CLEAR FILTERS
========================================================= */

function clearTransactionFilters() {
  const search = document.getElementById("transactionSearch");

  const type = document.getElementById("transactionTypeFilter");

  const category = document.getElementById("transactionCategoryFilter");

  const startDate = document.getElementById("transactionStartDate");

  const endDate = document.getElementById("transactionEndDate");

  if (search) {
    search.value = "";
  }

  if (type) {
    type.value = "all";
  }

  if (category) {
    category.value = "all";
  }

  if (startDate) {
    startDate.value = "";
  }

  if (endDate) {
    endDate.value = "";
  }

  renderTransactions();
}

/* =========================================================
   TRANSACTION DATE
========================================================= */

function formatTransactionDate(value) {
  if (!value) {
    return "—";
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "—";
  }

  return date.toLocaleDateString("en-IN", {
    day: "2-digit",

    month: "short",

    year: "numeric",
  });
}

/* =========================================================
   EXPORT MODAL
========================================================= */

function openExportModal() {
  const modal = document.getElementById("exportModal");

  const exportMonth = document.getElementById("exportMonth");

  const monthFilter = document.getElementById("monthFilter");

  if (exportMonth && !exportMonth.value && monthFilter) {
    exportMonth.value = monthFilter.value;
  }

  modal?.classList.remove("hidden");
}

function closeExportModal() {
  document.getElementById("exportModal")?.classList.add("hidden");
}

/* =========================================================
   EXPORT TRANSACTIONS
========================================================= */

function exportTransactions() {
  const format = document.getElementById("exportFormat")?.value || "csv";

  const month = document.getElementById("exportMonth")?.value || "";

  const category = document.getElementById("exportCategory")?.value || "all";

  exportTransactionsData(format, month, category);
}

/* =========================================================
   GET EXPORT DATA
========================================================= */

async function exportTransactionsData(format, month, category) {
  try {
    let expenseUrl = `${API_URL}/api/expenses/`;

    let incomeUrl = `${API_URL}/api/income/`;

    if (month) {
      const monthParam = `month=${encodeURIComponent(month)}`;

      expenseUrl += `?${monthParam}`;

      incomeUrl += `?${monthParam}`;
    }

    const results = await Promise.all([
      fetch(expenseUrl, {
        headers: authHeaders(),
      }),

      fetch(incomeUrl, {
        headers: authHeaders(),
      }),
    ]);

    if (results[0].status === 401 || results[1].status === 401) {
      logout();

      showToast("Session expired. Please login again.");

      return;
    }

    let expenses = [];
    let incomes = [];

    if (results[0].ok) {
      const expenseData = await results[0].json();

      expenses = Array.isArray(expenseData)
        ? expenseData.map((expense) => ({
            ...expense,
            transactionType: "expense",
          }))
        : [];
    }

    if (results[1].ok) {
      const incomeData = await results[1].json();

      incomes = Array.isArray(incomeData)
        ? incomeData.map((income) => ({
            ...income,
            transactionType: "income",
          }))
        : [];
    }

    let exportData = [...incomes, ...expenses];

    /*
            Category filtering applies
            to expenses only.
        */

    if (category && category !== "all") {
      exportData = exportData.filter(
        (transaction) =>
          transaction.transactionType === "expense" &&
          transaction.category === category,
      );
    }

    exportData.sort(
      (a, b) =>
        new Date(b.created_at || b.date || 0) -
        new Date(a.created_at || a.date || 0),
    );

    if (!exportData.length) {
      showToast("No transactions found for export");

      return;
    }

    if (format === "csv") {
      exportToCSV(exportData);
    } else if (format === "pdf") {
      exportToPDF(exportData);
    } else {
      showToast("Invalid export format");

      return;
    }

    closeExportModal();
  } catch (error) {
    console.error("Export error:", error);

    showToast("Failed to load transactions for export");
  }
}

/* =========================================================
   EXPORT CSV
========================================================= */

function exportToCSV(data) {
  const headers = ["Date", "Type", "Category", "Description", "Amount"];

  const rows = data.map((transaction) => {
    const date = formatTransactionDate(
      transaction.created_at || transaction.date,
    );

    const type =
      transaction.transactionType === "income" ? "Income" : "Expense";

    const category =
      transaction.category ||
      (transaction.transactionType === "income" ? "Income" : "");

    const description = transaction.description || transaction.source || "";

    const amount = Number(transaction.amount || 0);

    return [date, type, category, description, amount];
  });

  const csvContent = [headers, ...rows]
    .map((row) =>
      row.map((value) => `"${String(value).replace(/"/g, '""')}"`).join(","),
    )
    .join("\n");

  const blob = new Blob(["\uFEFF", csvContent], {
    type: "text/csv;charset=utf-8;",
  });

  const url = URL.createObjectURL(blob);

  const link = document.createElement("a");

  link.href = url;

  link.download = "SmartBudget_Transactions.csv";

  document.body.appendChild(link);

  link.click();

  document.body.removeChild(link);

  URL.revokeObjectURL(url);

  showToast("CSV downloaded successfully 📊");
}

/* =========================================================
   EXPORT PDF
========================================================= */

function exportToPDF(data) {
  try {
    if (!window.jspdf || !window.jspdf.jsPDF) {
      showToast("PDF library is not available");

      return;
    }

    const { jsPDF } = window.jspdf;

    const doc = new jsPDF();

    doc.setFontSize(20);

    doc.text("SmartBudget AI", 14, 18);

    doc.setFontSize(14);

    doc.text("Transaction Report", 14, 28);

    doc.setFontSize(10);

    doc.text(`Generated: ${new Date().toLocaleDateString("en-IN")}`, 14, 36);

    const tableData = data.map((transaction) => {
      const date = formatTransactionDate(
        transaction.created_at || transaction.date,
      );

      const isIncome = transaction.transactionType === "income";

      const type = isIncome ? "Income" : "Expense";

      const category = transaction.category || (isIncome ? "Income" : "-");

      const description = transaction.description || transaction.source || "-";

      const amount = `${isIncome ? "+" : "-"}${formatCurrency(
        transaction.amount,
      )}`;

      return [date, type, category, description, amount];
    });

    doc.autoTable({
      startY: 44,

      head: [["Date", "Type", "Category", "Description", "Amount"]],

      body: tableData,

      styles: {
        fontSize: 9,

        cellPadding: 3,
      },

      headStyles: {
        fillColor: [109, 124, 255],
      },
    });

    const totalIncome = data
      .filter((transaction) => transaction.transactionType === "income")
      .reduce(
        (total, transaction) => total + Number(transaction.amount || 0),
        0,
      );

    const totalExpenses = data
      .filter((transaction) => transaction.transactionType === "expense")
      .reduce(
        (total, transaction) => total + Number(transaction.amount || 0),
        0,
      );

    const balance = totalIncome - totalExpenses;

    const finalY = (doc.lastAutoTable?.finalY || 44) + 12;

    doc.setFontSize(11);

    /*
            jsPDF's built-in font does not
            always render the ₹ character
            correctly, so use INR in the
            summary text.
        */

    doc.text(
      `Total Income: INR ${Number(totalIncome).toLocaleString("en-IN", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })}`,
      14,
      finalY,
    );

    doc.text(
      `Total Expenses: INR ${Number(totalExpenses).toLocaleString("en-IN", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })}`,
      14,
      finalY + 8,
    );

    doc.text(
      `Balance: INR ${Number(balance).toLocaleString("en-IN", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })}`,
      14,
      finalY + 16,
    );

    doc.save("SmartBudget_Transactions.pdf");

    showToast("PDF downloaded successfully 📄");
  } catch (error) {
    console.error("PDF export error:", error);

    showToast("Failed to export PDF");
  }
}
/* =========================================================
   SHOW SMART INVEST
========================================================= */

function showSmartInvest() {
  stopWatchlistAutoRefresh();
  stopStockDetailsAutoRefresh();

  hideAllPages();

  document.getElementById("smartInvestPage")?.classList.remove("hidden");

  updateActiveNavigation("smartInvestNav");

  const emailInput = document.getElementById("waitlistEmail");
  if (emailInput && currentUser && currentUser.email) {
    emailInput.value = currentUser.email;
  }

  const isJoined = localStorage.getItem("investWaitlistJoined") === "true";
  const btn = document.getElementById("waitlistBtn");
  if (isJoined && btn) {
    btn.innerHTML = "<span>✓ You're on the Waitlist!</span>";
    btn.style.background = "linear-gradient(135deg, #10b981, #059669)";
  }
}

function joinInvestWaitlist() {
  const emailInput = document.getElementById("waitlistEmail");
  const btn = document.getElementById("waitlistBtn");
  const email = emailInput?.value?.trim();

  if (!email || !email.includes("@")) {
    showToast("Please enter a valid email address");
    return;
  }

  localStorage.setItem("investWaitlistJoined", "true");

  if (btn) {
    btn.innerHTML = "<span>✓ You're on the Waitlist!</span>";
    btn.style.background = "linear-gradient(135deg, #10b981, #059669)";
  }

  showToast("You're on the Smart Invest early access list! 🚀");
}

/* =========================================================
   LOAD SMART INVEST
========================================================= */

async function loadSmartInvest() {
  try {
    const monthFilter = document.getElementById("monthFilter");

    let url = `${API_URL}/api/analytics/`;

    if (monthFilter && monthFilter.value) {
      url += `?month=${encodeURIComponent(monthFilter.value)}`;
    }

    const response = await fetch(url, {
      headers: authHeaders(),
    });

    if (response.status === 401) {
      logout();

      showToast("Session expired. Please login again.");

      return;
    }

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      showToast(data.detail || "Failed to load Smart Invest");

      return;
    }

    const totalIncome = Number(data.total_income || 0);

    const savings = Number(data.savings || 0);

    let savingsRate = 0;

    if (totalIncome > 0) {
      savingsRate = (savings / totalIncome) * 100;
    }

    savingsRate = Math.round(savingsRate * 10) / 10;

    /*
            Never use negative savings
            as an allocation amount.
        */

    const availableSavings = Math.max(savings, 0);

    setText("investAvailableSavings", formatCurrency(availableSavings));

    setText("investSavingsRate", `${savingsRate}%`);

    updateInvestmentReadiness(totalIncome, availableSavings, savingsRate);

    updateInvestmentAllocation(availableSavings);
  } catch (error) {
    console.error("Smart Invest error:", error);

    showToast("Cannot load Smart Invest");
  }
}

/* =========================================================
   SMART INVEST MARKET AUTO REFRESH
========================================================= */

function startWatchlistAutoRefresh() {
  /*
        Only one timer is used for the
        whole Smart Invest page.
    */

  stopWatchlistAutoRefresh();

  watchlistRefreshTimer = setInterval(async () => {
    const page = document.getElementById("smartInvestPage");

    /*
                    Do not keep requesting
                    market data while the
                    Smart Invest page is hidden.
                */

    if (!page || page.classList.contains("hidden")) {
      return;
    }

    await Promise.allSettled([
      loadWatchlistMarketData(),

      loadHoldingMarketPrices(),
    ]);
  }, 15000);
}

function stopWatchlistAutoRefresh() {
  if (watchlistRefreshTimer !== null) {
    clearInterval(watchlistRefreshTimer);

    watchlistRefreshTimer = null;
  }
}

/* =========================================================
   INVESTMENT READINESS
========================================================= */

function updateInvestmentReadiness(income, savings, savingsRate) {
  let score = 0;

  let message = "Add income and expenses to calculate your readiness.";

  if (income <= 0) {
    score = 0;
  } else if (savings <= 0) {
    score = 20;

    message = "Your current month has little or no available savings.";
  } else {
    /*
            Educational indicator only.

            This is based on the current
            savings rate and is not an
            investment recommendation.
        */

    score = Math.min(100, Math.max(0, Math.round(savingsRate * 2)));

    if (score < 30) {
      message = "Focus on building a stronger savings cushion first.";
    } else if (score < 60) {
      message = "You are building a useful savings base.";
    } else if (score < 80) {
      message = "Your savings position looks relatively strong.";
    } else {
      message =
        "You have a strong savings rate for exploring investment education.";
    }
  }

  setText("investmentReadinessScore", `${score}%`);

  setText("investmentReadinessMessage", message);
}

/* =========================================================
   RISK PROFILE
========================================================= */

function selectRiskProfile(profile) {
  const validProfiles = ["conservative", "balanced", "growth"];

  if (!validProfiles.includes(profile)) {
    return;
  }

  selectedRiskProfile = profile;

  document.querySelectorAll(".risk-profile-card").forEach((card) => {
    card.classList.toggle(
      "active",

      card.dataset.risk === profile,
    );
  });

  /*
        Recalculate only the Smart Invest
        educational values.

        Do not reload Watchlist or Holdings
        just because the risk profile changed.
    */

  loadSmartInvest();

  const profileName = profile.charAt(0).toUpperCase() + profile.slice(1);

  showToast(`${profileName} profile selected`);
}

/* =========================================================
   EDUCATIONAL ALLOCATION
========================================================= */

function updateInvestmentAllocation(availableSavings) {
  let allocation;

  if (selectedRiskProfile === "conservative") {
    allocation = {
      equity: 20,

      gold: 20,

      safe: 40,

      cash: 20,
    };

    setText(
      "allocationDescription",
      "A stability-focused educational allocation.",
    );
  } else if (selectedRiskProfile === "growth") {
    allocation = {
      equity: 60,

      gold: 15,

      safe: 10,

      cash: 15,
    };

    setText(
      "allocationDescription",
      "A growth-focused educational allocation with higher market exposure.",
    );
  } else {
    allocation = {
      equity: 40,

      gold: 20,

      safe: 25,

      cash: 15,
    };

    setText(
      "allocationDescription",
      "A balanced educational allocation across growth and stability.",
    );
  }

  /* =========================
       PERCENTAGES
    ========================= */

  setText("equityAllocation", `${allocation.equity}%`);

  setText("goldAllocation", `${allocation.gold}%`);

  setText("safeAllocation", `${allocation.safe}%`);

  setText("cashAllocation", `${allocation.cash}%`);

  /* =========================
       EXAMPLE AMOUNTS
    ========================= */

  setText(
    "equityAmount",
    formatCurrency((availableSavings * allocation.equity) / 100),
  );

  setText(
    "goldAmount",
    formatCurrency((availableSavings * allocation.gold) / 100),
  );

  setText(
    "safeAmount",
    formatCurrency((availableSavings * allocation.safe) / 100),
  );

  setText(
    "cashAmount",
    formatCurrency((availableSavings * allocation.cash) / 100),
  );

  /* =========================
       EDUCATIONAL EXPLANATION
    ========================= */

  let insight;

  if (availableSavings <= 0) {
    insight =
      "No positive savings are available for allocation this month. Focus on building savings before considering investments.";
  } else if (selectedRiskProfile === "conservative") {
    insight =
      "This profile emphasizes stability by placing more of the example allocation in lower-risk options and cash reserves.";
  } else if (selectedRiskProfile === "growth") {
    insight =
      "This profile gives more weight to equity-based growth assets, which can fluctuate more significantly over time.";
  } else {
    insight =
      "This balanced profile spreads the example allocation across growth assets, gold, lower-risk options, and cash reserves.";
  }

  setText("investmentInsight", insight);
}
/* =========================================================
   LOAD WATCHLIST
========================================================= */

async function loadWatchlist() {
  try {
    const response = await fetch(`${API_URL}/api/watchlist/`, {
      headers: authHeaders(),
    });

    if (response.status === 401) {
      logout();

      showToast("Session expired. Please login again.");

      return;
    }

    const data = await response.json().catch(() => []);

    if (!response.ok) {
      showToast(data.detail || "Unable to load watchlist");

      return;
    }

    watchlistData = Array.isArray(data) ? data : [];

    renderWatchlist();

    await loadWatchlistMarketData();
  } catch (error) {
    console.error("Watchlist loading error:", error);

    showToast("Unable to load watchlist");
  }
}

/* =========================================================
   RENDER WATCHLIST
========================================================= */

function renderWatchlist() {
  const container = document.getElementById("watchlistContainer");

  if (!container) {
    return;
  }

  if (!watchlistData.length) {
    container.innerHTML = `

            <div class="watchlist-empty">

                <div>⭐</div>

                <h3>
                    Your watchlist is empty
                </h3>

                <p>
                    Search for a stock and add it
                    to track market movement.
                </p>

            </div>
        `;

    updateWatchlistPerformance([]);

    return;
  }

  container.innerHTML = watchlistData
    .map(
      (item) => `

                <div
                    class="watchlist-item"
                    id="watchlistItem-${item.id}"
                    role="button"
                    tabindex="0"

                    onclick="
                        openStockDetails(${item.id})
                    "

                    onkeydown="
                        if (
                            event.key === 'Enter' ||
                            event.key === ' '
                        ) {
                            event.preventDefault();
                            openStockDetails(${item.id});
                        }
                    "
                >

                    <div class="watchlist-main">

                        <div class="watchlist-symbol">

                            ${escapeHtml(item.asset_symbol || "—")}

                        </div>

                        <div>

                            <h3>

                                ${escapeHtml(
                                  item.asset_name ||
                                    item.asset_symbol ||
                                    "Unknown Asset",
                                )}

                            </h3>

                            <p>

                                ${escapeHtml(item.asset_type || "Stock")}

                            </p>

                        </div>

                    </div>


                    <div class="watchlist-market">

                        <strong
                            id="watchlistPrice-${item.id}"
                        >
                            Loading...
                        </strong>

                        <span
                            id="watchlistChange-${item.id}"
                            class="neutral"
                        >
                            —
                        </span>

                    </div>


                    <button
                        type="button"
                        class="watchlist-remove-btn"

                        onclick="
                            event.stopPropagation();
                            removeWatchlistItem(${item.id});
                        "
                    >
                        Remove
                    </button>

                </div>

            `,
    )
    .join("");
}

/* =========================================================
   LOAD WATCHLIST MARKET DATA
========================================================= */

async function loadWatchlistMarketData() {
  if (!Array.isArray(watchlistData) || !watchlistData.length) {
    updateWatchlistPerformance([]);

    return;
  }

  const validItems = watchlistData.filter((item) =>
    String(item.asset_symbol || "").trim(),
  );

  if (!validItems.length) {
    updateWatchlistPerformance([]);

    return;
  }

  const symbols = [
    ...new Set(
      validItems.map((item) => String(item.asset_symbol).trim().toUpperCase()),
    ),
  ].join(",");

  try {
    const response = await fetch(
      `${API_URL}/api/market/quotes?symbols=${encodeURIComponent(symbols)}`,
      {
        headers: authHeaders(),
      },
    );

    if (response.status === 401) {
      logout();

      showToast("Session expired. Please login again.");

      return;
    }

    const quotes = await response.json().catch(() => []);

    if (!response.ok || !Array.isArray(quotes)) {
      throw new Error("Unable to load market data");
    }

    const performanceData = [];

    validItems.forEach((item) => {
      const itemSymbol = String(item.asset_symbol).trim().toUpperCase();

      const quote = quotes.find(
        (result) =>
          String(result.symbol || "")
            .trim()
            .toUpperCase() === itemSymbol,
      );

      const priceElement = document.getElementById(`watchlistPrice-${item.id}`);

      const changeElement = document.getElementById(
        `watchlistChange-${item.id}`,
      );

      if (!quote || quote.available === false) {
        if (priceElement) {
          priceElement.textContent = "Unavailable";
        }

        if (changeElement) {
          changeElement.textContent = "—";

          changeElement.classList.remove("positive", "negative", "neutral");

          changeElement.classList.add("neutral");
        }

        return;
      }

      const price = Number(quote.price);

      const change = Number(quote.change);

      const changePercent = Number(quote.change_percent);

      if (!Number.isFinite(price)) {
        if (priceElement) {
          priceElement.textContent = "Unavailable";
        }

        return;
      }

      if (priceElement) {
        priceElement.textContent = formatMarketPrice(
          price,
          quote.currency || "INR",
        );
      }

      if (changeElement) {
        if (Number.isFinite(changePercent)) {
          const sign = changePercent > 0 ? "+" : "";

          changeElement.textContent = `${sign}${changePercent.toFixed(2)}%`;
        } else if (Number.isFinite(change)) {
          const sign = change > 0 ? "+" : "";

          changeElement.textContent = `${sign}${change.toFixed(2)}`;
        } else {
          changeElement.textContent = "—";
        }

        changeElement.classList.remove("positive", "negative", "neutral");

        changeElement.classList.add(
          Number.isFinite(changePercent) && changePercent > 0
            ? "positive"
            : Number.isFinite(changePercent) && changePercent < 0
              ? "negative"
              : "neutral",
        );
      }

      performanceData.push({
        name: item.asset_name || quote.name || itemSymbol,
        symbol: itemSymbol,
        changePercent: Number.isFinite(changePercent) ? changePercent : null,
      });
    });

    updateWatchlistPerformance(performanceData);

    updateMarketTimestamp();
  } catch (error) {
    console.error("Watchlist market error:", error);

    watchlistData.forEach((item) => {
      const priceElement = document.getElementById(`watchlistPrice-${item.id}`);

      const changeElement = document.getElementById(
        `watchlistChange-${item.id}`,
      );

      if (priceElement) {
        priceElement.textContent = "Unavailable";
      }

      if (changeElement) {
        changeElement.textContent = "—";

        changeElement.classList.remove("positive", "negative", "neutral");

        changeElement.classList.add("neutral");
      }
    });

    updateWatchlistPerformance([]);
  }
}

/* =========================================================
   WATCHLIST PERFORMANCE
========================================================= */

function updateWatchlistPerformance(performanceData = []) {
  const trackedCount = Array.isArray(watchlistData) ? watchlistData.length : 0;

  setText("watchlistTracked", trackedCount);

  const validItems = (
    Array.isArray(performanceData) ? performanceData : []
  ).filter((item) => item && Number.isFinite(item.changePercent));

  const gainers = validItems.filter((item) => item.changePercent > 0).length;

  const losers = validItems.filter((item) => item.changePercent < 0).length;

  setText("watchlistGainers", gainers);

  setText("watchlistLosers", losers);

  const avgMoveElem = document.getElementById("watchlistAverageMove");

  const bestNameElem = document.getElementById("watchlistBestName");

  const bestChangeElem = document.getElementById("watchlistBestChange");

  const worstNameElem = document.getElementById("watchlistWorstName");

  const worstChangeElem = document.getElementById("watchlistWorstChange");

  const marketStatusElem = document.getElementById("watchlistMarketStatus");

  if (marketStatusElem) {
    marketStatusElem.textContent =
      validItems.length > 0 ? "Live data" : "Market data";
  }

  if (!validItems.length) {
    if (avgMoveElem) {
      avgMoveElem.textContent = "—";
      avgMoveElem.className = "";
    }

    if (bestNameElem) {
      bestNameElem.textContent = "—";
    }

    if (bestChangeElem) {
      bestChangeElem.textContent = "—";
      bestChangeElem.className = "positive";
    }

    if (worstNameElem) {
      worstNameElem.textContent = "—";
    }

    if (worstChangeElem) {
      worstChangeElem.textContent = "—";
      worstChangeElem.className = "negative";
    }

    return;
  }

  const average =
    validItems.reduce((sum, item) => sum + item.changePercent, 0) /
    validItems.length;

  if (avgMoveElem) {
    avgMoveElem.textContent = `${average >= 0 ? "+" : ""}${average.toFixed(2)}%`;

    avgMoveElem.className =
      average > 0 ? "positive" : average < 0 ? "negative" : "";
  }

  const sorted = [...validItems].sort(
    (a, b) => b.changePercent - a.changePercent,
  );

  const best = sorted[0];
  const worst = sorted[sorted.length - 1];

  if (bestNameElem) {
    bestNameElem.textContent = best.name || best.symbol || "—";
  }

  if (bestChangeElem) {
    bestChangeElem.textContent = `${best.changePercent >= 0 ? "+" : ""}${best.changePercent.toFixed(2)}%`;

    bestChangeElem.className =
      best.changePercent >= 0 ? "positive" : "negative";
  }

  if (worstNameElem) {
    worstNameElem.textContent = worst.name || worst.symbol || "—";
  }

  if (worstChangeElem) {
    worstChangeElem.textContent = `${worst.changePercent >= 0 ? "+" : ""}${worst.changePercent.toFixed(2)}%`;

    worstChangeElem.className =
      worst.changePercent >= 0 ? "positive" : "negative";
  }
}

/* =========================================================
   ASSET SEARCH
========================================================= */

function handleAssetSearch(event) {
  const input = event?.target || document.getElementById("assetSearch");

  if (!input) {
    return;
  }

  const query = String(input.value || "").trim();

  clearTimeout(assetSearchTimer);

  /*
        The selected symbol is no longer valid
        once the user starts typing again.
    */
  const symbolInput = document.getElementById("watchlistAssetSymbol");

  if (symbolInput) {
    symbolInput.value = "";
  }

  if (query.length < 2) {
    marketSearchResults = [];

    hideAssetSearchResults();

    return;
  }

  assetSearchTimer = setTimeout(() => {
    searchMarketAssets(query);
  }, 350);
}

async function searchMarketAssets(query) {
  const container = document.getElementById("assetSearchResults");

  if (!container) {
    return;
  }

  container.classList.remove("hidden");

  container.innerHTML = `
        <div class="asset-search-loading">
            Searching market...
        </div>
    `;

  try {
    const response = await fetch(
      `${API_URL}/api/market/search?q=${encodeURIComponent(query)}`,
      {
        method: "GET",
        headers: authHeaders(),
      },
    );

    if (response.status === 401) {
      logout();

      showToast("Session expired. Please login again.");

      return;
    }

    const data = await response.json().catch(() => []);

    if (!response.ok) {
      throw new Error(data?.detail || "Unable to search assets");
    }

    marketSearchResults = Array.isArray(data) ? data : [];

    renderAssetSearchResults();
  } catch (error) {
    console.error("Asset search error:", error);

    marketSearchResults = [];

    container.classList.remove("hidden");

    container.innerHTML = `
            <div class="asset-search-empty">
                Unable to search assets
            </div>
        `;
  }
}

function renderAssetSearchResults() {
  const container = document.getElementById("assetSearchResults");

  if (!container) {
    return;
  }

  container.classList.remove("hidden");

  if (!Array.isArray(marketSearchResults) || !marketSearchResults.length) {
    container.innerHTML = `
            <div class="asset-search-empty">
                No assets found
            </div>
        `;

    return;
  }

  container.innerHTML = marketSearchResults
    .slice(0, 8)
    .map((asset, index) => {
      const symbol = asset.symbol || "";

      const name =
        asset.name ||
        asset.short_name ||
        asset.longname ||
        symbol ||
        "Unknown Asset";

      const exchange = asset.exchange || "Market";

      const type = asset.type || "Stock";

      return `
                        <button
                            type="button"
                            class="asset-search-result"
                            onclick="selectAssetSearchResult(${index})"
                        >
                            <div class="asset-result-main">

                                <strong>
                                    ${escapeHtml(symbol)}
                                </strong>

                                <span>
                                    ${escapeHtml(name)}
                                </span>

                            </div>

                            <div class="asset-result-meta">

                                <span>
                                    ${escapeHtml(exchange)}
                                </span>

                                <span>
                                    ${escapeHtml(type)}
                                </span>

                            </div>
                        </button>
                    `;
    })
    .join("");
}

function selectAssetSearchResult(index) {
  const asset = marketSearchResults[index];

  if (!asset) {
    return;
  }

  const searchInput = document.getElementById("assetSearch");

  const symbolInput = document.getElementById("watchlistAssetSymbol");

  const typeInput = document.getElementById("watchlistAssetType");

  const symbol = String(asset.symbol || "")
    .trim()
    .toUpperCase();

  const name = asset.name || asset.short_name || asset.longname || symbol;

  const type = asset.type || "Stock";

  if (searchInput) {
    searchInput.value = name;
  }

  if (symbolInput) {
    symbolInput.value = symbol;
  }

  if (typeInput) {
    /*
            Keep the existing select value when
            the API returns an unsupported type.
        */
    const validOption = Array.from(typeInput.options || []).some(
      (option) => option.value === type,
    );

    if (validOption) {
      typeInput.value = type;
    } else {
      typeInput.value = "Stock";
    }
  }

  hideAssetSearchResults();
}

function hideAssetSearchResults() {
  const container = document.getElementById("assetSearchResults");

  if (!container) {
    return;
  }

  container.classList.add("hidden");

  container.innerHTML = "";
}

async function addWatchlistItem() {
  const searchInput = document.getElementById("assetSearch");

  const symbolInput = document.getElementById("watchlistAssetSymbol");

  const typeInput = document.getElementById("watchlistAssetType");

  const assetName = searchInput ? searchInput.value.trim() : "";

  const assetSymbol = symbolInput ? symbolInput.value.trim().toUpperCase() : "";

  const assetType = typeInput ? typeInput.value : "Stock";

  if (!assetName) {
    showToast("Please search for an asset");

    return;
  }

  if (!assetSymbol) {
    showToast("Please select an asset from the search results");

    return;
  }

  try {
    const response = await fetch(`${API_URL}/api/watchlist/`, {
      method: "POST",

      headers: authHeaders(),

      body: JSON.stringify({
        asset_name: assetName,

        asset_symbol: assetSymbol,

        asset_type: assetType,
      }),
    });

    const data = await response.json().catch(() => ({}));

    if (response.status === 401) {
      logout();

      showToast("Session expired. Please login again.");

      return;
    }

    if (!response.ok) {
      showToast(data.detail || "Unable to add asset");

      return;
    }

    if (searchInput) {
      searchInput.value = "";
    }

    if (symbolInput) {
      symbolInput.value = "";
    }

    marketSearchResults = [];

    hideAssetSearchResults();

    showToast("Added to watchlist ⭐");

    await loadWatchlist();
  } catch (error) {
    console.error("Add watchlist error:", error);

    showToast("Unable to add asset");
  }
}

/* =========================================================
   REMOVE WATCHLIST ITEM
========================================================= */

async function removeWatchlistItem(id) {
  const confirmed = confirm("Remove this asset from your watchlist?");

  if (!confirmed) {
    return;
  }

  try {
    const response = await fetch(`${API_URL}/api/watchlist/${id}`, {
      method: "DELETE",

      headers: authHeaders(),
    });

    const data = await response.json().catch(() => ({}));

    if (response.status === 401) {
      logout();

      showToast("Session expired. Please login again.");

      return;
    }

    if (!response.ok) {
      showToast(data.detail || "Unable to remove asset");

      return;
    }

    watchlistData = watchlistData.filter(
      (item) => Number(item.id) !== Number(id),
    );

    renderWatchlist();

    if (watchlistData.length) {
      await loadWatchlistMarketData();
    } else {
      updateWatchlistPerformance([]);
    }

    showToast("Removed from watchlist");
  } catch (error) {
    console.error("Remove watchlist error:", error);

    showToast("Unable to remove asset");
  }
}
/* =========================================================
   STOCK DETAILS AUTO REFRESH
========================================================= */

function startStockDetailsAutoRefresh() {
  stopStockDetailsAutoRefresh();

  stockDetailsRefreshTimer = setInterval(async () => {
    if (!selectedStockDetails || !selectedStockDetails.asset_symbol) {
      return;
    }

    const modal = document.getElementById("stockDetailsModal");

    if (!modal || modal.classList.contains("hidden")) {
      return;
    }

    try {
      await refreshOpenStock();
    } catch (error) {
      console.error("Auto stock refresh error:", error);
    }
  }, 15000);
}

function stopStockDetailsAutoRefresh() {
  if (stockDetailsRefreshTimer !== null) {
    clearInterval(stockDetailsRefreshTimer);

    stockDetailsRefreshTimer = null;
  }
}

/* =========================================================
   REFRESH CURRENTLY OPEN STOCK
========================================================= */

async function refreshOpenStock() {
  if (!selectedStockDetails || !selectedStockDetails.asset_symbol) {
    return;
  }

  const symbol = selectedStockDetails.asset_symbol;

  try {
    const response = await fetch(
      `${API_URL}/api/market/quote?symbol=${encodeURIComponent(symbol)}`,
      {
        headers: authHeaders(),
      },
    );

    if (response.status === 401) {
      logout();

      showToast("Session expired. Please login again.");

      return;
    }

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      return;
    }

    /* =========================
           PRICE
        ========================= */

    setText("stockDetailsPrice", formatMarketPrice(data.price, data.currency));

    const change = Number(data.change || 0);

    const percent = Number(data.change_percent || 0);

    const sign = change > 0 ? "+" : "";

    setText(
      "stockDetailsChange",
      `${sign}${change.toFixed(2)} (${sign}${percent.toFixed(2)}%)`,
    );

    const changeElement = document.getElementById("stockDetailsChange");

    if (changeElement) {
      changeElement.classList.remove("positive", "negative", "neutral");

      changeElement.classList.add(
        change > 0 ? "positive" : change < 0 ? "negative" : "neutral",
      );
    }

    /* =========================
           DAY DATA
        ========================= */

    setText("stockDetailsOpen", formatMarketPrice(data.open, data.currency));

    setText("stockDetailsHigh", formatMarketPrice(data.high, data.currency));

    setText("stockDetailsLow", formatMarketPrice(data.low, data.currency));

    setText(
      "stockDetailsPreviousClose",
      formatMarketPrice(data.previous_close, data.currency),
    );

    /* =========================
           KEY STATISTICS
        ========================= */

    setText(
      "stock52WeekHigh",
      data.fifty_two_week_high != null
        ? formatMarketPrice(data.fifty_two_week_high, data.currency)
        : "—",
    );

    setText(
      "stock52WeekLow",
      data.fifty_two_week_low != null
        ? formatMarketPrice(data.fifty_two_week_low, data.currency)
        : "—",
    );

    setText(
      "stockMarketCap",
      data.market_cap != null
        ? formatMarketCap(data.market_cap, data.currency)
        : "—",
    );

    setText(
      "stockPERatio",
      data.pe_ratio != null ? Number(data.pe_ratio).toFixed(2) : "—",
    );

    /*
            Smart Analysis is informational.
            It does not give a buy/sell decision.
        */

    renderSmartAnalysis(data);

    /*
            Refresh chart automatically only
            while 1D is selected.

            Long-term ranges don't need to be
            downloaded every 15 seconds.
        */

    if (currentStockChartPeriod === "1d") {
      await loadStockPriceChart(symbol, "1d");
    }

    updateMarketTimestamp();
  } catch (error) {
    console.error("Open stock refresh error:", error);
  }
}

/* =========================================================
   OPEN STOCK DETAILS
========================================================= */

async function openStockDetails(id) {
  const item = watchlistData.find(
    (watchlistItem) => Number(watchlistItem.id) === Number(id),
  );

  if (!item) {
    showToast("Stock not found");

    return;
  }

  selectedStockDetails = item;

  currentStockChartPeriod = "1mo";

  const modal = document.getElementById("stockDetailsModal");

  if (!modal) {
    return;
  }

  modal.classList.remove("hidden");

  document.body.style.overflow = "hidden";

  /*
        Reset period buttons.
    */

  document.querySelectorAll(".stock-period-btn").forEach((button) => {
    button.classList.toggle(
      "active",

      button.dataset.period === "1mo",
    );
  });

  /* =========================
       RESET BASIC DETAILS
    ========================= */

  setText("stockDetailsName", item.asset_name || item.asset_symbol);

  setText("stockDetailsSymbol", item.asset_symbol || "—");

  setText("stockDetailsPrice", "Loading...");

  setText("stockDetailsChange", "—");

  setText("stockDetailsOpen", "—");

  setText("stockDetailsHigh", "—");

  setText("stockDetailsLow", "—");

  setText("stockDetailsPreviousClose", "—");

  /* =========================
       RESET KEY STATISTICS
    ========================= */

  setText("stock52WeekHigh", "—");

  setText("stock52WeekLow", "—");

  setText("stockMarketCap", "—");

  setText("stockPERatio", "—");

  /* =========================
       RESET COMPANY INFORMATION
    ========================= */

  setText("companyAboutName", item.asset_name || "");

  setText("companySector", "—");

  setText("companyIndustry", "—");

  setText("companyLocation", "—");

  setText("companyEmployees", "—");

  setText(
    "companyDescription",
    "Company information is currently unavailable.",
  );

  const companyDescription = document.getElementById("companyDescription");

  const companyReadMore = document.getElementById("companyReadMore");

  const companyWebsite = document.getElementById("companyWebsite");

  if (companyDescription) {
    companyDescription.classList.add("collapsed");
  }

  if (companyReadMore) {
    companyReadMore.classList.add("hidden");

    companyReadMore.textContent = "Read more";
  }

  if (companyWebsite) {
    companyWebsite.href = "#";

    companyWebsite.classList.add("hidden");
  }

  /* =========================
       LOAD STOCK QUOTE
    ========================= */

  try {
    const response = await fetch(
      `${API_URL}/api/market/quote?symbol=${encodeURIComponent(
        item.asset_symbol,
      )}`,
      {
        headers: authHeaders(),
      },
    );

    if (response.status === 401) {
      logout();

      showToast("Session expired. Please login again.");

      return;
    }

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      throw new Error(data.detail || "Unable to load stock details");
    }

    /* =========================
           CURRENT PRICE
        ========================= */

    setText("stockDetailsPrice", formatMarketPrice(data.price, data.currency));

    const change = Number(data.change || 0);

    const percent = Number(data.change_percent || 0);

    const sign = change > 0 ? "+" : "";

    setText(
      "stockDetailsChange",
      `${sign}${change.toFixed(2)} (${sign}${percent.toFixed(2)}%)`,
    );

    const changeElement = document.getElementById("stockDetailsChange");

    if (changeElement) {
      changeElement.classList.remove("positive", "negative", "neutral");

      changeElement.classList.add(
        change > 0 ? "positive" : change < 0 ? "negative" : "neutral",
      );
    }

    /* =========================
           DAY DETAILS
        ========================= */

    setText("stockDetailsOpen", formatMarketPrice(data.open, data.currency));

    setText("stockDetailsHigh", formatMarketPrice(data.high, data.currency));

    setText("stockDetailsLow", formatMarketPrice(data.low, data.currency));

    setText(
      "stockDetailsPreviousClose",
      formatMarketPrice(data.previous_close, data.currency),
    );

    /* =========================
           KEY STATISTICS
        ========================= */

    setText(
      "stock52WeekHigh",
      data.fifty_two_week_high != null
        ? formatMarketPrice(data.fifty_two_week_high, data.currency)
        : "—",
    );

    setText(
      "stock52WeekLow",
      data.fifty_two_week_low != null
        ? formatMarketPrice(data.fifty_two_week_low, data.currency)
        : "—",
    );

    setText(
      "stockMarketCap",
      data.market_cap != null
        ? formatMarketCap(data.market_cap, data.currency)
        : "—",
    );

    setText(
      "stockPERatio",
      data.pe_ratio != null ? Number(data.pe_ratio).toFixed(2) : "—",
    );

    /* =========================
           COMPANY INFORMATION
        ========================= */

    setText("companyAboutName", data.name || item.asset_name || "");

    setText("companySector", data.sector || "—");

    setText("companyIndustry", data.industry || "—");

    const location = [data.city, data.country].filter(Boolean).join(", ");

    setText("companyLocation", location || "—");

    setText(
      "companyEmployees",

      data.employees != null
        ? Number(data.employees).toLocaleString("en-IN")
        : "—",
    );

    const summary =
      data.business_summary || "Company information is currently unavailable.";

    setText("companyDescription", summary);

    if (companyDescription && companyReadMore) {
      companyDescription.classList.add("collapsed");

      companyReadMore.textContent = "Read more";

      if (summary.length > 250) {
        companyReadMore.classList.remove("hidden");
      } else {
        companyReadMore.classList.add("hidden");
      }
    }

    if (companyWebsite) {
      if (data.website) {
        companyWebsite.href = data.website;

        companyWebsite.target = "_blank";

        companyWebsite.rel = "noopener noreferrer";

        companyWebsite.classList.remove("hidden");
      } else {
        companyWebsite.href = "#";

        companyWebsite.classList.add("hidden");
      }
    }

    renderSmartAnalysis(data);
  } catch (error) {
    console.error("Stock details error:", error);

    setText("stockDetailsPrice", "Unavailable");

    setText("stockDetailsChange", "Unable to load market data");
  }

  /* =========================
       LOAD DEFAULT 1 MONTH CHART
    ========================= */

  await loadStockPriceChart(item.asset_symbol, "1mo");

  updateMarketTimestamp();

  startStockDetailsAutoRefresh();
}

/* =========================================================
   CLOSE STOCK DETAILS
========================================================= */

function closeStockDetailsModal() {
  stopStockDetailsAutoRefresh();

  selectedStockDetails = null;

  document.getElementById("stockDetailsModal")?.classList.add("hidden");

  document.body.style.overflow = "";
}

/* =========================================================
   LOAD STOCK PRICE CHART
========================================================= */

async function loadStockPriceChart(symbol, period = "1mo") {
  const canvas = document.getElementById("stockPriceChart");

  const loading = document.getElementById("stockChartLoading");

  if (!canvas || !symbol) {
    return;
  }

  currentStockChartPeriod = period;

  if (loading) {
    loading.classList.remove("hidden");
  }

  try {
    const response = await fetch(
      `${API_URL}/api/market/history?symbol=${encodeURIComponent(
        symbol,
      )}&period=${encodeURIComponent(period)}`,
      {
        headers: authHeaders(),
      },
    );

    if (response.status === 401) {
      logout();

      showToast("Session expired. Please login again.");

      return;
    }

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      throw new Error(data.detail || "Unable to load chart");
    }

    renderStockPriceChart(data);
  } catch (error) {
    console.error("Stock chart error:", error);

    if (stockPriceChart) {
      stockPriceChart.destroy();

      stockPriceChart = null;
    }

    setText("chartHoverPrice", "—");

    setText("chartHoverTime", "Chart unavailable");
  } finally {
    if (loading) {
      loading.classList.add("hidden");
    }
  }
}
/* =========================================================
   RENDER STOCK PRICE CHART
========================================================= */

function renderStockPriceChart(data) {
  const canvas = document.getElementById("stockPriceChart");

  if (!canvas) {
    return;
  }

  if (stockPriceChart) {
    stockPriceChart.destroy();

    stockPriceChart = null;
  }

  const points = Array.isArray(data?.points)
    ? data.points
    : Array.isArray(data?.history)
      ? data.history
      : [];

  if (!points.length) {
    setText("chartHoverPrice", "—");

    setText("chartHoverTime", "No chart data");

    return;
  }

  const labels = points.map(
    (point) =>
      point.timestamp || point.datetime || point.date || point.time || "",
  );

  const values = points.map((point) => Number(point.close ?? point.price ?? 0));

  const validValues = values.filter((value) => Number.isFinite(value));

  if (!validValues.length) {
    setText("chartHoverPrice", "—");

    setText("chartHoverTime", "No valid price data");

    return;
  }

  const firstValue = validValues[0];

  const lastValue = validValues[validValues.length - 1];

  const positiveTrend = lastValue >= firstValue;

  stockPriceChart = new Chart(canvas.getContext("2d"), {
    type: "line",

    data: {
      labels,

      datasets: [
        {
          label: selectedStockDetails?.asset_symbol || "Price",

          data: values,

          borderWidth: 2,

          pointRadius: 0,

          pointHoverRadius: 5,

          tension: 0.28,

          fill: true,

          borderColor: positiveTrend
            ? "rgba(57, 217, 138, 1)"
            : "rgba(255, 107, 129, 1)",

          backgroundColor: positiveTrend
            ? "rgba(57, 217, 138, 0.08)"
            : "rgba(255, 107, 129, 0.08)",
        },
      ],
    },

    options: {
      responsive: true,

      maintainAspectRatio: false,

      interaction: {
        mode: "index",

        intersect: false,
      },

      animation: {
        duration: 250,
      },

      plugins: {
        legend: {
          display: false,
        },

        tooltip: {
          enabled: false,

          external: function (context) {
            updateStockChartHover(context);
          },
        },
      },

      scales: {
        x: {
          grid: {
            display: false,
          },

          ticks: {
            color: "#8d95ad",

            maxTicksLimit: 6,

            callback: function (value, index) {
              const rawLabel = labels[index];

              return formatStockChartAxisLabel(
                rawLabel,
                currentStockChartPeriod,
              );
            },
          },
        },

        y: {
          position: "right",

          border: {
            display: false,
          },

          grid: {
            color: "rgba(0, 0, 0, 0.05)",
          },

          ticks: {
            color: "#8d95ad",

            maxTicksLimit: 6,

            callback: function (value) {
              return formatCompactPrice(value);
            },
          },
        },
      },

      onHover: function (event, elements, chart) {
        if (!elements.length) {
          setDefaultStockChartHeader(labels, values);

          return;
        }

        const index = elements[0].index;

        const value = Number(values[index]);

        setText(
          "chartHoverPrice",
          formatMarketPrice(value, data.currency || "INR"),
        );

        setText(
          "chartHoverTime",
          formatStockChartHoverTime(labels[index], currentStockChartPeriod),
        );
      },
    },
  });

  setDefaultStockChartHeader(labels, values, data.currency || "INR");
}

/* =========================================================
   STOCK PERIOD BUTTON
========================================================= */

async function changeStockChartPeriod(period, button = null) {
  if (!selectedStockDetails || !selectedStockDetails.asset_symbol) {
    return;
  }

  const validPeriods = ["1d", "5d", "1mo", "6mo", "1y", "5y"];

  if (!validPeriods.includes(period)) {
    return;
  }

  currentStockChartPeriod = period;

  document.querySelectorAll(".stock-period-btn").forEach((item) => {
    item.classList.remove("active");
  });

  if (button) {
    button.classList.add("active");
  } else {
    document
      .querySelector(`.stock-period-btn[data-period="${period}"]`)
      ?.classList.add("active");
  }

  await loadStockPriceChart(selectedStockDetails.asset_symbol, period);
}

/* =========================================================
   CUSTOM STOCK CHART HOVER
========================================================= */

function updateStockChartHover(context) {
  const tooltip = context.tooltip;

  if (!tooltip || tooltip.opacity === 0 || !tooltip.dataPoints?.length) {
    return;
  }

  const point = tooltip.dataPoints[0];

  const value = Number(point.raw);

  const rawTime = point.label;

  setText("chartHoverPrice", formatMarketPrice(value, "INR"));

  setText(
    "chartHoverTime",
    formatStockChartHoverTime(rawTime, currentStockChartPeriod),
  );
}

/* =========================================================
   DEFAULT STOCK CHART HEADER
========================================================= */

function setDefaultStockChartHeader(labels, values, currency = "INR") {
  if (!Array.isArray(labels) || !Array.isArray(values) || !values.length) {
    return;
  }

  let lastIndex = values.length - 1;

  while (lastIndex >= 0 && !Number.isFinite(Number(values[lastIndex]))) {
    lastIndex--;
  }

  if (lastIndex < 0) {
    return;
  }

  setText(
    "chartHoverPrice",
    formatMarketPrice(Number(values[lastIndex]), currency),
  );

  setText(
    "chartHoverTime",
    formatStockChartHoverTime(labels[lastIndex], currentStockChartPeriod),
  );
}

/* =========================================================
   STOCK CHART AXIS LABEL
========================================================= */

function formatStockChartAxisLabel(value, period) {
  if (!value) {
    return "";
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return String(value);
  }

  if (period === "1d") {
    return date.toLocaleTimeString("en-IN", {
      hour: "2-digit",

      minute: "2-digit",
    });
  }

  if (period === "5d" || period === "1mo") {
    return date.toLocaleDateString("en-IN", {
      day: "2-digit",

      month: "short",
    });
  }

  if (period === "6mo" || period === "1y") {
    return date.toLocaleDateString("en-IN", {
      month: "short",

      year: "2-digit",
    });
  }

  return date.toLocaleDateString("en-IN", {
    month: "short",

    year: "numeric",
  });
}

/* =========================================================
   STOCK CHART HOVER TIME
========================================================= */

function formatStockChartHoverTime(value, period) {
  if (!value) {
    return "—";
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return String(value);
  }

  if (period === "1d") {
    return date.toLocaleString("en-IN", {
      day: "2-digit",

      month: "short",

      hour: "2-digit",

      minute: "2-digit",
    });
  }

  return date.toLocaleDateString("en-IN", {
    day: "2-digit",

    month: "short",

    year: "numeric",
  });
}

/* =========================================================
   COMPACT PRICE AXIS
========================================================= */

function formatCompactPrice(value) {
  const number = Number(value);

  if (!Number.isFinite(number)) {
    return "—";
  }

  if (Math.abs(number) >= 100000) {
    return "₹" + (number / 100000).toFixed(1) + "L";
  }

  if (Math.abs(number) >= 1000) {
    return "₹" + (number / 1000).toFixed(1) + "K";
  }

  return "₹" + number.toFixed(0);
}
/* =========================================================
   SMART ANALYSIS
   Informational market-data interpretation only
========================================================= */

function renderSmartAnalysis(data) {
  const price = Number(data.price || 0);

  const changePercent = Number(data.change_percent || 0);

  const high52 = Number(data.fifty_two_week_high || 0);

  const low52 = Number(data.fifty_two_week_low || 0);

  const pe = data.pe_ratio != null ? Number(data.pe_ratio) : null;

  const dayHigh = Number(data.high || 0);

  const dayLow = Number(data.low || 0);

  /* =========================
       DAILY MOVEMENT
    ========================= */

  const dailyElement = document.getElementById("analysisDailyMovement");

  if (dailyElement) {
    dailyElement.classList.remove("positive", "negative", "neutral");

    dailyElement.textContent = `${changePercent > 0 ? "+" : ""}${changePercent.toFixed(2)}%`;

    dailyElement.classList.add(
      changePercent > 0
        ? "positive"
        : changePercent < 0
          ? "negative"
          : "neutral",
    );
  }

  let dailyText = "The stock is trading nearly unchanged today.";

  if (changePercent >= 2) {
    dailyText = "The stock is showing strong upward movement today.";
  } else if (changePercent > 0) {
    dailyText = "The stock is trading higher than its previous close.";
  } else if (changePercent <= -2) {
    dailyText = "The stock is showing notable downward movement today.";
  } else if (changePercent < 0) {
    dailyText = "The stock is trading below its previous close.";
  }

  setText("analysisDailyText", dailyText);

  /* =========================
       52-WEEK POSITION
    ========================= */

  let rangePosition = null;

  if (price > 0 && high52 > low52) {
    rangePosition = ((price - low52) / (high52 - low52)) * 100;

    rangePosition = Math.max(0, Math.min(100, rangePosition));

    setText("analysis52WeekPosition", `${rangePosition.toFixed(0)}%`);

    const fill = document.getElementById("analysisRangeFill");

    const marker = document.getElementById("analysisRangeMarker");

    if (fill) {
      fill.style.width = `${rangePosition}%`;
    }

    if (marker) {
      marker.style.left = `${rangePosition}%`;
    }

    setText("analysisRangeLow", formatMarketPrice(low52, data.currency));

    setText("analysisRangeHigh", formatMarketPrice(high52, data.currency));
  } else {
    setText("analysis52WeekPosition", "—");

    setText("analysisRangeLow", "—");

    setText("analysisRangeHigh", "—");

    const fill = document.getElementById("analysisRangeFill");

    const marker = document.getElementById("analysisRangeMarker");

    if (fill) {
      fill.style.width = "0%";
    }

    if (marker) {
      marker.style.left = "0%";
    }
  }

  /* =========================
       P/E
    ========================= */

  if (pe !== null && Number.isFinite(pe)) {
    setText("analysisPE", pe.toFixed(2));

    let peText =
      "P/E shows how the market price compares with reported earnings.";

    if (pe <= 0) {
      peText = "A meaningful positive P/E is not currently available.";
    } else if (pe < 15) {
      peText = "The stock has a relatively lower earnings multiple.";
    } else if (pe <= 30) {
      peText = "The stock has a moderate earnings multiple.";
    } else {
      peText = "The stock is trading at a relatively higher earnings multiple.";
    }

    setText("analysisPEText", peText);
  } else {
    setText("analysisPE", "—");

    setText("analysisPEText", "P/E data is currently unavailable.");
  }

  /* =========================
       DAILY TRADING RANGE
    ========================= */

  let dailyRangePercent = null;

  if (dayHigh > 0 && dayLow > 0 && price > 0 && dayHigh >= dayLow) {
    dailyRangePercent = ((dayHigh - dayLow) / price) * 100;

    setText("analysisVolatility", `${dailyRangePercent.toFixed(2)}%`);

    let rangeText = "Today's trading range is relatively narrow.";

    if (dailyRangePercent >= 4) {
      rangeText = "Today's price range is relatively wide.";
    } else if (dailyRangePercent >= 2) {
      rangeText = "Today's price range shows moderate movement.";
    }

    setText("analysisVolatilityText", rangeText);
  } else {
    setText("analysisVolatility", "—");

    setText("analysisVolatilityText", "Daily range data is unavailable.");
  }

  /* =========================
       SUMMARY
    ========================= */

  const summaryParts = [];

  if (changePercent > 0.5) {
    summaryParts.push("The stock is positive for the current session");
  } else if (changePercent < -0.5) {
    summaryParts.push("The stock is negative for the current session");
  } else {
    summaryParts.push("The stock is relatively flat for the current session");
  }

  if (rangePosition !== null) {
    if (rangePosition >= 75) {
      summaryParts.push(
        "and is trading toward the upper end of its 52-week range",
      );
    } else if (rangePosition <= 25) {
      summaryParts.push(
        "and is trading toward the lower end of its 52-week range",
      );
    } else {
      summaryParts.push(
        "and is trading around the middle of its 52-week range",
      );
    }
  }

  setText("analysisSummary", `${summaryParts.join(" ")}.`);
}

/* =========================================================
   COMPANY DESCRIPTION READ MORE
========================================================= */

function toggleCompanyDescription() {
  const description = document.getElementById("companyDescription");

  const button = document.getElementById("companyReadMore");

  if (!description || !button) {
    return;
  }

  const collapsed = description.classList.toggle("collapsed");

  button.textContent = collapsed ? "Read more" : "Show less";
}

/* =========================================================
   MARKET DATA TIMESTAMP
========================================================= */

function updateMarketTimestamp() {
  lastMarketUpdateTime = new Date();

  const formattedTime = lastMarketUpdateTime.toLocaleTimeString("en-IN", {
    hour: "2-digit",

    minute: "2-digit",

    second: "2-digit",
  });

  const message = `Market data • updated ${formattedTime}`;

  /*
        Watchlist timestamp
    */

  setText("marketUpdatedTime", message);

  /*
        Open stock timestamp
    */

  setText("stockMarketUpdatedTime", message);

  /*
        Holdings timestamp
    */

  setText("holdingsMarketUpdatedTime", message);
}

/* =========================================================
   MARKET PRICE FORMATTER
========================================================= */

function formatMarketPrice(value, currency = "INR") {
  /*
        Do not display invalid market
        data as ₹0.00.
    */

  if (value === null || value === undefined || value === "") {
    return "—";
  }

  const amount = Number(value);

  if (!Number.isFinite(amount)) {
    return "—";
  }

  if (currency === "INR") {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",

      currency: "INR",

      minimumFractionDigits: 2,

      maximumFractionDigits: 2,
    }).format(amount);
  }

  if (currency === "USD") {
    return new Intl.NumberFormat("en-US", {
      style: "currency",

      currency: "USD",

      minimumFractionDigits: 2,

      maximumFractionDigits: 2,
    }).format(amount);
  }

  return `${amount.toLocaleString("en-IN", {
    maximumFractionDigits: 2,
  })} ${currency || ""}`.trim();
}

/* =========================================================
   MARKET CAP FORMATTER
========================================================= */

function formatMarketCap(value, currency = "INR") {
  if (value === null || value === undefined || value === "") {
    return "—";
  }

  const amount = Number(value);

  if (!Number.isFinite(amount)) {
    return "—";
  }

  let symbol = "";

  if (currency === "INR") {
    symbol = "₹";
  } else if (currency === "USD") {
    symbol = "$";
  }

  if (Math.abs(amount) >= 1_000_000_000_000) {
    return symbol + (amount / 1_000_000_000_000).toFixed(2) + "T";
  }

  if (Math.abs(amount) >= 1_000_000_000) {
    return symbol + (amount / 1_000_000_000).toFixed(2) + "B";
  }

  if (Math.abs(amount) >= 1_000_000) {
    return symbol + (amount / 1_000_000).toFixed(2) + "M";
  }

  return (
    symbol +
    amount.toLocaleString("en-IN", {
      maximumFractionDigits: 2,
    })
  );
}

/* =========================================================
   GENERIC MARKET NUMBER
========================================================= */

function formatMarketNumber(value) {
  if (value === null || value === undefined || value === "") {
    return "—";
  }

  const number = Number(value);

  if (!Number.isFinite(number)) {
    return "—";
  }

  return number.toLocaleString("en-IN", {
    maximumFractionDigits: 2,
  });
}

/* =========================================================
   WATCHLIST ASSET ICON
========================================================= */

function getWatchlistIcon(type) {
  const icons = {
    Stock: "📈",

    ETF: "📊",

    "Mutual Fund": "💼",

    Gold: "🪙",

    Index: "📉",

    Other: "◆",
  };

  return icons[type] || "◆";
}
/* =========================================================
   OPEN EDIT HOLDING MODAL
========================================================= */

function openEditHoldingModal(id) {
  const holding = holdingsData.find((item) => Number(item.id) === Number(id));

  if (!holding) {
    showToast("Holding not found");

    return;
  }

  editingHoldingId = Number(id);

  const assetInput = document.getElementById("editHoldingAsset");

  const quantityInput = document.getElementById("editHoldingQuantity");

  const priceInput = document.getElementById("editHoldingBuyPrice");

  if (assetInput) {
    assetInput.value = `${holding.asset_name} (${holding.asset_symbol})`;
  }

  if (quantityInput) {
    quantityInput.value = holding.quantity;
  }

  if (priceInput) {
    priceInput.value = holding.average_buy_price;
  }

  document.getElementById("editHoldingModal")?.classList.remove("hidden");
}

/* =========================================================
   CLOSE EDIT HOLDING MODAL
========================================================= */

function closeEditHoldingModal() {
  document.getElementById("editHoldingModal")?.classList.add("hidden");

  editingHoldingId = null;
}

/* =========================================================
   UPDATE HOLDING
========================================================= */

async function updateHolding() {
  if (editingHoldingId === null) {
    showToast("No holding selected");

    return;
  }

  const quantity = Number(
    document.getElementById("editHoldingQuantity")?.value,
  );

  const buyPrice = Number(
    document.getElementById("editHoldingBuyPrice")?.value,
  );

  if (
    !Number.isFinite(quantity) ||
    quantity <= 0 ||
    !Number.isFinite(buyPrice) ||
    buyPrice <= 0
  ) {
    showToast("Please enter valid holding details");

    return;
  }

  try {
    const response = await fetch(
      `${API_URL}/api/holdings/${editingHoldingId}`,
      {
        method: "PUT",

        headers: authHeaders(),

        body: JSON.stringify({
          quantity: quantity,

          average_buy_price: buyPrice,
        }),
      },
    );

    const data = await response.json().catch(() => ({}));

    if (response.status === 401) {
      logout();

      showToast("Session expired. Please login again.");

      return;
    }

    if (!response.ok) {
      showToast(data.detail || "Unable to update holding");

      return;
    }

    closeEditHoldingModal();

    showToast("Holding updated successfully");

    await loadHoldings();
  } catch (error) {
    console.error("Update holding error:", error);

    showToast("Unable to update holding");
  }
}

/* =========================================================
   OPEN ADD HOLDING MODAL
========================================================= */

function openAddHoldingModal() {
  document.getElementById("addHoldingModal")?.classList.remove("hidden");
}

/* =========================================================
   CLOSE ADD HOLDING MODAL
========================================================= */

function closeAddHoldingModal() {
  document.getElementById("addHoldingModal")?.classList.add("hidden");
}

/* =========================================================
   ADD HOLDING
========================================================= */

async function addHolding() {
  const name = document.getElementById("holdingAssetName")?.value.trim();

  const symbol = document
    .getElementById("holdingAssetSymbol")
    ?.value.trim()
    .toUpperCase();

  const quantity = Number(document.getElementById("holdingQuantity")?.value);

  const buyPrice = Number(document.getElementById("holdingBuyPrice")?.value);

  if (
    !name ||
    !symbol ||
    !Number.isFinite(quantity) ||
    quantity <= 0 ||
    !Number.isFinite(buyPrice) ||
    buyPrice <= 0
  ) {
    showToast("Please enter valid holding details");

    return;
  }

  try {
    const response = await fetch(`${API_URL}/api/holdings/`, {
      method: "POST",

      headers: authHeaders(),

      body: JSON.stringify({
        asset_name: name,

        asset_symbol: symbol,

        asset_type: "Stock",

        quantity: quantity,

        average_buy_price: buyPrice,
      }),
    });

    const data = await response.json().catch(() => ({}));

    if (response.status === 401) {
      logout();

      showToast("Session expired. Please login again.");

      return;
    }

    if (!response.ok) {
      showToast(data.detail || "Unable to add holding");

      return;
    }

    closeAddHoldingModal();

    const nameInput = document.getElementById("holdingAssetName");

    const symbolInput = document.getElementById("holdingAssetSymbol");

    const quantityInput = document.getElementById("holdingQuantity");

    const buyPriceInput = document.getElementById("holdingBuyPrice");

    if (nameInput) {
      nameInput.value = "";
    }

    if (symbolInput) {
      symbolInput.value = "";
    }

    if (quantityInput) {
      quantityInput.value = "";
    }

    if (buyPriceInput) {
      buyPriceInput.value = "";
    }

    showToast("Holding added");

    await loadHoldings();
  } catch (error) {
    console.error("Add holding error:", error);

    showToast("Unable to add holding");
  }
}

/* =========================================================
   LOAD HOLDINGS
========================================================= */

async function loadHoldings() {
  try {
    const response = await fetch(`${API_URL}/api/holdings/`, {
      method: "GET",

      headers: authHeaders(),
    });

    if (response.status === 401) {
      logout();

      showToast("Session expired. Please login again.");

      return;
    }

    const data = await response.json().catch(() => []);

    if (!response.ok) {
      showToast(data.detail || "Unable to load holdings");

      return;
    }

    holdingsData = Array.isArray(data) ? data : [];

    renderHoldings();

    await loadHoldingMarketPrices();
  } catch (error) {
    console.error("Holdings loading error:", error);

    showToast("Unable to load holdings");
  }
}

/* =========================================================
   RENDER HOLDINGS
========================================================= */

function renderHoldings() {
  const container = document.getElementById("holdingsContainer");

  if (!container) {
    return;
  }

  if (!holdingsData.length) {
    container.innerHTML = `

            <div class="watchlist-empty">

                <div>
                    📊
                </div>

                <h3>
                    No holdings yet
                </h3>

                <p>
                    Add a stock you own to start
                    tracking your portfolio.
                </p>

            </div>
        `;

    updateHoldingsSummary([]);

    return;
  }

  container.innerHTML = holdingsData
    .map((item) => {
      const quantity = Number(item.quantity || 0);

      const buyPrice = Number(item.average_buy_price || 0);

      const invested = quantity * buyPrice;

      return `

                    <div
                        class="holding-item"
                        id="holdingItem-${item.id}"
                    >

                        <div class="holding-main">

                            <div class="holding-icon">
                                📈
                            </div>


                            <div>

                                <h3>
                                    ${escapeHtml(item.asset_symbol || "")}
                                </h3>

                                <p>
                                    ${escapeHtml(item.asset_name || "")}
                                </p>

                                <small>

                                    ${quantity}

                                    share${quantity === 1 ? "" : "s"}

                                </small>

                            </div>

                        </div>


                        <div class="holding-data">

                            <div>

                                <span>
                                    Avg. price
                                </span>

                                <strong>

                                    ${formatCurrency(buyPrice)}

                                </strong>

                            </div>


                            <div>

                                <span>
                                    Invested
                                </span>

                                <strong>

                                    ${formatCurrency(invested)}

                                </strong>

                            </div>


                            <div>

                                <span>
                                    Current price
                                </span>

                                <strong
                                    id="holdingPrice-${item.id}"
                                >
                                    Loading...
                                </strong>

                            </div>


                            <div>

                                <span>
                                    Current value
                                </span>

                                <strong
                                    id="holdingValue-${item.id}"
                                >
                                    —
                                </strong>

                            </div>


                            <div>

                                <span>
                                    P/L
                                </span>

                                <strong
                                    id="holdingProfit-${item.id}"
                                >
                                    —
                                </strong>

                            </div>

                        </div>


                        <div class="holding-actions">

                            <button
                                type="button"
                                class="holding-edit-btn"
                                onclick="openEditHoldingModal(${item.id})"
                            >
                                Edit
                            </button>


                            <button
                                type="button"
                                class="watchlist-remove-btn"
                                onclick="deleteHolding(${item.id})"
                            >
                                Remove
                            </button>

                        </div>

                    </div>
                `;
    })
    .join("");
}
/* =========================================================
   LOAD HOLDING MARKET PRICES
========================================================= */

async function loadHoldingMarketPrices() {
  if (!Array.isArray(holdingsData) || !holdingsData.length) {
    updateHoldingsSummary([]);

    return;
  }

  const validHoldings = holdingsData.filter((item) => {
    const symbol = String(item.asset_symbol || "").trim();

    return Boolean(symbol);
  });

  if (!validHoldings.length) {
    updateHoldingsSummary([]);

    return;
  }

  const symbols = [
    ...new Set(
      validHoldings.map((item) =>
        String(item.asset_symbol).trim().toUpperCase(),
      ),
    ),
  ].join(",");

  try {
    const response = await fetch(
      `${API_URL}/api/market/quotes?symbols=${encodeURIComponent(symbols)}`,
      {
        headers: authHeaders(),
      },
    );

    if (response.status === 401) {
      logout();

      showToast("Session expired. Please login again.");

      return;
    }

    const quotes = await response.json().catch(() => []);

    if (!response.ok || !Array.isArray(quotes)) {
      throw new Error("Unable to load holding prices");
    }

    const portfolioResults = [];

    validHoldings.forEach((item) => {
      const symbol = String(item.asset_symbol).trim().toUpperCase();

      const quote = quotes.find(
        (result) =>
          String(result.symbol || "")
            .trim()
            .toUpperCase() === symbol,
      );

      const quantity = Number(item.quantity || 0);

      const averagePrice = Number(item.average_buy_price || 0);

      const invested = quantity * averagePrice;

      const priceElement = document.getElementById(`holdingPrice-${item.id}`);

      const valueElement = document.getElementById(`holdingValue-${item.id}`);

      const profitElement = document.getElementById(`holdingProfit-${item.id}`);

      /* =========================
               QUOTE UNAVAILABLE
            ========================= */

      if (!quote || quote.available === false) {
        if (priceElement) {
          priceElement.textContent = "Unavailable";
        }

        if (valueElement) {
          valueElement.textContent = "—";
        }

        if (profitElement) {
          profitElement.textContent = "—";

          profitElement.classList.remove("positive", "negative", "neutral");

          profitElement.classList.add("neutral");
        }

        portfolioResults.push({
          invested: invested,

          currentValue: null,
        });

        return;
      }

      const currentPrice = Number(quote.price);

      /* =========================
               INVALID MARKET PRICE
            ========================= */

      if (!Number.isFinite(currentPrice)) {
        if (priceElement) {
          priceElement.textContent = "Unavailable";
        }

        if (valueElement) {
          valueElement.textContent = "—";
        }

        if (profitElement) {
          profitElement.textContent = "—";

          profitElement.classList.remove("positive", "negative", "neutral");

          profitElement.classList.add("neutral");
        }

        portfolioResults.push({
          invested: invested,

          currentValue: null,
        });

        return;
      }

      /* =========================
               HOLDING CALCULATIONS
            ========================= */

      const currentValue = quantity * currentPrice;

      const profit = currentValue - invested;

      const returnPercent = invested > 0 ? (profit / invested) * 100 : 0;

      /* =========================
               CURRENT PRICE
            ========================= */

      if (priceElement) {
        priceElement.textContent = formatMarketPrice(
          currentPrice,
          quote.currency || "INR",
        );
      }

      /* =========================
               CURRENT VALUE
            ========================= */

      if (valueElement) {
        valueElement.textContent = formatCurrency(currentValue);
      }

      /* =========================
               PROFIT / LOSS
            ========================= */

      if (profitElement) {
        const amountSign = profit > 0 ? "+" : profit < 0 ? "-" : "";

        const percentSign = returnPercent > 0 ? "+" : "";

        profitElement.textContent = `${amountSign}${formatCurrency(
          Math.abs(profit),
        )} (${percentSign}${returnPercent.toFixed(2)}%)`;

        profitElement.classList.remove("positive", "negative", "neutral");

        profitElement.classList.add(
          profit > 0 ? "positive" : profit < 0 ? "negative" : "neutral",
        );
      }

      portfolioResults.push({
        invested: invested,

        currentValue: currentValue,
      });
    });

    updateHoldingsSummary(portfolioResults);

    updateMarketTimestamp();
  } catch (error) {
    console.error("Holding market error:", error);

    /*
            Keep invested amount visible,
            but mark market-dependent
            values unavailable.
        */

    updateHoldingsSummary(null);

    holdingsData.forEach((item) => {
      const priceElement = document.getElementById(`holdingPrice-${item.id}`);

      const valueElement = document.getElementById(`holdingValue-${item.id}`);

      const profitElement = document.getElementById(`holdingProfit-${item.id}`);

      if (priceElement) {
        priceElement.textContent = "Unavailable";
      }

      if (valueElement) {
        valueElement.textContent = "—";
      }

      if (profitElement) {
        profitElement.textContent = "—";

        profitElement.classList.remove("positive", "negative", "neutral");

        profitElement.classList.add("neutral");
      }
    });
  }
}

/* =========================================================
   UPDATE HOLDINGS SUMMARY
========================================================= */

function updateHoldingsSummary(portfolioResults = null) {
  /*
        Total invested comes only from
        quantity × average buy price.

        It never depends on current
        market data.
    */

  const totalInvested = holdingsData.reduce((sum, item) => {
    const quantity = Number(item.quantity);

    const averagePrice = Number(item.average_buy_price);

    if (!Number.isFinite(quantity) || !Number.isFinite(averagePrice)) {
      return sum;
    }

    return sum + quantity * averagePrice;
  }, 0);

  setText("holdingsTotalInvested", formatCurrency(totalInvested));

  /* =========================
       EMPTY PORTFOLIO
    ========================= */

  if (!holdingsData.length) {
    setText("holdingsCurrentValue", formatCurrency(0));

    setText("holdingsTotalProfit", formatCurrency(0));

    setText("holdingsReturn", "0.00%");

    const profitElement = document.getElementById("holdingsTotalProfit");

    const returnElement = document.getElementById("holdingsReturn");

    profitElement?.classList.remove("positive", "negative", "neutral");

    returnElement?.classList.remove("positive", "negative", "neutral");

    return;
  }

  /* =========================
       MARKET DATA INCOMPLETE
    ========================= */

  const incompleteMarketData =
    !Array.isArray(portfolioResults) ||
    portfolioResults.length !== holdingsData.length ||
    portfolioResults.some(
      (item) =>
        !item ||
        item.currentValue === null ||
        !Number.isFinite(Number(item.currentValue)),
    );

  if (incompleteMarketData) {
    setText("holdingsCurrentValue", "—");

    setText("holdingsTotalProfit", "—");

    setText("holdingsReturn", "—");

    const profitElement = document.getElementById("holdingsTotalProfit");

    const returnElement = document.getElementById("holdingsReturn");

    profitElement?.classList.remove("positive", "negative", "neutral");

    returnElement?.classList.remove("positive", "negative", "neutral");

    return;
  }

  /* =========================
       COMPLETE MARKET DATA
    ========================= */

  const totalCurrentValue = portfolioResults.reduce(
    (sum, item) => sum + Number(item.currentValue),
    0,
  );

  const totalProfit = totalCurrentValue - totalInvested;

  const returnPercent =
    totalInvested > 0 ? (totalProfit / totalInvested) * 100 : 0;

  setText("holdingsCurrentValue", formatCurrency(totalCurrentValue));

  const profitElement = document.getElementById("holdingsTotalProfit");

  const returnElement = document.getElementById("holdingsReturn");

  /* =========================
       TOTAL PROFIT / LOSS
    ========================= */

  if (profitElement) {
    const sign = totalProfit > 0 ? "+" : totalProfit < 0 ? "-" : "";

    profitElement.textContent = `${sign}${formatCurrency(
      Math.abs(totalProfit),
    )}`;

    profitElement.classList.remove("positive", "negative", "neutral");

    profitElement.classList.add(
      totalProfit > 0 ? "positive" : totalProfit < 0 ? "negative" : "neutral",
    );
  }

  /* =========================
       OVERALL RETURN
    ========================= */

  if (returnElement) {
    returnElement.textContent = `${returnPercent > 0 ? "+" : ""}${returnPercent.toFixed(2)}%`;

    returnElement.classList.remove("positive", "negative", "neutral");

    returnElement.classList.add(
      returnPercent > 0
        ? "positive"
        : returnPercent < 0
          ? "negative"
          : "neutral",
    );
  }
}

/* =========================================================
   DELETE HOLDING
========================================================= */

async function deleteHolding(id) {
  const confirmed = confirm("Remove this holding?");

  if (!confirmed) {
    return;
  }

  try {
    const response = await fetch(`${API_URL}/api/holdings/${id}`, {
      method: "DELETE",

      headers: authHeaders(),
    });

    const data = await response.json().catch(() => ({}));

    if (response.status === 401) {
      logout();

      showToast("Session expired. Please login again.");

      return;
    }

    if (!response.ok) {
      showToast(data.detail || "Unable to remove holding");

      return;
    }

    /*
            Remove locally first so the
            interface reacts immediately.
        */

    holdingsData = holdingsData.filter(
      (item) => Number(item.id) !== Number(id),
    );

    renderHoldings();

    showToast("Holding removed");

    /*
            Reload from backend to keep
            local state synchronized.
        */

    await loadHoldings();
  } catch (error) {
    console.error("Delete holding error:", error);

    showToast("Unable to remove holding");
  }
}
/* =========================================================
   BASIC MODALS
========================================================= */

function openIncomeModal() {
  document.getElementById("incomeModal")?.classList.remove("hidden");
}

function closeIncomeModal() {
  document.getElementById("incomeModal")?.classList.add("hidden");
}

function openExpenseModal() {
  document.getElementById("expenseModal")?.classList.remove("hidden");
}

function closeExpenseModal() {
  document.getElementById("expenseModal")?.classList.add("hidden");
}

function openQuickAddModal() {
  document.getElementById("quickAddModal")?.classList.remove("hidden");
}

function closeQuickAddModal() {
  document.getElementById("quickAddModal")?.classList.add("hidden");
}

function openProfileModal() {
  document.getElementById("profileModal")?.classList.remove("hidden");
}

function closeProfileModal() {
  document.getElementById("profileModal")?.classList.add("hidden");
}
/* =========================================================
   OPEN EDIT EXPENSE
========================================================= */

function openEditExpense(expenseId) {
  let expense = expensesData.find(
    (item) => Number(item.id) === Number(expenseId),
  );

  /*
        The Transactions page may have
        the expense even if expensesData
        is not currently populated.
    */

  if (!expense) {
    expense = transactionsData.find(
      (item) =>
        Number(item.id) === Number(expenseId) &&
        item.transactionType === "expense",
    );
  }

  if (!expense) {
    showToast("Expense not found");

    return;
  }

  editingExpenseId = Number(expenseId);

  const categoryInput = document.getElementById("editExpenseCategory");

  const amountInput = document.getElementById("editExpenseAmount");

  const descriptionInput = document.getElementById("editExpenseDescription");

  if (categoryInput) {
    categoryInput.value = expense.category || "";
  }

  if (amountInput) {
    amountInput.value = expense.amount ?? "";
  }

  if (descriptionInput) {
    descriptionInput.value = expense.description || "";
  }

  document.getElementById("editExpenseModal")?.classList.remove("hidden");
}

/* =========================================================
   CLOSE EDIT EXPENSE
========================================================= */

function closeEditExpenseModal() {
  document.getElementById("editExpenseModal")?.classList.add("hidden");

  editingExpenseId = null;
}
/* =========================================================
   SETUP EDIT EXPENSE FORM
========================================================= */

function setupEditExpenseForm() {
  const form = document.getElementById("editExpenseForm");

  if (!form) {
    return;
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();

    if (editingExpenseId === null) {
      showToast("No expense selected");

      return;
    }

    const category = document.getElementById("editExpenseCategory")?.value;

    const amount = Number(document.getElementById("editExpenseAmount")?.value);

    const description =
      document.getElementById("editExpenseDescription")?.value.trim() || "";

    if (!category || !Number.isFinite(amount) || amount <= 0) {
      showToast("Please enter valid expense details");

      return;
    }

    try {
      const response = await fetch(
        `${API_URL}/api/expenses/${editingExpenseId}`,
        {
          method: "PUT",

          headers: authHeaders(),

          body: JSON.stringify({
            category,
            amount,
            description,
          }),
        },
      );

      const data = await response.json().catch(() => ({}));

      if (response.status === 401) {
        logout();

        showToast("Session expired. Please login again.");

        return;
      }

      if (!response.ok) {
        showToast(data.detail || "Failed to update expense");

        return;
      }

      closeEditExpenseModal();

      showToast("Expense updated successfully ✨");

      /*
                    Main dashboard data.
                */

      await Promise.allSettled([
        loadDashboard(),
        loadExpenses(),
        loadInsights(),
      ]);

      /*
                    Refresh Transactions only
                    when that page is open.
                */

      const transactionsPage = document.getElementById("transactionsPage");

      if (transactionsPage && !transactionsPage.classList.contains("hidden")) {
        await loadTransactions();
      }

      /*
                    Refresh Analytics only when
                    that page is currently open.
                */

      const analyticsPage = document.getElementById("analyticsPage");

      if (analyticsPage && !analyticsPage.classList.contains("hidden")) {
        await loadAnalytics();
      }
    } catch (error) {
      console.error("Update expense error:", error);

      showToast("Something went wrong");
    }
  });
}
/* =========================================================
   DELETE EXPENSE
========================================================= */

async function deleteExpense(id) {
  const confirmed = confirm("Delete this expense?");

  if (!confirmed) {
    return;
  }

  try {
    const response = await fetch(`${API_URL}/api/expenses/${id}`, {
      method: "DELETE",

      headers: authHeaders(),
    });

    const data = await response.json().catch(() => ({}));

    if (response.status === 401) {
      logout();

      showToast("Session expired. Please login again.");

      return;
    }

    if (!response.ok) {
      showToast(data.detail || "Failed to delete expense");

      return;
    }

    showToast("Expense deleted");

    await Promise.allSettled([loadDashboard(), loadExpenses(), loadInsights()]);

    const transactionsPage = document.getElementById("transactionsPage");

    if (transactionsPage && !transactionsPage.classList.contains("hidden")) {
      await loadTransactions();
    }

    const analyticsPage = document.getElementById("analyticsPage");

    if (analyticsPage && !analyticsPage.classList.contains("hidden")) {
      await loadAnalytics();
    }
  } catch (error) {
    console.error("Delete expense error:", error);

    showToast("Something went wrong");
  }
}
/* =========================================================
   ACTIVE NAVIGATION
========================================================= */

function updateActiveNavigation(activeId) {
  document.querySelectorAll(".nav-item, .mobile-nav-item, .desktop-nav-link").forEach((item) => {
    item.classList.remove("active");
  });

  document.getElementById(activeId)?.classList.add("active");

  const navMap = {
    dashboardNav: ["dashboardNav", "mobileNavDashboard", "desktopNavDashboard"],
    analyticsNav: ["analyticsNav", "mobileNavAnalytics", "desktopNavAnalytics"],
    transactionsNav: ["transactionsNav", "mobileNavTransactions", "desktopNavTransactions"],
    smartInvestNav: ["smartInvestNav", "mobileNavSmartInvest", "desktopNavSmartInvest"],
  };
  const targets = navMap[activeId] || [activeId];
  targets.forEach((id) => {
    document.getElementById(id)?.classList.add("active");
  });
}

/* =========================================================
   HIDE ALL MAIN PAGES
========================================================= */

function hideAllPages() {
  const pages = [
    "dashboardPage",

    "analyticsPage",

    "transactionsPage",

    "smartInvestPage",
  ];

  pages.forEach((pageId) => {
    document.getElementById(pageId)?.classList.add("hidden");
  });
}
/* =========================================================
   SHOW DASHBOARD
========================================================= */

function showDashboard() {
  stopWatchlistAutoRefresh();

  stopStockDetailsAutoRefresh();

  hideAllPages();

  document.getElementById("dashboardPage")?.classList.remove("hidden");

  updateActiveNavigation("dashboardNav");

  Promise.allSettled([loadDashboard(), loadExpenses(), loadInsights()]);
}
/* =========================================================
   LOGOUT
========================================================= */

function logout() {
  /* =========================
       STOP MARKET TIMERS
    ========================= */

  stopWatchlistAutoRefresh();

  stopStockDetailsAutoRefresh();

  /* =========================
       CLEAR STORAGE
    ========================= */

  localStorage.removeItem("smartbudget_token");

  localStorage.removeItem("smartbudget_user");

  token = null;

  currentUser = null;

  /* =========================
       CLEAR APP STATE
    ========================= */

  expensesData = [];

  transactionsData = [];

  watchlistData = [];

  holdingsData = [];

  editingExpenseId = null;

  editingHoldingId = null;

  selectedAsset = null;

  selectedStockDetails = null;

  marketSearchResults = [];

  lastMarketUpdateTime = null;

  currentStockChartPeriod = "1mo";

  /* =========================
       DESTROY CHARTS
    ========================= */

  if (expenseChart) {
    expenseChart.destroy();

    expenseChart = null;
  }

  if (incomeExpenseChart) {
    incomeExpenseChart.destroy();

    incomeExpenseChart = null;
  }

  if (categoryAnalyticsChart) {
    categoryAnalyticsChart.destroy();

    categoryAnalyticsChart = null;
  }

  if (monthlyComparisonChart) {
    monthlyComparisonChart.destroy();

    monthlyComparisonChart = null;
  }

  if (stockPriceChart) {
    stockPriceChart.destroy();

    stockPriceChart = null;
  }

  /* =========================
       CLOSE MODALS
    ========================= */

  [
    "incomeModal",
    "expenseModal",
    "editExpenseModal",
    "exportModal",
    "stockDetailsModal",
    "addHoldingModal",
    "editHoldingModal",
  ].forEach((modalId) => {
    document.getElementById(modalId)?.classList.add("hidden");
  });

  document.body.style.overflow = "";

  /* =========================
       SHOW AUTH SCREEN
    ========================= */

  document.getElementById("app")?.classList.add("hidden");

  document.getElementById("authPage")?.classList.remove("hidden");

  showLogin();
}
/* =========================================================
   SET TEXT
========================================================= */

function setText(id, value) {
  const element = document.getElementById(id);

  if (element) {
    element.textContent = value;
  }
}

/* =========================================================
   FORMAT CURRENCY
========================================================= */

function formatCurrency(amount) {
  const value = Number(amount);

  return new Intl.NumberFormat("en-IN", {
    style: "currency",

    currency: "INR",

    maximumFractionDigits: 0,
  }).format(Number.isFinite(value) ? value : 0);
}

/* =========================================================
   EXPENSE CATEGORY ICON
========================================================= */

function getCategoryIcon(category) {
  const normalized = String(category || "").toLowerCase();

  const icons = {
    food: "🍔",

    travel: "🚕",

    shopping: "🛍️",

    bills: "📄",

    education: "📚",

    entertainment: "🎬",

    health: "💊",

    other: "📦",
  };

  return icons[normalized] || "💸";
}

/* =========================================================
   CURRENT DATE
========================================================= */

function updateDate() {
  const element = document.getElementById("currentDate");

  if (!element) {
    return;
  }

  element.textContent = new Date().toLocaleDateString("en-IN", {
    day: "numeric",

    month: "short",

    year: "numeric",
  });
}

/* =========================================================
   GREETING
========================================================= */

function updateGreeting() {
  const element = document.getElementById("greeting");

  if (!element) {
    return;
  }

  const hour = new Date().getHours();

  let greeting = "Morning";

  if (hour >= 12 && hour < 17) {
    greeting = "Afternoon";
  } else if (hour >= 17) {
    greeting = "Evening";
  }

  element.textContent = greeting;
}

/* =========================================================
   ESCAPE HTML
========================================================= */

function escapeHtml(text) {
  const div = document.createElement("div");

  div.textContent = text ?? "";

  return div.innerHTML;
}

/* =========================================================
   TOAST MESSAGE
========================================================= */

let toastTimer = null;

function showToast(message) {
  window.toast = showToast;
  const toast = document.getElementById("toast");

  const toastMessage = document.getElementById("toastMessage");

  if (!toast || !toastMessage) {
    console.log(message);

    return;
  }

  toastMessage.textContent = message;

  toast.classList.add("show");

  if (toastTimer) {
    clearTimeout(toastTimer);
  }

  toastTimer = setTimeout(() => {
    toast.classList.remove("show");

    toastTimer = null;
  }, 3000);
}

/* =========================================================
   MODAL DISMISS ON BACKDROP TAP OR ESCAPE (MOBILE & DESKTOP)
========================================================= */

document.addEventListener("click", (e) => {
  if (e.target && e.target.classList && e.target.classList.contains("modal")) {
    e.target.classList.add("hidden");
    if (typeof stopStockDetailsAutoRefresh === "function") {
      stopStockDetailsAutoRefresh();
    }
  }
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    document.querySelectorAll(".modal:not(.hidden)").forEach((modal) => {
      modal.classList.add("hidden");
    });
    if (typeof stopStockDetailsAutoRefresh === "function") {
      stopStockDetailsAutoRefresh();
    }
  }
});

/* =========================================================
   USER EXPERIENCE ENHANCEMENTS (BALANCE PRIVACY & CHIPS)
========================================================= */

let isBalanceHidden = false;
let currentRawBalance = "₹0";

function toggleBalanceVisibility() {
  isBalanceHidden = !isBalanceHidden;
  const balanceEl = document.getElementById("balance");
  const eyeIcon = document.getElementById("balanceEyeIcon");

  if (balanceEl) {
    balanceEl.textContent = isBalanceHidden ? "₹ ••••••" : currentRawBalance;
  }
  if (eyeIcon) {
    eyeIcon.textContent = isBalanceHidden ? "🙈" : "👁";
  }
}

function dismissNewbieGuide() {
  const card = document.getElementById("newbieGuideCard");
  if (card) {
    card.style.opacity = "0";
    card.style.transform = "scale(0.96)";
    card.style.transition = "all 0.2s ease";
    setTimeout(() => {
      card.style.display = "none";
    }, 200);
  }
  localStorage.setItem("hideNewbieGuide", "true");
}

function checkNewbieGuide(totalTransactionsCount = 0) {
  const card = document.getElementById("newbieGuideCard");
  if (!card) return;
  const isDismissed = localStorage.getItem("hideNewbieGuide") === "true";
  if (isDismissed && totalTransactionsCount > 0) {
    card.style.display = "none";
  } else {
    card.style.display = "block";
  }
}

function selectExpenseCategory(category, buttonEl) {
  const select = document.getElementById("expenseCategory");
  if (select) {
    select.value = category;
  }
  document.querySelectorAll("#expenseCategoryChips .category-chip").forEach((chip) => {
    chip.classList.remove("active");
  });
  if (buttonEl) {
    buttonEl.classList.add("active");
  }
}

function selectIncomeSource(source, buttonEl) {
  const input = document.getElementById("incomeSource");
  if (input) {
    input.value = source;
  }
  document.querySelectorAll("#incomeSourceChips .category-chip").forEach((chip) => {
    chip.classList.remove("active");
  });
  if (buttonEl) {
    buttonEl.classList.add("active");
  }
}

function selectTransactionType(type, buttonEl) {
  const select = document.getElementById("transactionTypeFilter");
  if (select) {
    select.value = type;
  }
  document.querySelectorAll(".filter-segmented-control .segment-btn").forEach((btn) => {
    btn.classList.remove("active");
  });
  if (buttonEl) {
    buttonEl.classList.add("active");
  }
  if (typeof filterTransactions === "function") {
    filterTransactions();
  }
}
