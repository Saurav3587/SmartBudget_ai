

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
let stockPriceChart = null;


let selectedStockDetails = null;
let watchlistRefreshTimer = null;
let stockDetailsRefreshTimer = null;

let lastMarketUpdateTime = null;

let currentStockChartPeriod = "1mo";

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

function renderSmartAnalysis(data) {

    const price =
        Number(data.price || 0);

    const changePercent =
        Number(data.change_percent || 0);

    const high52 =
        Number(data.fifty_two_week_high || 0);

    const low52 =
        Number(data.fifty_two_week_low || 0);

    const pe =
        data.pe_ratio != null
            ? Number(data.pe_ratio)
            : null;

    const dayHigh =
        Number(data.high || 0);

    const dayLow =
        Number(data.low || 0);


    /* =========================
       DAILY MOVEMENT
    ========================= */

    const dailyElement =
        document.getElementById(
            "analysisDailyMovement"
        );


    if (dailyElement) {

        dailyElement.classList.remove(
            "positive",
            "negative",
            "neutral"
        );


        dailyElement.textContent =
            `${changePercent > 0 ? "+" : ""}${changePercent.toFixed(2)}%`;


        dailyElement.classList.add(
            changePercent > 0
                ? "positive"
                : changePercent < 0
                    ? "negative"
                    : "neutral"
        );
    }


    let dailyText =
        "The stock is trading nearly unchanged today.";


    if (changePercent >= 2) {

        dailyText =
            "The stock is showing strong upward movement today.";

    } else if (changePercent > 0) {

        dailyText =
            "The stock is trading higher than its previous close.";

    } else if (changePercent <= -2) {

        dailyText =
            "The stock is showing notable downward movement today.";

    } else if (changePercent < 0) {

        dailyText =
            "The stock is trading below its previous close.";

    }


    setText(
        "analysisDailyText",
        dailyText
    );


    /* =========================
       52 WEEK POSITION
    ========================= */

    let rangePosition = null;


    if (
        price > 0 &&
        high52 > low52
    ) {

        rangePosition =
            (
                (price - low52) /
                (high52 - low52)
            ) * 100;


        rangePosition =
            Math.max(
                0,
                Math.min(
                    100,
                    rangePosition
                )
            );


        setText(
            "analysis52WeekPosition",
            `${rangePosition.toFixed(0)}%`
        );


        const fill =
            document.getElementById(
                "analysisRangeFill"
            );

        const marker =
            document.getElementById(
                "analysisRangeMarker"
            );


        if (fill) {

            fill.style.width =
                `${rangePosition}%`;

        }


        if (marker) {

            marker.style.left =
                `${rangePosition}%`;

        }


        setText(
            "analysisRangeLow",
            formatMarketPrice(
                low52,
                data.currency
            )
        );


        setText(
            "analysisRangeHigh",
            formatMarketPrice(
                high52,
                data.currency
            )
        );

    } else {

        setText(
            "analysis52WeekPosition",
            "—"
        );

    }


    /* =========================
       P/E
    ========================= */

    if (
        pe !== null &&
        Number.isFinite(pe)
    ) {

        setText(
            "analysisPE",
            pe.toFixed(2)
        );


        let peText =
            "P/E shows how the market price compares with reported earnings.";


        if (pe <= 0) {

            peText =
                "A meaningful positive P/E is not currently available.";

        } else if (pe < 15) {

            peText =
                "The stock has a relatively lower earnings multiple.";

        } else if (pe <= 30) {

            peText =
                "The stock has a moderate earnings multiple.";

        } else {

            peText =
                "The stock is trading at a relatively higher earnings multiple.";

        }


        setText(
            "analysisPEText",
            peText
        );

    } else {

        setText(
            "analysisPE",
            "—"
        );

        setText(
            "analysisPEText",
            "P/E data is currently unavailable."
        );

    }


    /* =========================
       DAILY RANGE
    ========================= */

    let dailyRangePercent = null;


    if (
        dayHigh > 0 &&
        dayLow > 0 &&
        price > 0
    ) {

        dailyRangePercent =
            (
                (dayHigh - dayLow) /
                price
            ) * 100;


        setText(
            "analysisVolatility",
            `${dailyRangePercent.toFixed(2)}%`
        );


        let rangeText =
            "Today's trading range is relatively narrow.";


        if (dailyRangePercent >= 4) {

            rangeText =
                "Today's price range is relatively wide.";

        } else if (dailyRangePercent >= 2) {

            rangeText =
                "Today's price range shows moderate movement.";

        }


        setText(
            "analysisVolatilityText",
            rangeText
        );

    } else {

        setText(
            "analysisVolatility",
            "—"
        );

        setText(
            "analysisVolatilityText",
            "Daily range data is unavailable."
        );

    }


    /* =========================
       SUMMARY
    ========================= */

    const summaryParts = [];


    if (changePercent > 0.5) {

        summaryParts.push(
            "The stock is positive for the current session"
        );

    } else if (changePercent < -0.5) {

        summaryParts.push(
            "The stock is negative for the current session"
        );

    } else {

        summaryParts.push(
            "The stock is relatively flat for the current session"
        );

    }


    if (rangePosition !== null) {

        if (rangePosition >= 75) {

            summaryParts.push(
                "and is trading toward the upper end of its 52-week range"
            );

        } else if (rangePosition <= 25) {

            summaryParts.push(
                "and is trading toward the lower end of its 52-week range"
            );

        } else {

            summaryParts.push(
                "and is trading around the middle of its 52-week range"
            );

        }

    }


    setText(
        "analysisSummary",
        `${summaryParts.join(" ")}.`
    );

}

/* =========================
   SHOW SMART INVEST
========================= */

async function showSmartInvest() {

    stopWatchlistAutoRefresh();

    hideAllPages();

    document
        .getElementById("smartInvestPage")
        ?.classList.remove("hidden");

    updateActiveNavigation(
        "smartInvestNav"
    );

    await Promise.all([
        loadSmartInvest(),
        loadWatchlist()
    ]);

    startWatchlistAutoRefresh();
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
        console.log(
    "Watchlist status:",
    response.status
);

console.log(
    "Watchlist response:",
    response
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
        loadWatchlistMarketData()
    .catch(error => {
        console.error(
            "Market data loading failed:",
            error
        );
    });

   } catch (error) {

    console.error(
        "WATCHLIST ERROR:",
        error
    );

    showToast(
        `Unable to load watchlist: ${error.message}`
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

function updateMarketTimestamp() {

    lastMarketUpdateTime =
        new Date();

    const formattedTime =
        lastMarketUpdateTime
            .toLocaleTimeString(
                "en-IN",
                {
                    hour: "2-digit",
                    minute: "2-digit",
                    second: "2-digit"
                }
            );

    setText(
        "marketUpdatedTime",
        `Market data • updated ${formattedTime}`
    );

    setText(
        "stockMarketUpdatedTime",
        `Market data • updated ${formattedTime}`
    );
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
    onclick="openStockDetails(${item.id})"
    style="cursor: pointer;"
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
    onclick="event.stopPropagation(); removeWatchlistItem(${item.id})"
>
    Remove
</button>

                </div>

            `)
            .join("");

}

async function openStockDetails(itemId) {

    const item = watchlistData.find(
        stock =>
            Number(stock.id) ===
            Number(itemId)
    );

    if (!item) {
        showToast("Stock not found");
        return;
    }

    selectedStockDetails = item;
    currentStockChartPeriod = "1mo";


    const modal =
        document.getElementById(
            "stockDetailsModal"
        );

    if (modal) {
        modal.classList.remove("hidden");
        document.body.style.overflow = "hidden";
    }


    document
        .querySelectorAll(".stock-period-btn")
        .forEach(button => {

            button.classList.toggle(
                "active",
                button.dataset.period === "1mo"
            );

        });


    /* RESET BASIC DETAILS */

    setText(
        "stockDetailsName",
        item.asset_name || item.asset_symbol
    );

    setText(
        "stockDetailsSymbol",
        item.asset_symbol || "—"
    );

    setText(
        "stockDetailsPrice",
        "Loading..."
    );

    setText(
        "stockDetailsChange",
        "—"
    );

    setText(
        "stockDetailsOpen",
        "—"
    );

    setText(
        "stockDetailsHigh",
        "—"
    );

    setText(
        "stockDetailsLow",
        "—"
    );

    setText(
        "stockDetailsPreviousClose",
        "—"
    );


    /* RESET STATISTICS */

    setText(
        "stock52WeekHigh",
        "—"
    );

    setText(
        "stock52WeekLow",
        "—"
    );

    setText(
        "stockMarketCap",
        "—"
    );

    setText(
        "stockPERatio",
        "—"
    );


    /* RESET COMPANY */

    setText(
        "companyAboutName",
        item.asset_name || ""
    );

    setText(
        "companySector",
        "—"
    );

    setText(
        "companyIndustry",
        "—"
    );

    setText(
        "companyLocation",
        "—"
    );

    setText(
        "companyEmployees",
        "—"
    );

    setText(
        "companyDescription",
        "Company information unavailable."
    );


    const companyDescription =
        document.getElementById(
            "companyDescription"
        );

    const companyReadMore =
        document.getElementById(
            "companyReadMore"
        );

    const companyWebsite =
        document.getElementById(
            "companyWebsite"
        );


    if (companyDescription) {

        companyDescription.classList.add(
            "collapsed"
        );

    }


    if (companyReadMore) {

        companyReadMore.classList.add(
            "hidden"
        );

        companyReadMore.textContent =
            "Read more";

    }


    if (companyWebsite) {

        companyWebsite.href = "#";

        companyWebsite.classList.add(
            "hidden"
        );

    }


    /* LOAD QUOTE */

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
                "Unable to load stock details"
            );

        }


        /* PRICE */

        setText(
            "stockDetailsPrice",
            formatMarketPrice(
                data.price,
                data.currency
            )
        );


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


        setText(
            "stockDetailsChange",
            `${sign}${change.toFixed(2)} (${sign}${percent.toFixed(2)}%)`
        );


        const changeElement =
            document.getElementById(
                "stockDetailsChange"
            );


        if (changeElement) {

            changeElement.classList.remove(
                "positive",
                "negative",
                "neutral"
            );


            changeElement.classList.add(
                change > 0
                    ? "positive"
                    : change < 0
                        ? "negative"
                        : "neutral"
            );

        }


        /* DAY DATA */

        setText(
            "stockDetailsOpen",
            formatMarketPrice(
                data.open,
                data.currency
            )
        );

        setText(
            "stockDetailsHigh",
            formatMarketPrice(
                data.high,
                data.currency
            )
        );

        setText(
            "stockDetailsLow",
            formatMarketPrice(
                data.low,
                data.currency
            )
        );

        setText(
            "stockDetailsPreviousClose",
            formatMarketPrice(
                data.previous_close,
                data.currency
            )
        );


        /* KEY STATISTICS */

        setText(
            "stock52WeekHigh",
            data.fifty_two_week_high != null
                ? formatMarketPrice(
                    data.fifty_two_week_high,
                    data.currency
                )
                : "—"
        );

        setText(
            "stock52WeekLow",
            data.fifty_two_week_low != null
                ? formatMarketPrice(
                    data.fifty_two_week_low,
                    data.currency
                )
                : "—"
        );

        setText(
            "stockMarketCap",
            data.market_cap != null
                ? formatMarketCap(
                    data.market_cap,
                    data.currency
                )
                : "—"
        );

        setText(
            "stockPERatio",
            data.pe_ratio != null
                ? Number(
                    data.pe_ratio
                ).toFixed(2)
                : "—"
        );


        /* COMPANY INFORMATION */

        setText(
            "companyAboutName",
            data.name ||
            item.asset_name ||
            ""
        );

        setText(
            "companySector",
            data.sector ||
            "—"
        );

        setText(
            "companyIndustry",
            data.industry ||
            "—"
        );


        const location =
            [
                data.city,
                data.country
            ]
                .filter(Boolean)
                .join(", ");


        setText(
            "companyLocation",
            location || "—"
        );


        setText(
            "companyEmployees",
            data.employees != null
                ? Number(
                    data.employees
                ).toLocaleString("en-IN")
                : "—"
        );


        const summary =
            data.business_summary ||
            "Company information is currently unavailable.";


        setText(
            "companyDescription",
            summary
        );


        if (
            companyDescription &&
            companyReadMore
        ) {

            companyDescription.classList.add(
                "collapsed"
            );

            if (summary.length > 250) {

                companyReadMore.classList.remove(
                    "hidden"
                );

            } else {

                companyReadMore.classList.add(
                    "hidden"
                );

            }

        }


        if (companyWebsite) {

            if (data.website) {

                companyWebsite.href =
                    data.website;

                companyWebsite.classList.remove(
                    "hidden"
                );

            } else {

                companyWebsite.classList.add(
                    "hidden"
                );

            }

        }
        renderSmartAnalysis(data);



    } catch (error) {

        console.error(
            "Stock details error:",
            error
        );

        setText(
            "stockDetailsPrice",
            "Unavailable"
        );

        setText(
            "stockDetailsChange",
            "Unable to load market data"
        );

    }


    /* LOAD CHART ONCE */

    await loadStockPriceChart(
        item.asset_symbol,
        "1mo"
    );
    updateMarketTimestamp();

startStockDetailsAutoRefresh();

}

function closeStockDetailsModal() {

    stopStockDetailsAutoRefresh();

    selectedStockDetails =
        null;

    document
        .getElementById(
            "stockDetailsModal"
        )
        ?.classList.add(
            "hidden"
        );

    document.body.style.overflow =
        "";
}


async function loadStockPriceChart(
    symbol,
    period = "1mo"
) {

    const canvas =
        document.getElementById(
            "stockPriceChart"
        );

    const loading =
        document.getElementById(
            "stockChartLoading"
        );


    if (!canvas || !symbol) {
        return;
    }


    if (loading) {

        loading.classList.remove(
            "hidden"
        );

    }


    try {

        const response =
            await fetch(
                `${API_URL}/api/market/history?symbol=${encodeURIComponent(
                    symbol
                )}&period=${encodeURIComponent(
                    period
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
                "Unable to load chart"
            );

        }


        renderStockPriceChart(
            data
        );


    } catch (error) {

        console.error(
            "Stock chart error:",
            error
        );


        if (stockPriceChart) {

            stockPriceChart.destroy();

            stockPriceChart =
                null;

        }

    } finally {

        if (loading) {

            loading.classList.add(
                "hidden"
            );

        }

    }

}

function renderStockPriceChart(data) {

    const canvas =
        document.getElementById(
            "stockPriceChart"
        );


    if (!canvas) {
        return;
    }


    if (stockPriceChart) {

        stockPriceChart.destroy();

        stockPriceChart =
            null;

    }


    const points =
        Array.isArray(
            data.points
        )
            ? data.points
            : [];


    if (!points.length) {
        return;
    }


    const labels =
        points.map(
            point =>
                new Date(
                    point.timestamp
                )
        );


    const prices =
        points.map(
            point =>
                Number(
                    point.price
                )
        );


    const startPrice =
        prices[0];


    const endPrice =
        prices[
            prices.length - 1
        ];


    const isPositive =
        endPrice >=
        startPrice;


    /*
    Groww-like:
    green for positive,
    red for negative
    */

    const lineColor =
        isPositive
            ? "#00b386"
            : "#eb5b3c";


    const gradient =
        canvas
            .getContext("2d")
            .createLinearGradient(
                0,
                0,
                0,
                300
            );


    if (isPositive) {

        gradient.addColorStop(
            0,
            "rgba(0,179,134,0.20)"
        );

        gradient.addColorStop(
            1,
            "rgba(0,179,134,0)"
        );

    }

    else {

        gradient.addColorStop(
            0,
            "rgba(235,91,60,0.18)"
        );

        gradient.addColorStop(
            1,
            "rgba(235,91,60,0)"
        );

    }


    stockPriceChart =
        new Chart(
            canvas,
            {

                type: "line",

                data: {

                    labels:
                        labels,

                    datasets: [

                        {

                            data:
                                prices,

                            borderColor:
                                lineColor,

                            backgroundColor:
                                gradient,

                            fill:
                                true,

                            borderWidth:
                                2,

                            pointRadius:
                                0,

                            pointHoverRadius:
                                5,

                            pointHoverBackgroundColor:
                                lineColor,

                            pointHoverBorderColor:
                                "#ffffff",

                            pointHoverBorderWidth:
                                2,

                            tension:
                                0.18

                        }

                    ]

                },


                options: {

                    responsive:
                        true,

                    maintainAspectRatio:
                        false,

                    interaction: {

                        mode:
                            "index",

                        intersect:
                            false

                    },


                    animation: {

                        duration:
                            250

                    },


                    plugins: {

                        legend: {

                            display:
                                false

                        },


                        tooltip: {

                            enabled:
                                true,

                            displayColors:
                                false,

                            callbacks: {

                                title:
                                    function(context) {

                                        if (
                                            !context.length
                                        ) {
                                            return "";
                                        }


                                        const date =
                                            context[0].label;


                                        return formatStockChartDate(
                                            date,
                                            currentStockChartPeriod
                                        );

                                    },


                                label:
                                    function(context) {

                                        const value =
                                            Number(
                                                context.raw
                                            );


                                        return formatStockPrice(
                                            value
                                        );

                                    }

                            }

                        }

                    },


                    scales: {

x: {
    display: true,

    type: "category",

    grid: {
        display: false
    },

    border: {
        display: false
    },

    ticks: {
        color: "#8b93a7",
        maxRotation: 0,
        autoSkip: true,
        maxTicksLimit:
            getStockChartTickLimit(
                currentStockChartPeriod
            ),

        callback: function(
            value,
            index
        ) {

            const date =
                labels[index];

            if (!date) {
                return "";
            }

            return formatStockAxisLabel(
                date,
                currentStockChartPeriod
            );
        }
    }
},

                        y: {

                            position:
                                "right",

                            grid: {

                                color:
                                    "rgba(255,255,255,0.05)",

                                drawTicks:
                                    false

                            },

                            border: {

                                display:
                                    false

                            },

                            ticks: {

                                color:
                                    "#8b93a7",

                                padding:
                                    10,

                                callback:
                                    function(value) {

                                        return Number(
                                            value
                                        ).toLocaleString(
                                            "en-IN"
                                        );

                                    }

                            }

                        }

                    },


                    onHover:
                        function(
                            event,
                            elements,
                            chart
                        ) {

                            if (
                                !elements.length
                            ) {

                                return;

                            }


                            const index =
                                elements[0]
                                    .index;


                            const price =
                                prices[index];


                            const date =
                                labels[index];


                            setText(
                                "chartHoverPrice",
                                formatStockPrice(
                                    price
                                )
                            );


                            setText(
    "chartHoverTime",
    formatStockChartHoverDate(
        date,
        currentStockChartPeriod
    )
);

                        }

                }

            }
        );


    /*
    Default displayed value
    */

    setText(
        "chartHoverPrice",
        formatStockPrice(
            endPrice
        )
    );


    setText(
        "chartHoverTime",
        "Latest"
    );

}

function toggleCompanyDescription() {

    const description =
        document.getElementById(
            "companyDescription"
        );

    const button =
        document.getElementById(
            "companyReadMore"
        );

    if (!description || !button) {
        return;
    }

    const collapsed =
        description.classList.toggle(
            "collapsed"
        );

    button.textContent =
        collapsed
            ? "Read more"
            : "Show less";
}


function changeStockChartPeriod(
    period
) {

    if (!selectedStockDetails) {
        return;
    }


    currentStockChartPeriod =
        period;


    document
        .querySelectorAll(
            ".stock-period-btn"
        )
        .forEach(
            button => {

                button.classList.toggle(
                    "active",
                    button.dataset.period ===
                    period
                );

            }
        );


    loadStockPriceChart(
        selectedStockDetails.asset_symbol,
        period
    );

}

function formatStockPrice(
    amount
) {

    return new Intl.NumberFormat(
        "en-IN",
        {
            style:
                "currency",

            currency:
                "INR",

            minimumFractionDigits:
                2,

            maximumFractionDigits:
                2
        }
    ).format(
        Number(amount) || 0
    );

}

function formatStockChartHoverDate(
    value,
    period
) {

    const date =
        value instanceof Date
            ? value
            : new Date(value);


    if (
        Number.isNaN(
            date.getTime()
        )
    ) {

        return "";

    }


    if (
        period === "1d" ||
        period === "5d"
    ) {

        return date
            .toLocaleString(
                "en-IN",
                {
                    day:
                        "numeric",

                    month:
                        "short",

                    year:
                        "numeric",

                    hour:
                        "numeric",

                    minute:
                        "2-digit"
                }
            );

    }


    return date
        .toLocaleDateString(
            "en-IN",
            {
                day:
                    "numeric",

                month:
                    "long",

                year:
                    "numeric"
            }
        );

}

function getStockChartTickLimit(period) {

    const limits = {
        "1d": 6,
        "5d": 5,
        "1mo": 6,
        "6mo": 6,
        "1y": 7,
        "5y": 6
    };

    return limits[period] || 6;
}

function formatStockAxisLabel(
    value,
    period
) {

    const date =
        value instanceof Date
            ? value
            : new Date(value);


    if (
        Number.isNaN(
            date.getTime()
        )
    ) {

        return "";

    }


    /* 1 DAY */

    if (period === "1d") {

        return date
            .toLocaleTimeString(
                "en-IN",
                {
                    hour:
                        "numeric",

                    minute:
                        "2-digit"
                }
            );

    }


    /* 5 DAYS */

    if (period === "5d") {

        return date
            .toLocaleDateString(
                "en-IN",
                {
                    day:
                        "numeric",

                    month:
                        "short"
                }
            );

    }


    /* 1 MONTH */

    if (period === "1mo") {

        return date
            .toLocaleDateString(
                "en-IN",
                {
                    day:
                        "numeric",

                    month:
                        "short"
                }
            );

    }


    /* 6 MONTHS */

    if (period === "6mo") {

        return date
            .toLocaleDateString(
                "en-IN",
                {
                    month:
                        "short"
                }
            );

    }


    /* 1 YEAR */

    if (period === "1y") {

        return date
            .toLocaleDateString(
                "en-IN",
                {
                    month:
                        "short"
                }
            );

    }


    /* 5 YEARS */

    if (period === "5y") {

        return date
            .toLocaleDateString(
                "en-IN",
                {
                    year:
                        "numeric"
                }
            );

    }


    return date
        .toLocaleDateString(
            "en-IN"
        );

}

function formatStockChartDate(
    value,
    period
) {

    const date =
        value instanceof Date
            ? value
            : new Date(value);


    if (
        Number.isNaN(
            date.getTime()
        )
    ) {

        return "";

    }


    if (
        period === "1d" ||
        period === "5d"
    ) {

        return date
            .toLocaleString(
                "en-IN",
                {
                    day:
                        "numeric",

                    month:
                        "short",

                    hour:
                        "numeric",

                    minute:
                        "2-digit"
                }
            );

    }


    return date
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


async function loadWatchlistMarketData() {

    if (!Array.isArray(watchlistData) || !watchlistData.length) {
        return;
    }

    const validItems = watchlistData.filter(item => {

        const symbol = String(
            item.asset_symbol || ""
        ).trim();

        return (
            symbol &&
            symbol !== "null" &&
            symbol !== "undefined"
        );

    });


    if (!validItems.length) {

        console.warn(
            "No valid watchlist symbols found"
        );

        return;
    }


    const symbols = validItems
        .map(item =>
            String(item.asset_symbol).trim()
        )
        .join(",");


    console.log(
        "Loading watchlist symbols:",
        symbols
    );


    try {

        const response = await fetch(
            `${API_URL}/api/market/quotes?symbols=${encodeURIComponent(symbols)}`,
            {
                method: "GET",
                headers: authHeaders()
            }
        );


        const data = await response.json();


        console.log(
            "WATCHLIST MARKET RESPONSE:",
            data
        );


        if (!response.ok) {

            throw new Error(
                data.detail ||
                "Unable to load market data"
            );

        }


        if (!Array.isArray(data)) {

            throw new Error(
                "Market API did not return an array"
            );

        }


        /*
        ==========================================
        UPDATE EVERY WATCHLIST ITEM
        ==========================================
        */

        validItems.forEach(item => {

            const itemSymbol =
                String(
                    item.asset_symbol
                )
                .trim()
                .toUpperCase();


            /*
            Find this stock's quote in the
            batch API response.
            */

            const quote = data.find(q =>

                String(
                    q.symbol || ""
                )
                .trim()
                .toUpperCase() === itemSymbol

            );


            /*
            IMPORTANT:
            These IDs match renderWatchlist()
            */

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


            console.log(
                "Updating:",
                itemSymbol,
                "ID:",
                item.id,
                "Quote:",
                quote
            );


            /*
            ==========================================
            QUOTE NOT RETURNED
            ==========================================
            */

            if (!quote) {

                if (priceElement) {
                    priceElement.textContent =
                        "Unavailable";
                }

                if (changeElement) {
                    changeElement.textContent =
                        "No market data";
                }

                if (exchangeElement) {
                    exchangeElement.textContent =
                        itemSymbol;
                }

                return;
            }


            /*
            ==========================================
            API MARKED STOCK UNAVAILABLE
            ==========================================
            */

            if (quote.available === false) {

                if (priceElement) {
                    priceElement.textContent =
                        "Unavailable";
                }

                if (changeElement) {
                    changeElement.textContent =
                        "Check market data";
                }

                if (exchangeElement) {
                    exchangeElement.textContent =
                        quote.symbol ||
                        itemSymbol;
                }

                return;
            }


            /*
            ==========================================
            PRICE
            ==========================================
            */

            const price =
                Number(
                    quote.price || 0
                );


            if (priceElement) {

                priceElement.textContent =
                    price.toLocaleString(
                        "en-IN",
                        {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2
                        }
                    );

            }


            /*
            ==========================================
            CHANGE
            ==========================================
            */

            const change =
                Number(
                    quote.change || 0
                );

            const percent =
                Number(
                    quote.change_percent || 0
                );


            if (changeElement) {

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

                }

                else if (change < 0) {

                    changeElement.classList.add(
                        "negative"
                    );

                }

                else {

                    changeElement.classList.add(
                        "neutral"
                    );

                }

            }


            /*
            ==========================================
            SYMBOL / COMPANY NAME
            ==========================================
            */

            if (symbolElement) {

                symbolElement.textContent =
                    item.asset_name ||
                    quote.name ||
                    itemSymbol;

            }


            /*
            ==========================================
            EXCHANGE
            ==========================================
            */

            if (exchangeElement) {

                exchangeElement.textContent =
                    quote.exchange ||
                    quote.symbol ||
                    itemSymbol;

            }

        });
        updateMarketTimestamp();


    } catch (error) {

        console.error(
            "Watchlist market error:",
            error
        );


        /*
        If entire batch request fails,
        update ALL cards instead of
        leaving them on Loading...
        */

        validItems.forEach(item => {

            const priceElement =
                document.getElementById(
                    `watchlistPrice-${item.id}`
                );

            const changeElement =
                document.getElementById(
                    `watchlistChange-${item.id}`
                );


            if (priceElement) {

                priceElement.textContent =
                    "Unavailable";

            }


            if (changeElement) {

                changeElement.textContent =
                    "Unable to load market data";

            }

        });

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

function formatMarketCap(
    value,
    currency = "INR"
) {

    const amount =
        Number(value || 0);


    let symbol = "";

    if (currency === "INR") {
        symbol = "₹";
    }

    else if (currency === "USD") {
        symbol = "$";
    }


    if (amount >= 1_000_000_000_000) {

        return (
            symbol +
            (
                amount /
                1_000_000_000_000
            ).toFixed(2) +
            "T"
        );

    }


    if (amount >= 1_000_000_000) {

        return (
            symbol +
            (
                amount /
                1_000_000_000
            ).toFixed(2) +
            "B"
        );

    }


    if (amount >= 1_000_000) {

        return (
            symbol +
            (
                amount /
                1_000_000
            ).toFixed(2) +
            "M"
        );

    }


    return (
        symbol +
        amount.toLocaleString(
            "en-IN"
        )
    );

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

/* =========================================
   WATCHLIST AUTO REFRESH
========================================= */

function startWatchlistAutoRefresh() {

    stopWatchlistAutoRefresh();

    watchlistRefreshTimer =
        setInterval(
            async () => {

                const smartInvestPage =
                    document.getElementById(
                        "smartInvestPage"
                    );

                if (
                    !smartInvestPage ||
                    smartInvestPage.classList.contains(
                        "hidden"
                    )
                ) {
                    return;
                }

                try {

                    await loadWatchlistMarketData();

                } catch (error) {

                    console.error(
                        "Auto watchlist refresh error:",
                        error
                    );

                }

            },
            15000
        );
}


function stopWatchlistAutoRefresh() {

    if (watchlistRefreshTimer !== null) {

        clearInterval(
            watchlistRefreshTimer
        );

        watchlistRefreshTimer = null;
    }
}





function stopStockDetailsAutoRefresh() {

    if (stockDetailsRefreshTimer !== null) {

        clearInterval(
            stockDetailsRefreshTimer
        );

        stockDetailsRefreshTimer = null;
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

    const pages = [
        "dashboardPage",
        "analyticsPage",
        "transactionsPage",
        "smartInvestPage"
    ];

    pages.forEach(pageId => {

        document
            .getElementById(pageId)
            ?.classList.add("hidden");

    });

}

/* =========================
   SHOW DASHBOARD
========================= */

function showDashboard() {
    stopWatchlistAutoRefresh();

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
    stopWatchlistAutoRefresh();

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

function startStockDetailsAutoRefresh() {

    stopStockDetailsAutoRefresh();

    stockDetailsRefreshTimer = setInterval(
        async () => {

            if (
                !selectedStockDetails ||
                !selectedStockDetails.asset_symbol
            ) {
                return;
            }

            const modal =
                document.getElementById(
                    "stockDetailsModal"
                );

            if (
                !modal ||
                modal.classList.contains("hidden")
            ) {
                return;
            }

            try {

                await refreshOpenStock();

            } catch (error) {

                console.error(
                    "Auto stock refresh error:",
                    error
                );

            }

        },
        15000
    );
}


function stopStockDetailsAutoRefresh() {

    if (stockDetailsRefreshTimer !== null) {

        clearInterval(
            stockDetailsRefreshTimer
        );

        stockDetailsRefreshTimer = null;

    }

}
function stopStockDetailsAutoRefresh() {

    if (stockDetailsRefreshTimer) {

        clearInterval(
            stockDetailsRefreshTimer
        );

        stockDetailsRefreshTimer =
            null;
    }
}

async function refreshOpenStock() {

    if (
        !selectedStockDetails ||
        !selectedStockDetails.asset_symbol
    ) {
        return;
    }

    const symbol =
        selectedStockDetails.asset_symbol;

    try {

        const response =
            await fetch(
                `${API_URL}/api/market/quote?symbol=${encodeURIComponent(
                    symbol
                )}`,
                {
                    headers:
                        authHeaders()
                }
            );

        const data =
            await response.json();

        if (!response.ok) {
            return;
        }


        setText(
            "stockDetailsPrice",
            formatMarketPrice(
                data.price,
                data.currency
            )
        );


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


        setText(
            "stockDetailsChange",
            `${sign}${change.toFixed(2)} (${sign}${percent.toFixed(2)}%)`
        );


        setText(
            "stockDetailsOpen",
            formatMarketPrice(
                data.open,
                data.currency
            )
        );

        setText(
            "stockDetailsHigh",
            formatMarketPrice(
                data.high,
                data.currency
            )
        );

        setText(
            "stockDetailsLow",
            formatMarketPrice(
                data.low,
                data.currency
            )
        );

        setText(
            "stockDetailsPreviousClose",
            formatMarketPrice(
                data.previous_close,
                data.currency
            )
        );


        renderSmartAnalysis(data);


        /*
        Refresh chart only for 1D,
        because that is the range where
        frequent updates are useful.
        */

        if (
            currentStockChartPeriod ===
            "1d"
        ) {

            await loadStockPriceChart(
                symbol,
                "1d"
            );

        }


        updateMarketTimestamp();


    } catch (error) {

        console.error(
            "Open stock refresh error:",
            error
        );

    }
}


/* =========================
   SHOW TRANSACTIONS
========================= */

function showTransactions() {
    stopWatchlistAutoRefresh();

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

    stopWatchlistAutoRefresh();
    stopStockDetailsAutoRefresh();

    selectedStockDetails = null;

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

    if (monthlyComparisonChart) {
        monthlyComparisonChart.destroy();
        monthlyComparisonChart = null;
    }

    if (stockPriceChart) {
        stockPriceChart.destroy();
        stockPriceChart = null;
    }

    document
        .getElementById("app")
        ?.classList.add("hidden");

    document
        .getElementById("authPage")
        ?.classList.remove("hidden");

    document.body.style.overflow = "";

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

