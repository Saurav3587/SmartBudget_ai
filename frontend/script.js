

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
let monthlyComparisonChart = null;
let selectedRiskProfile = "balanced";
let editingExpenseId = null;
let expensesData = [];
let watchlistData = [];
let assetSearchTimer = null;
let marketSearchResults = [];

let selectedAsset = null;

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
            await loadWatchlist();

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
   SHOW SMART INVEST
========================= */

function showSmartInvest() {

    const dashboardPage =
        document.getElementById("dashboardPage");

    const analyticsPage =
        document.getElementById("analyticsPage");

    const transactionsPage =
        document.getElementById("transactionsPage");

    const smartInvestPage =
        document.getElementById("smartInvestPage");


    // Hide all other pages
    if (dashboardPage) {
        dashboardPage.classList.add("hidden");
    }

    if (analyticsPage) {
        analyticsPage.classList.add("hidden");
    }

    if (transactionsPage) {
        transactionsPage.classList.add("hidden");
    }


    // Show Smart Invest
    if (smartInvestPage) {
        smartInvestPage.classList.remove("hidden");
    }


    // Navigation active state
    document
        .querySelectorAll(".nav-item")
        .forEach(item => {
            item.classList.remove("active");
        });


    document
        .getElementById("smartInvestNav")
        ?.classList.add("active");


    loadSmartInvest();
}
/* =========================================================
   SMART INVEST WATCHLIST
========================================================= */


/* =========================
   LOAD WATCHLIST
========================= */

async function loadWatchlist() {

    try {

        const response = await fetch(
            `${API_URL}/api/watchlist/`,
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


        const data = await response.json();


        if (!response.ok) {

            showToast(
                data.detail ||
                "Failed to load watchlist"
            );

            return;
        }


        watchlistData =
            Array.isArray(data)
                ? data
                : [];


        renderWatchlist();
        await loadWatchlistMarketData();

    } catch (error) {

        console.error(
            "Watchlist loading error:",
            error
        );

        showToast(
            "Unable to load watchlist"
        );

    }

}

/* =========================================================
   MARKET ASSET SEARCH
========================================================= */
/* =========================
   HANDLE SEARCH INPUT
========================= */

function handleAssetSearch() {

    const input =
        document.getElementById("watchlistAssetName");

    const query =
        input ? input.value.trim() : "";

    clearTimeout(assetSearchTimer);

    if (query.length < 2) {

        hideAssetSearchResults();

        return;
    }

    assetSearchTimer = setTimeout(() => {

        searchMarketAssets(query);

    }, 400);

}


/* =========================
   SEARCH MARKET
========================= */

async function searchMarketAssets(query) {

    const container =
        document.getElementById("assetSearchResults");

    if (!container) {
        return;
    }

    container.classList.remove("hidden");

    container.innerHTML = `
        <div class="asset-search-loading">
            Searching...
        </div>
    `;

    try {

        const response = await fetch(
            `${API_URL}/api/market/search?q=${encodeURIComponent(query)}`,
            {
                method: "GET",
                headers: authHeaders()
            }
        );

        const data = await response.json();

        console.log(
            "Market search response:",
            data
        );

        if (!response.ok) {

            throw new Error(
                data.detail ||
                "Unable to search assets"
            );

        }

        marketSearchResults =
            Array.isArray(data)
                ? data
                : [];

        renderAssetSearchResults();

    } catch (error) {

        console.error(
            "Asset search error:",
            error
        );

        marketSearchResults = [];

        container.innerHTML = `
            <div class="asset-search-empty">
                ${escapeHtml(
                    error.message ||
                    "Unable to search assets"
                )}
            </div>
        `;

    }

}


/* =========================
   RENDER RESULTS
========================= */

function renderAssetSearchResults() {

    const container =
        document.getElementById("assetSearchResults");

    if (!container) {
        return;
    }

    if (!marketSearchResults.length) {

        container.innerHTML = `
            <div class="asset-search-empty">
                No assets found
            </div>
        `;

        return;
    }

    container.innerHTML =
        marketSearchResults
            .map((item, index) => `

                <button
                    type="button"
                    class="asset-search-result"
                    onclick="selectAssetSearchResult(${index})"
                >

                    <div class="asset-result-main">

                        <strong>
                            ${escapeHtml(item.symbol || "")}
                        </strong>

                        <span>
                            ${escapeHtml(item.name || "")}
                        </span>

                    </div>

                    <div class="asset-result-meta">

                        <span>
                            ${escapeHtml(item.exchange || "Market")}
                        </span>

                        <span>
                            ${escapeHtml(item.type || "")}
                        </span>

                    </div>

                </button>

            `)
            .join("");

}


/* =========================
   SELECT SEARCH RESULT
========================= */

function selectAssetSearchResult(index) {

    const asset =
        marketSearchResults[index];

    if (!asset) {
        return;
    }

    const nameInput =
        document.getElementById(
            "watchlistAssetName"
        );

    const symbolInput =
        document.getElementById(
            "watchlistAssetSymbol"
        );

    const typeInput =
        document.getElementById(
            "watchlistAssetType"
        );


    if (nameInput) {

        nameInput.value =
            asset.name;

    }


    if (symbolInput) {

        symbolInput.value =
            asset.symbol;

    }


    if (typeInput) {

        typeInput.value =
            "Stock";

    }


    hideAssetSearchResults();

}


/* =========================
   HIDE RESULTS
========================= */

function hideAssetSearchResults() {

    const container =
        document.getElementById("assetSearchResults");

    if (!container) {
        return;
    }

    container.classList.add("hidden");

    container.innerHTML = "";

}

/* =========================
   ADD WATCHLIST ITEM
========================= */

async function addWatchlistItem() {

    const nameInput =
        document.getElementById(
            "watchlistAssetName"
        );

    const symbolInput =
        document.getElementById(
            "watchlistAssetSymbol"
        );

    const typeInput =
        document.getElementById(
            "watchlistAssetType"
        );


    const assetName =
        nameInput
            ? nameInput.value.trim()
            : "";

    const assetSymbol =
        symbolInput
            ? symbolInput.value.trim()
            : "";

    const assetType =
        typeInput
            ? typeInput.value
            : "Stock";


    if (!assetName) {

        showToast(
            "Please search for an asset"
        );

        return;
    }


    if (!assetSymbol) {

        showToast(
            "Please select an asset from the search results"
        );

        return;
    }

    console.log("ADDING WATCHLIST:", {
    assetName,
    assetSymbol,
    assetType
});


    try {

        const response = await fetch(
            `${API_URL}/api/watchlist/`,
            {
                method: "POST",

                headers:
                    authHeaders(),

                body:
                    JSON.stringify({

                        asset_name:
                            assetName,

                        asset_symbol:
                            assetSymbol,

                        asset_type:
                            assetType

                    })
            }
        );


        const data =
            await response.json();


        if (response.status === 401) {

            logout();

            showToast(
                "Session expired. Please login again."
            );

            return;
        }


        if (!response.ok) {

            showToast(
                data.detail ||
                "Failed to add asset"
            );

            return;
        }


        nameInput.value = "";

        if (symbolInput) {
            symbolInput.value = "";
        }


        showToast(
            "Added to watchlist ⭐"
        );


        await loadWatchlist();


    } catch (error) {

        console.error(
            "Add watchlist error:",
            error
        );

        showToast(
            "Unable to add asset"
        );

    }

}


/* =========================
   REMOVE WATCHLIST ITEM
========================= */

async function removeWatchlistItem(id) {

    try {

        const response = await fetch(
            `${API_URL}/api/watchlist/${id}`,
            {
                method: "DELETE",
                headers: authHeaders()
            }
        );


        const data =
            await response
                .json()
                .catch(() => ({}));


        if (response.status === 401) {

            logout();

            showToast(
                "Session expired. Please login again."
            );

            return;
        }


        if (!response.ok) {

            showToast(
                data.detail ||
                "Failed to remove asset"
            );

            return;
        }


        showToast(
            "Removed from watchlist"
        );


        await loadWatchlist();

    } catch (error) {

        console.error(
            "Remove watchlist error:",
            error
        );

        showToast(
            "Unable to remove asset"
        );

    }

}


/* =========================
   RENDER WATCHLIST
========================= */

function renderWatchlist() {

    const container =
        document.getElementById(
            "watchlistContainer"
        );


    if (!container) {
        return;
    }


    if (!watchlistData.length) {

        container.innerHTML = `

            <div class="watchlist-empty">

                <div>☆</div>

                <h3>
                    Your watchlist is empty
                </h3>

                <p>
                    Add an asset above to start tracking it.
                </p>

            </div>

        `;

        return;
    }


    container.innerHTML =
        watchlistData
            .map(item => `

                <div
                    class="watchlist-item"
                    id="watchlistItem-${item.id}"
                >

                    <div class="watchlist-item-left">

                        <div class="watchlist-icon">

                            ${getWatchlistIcon(
                                item.asset_type
                            )}

                        </div>


                        <div class="watchlist-main-info">

                            <h3>
                                ${escapeHtml(
    item.asset_symbol ||
    item.asset_name
)}
                            </h3>

                            <p>
                                ${escapeHtml(
                                    item.asset_type
                                )}
                            </p>

                            <span
                                class="watchlist-symbol"
                                id="watchlistSymbol-${item.id}"
                            >
                                ${escapeHtml(
                                    item.asset_name
                                )}
                            </span>

                        </div>

                    </div>


                    <div class="watchlist-market-info">

                        <strong
                            class="watchlist-price"
                            id="watchlistPrice-${item.id}"
                        >
                            Loading...
                        </strong>

                        <span
                            class="watchlist-change"
                            id="watchlistChange-${item.id}"
                        >
                            Fetching market data
                        </span>

                        <small
                            class="watchlist-exchange"
                            id="watchlistExchange-${item.id}"
                        >
                            —
                        </small>

                    </div>


                    <button
                        type="button"
                        class="watchlist-remove-btn"
                        onclick="removeWatchlistItem(${item.id})"
                    >
                        Remove
                    </button>

                </div>

            `)
            .join("");

}

/* =========================
   LOAD WATCHLIST MARKET DATA
========================= */

async function loadWatchlistMarketData() {

    if (!watchlistData.length) {
        return;
    }


    const requests =
        watchlistData.map(
            item =>
                loadSingleWatchlistQuote(item)
        );


    await Promise.allSettled(
        requests
    );

}

/* =========================
   LOAD SINGLE MARKET QUOTE
========================= */

async function loadSingleWatchlistQuote(item) {

    const priceElement =
        document.getElementById(
            `watchlistPrice-${item.id}`
        );

    const changeElement =
        document.getElementById(
            `watchlistChange-${item.id}`
        );

    const exchangeElement =
        document.getElementById(
            `watchlistExchange-${item.id}`
        );

    const symbolElement =
        document.getElementById(
            `watchlistSymbol-${item.id}`
        );

    try {

        const response =
    await fetch(
        `${API_URL}/api/market/quote?symbol=${encodeURIComponent(
            item.asset_symbol
        )}`,
        {
            headers:
                authHeaders()
        }
    );

        const data =
            await response.json();

        if (!response.ok) {

            throw new Error(
                data.detail ||
                "Market data unavailable"
            );

        }


        if (symbolElement) {

            symbolElement.textContent =
                data.symbol ||
                item.asset_name;

        }


        if (priceElement) {

            priceElement.textContent =
                Number(
                    data.price || 0
                ).toLocaleString(
                    "en-IN",
                    {
                        maximumFractionDigits: 2
                    }
                );

        }


        if (changeElement) {

            const change =
                Number(
                    data.change || 0
                );

            const percent =
                Number(
                    data.change_percent || 0
                );

            const sign =
                change > 0
                    ? "+"
                    : "";

            changeElement.textContent =
                `${sign}${change.toFixed(2)} (${sign}${percent.toFixed(2)}%)`;

            changeElement.classList.remove(
                "positive",
                "negative",
                "neutral"
            );

            if (change > 0) {

                changeElement.classList.add(
                    "positive"
                );

            } else if (change < 0) {

                changeElement.classList.add(
                    "negative"
                );

            } else {

                changeElement.classList.add(
                    "neutral"
                );

            }

        }


        if (exchangeElement) {

            exchangeElement.textContent =
                data.name ||
                data.symbol ||
                "Market";

        }

    } catch (error) {

        console.error(
            `Quote error for ${item.asset_name}:`,
            error
        );

        if (priceElement) {

            priceElement.textContent =
                "Unavailable";

        }

        if (changeElement) {

            changeElement.textContent =
                "Check market data";

        }

    }

}

function formatMarketPrice(
    value,
    currency
) {

    const amount =
        Number(value || 0);


    if (
        currency === "INR"
    ) {

        return new Intl.NumberFormat(
            "en-IN",
            {
                style: "currency",
                currency: "INR",
                maximumFractionDigits: 2
            }
        ).format(amount);

    }


    if (
        currency === "USD"
    ) {

        return new Intl.NumberFormat(
            "en-US",
            {
                style: "currency",
                currency: "USD",
                maximumFractionDigits: 2
            }
        ).format(amount);

    }


    return `${amount.toLocaleString()} ${currency || ""}`;

}


function formatMarketNumber(value) {

    return Number(
        value || 0
    ).toLocaleString(
        "en-IN",
        {
            maximumFractionDigits: 2
        }
    );

}

/* =========================
   WATCHLIST ICON
========================= */

function getWatchlistIcon(type) {

    const icons = {

        Stock: "📈",

        ETF: "📊",

        "Mutual Fund": "💼",

        Gold: "🪙",

        Index: "📉",

        Other: "◆"

    };


    return icons[type] || "◆";

}
/* =========================
   LOAD SMART INVEST
========================= */

async function loadSmartInvest() {

    try {

        const monthFilter =
            document.getElementById("monthFilter");

        let url =
            `${API_URL}/api/analytics/`;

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
                "Failed to load Smart Invest"
            );

            return;

        }


        const totalIncome =
            Number(
                data.total_income || 0
            );


        const savings =
            Number(
                data.savings || 0
            );


        let savingsRate = 0;


        if (totalIncome > 0) {

            savingsRate =
                (savings / totalIncome) * 100;

        }


        savingsRate =
            Math.round(
                savingsRate * 10
            ) / 10;


        // Don't suggest allocating negative savings
        const availableSavings =
            Math.max(
                savings,
                0
            );


        setText(
            "investAvailableSavings",
            formatCurrency(
                availableSavings
            )
        );


        setText(
            "investSavingsRate",
            `${savingsRate}%`
        );


        updateInvestmentReadiness(
            totalIncome,
            availableSavings,
            savingsRate
        );


        updateInvestmentAllocation(
            availableSavings
        );


    } catch (error) {

        console.error(
            "Smart Invest error:",
            error
        );


        showToast(
            "Cannot load Smart Invest"
        );

    }

}
/* =========================
   INVESTMENT READINESS
========================= */

function updateInvestmentReadiness(
    income,
    savings,
    savingsRate
) {

    let score = 0;

    let message =
        "Add income and expenses to calculate your readiness.";


    if (income <= 0) {

        score = 0;

    }

    else if (savings <= 0) {

        score = 20;

        message =
            "Your current month has little or no available savings.";

    }

    else {

        // Simple educational readiness score
        score =
            Math.min(
                100,
                Math.max(
                    0,
                    Math.round(
                        savingsRate * 2
                    )
                )
            );


        if (score < 30) {

            message =
                "Focus on building a stronger savings cushion first.";

        }

        else if (score < 60) {

            message =
                "You are building a useful savings base.";

        }

        else if (score < 80) {

            message =
                "Your savings position looks relatively strong.";

        }

        else {

            message =
                "You have a strong savings rate for exploring investment education.";

        }

    }


    setText(
        "investmentReadinessScore",
        `${score}%`
    );


    setText(
        "investmentReadinessMessage",
        message
    );

}
/* =========================
   RISK PROFILE
========================= */

function selectRiskProfile(profile) {

    selectedRiskProfile =
        profile;


    document
        .querySelectorAll(
            ".risk-profile-card"
        )
        .forEach(
            card => {

                card.classList.toggle(
                    "active",
                    card.dataset.risk === profile
                );

            }
        );


    loadSmartInvest();


    showToast(
        `${profile.charAt(0).toUpperCase() +
        profile.slice(1)} profile selected`
    );

}
/* =========================
   INVESTMENT ALLOCATION
========================= */

function updateInvestmentAllocation(
    availableSavings
) {

    let allocation;


    if (
        selectedRiskProfile ===
        "conservative"
    ) {

        allocation = {
            equity: 20,
            gold: 20,
            safe: 40,
            cash: 20
        };


        setText(
            "allocationDescription",
            "A stability-focused educational allocation."
        );

    }

    else if (
        selectedRiskProfile ===
        "growth"
    ) {

        allocation = {
            equity: 60,
            gold: 15,
            safe: 10,
            cash: 15
        };


        setText(
            "allocationDescription",
            "A growth-focused educational allocation with higher market exposure."
        );

    }

    else {

        allocation = {
            equity: 40,
            gold: 20,
            safe: 25,
            cash: 15
        };


        setText(
            "allocationDescription",
            "A balanced educational allocation across growth and stability."
        );

    }


    /* PERCENTAGES */

    setText(
        "equityAllocation",
        `${allocation.equity}%`
    );

    setText(
        "goldAllocation",
        `${allocation.gold}%`
    );

    setText(
        "safeAllocation",
        `${allocation.safe}%`
    );

    setText(
        "cashAllocation",
        `${allocation.cash}%`
    );


    /* AMOUNTS */

    setText(
        "equityAmount",
        formatCurrency(
            availableSavings *
            allocation.equity /
            100
        )
    );


    setText(
        "goldAmount",
        formatCurrency(
            availableSavings *
            allocation.gold /
            100
        )
    );


    setText(
        "safeAmount",
        formatCurrency(
            availableSavings *
            allocation.safe /
            100
        )
    );


    setText(
        "cashAmount",
        formatCurrency(
            availableSavings *
            allocation.cash /
            100
        )
    );


    /* AI-LIKE EXPLANATION */

    let insight;


    if (availableSavings <= 0) {

        insight =
            "No positive savings are available for allocation this month. Focus on building savings before considering investments.";

    }

    else if (
        selectedRiskProfile ===
        "conservative"
    ) {

        insight =
            "This profile emphasizes stability by placing more of the example allocation in lower-risk options and cash reserves.";

    }

    else if (
        selectedRiskProfile ===
        "growth"
    ) {

        insight =
            "This profile gives more weight to equity-based growth assets, which can fluctuate more significantly over time.";

    }

    else {

        insight =
            "This balanced profile spreads the example allocation across growth assets, gold, lower-risk options, and cash reserves.";

    }


    setText(
        "investmentInsight",
        insight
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
    await loadWatchlist();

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


/* =========================================================
   TRANSACTIONS PAGE
========================================================= */

let transactionsData = [];

let currentTransactionFilter = "all";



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

    const totalCount =
        transactionsData.length;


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
                ) =>
                    total +
                    Number(
                        transaction.amount || 0
                    ),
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
                ) =>
                    total +
                    Number(
                        transaction.amount || 0
                    ),
                0
            );


    setText(
        "transactionTotalCount",
        totalCount
    );


    setText(
        "transactionIncomeTotal",
        formatCurrency(
            totalIncome
        )
    );


    setText(
        "transactionExpenseTotal",
        formatCurrency(
            totalExpenses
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

/* =========================
   GET FILTERED TRANSACTIONS
========================= */

function getFilteredTransactions() {

    const searchInput =
        document.getElementById(
            "transactionSearch"
        );

    const typeFilter =
        document.getElementById(
            "transactionTypeFilter"
        );

    const categoryFilter =
        document.getElementById(
            "transactionCategoryFilter"
        );

    const startDateInput =
        document.getElementById(
            "transactionStartDate"
        );

    const endDateInput =
        document.getElementById(
            "transactionEndDate"
        );


    const searchTerm =
        searchInput
            ? searchInput.value
                .toLowerCase()
                .trim()
            : "";


    const selectedType =
        typeFilter
            ? typeFilter.value
            : "all";


    const selectedCategory =
        categoryFilter
            ? categoryFilter.value
            : "all";


    const startDate =
        startDateInput
            ? startDateInput.value
            : "";


    const endDate =
        endDateInput
            ? endDateInput.value
            : "";


    return transactionsData.filter(
        transaction => {


            /* =========================
               TYPE FILTER
            ========================= */

            if (
                selectedType !== "all" &&
                transaction.transactionType !== selectedType
            ) {

                return false;

            }


            /* =========================
               CATEGORY FILTER
            ========================= */

            if (
                selectedCategory !== "all" &&
                transaction.transactionType === "expense" &&
                transaction.category !== selectedCategory
            ) {

                return false;

            }


            /* =========================
               SEARCH FILTER
            ========================= */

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


            if (
                searchTerm &&
                !searchableText.includes(
                    searchTerm
                )
            ) {

                return false;

            }


            /* =========================
               DATE FILTER
            ========================= */

            const transactionDateValue =
                transaction.created_at ||
                transaction.date;


            if (
                transactionDateValue
            ) {

                const transactionDate =
                    new Date(
                        transactionDateValue
                    );


                transactionDate.setHours(
                    0,
                    0,
                    0,
                    0
                );


                if (startDate) {

                    const start =
                        new Date(startDate);

                    start.setHours(
                        0,
                        0,
                        0,
                        0
                    );


                    if (
                        transactionDate < start
                    ) {

                        return false;

                    }

                }


                if (endDate) {

                    const end =
                        new Date(endDate);

                    end.setHours(
                        23,
                        59,
                        59,
                        999
                    );


                    if (
                        transactionDate > end
                    ) {

                        return false;

                    }

                }

            }


            return true;

        }
    );

}

/* =========================
   CLEAR FILTERS
========================= */

function clearTransactionFilters() {

    const search =
        document.getElementById(
            "transactionSearch"
        );

    const type =
        document.getElementById(
            "transactionTypeFilter"
        );

    const category =
        document.getElementById(
            "transactionCategoryFilter"
        );

    const startDate =
        document.getElementById(
            "transactionStartDate"
        );

    const endDate =
        document.getElementById(
            "transactionEndDate"
        );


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

    showToast(
        "Filters cleared"
    );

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
            "transactionResultCount"
        );


    if (!container) {

        return;

    }


    const filteredTransactions =
        getFilteredTransactions();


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
                    ↕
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
                        transaction.description ||
                        (
                            isIncome
                                ? "Income added"
                                : "No description"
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


function updateActiveNavigation(activeId) {

    document
        .querySelectorAll(".nav-item")
        .forEach(item => {

            item.classList.remove("active");

        });


    const activeItem =
        document.getElementById(activeId);

    if (activeItem) {

        activeItem.classList.add("active");

    }

}
/* =========================
   HIDE ALL PAGES
========================= */
function hideAllPages() {
    // List of all the main page container IDs
    const pages = [
        "dashboardPage", 
        "analyticsPage", 
        "transactionsPage"
    ];

    // Loop through each page and add the 'hidden' class
    pages.forEach(pageId => {
        const page = document.getElementById(pageId);
        if (page) {
            page.classList.add("hidden");
        }
    });
}

/* =========================
   SHOW DASHBOARD
========================= */

function showDashboard() {

    hideAllPages();

    const dashboardPage =
        document.getElementById("dashboardPage");

    if (dashboardPage) {

        dashboardPage.classList.remove("hidden");

    }
    const smartInvestPage =
    document.getElementById("smartInvestPage");

if (smartInvestPage) {
    smartInvestPage.classList.add("hidden");
}

    updateActiveNavigation("dashboardNav");

    loadDashboard();
    loadExpenses();
    loadInsights();

}


/* =========================
   SHOW ANALYTICS
========================= */

function showAnalytics() {

    hideAllPages();

    const analyticsPage =
        document.getElementById("analyticsPage");

    if (analyticsPage) {

        analyticsPage.classList.remove("hidden");

    }
    const smartInvestPage =
    document.getElementById("smartInvestPage");

if (smartInvestPage) {
    smartInvestPage.classList.add("hidden");
}

    updateActiveNavigation("analyticsNav");

    loadAnalytics();

}


/* =========================
   SHOW TRANSACTIONS
========================= */

function showTransactions() {

    hideAllPages();

    const transactionsPage =
        document.getElementById("transactionsPage");

    if (transactionsPage) {

        transactionsPage.classList.remove("hidden");

    }
    const smartInvestPage =
    document.getElementById("smartInvestPage");

if (smartInvestPage) {
    smartInvestPage.classList.add("hidden");
}

    updateActiveNavigation("transactionsNav");

    loadTransactions();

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
        updateSavingsRate(
    data.total_income,
    data.savings
);

        updateIncomeExpenseChart(
            data.monthly_income || [],
            data.monthly_expenses || []
        );

        updateCategoryAnalyticsChart(
            data.expense_categories || []
        );
        updateMonthlyComparison(
             data.monthly_comparison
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
   SAVINGS RATE
========================= */

function updateSavingsRate(
    totalIncome,
    savings
) {

    const income =
        Number(totalIncome || 0);

    const saved =
        Number(savings || 0);


    let savingsRate = 0;


    if (income > 0) {

        savingsRate =
            (saved / income) * 100;

    }


    savingsRate =
        Math.round(
            savingsRate * 10
        ) / 10;


    setText(
        "analyticsSavingsRate",
        `${savingsRate}%`
    );


    const message =
        document.getElementById(
            "savingsRateMessage"
        );


    if (!message) {
        return;
    }


    if (income <= 0) {

        message.textContent =
            "Add income to calculate your savings rate";

    }

    else if (savingsRate < 0) {

        message.textContent =
            "Your expenses are higher than your income";

    }

    else if (savingsRate === 0) {

        message.textContent =
            "No savings recorded this month";

    }

    else if (savingsRate < 20) {

        message.textContent =
            "You're saving, but there's room to improve";

    }

    else if (savingsRate < 40) {

        message.textContent =
            "Good progress — keep building your savings";

    }

    else {

        message.textContent =
            "Excellent savings performance this month";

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

    /* Destroy previous chart */
    if (incomeExpenseChart) {

        incomeExpenseChart.destroy();

        incomeExpenseChart = null;

    }

    /* Reset canvas */
    canvas.removeAttribute("style");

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
            canvas.getContext("2d"),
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

                            borderRadius: 8,

                            maxBarThickness: 50

                        },

                        {

                            label: "Expenses",

                            data:
                                uniqueLabels.length
                                    ? expenseValues
                                    : [0],

                            backgroundColor:
                                "rgba(255, 107, 129, 0.75)",

                            borderRadius: 8,

                            maxBarThickness: 50

                        }

                    ]

                },

                options: {

                    responsive: true,

                    maintainAspectRatio: false,

                    animation: false,

                    plugins: {

                        legend: {

                            position: "top",

                            labels: {

                                color: "#aab1c5",

                                usePointStyle: true,

                                padding: 20

                            }

                        }

                    },

                    scales: {

                        x: {

                            ticks: {

                                color: "#9ba3bd"

                            },

                            grid: {

                                display: false

                            }

                        },

                        y: {

                            beginAtZero: true,

                            ticks: {

                                color: "#9ba3bd"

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

    /* Destroy previous chart */
    if (categoryAnalyticsChart) {

        categoryAnalyticsChart.destroy();

        categoryAnalyticsChart = null;

    }

    /* Reset canvas */
    canvas.removeAttribute("style");

    const hasData =
        Array.isArray(categories) &&
        categories.length > 0;

    categoryAnalyticsChart =
        new Chart(
            canvas.getContext("2d"),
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
                                            Number(
                                                item.amount
                                            ) || 0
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

                    animation: false,

                    cutout: "68%",

                    plugins: {

                        legend: {

                            display: hasData,

                            position: "bottom",

                            labels: {

                                color: "#aab1c5",

                                padding: 15,

                                usePointStyle: true

                            }

                        }

                    }

                }

            }
        );

}
/* =========================
   MONTHLY COMPARISON
========================= */

function updateMonthlyComparison(comparison) {

    if (!comparison) {
        return;
    }

    const currentExpenses =
        Number(comparison.current_expenses || 0);

    const previousExpenses =
        Number(comparison.previous_expenses || 0);

    const difference =
        Number(comparison.difference || 0);

    const percentage =
        comparison.percentage_change;


    setText(
        "comparisonCurrentExpenses",
        formatCurrency(currentExpenses)
    );

    setText(
        "comparisonPreviousExpenses",
        formatCurrency(previousExpenses)
    );


    /* MONTH NAMES */

    setText(
        "comparisonCurrentMonth",
        formatMonthName(
            comparison.current_month
        )
    );

    setText(
        "comparisonPreviousMonth",
        formatMonthName(
            comparison.previous_month
        )
    );


    /* DIFFERENCE */

    setText(
        "comparisonDifference",
        formatCurrency(
            Math.abs(difference)
        )
    );


    const message =
        document.getElementById(
            "comparisonMessage"
        );

    const badge =
        document.getElementById(
            "monthlyChangeBadge"
        );


    if (difference > 0) {

        if (message) {
            message.textContent =
                "You spent more than last month";
        }

        if (badge) {

            badge.textContent =
                percentage === null
                    ? "↑ Increased"
                    : `↑ ${Math.abs(percentage)}%`;

            badge.classList.remove(
                "decrease",
                "neutral"
            );

            badge.classList.add(
                "increase"
            );

        }

    }

    else if (difference < 0) {

        if (message) {
            message.textContent =
                "Great! You spent less than last month";
        }

        if (badge) {

            badge.textContent =
                `↓ ${Math.abs(percentage || 0)}%`;

            badge.classList.remove(
                "increase",
                "neutral"
            );

            badge.classList.add(
                "decrease"
            );

        }

    }

    else {

        if (message) {
            message.textContent =
                "Your spending stayed the same";
        }

        if (badge) {

            badge.textContent =
                "0%";

            badge.classList.remove(
                "increase",
                "decrease"
            );

            badge.classList.add(
                "neutral"
            );

        }

    }


    updateMonthlyComparisonChart(
        comparison
    );

}
function formatMonthName(month) {

    if (!month) {
        return "—";
    }

    const parts =
        month.split("-");

    if (parts.length !== 2) {
        return month;
    }

    const year =
        Number(parts[0]);

    const monthNumber =
        Number(parts[1]);


    const date =
        new Date(
            year,
            monthNumber - 1,
            1
        );


    return date.toLocaleDateString(
        "en-IN",
        {
            month: "long",
            year: "numeric"
        }
    );

}
function updateMonthlyComparisonChart(
    comparison
) {

    const canvas =
        document.getElementById(
            "monthlyComparisonChart"
        );

    if (!canvas || !comparison) {
        return;
    }


    if (monthlyComparisonChart) {

        monthlyComparisonChart.destroy();

    }


    const previousExpenses =
        Number(
            comparison.previous_expenses || 0
        );

    const currentExpenses =
        Number(
            comparison.current_expenses || 0
        );


    monthlyComparisonChart =
        new Chart(
            canvas,
            {

                type: "bar",

                data: {

                    labels: [
                        formatMonthName(
                            comparison.previous_month
                        ),

                        formatMonthName(
                            comparison.current_month
                        )
                    ],

                    datasets: [

                        {

                            label: "Expenses",

                            data: [
                                previousExpenses,
                                currentExpenses
                            ],

                            backgroundColor: [
                                "rgba(161,109,255,0.75)",
                                "rgba(109,124,255,0.85)"
                            ],

                            borderRadius: 10,

                            borderSkipped: false

                        }

                    ]

                },

                options: {

                    responsive: true,

                    maintainAspectRatio: false,

                    plugins: {

                        legend: {
                            display: false
                        }

                    },

                    scales: {

                        x: {

                            grid: {
                                display: false
                            },

                            ticks: {
                                color: "#9ba3bd"
                            }

                        },

                        y: {

                            beginAtZero: true,

                            ticks: {

                                color: "#9ba3bd",

                                callback: function(value) {

                                    return "₹" +
                                        Number(value)
                                            .toLocaleString(
                                                "en-IN"
                                            );

                                }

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

    let expense =
        expensesData.find(
            item =>
                Number(item.id) ===
                Number(expenseId)
        );


    if (!expense) {

        expense =
            transactionsData.find(
                item =>

                    Number(item.id) ===
                    Number(expenseId) &&

                    item.transactionType ===
                    "expense"
            );

    }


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
        ?.classList.remove(
            "hidden"
        );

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
    watchlistData = [];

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
   EXPORT MODAL
========================= */

function openExportModal() {

    const exportModal =
        document.getElementById("exportModal");

    const exportMonth =
        document.getElementById("exportMonth");

    const monthFilter =
        document.getElementById("monthFilter");

    if (exportMonth && monthFilter) {

        exportMonth.value =
            monthFilter.value;

    }

    exportModal?.classList.remove("hidden");

}


function closeExportModal() {

    document
        .getElementById("exportModal")
        ?.classList.add("hidden");

}
/* =========================
   EXPORT TRANSACTIONS
========================= */

function exportTransactions() {

    const format =
        document.getElementById("exportFormat")
        ?.value;

    const month =
        document.getElementById("exportMonth")
        ?.value;

    const category =
        document.getElementById("exportCategory")
        ?.value;

    exportTransactionsData(
        format,
        month,
        category
    );

}


async function exportTransactionsData(
    format,
    month,
    category
) {

    try {

        let expenseUrl =
            `${API_URL}/api/expenses/`;

        let incomeUrl =
            `${API_URL}/api/income/`;


        /* =========================
           FILTER BY MONTH
        ========================= */

        if (month) {

            const monthParam =
                `month=${encodeURIComponent(month)}`;

            expenseUrl +=
                `?${monthParam}`;

            incomeUrl +=
                `?${monthParam}`;

        }


        /* =========================
           FETCH FRESH DATA
        ========================= */

        const results =
            await Promise.all([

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

            ]);


        let expenses = [];
        let incomes = [];


        if (results[0].ok) {

            const expenseData =
                await results[0].json();

            expenses =
                Array.isArray(expenseData)
                    ? expenseData.map(
                        expense => ({

                            ...expense,

                            transactionType:
                                "expense"

                        })
                    )
                    : [];

        }


        if (results[1].ok) {

            const incomeData =
                await results[1].json();

            incomes =
                Array.isArray(incomeData)
                    ? incomeData.map(
                        income => ({

                            ...income,

                            transactionType:
                                "income"

                        })
                    )
                    : [];

        }


        /* =========================
           COMBINE DATA
        ========================= */

        let exportData = [

            ...incomes,

            ...expenses

        ];


        /* =========================
           FILTER CATEGORY
        ========================= */

        if (
            category &&
            category !== "all"
        ) {

            exportData =
                exportData.filter(
                    transaction =>

                        transaction.category ===
                        category

                );

        }


        /* =========================
           CHECK DATA
        ========================= */

        if (!exportData.length) {

            showToast(
                "No transactions found for export"
            );

            return;

        }


        /* =========================
           EXPORT
        ========================= */

        if (format === "csv") {

            exportToCSV(exportData);

        }

        else if (format === "pdf") {

            exportToPDF(exportData);

        }


        closeExportModal();


    } catch (error) {

        console.error(
            "Export error:",
            error
        );

        showToast(
            "Failed to load transactions for export"
        );

    }

}
/* =========================
   EXPORT TO CSV
========================= */

function exportToCSV(data) {

    const headers = [
        "Date",
        "Type",
        "Category",
        "Description",
        "Amount"
    ];


    const rows =
        data.map(
            transaction => {

                const date =
                    formatTransactionDate(
                        transaction.created_at ||
                        transaction.date
                    );

                const type =
                    transaction.transactionType;

                const category =
                    transaction.category ||
                    "Income";

                const description =
                    transaction.description ||
                    "";

                const amount =
                    Number(
                        transaction.amount ||
                        0
                    );


                return [

                    date,

                    type,

                    category,

                    description,

                    amount

                ];

            }
        );


    const csvContent =
        [

            headers,

            ...rows

        ]
            .map(
                row =>
                    row
                        .map(
                            value =>
                                `"${String(value)
                                    .replace(
                                        /"/g,
                                        '""'
                                    )}"`
                        )
                        .join(",")
            )
            .join("\n");


    const blob =
        new Blob(
            [csvContent],
            {
                type:
                    "text/csv;charset=utf-8;"
            }
        );


    const url =
        URL.createObjectURL(
            blob
        );


    const link =
        document.createElement(
            "a"
        );


    link.href =
        url;

    link.download =
        "SmartBudget_Transactions.csv";


    document.body.appendChild(
        link
    );


    link.click();


    document.body.removeChild(
        link
    );


    URL.revokeObjectURL(
        url
    );


    showToast(
        "CSV downloaded successfully 📊"
    );

}
/* =========================
   EXPORT TO PDF
========================= */

function exportToPDF(data) {

    try {

        const { jsPDF } =
            window.jspdf;

        const doc =
            new jsPDF();


        /* =========================
           PDF TITLE
        ========================= */

        doc.setFontSize(20);

        doc.text(
            "SmartBudget AI",
            14,
            18
        );


        doc.setFontSize(14);

        doc.text(
            "Transaction Report",
            14,
            28
        );


        doc.setFontSize(10);

        doc.text(
            `Generated: ${new Date().toLocaleDateString(
                "en-IN"
            )}`,
            14,
            36
        );


        /* =========================
           PREPARE TABLE DATA
        ========================= */

        const tableData =
            data.map(
                transaction => {

                    const date =
                        formatTransactionDate(
                            transaction.created_at ||
                            transaction.date
                        );


                    const type =
                        transaction.transactionType ===
                        "income"
                            ? "Income"
                            : "Expense";


                    const category =
                        transaction.category ||
                        "Income";


                    const description =
                        transaction.description ||
                        "-";


                    const amount =
                        `${transaction.transactionType === "income"
                            ? "+"
                            : "-"
                        }${formatCurrency(
                            transaction.amount
                        )}`;


                    return [

                        date,

                        type,

                        category,

                        description,

                        amount

                    ];

                }
            );


        /* =========================
           GENERATE TABLE
        ========================= */

        doc.autoTable({

            startY: 44,

            head: [
                [
                    "Date",
                    "Type",
                    "Category",
                    "Description",
                    "Amount"
                ]
            ],

            body:
                tableData,

            styles: {

                fontSize: 9,

                cellPadding: 3

            },

            headStyles: {

                fillColor:
                    [109, 124, 255]

            }

        });


        /* =========================
           TOTALS
        ========================= */

        const totalIncome =
            data
                .filter(
                    transaction =>
                        transaction.transactionType ===
                        "income"
                )
                .reduce(
                    (
                        total,
                        transaction
                    ) =>
                        total +
                        Number(
                            transaction.amount ||
                            0
                        ),
                    0
                );


        const totalExpenses =
            data
                .filter(
                    transaction =>
                        transaction.transactionType ===
                        "expense"
                )
                .reduce(
                    (
                        total,
                        transaction
                    ) =>
                        total +
                        Number(
                            transaction.amount ||
                            0
                        ),
                    0
                );


        const balance =
            totalIncome -
            totalExpenses;


        const finalY =
            doc.lastAutoTable.finalY +
            12;


        doc.setFontSize(11);


        doc.text(
            `Total Income: ${formatCurrency(
                totalIncome
            )}`,
            14,
            finalY
        );


        doc.text(
            `Total Expenses: ${formatCurrency(
                totalExpenses
            )}`,
            14,
            finalY + 8
        );


        doc.text(
            `Balance: ${formatCurrency(
                balance
            )}`,
            14,
            finalY + 16
        );


        /* =========================
           SAVE PDF
        ========================= */

        doc.save(
            "SmartBudget_Transactions.pdf"
        );


        showToast(
            "PDF downloaded successfully 📄"
        );

    } catch (error) {

        console.error(
            "PDF export error:",
            error
        );

        showToast(
            "Failed to generate PDF"
        );

    }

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

