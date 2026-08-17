

const API_URL = "http://127.0.0.1:8000";


/* =========================
   GLOBAL VARIABLES
========================= */

let token = localStorage.getItem("smartbudget_token");

let currentUser = JSON.parse(
    localStorage.getItem("smartbudget_user") || "null"
);

let expenseChart = null;
let incomeExpenseChart = null;
let categoryAnalyticsChart = null;

let editingExpenseId = null;
let expensesData = [];


/* =========================
   INITIALIZATION
========================= */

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

    }

});


/* =========================
   MONTH FILTER
========================= */

function setupMonthFilter() {

    const monthFilter =
        document.getElementById("monthFilter");

    if (!monthFilter) {
        return;
    }

    if (!monthFilter.value) {

        const today = new Date();

        monthFilter.value =
            `${today.getFullYear()}-${String(
                today.getMonth() + 1
            ).padStart(2, "0")}`;

    }

    monthFilter.addEventListener(
        "change",
        async () => {

            await loadDashboard();
            await loadExpenses();
            await loadInsights();

            const analyticsPage =
                document.getElementById(
                    "analyticsPage"
                );

            if (
                analyticsPage &&
                !analyticsPage.classList.contains(
                    "hidden"
                )
            ) {

                await loadAnalytics();

            }

        }
    );

}


/* =========================
   AUTH PAGE
========================= */

function showRegister() {

    const login =
        document.getElementById("authLogin");

    const register =
        document.getElementById("authRegister");

    if (login) {
        login.classList.add("hidden");
    }

    if (register) {
        register.classList.remove("hidden");
    }

}


function showLogin() {

    const register =
        document.getElementById("authRegister");

    const login =
        document.getElementById("authLogin");

    if (register) {
        register.classList.add("hidden");
    }

    if (login) {
        login.classList.remove("hidden");
    }

}


/* =========================
   LOGIN
========================= */

function setupLoginForm() {

    const loginForm =
        document.getElementById("loginForm");

    if (!loginForm) {
        return;
    }

    loginForm.addEventListener(
        "submit",
        async (e) => {

            e.preventDefault();

            const email =
                document
                    .getElementById("loginEmail")
                    .value
                    .trim();

            const password =
                document
                    .getElementById("loginPassword")
                    .value;

            try {

                const response =
                    await fetch(
                        `${API_URL}/api/auth/login`,
                        {
                            method: "POST",

                            headers: {
                                "Content-Type":
                                    "application/json"
                            },

                            body: JSON.stringify({
                                email,
                                password
                            })

                        }
                    );

                const data =
                    await response.json();

                if (!response.ok) {

                    showToast(
                        data.detail ||
                        "Login failed"
                    );

                    return;

                }

                token =
                    data.access_token;

                currentUser =
                    data.user;

                localStorage.setItem(
                    "smartbudget_token",
                    token
                );

                localStorage.setItem(
                    "smartbudget_user",
                    JSON.stringify(currentUser)
                );

                await showApp();

                showToast(
                    "Welcome back! 👋"
                );

            } catch (error) {

                console.error(
                    "Login error:",
                    error
                );

                showToast(
                    "Cannot connect to server"
                );

            }

        }
    );

}


/* =========================
   REGISTER
========================= */

function setupRegisterForm() {

    const registerForm =
        document.getElementById("registerForm");

    if (!registerForm) {
        return;
    }

    registerForm.addEventListener(
        "submit",
        async (e) => {

            e.preventDefault();

            const name =
                document
                    .getElementById("registerName")
                    .value
                    .trim();

            const email =
                document
                    .getElementById("registerEmail")
                    .value
                    .trim();

            const password =
                document
                    .getElementById("registerPassword")
                    .value;

            try {

                const response =
                    await fetch(
                        `${API_URL}/api/auth/register`,
                        {
                            method: "POST",

                            headers: {
                                "Content-Type":
                                    "application/json"
                            },

                            body: JSON.stringify({
                                name,
                                email,
                                password
                            })

                        }
                    );

                const data =
                    await response.json();

                if (!response.ok) {

                    showToast(
                        data.detail ||
                        "Registration failed"
                    );

                    return;

                }

                token =
                    data.access_token;

                currentUser =
                    data.user;

                localStorage.setItem(
                    "smartbudget_token",
                    token
                );

                localStorage.setItem(
                    "smartbudget_user",
                    JSON.stringify(currentUser)
                );

                await showApp();

                showToast(
                    "Account created successfully! 🎉"
                );

            } catch (error) {

                console.error(
                    "Registration error:",
                    error
                );

                showToast(
                    "Cannot connect to server"
                );

            }

        }
    );

}


/* =========================
   SHOW APP
========================= */

async function showApp() {

    const authPage =
        document.getElementById("authPage");

    const app =
        document.getElementById("app");

    if (authPage) {
        authPage.classList.add("hidden");
    }

    if (app) {
        app.classList.remove("hidden");
    }

    updateUserUI();

    showDashboard();

    await loadDashboard();
    await loadExpenses();
    await loadInsights();

}


/* =========================
   UPDATE USER UI
========================= */

function updateUserUI() {

    if (
        !currentUser ||
        !currentUser.name
    ) {
        return;
    }

    const firstName =
        currentUser.name
            .split(" ")[0];

    const initial =
        currentUser.name
            .charAt(0)
            .toUpperCase();

    setText(
        "userName",
        firstName
    );

    setText(
        "sidebarName",
        currentUser.name
    );

    setText(
        "userInitial",
        initial
    );

    setText(
        "profileInitial",
        initial
    );

}


/* =========================
   AUTH HEADERS
========================= */

function authHeaders() {

    const headers = {
        "Content-Type":
            "application/json"
    };

    if (token) {

        headers["Authorization"] =
            `Bearer ${token}`;

    }

    return headers;

}


/* =========================
   SHOW DASHBOARD
========================= */

function showDashboard() {

    const analyticsPage =
        document.getElementById("analyticsPage");

    const dashboardPage =
        document.getElementById("dashboardPage");

    const analyticsNav =
        document.getElementById("analyticsNav");

    const dashboardNav =
        document.getElementById("dashboardNav");

    if (analyticsPage) {
        analyticsPage.classList.add("hidden");
    }

    if (dashboardPage) {
        dashboardPage.classList.remove("hidden");
    }

    if (analyticsNav) {
        analyticsNav.classList.remove("active");
    }

    if (dashboardNav) {
        dashboardNav.classList.add("active");
    }

}


/* =========================
   LOAD DASHBOARD
========================= */

async function loadDashboard() {

    const monthFilter =
        document.getElementById("monthFilter");

    let url =
        `${API_URL}/api/dashboard/`;

    if (
        monthFilter &&
        monthFilter.value
    ) {

        url +=
            `?month=${encodeURIComponent(
                monthFilter.value
            )}`;

    }

    try {

        const response =
            await fetch(
                url,
                {
                    headers:
                        authHeaders()
                }
            );

        if (response.status === 401) {

            logout();

            showToast(
                "Session expired. Please login again."
            );

            return;

        }

        if (!response.ok) {

            console.error(
                "Dashboard failed:",
                response.status
            );

            return;

        }

        const data =
            await response.json();

        setText(
            "balance",
            formatCurrency(data.balance)
        );

        setText(
            "totalIncome",
            formatCurrency(data.total_income)
        );

        setText(
            "totalExpenses",
            formatCurrency(data.total_expenses)
        );

        setText(
            "savings",
            formatCurrency(data.savings)
        );

        updateChart(
            data.expense_categories || []
        );

    } catch (error) {

        console.error(
            "Dashboard error:",
            error
        );

    }

}


/* =========================
   LOAD EXPENSES
========================= */

async function loadExpenses() {

    try {

        const monthFilter =
            document.getElementById("monthFilter");

        const selectedMonth =
            monthFilter
                ? monthFilter.value
                : "";

        let url =
            `${API_URL}/api/expenses/`;

        if (selectedMonth) {

            url +=
                `?month=${encodeURIComponent(
                    selectedMonth
                )}`;

        }

        const response =
            await fetch(
                url,
                {
                    headers:
                        authHeaders()
                }
            );

        if (!response.ok) {

            console.error(
                "Failed to load expenses:",
                response.status
            );

            return;

        }

        const expenses =
            await response.json();

        expensesData =
            Array.isArray(expenses)
                ? expenses
                : [];

        const container =
            document.getElementById("expenseList");

        if (!container) {
            return;
        }

        if (!expensesData.length) {

            container.innerHTML = `
                <div class="empty-state">
                    <div>◌</div>
                    <p>No expenses for this month</p>
                </div>
            `;

            return;

        }

        container.innerHTML =
            expensesData
                .slice(0, 6)
                .map(expense => `

                    <div class="expense-item">

                        <div class="expense-left">

                            <div class="category-icon">
                                ${getCategoryIcon(
                                    expense.category
                                )}
                            </div>

                            <div class="expense-info">

                                <strong>
                                    ${escapeHtml(
                                        expense.category
                                    )}
                                </strong>

                                <small>
                                    ${escapeHtml(
                                        expense.description ||
                                        "No description"
                                    )}
                                </small>

                            </div>

                        </div>

                        <div class="expense-right">

                            <div class="expense-amount">
                                -${formatCurrency(
                                    expense.amount
                                )}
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

                `)
                .join("");

    } catch (error) {

        console.error(
            "Expense error:",
            error
        );

    }

}


/* =========================
   AI SPENDING INSIGHTS
========================= */

async function loadInsights() {

    const insightsContent =
        document.getElementById("insightsContent");

    if (!insightsContent) {
        return;
    }

    try {

        const monthFilter =
            document.getElementById("monthFilter");

        const month =
            monthFilter
                ? monthFilter.value
                : "";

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

        const response =
            await fetch(
                `${API_URL}/api/insights/?month=${encodeURIComponent(month)}`,
                {
                    method: "GET",
                    headers: authHeaders()
                }
            );

        if (response.status === 401) {

            logout();

            showToast(
                "Session expired. Please login again."
            );

            return;
        }

        if (!response.ok) {

            const errorText =
                await response.text();

            throw new Error(
                errorText ||
                `Request failed: ${response.status}`
            );

        }

        const data =
            await response.json();

        if (
            !data.insights ||
            data.insights.length === 0
        ) {

            insightsContent.innerHTML = `
                <div class="insight-item">
                    <div class="insight-icon">📊</div>
                    <h3>No Insights Yet</h3>
                    <p>
                        Add some income or expenses to receive
                        personalized spending insights.
                    </p>
                </div>
            `;

            return;
        }

        insightsContent.innerHTML =
            data.insights
                .map(
                    insight => `

                        <div class="insight-item">

                            <div class="insight-icon">
                                ${insight.icon || "💡"}
                            </div>

                            <h3>
                                ${escapeHtml(
                                    insight.title ||
                                    "Smart Insight"
                                )}
                            </h3>

                            <p>
                                ${escapeHtml(
                                    insight.message ||
                                    ""
                                )}
                            </p>

                        </div>

                    `
                )
                .join("");

    } catch (error) {

        console.error(
            "Insights error:",
            error
        );

        insightsContent.innerHTML = `
            <div class="insight-item">

                <div class="insight-icon">
                    ⚠️
                </div>

                <h3>
                    Unable to Load Insights
                </h3>

                <p>
                    Please check your backend connection
                    and try again.
                </p>

            </div>
        `;

    }

}

/* =========================
   ADD INCOME
========================= */

function setupIncomeForm() {

    const incomeForm =
        document.getElementById("incomeForm");

    if (!incomeForm) {
        return;
    }

    incomeForm.addEventListener(
        "submit",
        async (e) => {

            e.preventDefault();

            const amount =
                Number(
                    document
                        .getElementById("incomeAmount")
                        .value
                );

            if (
                !amount ||
                amount <= 0
            ) {

                showToast(
                    "Please enter a valid income"
                );

                return;

            }

            try {

                const response =
                    await fetch(
                        `${API_URL}/api/income/`,
                        {
                            method: "POST",

                            headers:
                                authHeaders(),

                            body:
                                JSON.stringify({
                                    amount
                                })

                        }
                    );

                const data =
                    await response.json();

                if (!response.ok) {

                    showToast(
                        data.detail ||
                        "Failed to add income"
                    );

                    return;

                }

                incomeForm.reset();

                closeIncomeModal();

                showToast(
                    "Income added successfully 💰"
                );

                await loadDashboard();
                await loadInsights();

            } catch (error) {

                console.error(
                    "Income error:",
                    error
                );

                showToast(
                    "Something went wrong"
                );

            }

        }
    );

}


/* =========================
   ADD EXPENSE
========================= */

function setupExpenseForm() {

    const expenseForm =
        document.getElementById("expenseForm");

    if (!expenseForm) {
        return;
    }

    expenseForm.addEventListener(
        "submit",
        async (e) => {

            e.preventDefault();

            const category =
                document
                    .getElementById("expenseCategory")
                    .value;

            const amount =
                Number(
                    document
                        .getElementById("expenseAmount")
                        .value
                );

            const description =
                document
                    .getElementById("expenseDescription")
                    .value
                    .trim();

            if (
                !category ||
                !amount ||
                amount <= 0
            ) {

                showToast(
                    "Please enter valid expense details"
                );

                return;

            }

            try {

                const response =
                    await fetch(
                        `${API_URL}/api/expenses/`,
                        {
                            method: "POST",

                            headers:
                                authHeaders(),

                            body:
                                JSON.stringify({
                                    category,
                                    amount,
                                    description
                                })

                        }
                    );

                const data =
                    await response.json();

                if (!response.ok) {

                    showToast(
                        data.detail ||
                        "Failed to add expense"
                    );

                    return;

                }

                expenseForm.reset();

                closeExpenseModal();

                showToast(
                    "Expense added successfully"
                );

                await loadDashboard();
                await loadExpenses();
                await loadInsights();

            } catch (error) {

                console.error(
                    "Add expense error:",
                    error
                );

                showToast(
                    "Something went wrong"
                );

            }

        }
    );

}


/* =========================
   EDIT EXPENSE
========================= */

function setupEditExpenseForm() {

    const editExpenseForm =
        document.getElementById(
            "editExpenseForm"
        );

    if (!editExpenseForm) {
        return;
    }

    editExpenseForm.addEventListener(
        "submit",
        async (e) => {

            e.preventDefault();

            if (
                editingExpenseId === null
            ) {

                showToast(
                    "No expense selected"
                );

                return;

            }

            const category =
                document
                    .getElementById(
                        "editExpenseCategory"
                    )
                    .value;

            const amount =
                Number(
                    document
                        .getElementById(
                            "editExpenseAmount"
                        )
                        .value
                );

            const description =
                document
                    .getElementById(
                        "editExpenseDescription"
                    )
                    .value
                    .trim();

            if (
                !category ||
                !amount ||
                amount <= 0
            ) {

                showToast(
                    "Please enter valid expense details"
                );

                return;

            }

            try {

                const response =
                    await fetch(
                        `${API_URL}/api/expenses/${editingExpenseId}`,
                        {
                            method: "PUT",

                            headers:
                                authHeaders(),

                            body:
                                JSON.stringify({
                                    category,
                                    amount,
                                    description
                                })

                        }
                    );

                const data =
                    await response.json();

                if (!response.ok) {

                    showToast(
                        data.detail ||
                        "Failed to update expense"
                    );

                    return;

                }

                closeEditExpenseModal();

                showToast(
                    "Expense updated successfully ✨"
                );

                await loadDashboard();
                await loadExpenses();
                await loadInsights();

            } catch (error) {

                console.error(
                    "Update expense error:",
                    error
                );

                showToast(
                    "Something went wrong"
                );

            }

        }
    );

}


/* =========================
   DELETE EXPENSE
========================= */

async function deleteExpense(id) {

    const confirmed =
        confirm(
            "Delete this expense?"
        );

    if (!confirmed) {
        return;
    }

    try {

        const response =
            await fetch(
                `${API_URL}/api/expenses/${id}`,
                {
                    method: "DELETE",

                    headers:
                        authHeaders()
                }
            );

        const data =
            await response
                .json()
                .catch(() => ({}));

        if (!response.ok) {

            showToast(
                data.detail ||
                "Failed to delete expense"
            );

            return;

        }

        showToast(
            "Expense deleted"
        );

        await loadDashboard();
        await loadExpenses();
        await loadInsights();

    } catch (error) {

        console.error(
            "Delete expense error:",
            error
        );

        showToast(
            "Something went wrong"
        );

    }

}


/* =========================
   DASHBOARD CHART
========================= */

function updateChart(categories) {

    const canvas =
        document.getElementById(
            "expenseChart"
        );

    if (!canvas) {
        return;
    }

    if (expenseChart) {

        expenseChart.destroy();

    }

    if (
        !categories ||
        categories.length === 0
    ) {

        expenseChart =
            new Chart(
                canvas,
                {
                    type: "doughnut",

                    data: {

                        labels: [
                            "No Expenses"
                        ],

                        datasets: [
                            {
                                data: [1],

                                backgroundColor: [
                                    "rgba(255,255,255,0.08)"
                                ],

                                borderWidth: 0
                            }
                        ]

                    },

                    options: {

                        responsive: true,

                        maintainAspectRatio: false,

                        cutout: "72%",

                        plugins: {

                            legend: {
                                display: false
                            }

                        }

                    }

                }
            );

        return;

    }

    expenseChart =
        new Chart(
            canvas,
            {

                type: "doughnut",

                data: {

                    labels:
                        categories.map(
                            item => item.category
                        ),

                    datasets: [
                        {

                            data:
                                categories.map(
                                    item =>
                                        Number(item.amount) || 0
                                ),

                            backgroundColor: [
                                "#6d7cff",
                                "#a16dff",
                                "#39d98a",
                                "#ffb547",
                                "#ff6b81",
                                "#36c5f0",
                                "#9aa4ff",
                                "#c77dff"
                            ],

                            borderWidth: 0,

                            spacing: 4

                        }
                    ]

                },

                options: {

                    responsive: true,

                    maintainAspectRatio: false,

                    cutout: "72%",

                    plugins: {

                        legend: {

                            position: "bottom",

                            labels: {

                                color: "#aab1c5",

                                padding: 18,

                                usePointStyle: true

                            }

                        }

                    }

                }

            }
        );

}


/* =========================
   ANALYTICS PAGE
========================= */

function showAnalytics() {

    const dashboardPage =
        document.getElementById("dashboardPage");

    const analyticsPage =
        document.getElementById("analyticsPage");

    const transactionsPage =
        document.getElementById("transactionsPage");


    // Hide all pages first
    dashboardPage.classList.add("hidden");

    analyticsPage.classList.add("hidden");

    if (transactionsPage) {
        transactionsPage.classList.add("hidden");
    }


    // Show only Analytics
    analyticsPage.classList.remove("hidden");


    // Navigation active state
    document.querySelectorAll(".nav-item").forEach(item => {
        item.classList.remove("active");
    });

    document
        .getElementById("analyticsNav")
        .classList.add("active");


    // Load analytics
    loadAnalytics();
}

/* =========================================================
   TRANSACTIONS PAGE
========================================================= */

let transactionsData = [];

let currentTransactionFilter = "all";


/* =========================
   SHOW TRANSACTIONS
========================= */

function showTransactions() {

    const dashboardPage =
        document.getElementById("dashboardPage");

    const analyticsPage =
        document.getElementById("analyticsPage");

    const transactionsPage =
        document.getElementById("transactionsPage");


    // Hide other pages
    dashboardPage.classList.add("hidden");

    analyticsPage.classList.add("hidden");


    // Show transactions
    transactionsPage.classList.remove("hidden");


    // Navigation active state
    document.querySelectorAll(".nav-item").forEach(item => {
        item.classList.remove("active");
    });

    document
        .getElementById("transactionsNav")
        .classList.add("active");


    // Load transactions
    loadTransactions();
}


/* =========================
   LOAD TRANSACTIONS
========================= */

async function loadTransactions() {

    try {

        const monthFilter =
            document.getElementById(
                "monthFilter"
            );


        const selectedMonth =
            monthFilter
                ? monthFilter.value
                : "";


        let expenseUrl =
            `${API_URL}/api/expenses/`;


        let incomeUrl =
            `${API_URL}/api/income/`;


        if (selectedMonth) {

            const monthParam =
                `month=${encodeURIComponent(
                    selectedMonth
                )}`;


            expenseUrl +=
                `?${monthParam}`;


            incomeUrl +=
                `?${monthParam}`;

        }


        const results =
            await Promise.allSettled(
                [

                    fetch(
                        expenseUrl,
                        {
                            headers:
                                authHeaders()
                        }
                    ),

                    fetch(
                        incomeUrl,
                        {
                            headers:
                                authHeaders()
                        }
                    )

                ]
            );


        let expenses = [];

        let incomes = [];


        /* LOAD EXPENSES */

        if (
            results[0].status ===
            "fulfilled"
        ) {

            const response =
                results[0].value;


            if (response.ok) {

                const data =
                    await response.json();


                expenses =
                    Array.isArray(data)
                        ? data.map(
                            expense => ({

                                ...expense,

                                transactionType:
                                    "expense"

                            })
                        )
                        : [];

            }

        }


        /* LOAD INCOME */

        if (
            results[1].status ===
            "fulfilled"
        ) {

            const response =
                results[1].value;


            if (response.ok) {

                const data =
                    await response.json();


                incomes =
                    Array.isArray(data)
                        ? data.map(
                            income => ({

                                ...income,

                                transactionType:
                                    "income"

                            })
                        )
                        : [];

            }

        }


        transactionsData =
            [
                ...incomes,
                ...expenses
            ];


        transactionsData.sort(
            (a, b) => {

                const dateA =
                    new Date(
                        a.created_at ||
                        a.date ||
                        0
                    );


                const dateB =
                    new Date(
                        b.created_at ||
                        b.date ||
                        0
                    );


                return (
                    dateB -
                    dateA
                );

            }
        );


        updateTransactionSummary();

        renderTransactions();

    } catch (error) {

        console.error(
            "Transaction loading error:",
            error
        );


        showToast(
            "Failed to load transactions"
        );

    }

}


/* =========================
   UPDATE SUMMARY
========================= */

function updateTransactionSummary() {

    const totalIncome =
        transactionsData
            .filter(
                transaction =>
                    transaction.transactionType ===
                    "income"
            )
            .reduce(
                (
                    total,
                    transaction
                ) => {

                    return (
                        total +
                        Number(
                            transaction.amount ||
                            0
                        )
                    );

                },
                0
            );


    const totalExpenses =
        transactionsData
            .filter(
                transaction =>
                    transaction.transactionType ===
                    "expense"
            )
            .reduce(
                (
                    total,
                    transaction
                ) => {

                    return (
                        total +
                        Number(
                            transaction.amount ||
                            0
                        )
                    );

                },
                0
            );


    const balance =
        totalIncome -
        totalExpenses;


    setText(
        "transactionTotalIncome",
        formatCurrency(
            totalIncome
        )
    );


    setText(
        "transactionTotalExpenses",
        formatCurrency(
            totalExpenses
        )
    );


    setText(
        "transactionBalance",
        formatCurrency(
            balance
        )
    );

}


/* =========================
   FILTER TRANSACTIONS
========================= */

function filterTransactions(
    filter
) {

    currentTransactionFilter =
        filter;


    document
        .querySelectorAll(
            ".transaction-tab"
        )
        .forEach(
            button => {

                button.classList.remove(
                    "active"
                );


                if (
                    button.dataset.filter ===
                    filter
                ) {

                    button.classList.add(
                        "active"
                    );

                }

            }
        );


    renderTransactions();

}


/* =========================
   SEARCH TRANSACTIONS
========================= */

function searchTransactions() {

    renderTransactions();

}


/* =========================
   RENDER TRANSACTIONS
========================= */

function renderTransactions() {

    const container =
        document.getElementById(
            "transactionsList"
        );


    const countElement =
        document.getElementById(
            "transactionCount"
        );


    const searchInput =
        document.getElementById(
            "transactionSearch"
        );


    if (!container) {

        return;

    }


    const searchTerm =
        searchInput
            ? searchInput.value
                .toLowerCase()
                .trim()
            : "";


    let filteredTransactions =
        transactionsData.filter(
            transaction => {


                /* TYPE FILTER */

                if (
                    currentTransactionFilter !==
                    "all" &&

                    transaction.transactionType !==
                    currentTransactionFilter
                ) {

                    return false;

                }


                /* SEARCH FILTER */

                const searchableText =
                    [

                        transaction.category,
                        transaction.description,
                        transaction.source,
                        transaction.name,
                        transaction.transactionType

                    ]
                        .filter(Boolean)
                        .join(" ")
                        .toLowerCase();


                return searchableText.includes(
                    searchTerm
                );

            }
        );


    if (countElement) {

        countElement.textContent =
            `${filteredTransactions.length} transaction${
                filteredTransactions.length === 1
                    ? ""
                    : "s"
            }`;

    }


    if (
        !filteredTransactions.length
    ) {

        container.innerHTML = `

            <div class="empty-state">

                <div>
                    ◌
                </div>

                <p>
                    No transactions found
                </p>

            </div>

        `;


        return;

    }


    container.innerHTML =
        filteredTransactions
            .map(
                transaction => {


                    const isIncome =
                        transaction.transactionType ===
                        "income";


                    const title =
                        isIncome
                            ? (
                                transaction.source ||
                                transaction.name ||
                                "Income"
                            )
                            : (
                                transaction.category ||
                                "Expense"
                            );


                    const description =
                        isIncome
                            ? (
                                transaction.description ||
                                "Income added"
                            )
                            : (
                                transaction.description ||
                                "No description"
                            );


                    const date =
                        formatTransactionDate(
                            transaction.created_at ||
                            transaction.date
                        );


                    const amount =
                        Number(
                            transaction.amount ||
                            0
                        );


                    return `

                        <div class="transaction-item">

                            <div class="transaction-item-left">

                                <div
                                    class="
                                        transaction-type-icon
                                        ${
                                            isIncome
                                                ? "income"
                                                : "expense"
                                        }
                                    "
                                >

                                    ${
                                        isIncome
                                            ? "↗"
                                            : getCategoryIcon(
                                                transaction.category
                                            )
                                    }

                                </div>


                                <div class="transaction-info">

                                    <h3>
                                        ${escapeHtml(
                                            String(title)
                                        )}
                                    </h3>


                                    <p>
                                        ${escapeHtml(
                                            String(description)
                                        )}
                                    </p>

                                </div>

                            </div>


                            <div class="transaction-item-right">

                                <span class="transaction-date">

                                    ${escapeHtml(
                                        date
                                    )}

                                </span>


                                <strong
                                    class="
                                        transaction-amount
                                        ${
                                            isIncome
                                                ? "income"
                                                : "expense"
                                        }
                                    "
                                >

                                    ${
                                        isIncome
                                            ? "+"
                                            : "-"
                                    }${formatCurrency(
                                        amount
                                    )}

                                </strong>


                                ${
                                    isIncome
                                        ? ""
                                        : `

                                            <div class="transaction-actions">

                                                <button
                                                    type="button"
                                                    class="
                                                        transaction-action-btn
                                                        transaction-edit-btn
                                                    "
                                                    onclick="
                                                        openEditExpense(
                                                            ${transaction.id}
                                                        )
                                                    "
                                                >
                                                    Edit
                                                </button>


                                                <button
                                                    type="button"
                                                    class="
                                                        transaction-action-btn
                                                        transaction-delete-btn
                                                    "
                                                    onclick="
                                                        deleteExpense(
                                                            ${transaction.id}
                                                        )
                                                    "
                                                >
                                                    Delete
                                                </button>

                                            </div>

                                        `
                                }

                            </div>

                        </div>

                    `;

                }
            )
            .join("");

}


/* =========================
   FORMAT TRANSACTION DATE
========================= */

function formatTransactionDate(
    value
) {

    if (!value) {

        return "Recently";

    }


    const date =
        new Date(value);


    if (
        Number.isNaN(
            date.getTime()
        )
    ) {

        return "Recently";

    }


    return date.toLocaleDateString(
        "en-IN",
        {

            day:
                "numeric",

            month:
                "short",

            year:
                "numeric"

        }
    );

}


/* =========================================================
   UPDATED DASHBOARD NAVIGATION
========================================================= */

function showDashboard() {

    const dashboardPage =
        document.getElementById("dashboardPage");

    const analyticsPage =
        document.getElementById("analyticsPage");

    const transactionsPage =
        document.getElementById("transactionsPage");


    // Hide other pages
    analyticsPage.classList.add("hidden");

    if (transactionsPage) {
        transactionsPage.classList.add("hidden");
    }


    // Show dashboard
    dashboardPage.classList.remove("hidden");


    // Navigation active state
    document.querySelectorAll(".nav-item").forEach(item => {
        item.classList.remove("active");
    });

    document
        .getElementById("dashboardNav")
        .classList.add("active");


    loadDashboard();
}



/* =========================
   LOAD ANALYTICS
========================= */

async function loadAnalytics() {

    try {

        const monthFilter =
            document.getElementById(
                "monthFilter"
            );

        let url =`${API_URL}/api/analytics/`;

        if (
            monthFilter &&
            monthFilter.value
        ) {

            url +=
                `?month=${encodeURIComponent(
                    monthFilter.value
                )}`;

        }

        const response =
            await fetch(
                url,
                {
                    headers:
                        authHeaders()
                }
            );

        if (response.status === 401) {

            logout();

            showToast(
                "Session expired. Please login again."
            );

            return;

        }

        const data =
            await response.json();

        if (!response.ok) {

            showToast(
                data.detail ||
                "Failed to load analytics"
            );

            return;

        }

        setText(
            "analyticsTransactions",
            data.total_transactions ?? 0
        );

        setText(
            "analyticsIncomeCount",
            data.income_transactions ?? 0
        );

        setText(
            "analyticsExpenseCount",
            data.expense_transactions ?? 0
        );

        const highestCategory =
            data.highest_spending_category;

        setText(
            "highestCategory",
            highestCategory?.category || "—"
        );

        setText(
            "highestCategoryAmount",

            highestCategory
                ? formatCurrency(
                    highestCategory.amount
                )
                : "No expenses yet"
        );

        setText(
            "analyticsTotalIncome",
            formatCurrency(
                data.total_income
            )
        );

        setText(
            "analyticsTotalExpenses",
            formatCurrency(
                data.total_expenses
            )
        );

        setText(
            "analyticsSavings",
            formatCurrency(
                data.savings
            )
        );

        updateIncomeExpenseChart(
            data.monthly_income || [],
            data.monthly_expenses || []
        );

        updateCategoryAnalyticsChart(
            data.expense_categories || []
        );

    } catch (error) {

        console.error(
            "Analytics error:",
            error
        );

        showToast(
            "Cannot connect to analytics"
        );

    }

}


/* =========================
   INCOME VS EXPENSE CHART
========================= */

function updateIncomeExpenseChart(
    monthlyIncome,
    monthlyExpenses
) {

    const canvas =
        document.getElementById(
            "incomeExpenseChart"
        );

    if (!canvas) {
        return;
    }

    if (incomeExpenseChart) {

        incomeExpenseChart.destroy();

    }

    const labels = [
        ...monthlyIncome.map(
            item => item.month
        ),

        ...monthlyExpenses.map(
            item => item.month
        )
    ];

    const uniqueLabels =
        [...new Set(labels)].sort();

    const incomeValues =
        uniqueLabels.map(month => {

            const item =
                monthlyIncome.find(
                    value =>
                        value.month === month
                );

            return item
                ? Number(item.amount) || 0
                : 0;

        });

    const expenseValues =
        uniqueLabels.map(month => {

            const item =
                monthlyExpenses.find(
                    value =>
                        value.month === month
                );

            return item
                ? Number(item.amount) || 0
                : 0;

        });

    incomeExpenseChart =
        new Chart(
            canvas,
            {

                type: "bar",

                data: {

                    labels:
                        uniqueLabels.length
                            ? uniqueLabels
                            : ["No Data"],

                    datasets: [

                        {

                            label: "Income",

                            data:
                                uniqueLabels.length
                                    ? incomeValues
                                    : [0],

                            backgroundColor:
                                "rgba(57, 217, 138, 0.75)",

                            borderRadius: 8

                        },

                        {

                            label: "Expenses",

                            data:
                                uniqueLabels.length
                                    ? expenseValues
                                    : [0],

                            backgroundColor:
                                "rgba(255, 107, 129, 0.75)",

                            borderRadius: 8

                        }

                    ]

                },

                options: {

                    responsive: true,

                    maintainAspectRatio: false,

                    plugins: {

                        legend: {

                            labels: {

                                color:
                                    "#aab1c5"

                            }

                        }

                    },

                    scales: {

                        x: {

                            ticks: {

                                color:
                                    "#9ba3bd"

                            },

                            grid: {

                                display:
                                    false

                            }

                        },

                        y: {

                            beginAtZero:
                                true,

                            ticks: {

                                color:
                                    "#9ba3bd"

                            },

                            grid: {

                                color:
                                    "rgba(255,255,255,0.05)"

                            }

                        }

                    }

                }

            }
        );

}


/* =========================
   CATEGORY ANALYTICS CHART
========================= */

function updateCategoryAnalyticsChart(
    categories
) {

    const canvas =
        document.getElementById(
            "categoryAnalyticsChart"
        );

    if (!canvas) {
        return;
    }

    if (categoryAnalyticsChart) {

        categoryAnalyticsChart.destroy();

    }

    const hasData =
        categories &&
        categories.length > 0;

    categoryAnalyticsChart =
        new Chart(
            canvas,
            {

                type: "doughnut",

                data: {

                    labels:
                        hasData
                            ? categories.map(
                                item => item.category
                            )
                            : ["No Expenses"],

                    datasets: [
                        {

                            data:
                                hasData
                                    ? categories.map(
                                        item =>
                                            Number(item.amount) || 0
                                    )
                                    : [1],

                            backgroundColor:
                                hasData
                                    ? [
                                        "#6d7cff",
                                        "#a16dff",
                                        "#39d98a",
                                        "#ffb547",
                                        "#ff6b81",
                                        "#36c5f0",
                                        "#9aa4ff",
                                        "#c77dff"
                                    ]
                                    : [
                                        "rgba(255,255,255,0.08)"
                                    ],

                            borderWidth: 0,

                            spacing:
                                hasData ? 4 : 0

                        }
                    ]

                },

                options: {

                    responsive: true,

                    maintainAspectRatio: false,

                    cutout: "68%",

                    plugins: {

                        legend: {

                            display:
                                hasData,

                            position:
                                "bottom",

                            labels: {

                                color:
                                    "#aab1c5",

                                padding:
                                    15,

                                usePointStyle:
                                    true

                            }

                        }

                    }

                }

            }
        );

}


/* =========================
   MODALS
========================= */

function openIncomeModal() {

    document
        .getElementById("incomeModal")
        ?.classList.remove("hidden");

}


function closeIncomeModal() {

    document
        .getElementById("incomeModal")
        ?.classList.add("hidden");

}


function openExpenseModal() {

    document
        .getElementById("expenseModal")
        ?.classList.remove("hidden");

}


function closeExpenseModal() {

    document
        .getElementById("expenseModal")
        ?.classList.add("hidden");

}


function openEditExpense(expenseId) {

    const expense =
        expensesData.find(
            item =>
                Number(item.id) === Number(expenseId)
        );

    if (!expense) {

        showToast(
            "Expense not found"
        );

        return;

    }

    editingExpenseId =
        expenseId;

    document
        .getElementById(
            "editExpenseCategory"
        )
        .value =
            expense.category;

    document
        .getElementById(
            "editExpenseAmount"
        )
        .value =
            expense.amount;

    document
        .getElementById(
            "editExpenseDescription"
        )
        .value =
            expense.description || "";

    document
        .getElementById(
            "editExpenseModal"
        )
        ?.classList.remove("hidden");

}


function closeEditExpenseModal() {

    document
        .getElementById(
            "editExpenseModal"
        )
        ?.classList.add("hidden");

    editingExpenseId =
        null;

}


/* =========================
   LOGOUT
========================= */

function logout() {

    localStorage.removeItem(
        "smartbudget_token"
    );

    localStorage.removeItem(
        "smartbudget_user"
    );

    token = null;

    currentUser = null;

    expensesData = [];

    editingExpenseId = null;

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

    document
        .getElementById("app")
        ?.classList.add("hidden");

    document
        .getElementById("authPage")
        ?.classList.remove("hidden");

    showLogin();

}


/* =========================
   UTILITIES
========================= */

function setText(id, value) {

    const element =
        document.getElementById(id);

    if (element) {

        element.textContent =
            value;

    }

}


function formatCurrency(amount) {

    return new Intl.NumberFormat(
        "en-IN",
        {

            style:
                "currency",

            currency:
                "INR",

            maximumFractionDigits:
                0

        }
    ).format(
        Number(amount) || 0
    );

}


function getCategoryIcon(category) {

    const icons = {

        Food: "🍔",
        food: "🍔",

        Travel: "🚕",
        travel: "🚕",

        Shopping: "🛍️",
        shopping: "🛍️",

        Bills: "📄",
        bills: "📄",

        Education: "📚",
        education: "📚",

        Entertainment: "🎬",
        entertainment: "🎬",

        Health: "💊",
        health: "💊",

        Other: "📦",
        other: "📦"

    };

    return icons[category] ||
        "💸";

}


function updateDate() {

    const element =
        document.getElementById(
            "currentDate"
        );

    if (!element) {
        return;
    }

    element.textContent =
        new Date()
            .toLocaleDateString(
                "en-IN",
                {

                    day:
                        "numeric",

                    month:
                        "short",

                    year:
                        "numeric"

                }
            );

}


function updateGreeting() {

    const element =
        document.getElementById(
            "greeting"
        );

    if (!element) {
        return;
    }

    const hour =
        new Date()
            .getHours();

    let greeting =
        "Morning";

    if (
        hour >= 12 &&
        hour < 17
    ) {

        greeting =
            "Afternoon";

    }

    else if (
        hour >= 17
    ) {

        greeting =
            "Evening";

    }

    element.textContent =
        greeting;

}


function escapeHtml(text) {

    const div =
        document.createElement("div");

    div.textContent =
        text ?? "";

    return div.innerHTML;

}


function showToast(message) {

    const toast =
        document.getElementById("toast");

    const toastMessage =
        document.getElementById(
            "toastMessage"
        );

    if (
        !toast ||
        !toastMessage
    ) {

        alert(message);

        return;

    }

    toastMessage.textContent =
        message;

    toast.classList.add("show");

    setTimeout(
        () => {

            toast.classList.remove(
                "show"
            );

        },
        3000
    );

}

