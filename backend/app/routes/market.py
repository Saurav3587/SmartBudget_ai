from fastapi import (
    APIRouter,
    Depends,
    HTTPException,
    Query
)

import yfinance as yf

from ..security import get_current_user


router = APIRouter(
    prefix="/api/market",
    tags=["Market"]
)


# =========================================================
# SEARCH ASSETS
# =========================================================

@router.get("/search")
def search_assets(
    q: str = Query(..., min_length=2),
    current_user: dict = Depends(get_current_user)
):

    try:

        query = q.strip()

        if not query:
            return []

        search = yf.Search(
            query,
            max_results=20,
            news_count=0
        )

        quotes = search.quotes or []

        indian_results = []
        other_results = []


        for item in quotes:

            symbol = (
                item.get("symbol")
                or ""
            )

            if not symbol:
                continue


            name = (
                item.get("longname")
                or item.get("shortname")
                or symbol
            )


            quote_type = (
                item.get("quoteType")
                or item.get("typeDisp")
                or ""
            )


            exchange = (
                item.get("exchange")
                or item.get("exchDisp")
                or ""
            )


            result = {
                "symbol": symbol,
                "name": name,
                "type": quote_type,
                "exchange": exchange
            }


            symbol_upper = (
                symbol.upper()
            )

            exchange_upper = (
                str(exchange).upper()
            )


            # Prefer Indian NSE / BSE stocks
            if (
                symbol_upper.endswith(".NS")
                or symbol_upper.endswith(".BO")
                or exchange_upper in {
                    "NSI",
                    "NSE",
                    "BSE",
                    "BOM"
                }
            ):

                indian_results.append(
                    result
                )

            else:

                other_results.append(
                    result
                )


        if indian_results:
            return indian_results[:10]

        return other_results[:10]


    except Exception as error:

        print(
            "Market search error:",
            error
        )

        raise HTTPException(
            status_code=500,
            detail="Unable to search assets"
        )


# =========================================================
# QUOTE
# =========================================================

@router.get("/quote")
def get_quote(
    symbol: str = Query(..., min_length=1),
    current_user: dict = Depends(get_current_user)
):

    try:

        clean_symbol = (
            symbol
            .strip()
            .upper()
        )


        ticker = yf.Ticker(
            clean_symbol
        )


        history = ticker.history(
            period="5d",
            interval="1d",
            auto_adjust=False
        )


        if history.empty:

            raise HTTPException(
                status_code=404,
                detail="Market data not found"
            )


        current_price = float(
            history["Close"].iloc[-1]
        )


        open_price = float(
            history["Open"].iloc[-1]
        )


        high_price = float(
            history["High"].iloc[-1]
        )


        low_price = float(
            history["Low"].iloc[-1]
        )


        if len(history) >= 2:

            previous_close = float(
                history["Close"].iloc[-2]
            )

        else:

            previous_close = (
                current_price
            )


        change = (
            current_price -
            previous_close
        )


        change_percent = 0


        if previous_close != 0:

            change_percent = (
                change /
                previous_close
            ) * 100


        # =====================================================
        # COMPANY / FUNDAMENTAL INFORMATION
        # =====================================================

        try:

            info = (
                ticker.info
                or {}
            )


        except Exception as error:

            print(
                "Ticker info error:",
                error
            )

            info = {}


        fifty_two_week_high = (
            info.get(
                "fiftyTwoWeekHigh"
            )
        )


        fifty_two_week_low = (
            info.get(
                "fiftyTwoWeekLow"
            )
        )


        market_cap = (
            info.get(
                "marketCap"
            )
        )


        pe_ratio = (
            info.get(
                "trailingPE"
            )
            or info.get(
                "forwardPE"
            )
        )


        sector = (
            info.get(
                "sector"
            )
        )


        industry = (
            info.get(
                "industry"
            )
        )


        website = (
            info.get(
                "website"
            )
        )


        business_summary = (
            info.get(
                "longBusinessSummary"
            )
        )


        employees = (
            info.get(
                "fullTimeEmployees"
            )
        )


        country = (
            info.get(
                "country"
            )
        )


        city = (
            info.get(
                "city"
            )
        )


        currency = (
            info.get(
                "currency"
            )
            or "INR"
        )


        exchange = (
            info.get(
                "exchange"
            )
            or ""
        )


        name = (
            info.get(
                "longName"
            )
            or info.get(
                "shortName"
            )
            or clean_symbol
        )


        return {

            "symbol":
                clean_symbol,

            "name":
                name,

            "price":
                round(
                    current_price,
                    2
                ),

            "previous_close":
                round(
                    previous_close,
                    2
                ),

            "change":
                round(
                    change,
                    2
                ),

            "change_percent":
                round(
                    change_percent,
                    2
                ),

            "open":
                round(
                    open_price,
                    2
                ),

            "high":
                round(
                    high_price,
                    2
                ),

            "low":
                round(
                    low_price,
                    2
                ),

            "fifty_two_week_high":
                (
                    round(
                        float(
                            fifty_two_week_high
                        ),
                        2
                    )
                    if fifty_two_week_high is not None
                    else None
                ),

            "fifty_two_week_low":
                (
                    round(
                        float(
                            fifty_two_week_low
                        ),
                        2
                    )
                    if fifty_two_week_low is not None
                    else None
                ),

            "market_cap":
                (
                    float(
                        market_cap
                    )
                    if market_cap is not None
                    else None
                ),

            "pe_ratio":
                (
                    round(
                        float(
                            pe_ratio
                        ),
                        2
                    )
                    if pe_ratio is not None
                    else None
                ),

            "sector":
                sector,

            "industry":
                industry,

            "website":
                website,

            "business_summary":
                business_summary,

            "employees":
                employees,

            "country":
                country,

            "city":
                city,

            "currency":
                currency,

            "exchange":
                exchange
        }


    except HTTPException:
        raise


    except Exception as error:

        print(
            "Market quote error:",
            error
        )

        raise HTTPException(
            status_code=500,
            detail="Unable to fetch market data"
        )


# =========================================================
# MULTIPLE MARKET QUOTES
# =========================================================

@router.get("/quotes")
def get_multiple_quotes(
    symbols: str = Query(..., min_length=1),
    current_user: dict = Depends(get_current_user)
):

    try:

        symbol_list = [

            symbol
            .strip()
            .upper()

            for symbol
            in symbols.split(",")

            if symbol.strip()
        ]


        if not symbol_list:

            return []


        # Remove duplicates while preserving order
        symbol_list = list(
            dict.fromkeys(
                symbol_list
            )
        )


        print(
            "Loading market symbols:",
            symbol_list
        )


        data = yf.download(
            tickers=symbol_list,
            period="5d",
            interval="1d",
            group_by="ticker",
            auto_adjust=False,
            progress=False,
            threads=True
        )


        results = []


        for symbol in symbol_list:

            try:

                if len(symbol_list) > 1:

                    history = (
                        data[symbol]
                    )

                else:

                    history = (
                        data
                    )


                history = (
                    history.dropna(
                        subset=[
                            "Close"
                        ]
                    )
                )


                if history.empty:

                    results.append({
                        "symbol":
                            symbol,

                        "available":
                            False
                    })

                    continue


                current_price = float(
                    history[
                        "Close"
                    ].iloc[-1]
                )


                if len(history) >= 2:

                    previous_close = float(
                        history[
                            "Close"
                        ].iloc[-2]
                    )

                else:

                    previous_close = (
                        current_price
                    )


                change = (
                    current_price -
                    previous_close
                )


                change_percent = 0


                if previous_close != 0:

                    change_percent = (
                        change /
                        previous_close
                    ) * 100


                results.append({

                    "symbol":
                        symbol,

                    "available":
                        True,

                    "price":
                        round(
                            current_price,
                            2
                        ),

                    "previous_close":
                        round(
                            previous_close,
                            2
                        ),

                    "change":
                        round(
                            change,
                            2
                        ),

                    "change_percent":
                        round(
                            change_percent,
                            2
                        )
                })


            except Exception as error:

                print(
                    f"Error processing {symbol}:",
                    error
                )


                results.append({

                    "symbol":
                        symbol,

                    "available":
                        False
                })


        return results


    except Exception as error:

        print(
            "Multiple quote error:",
            error
        )

        raise HTTPException(
            status_code=500,
            detail="Unable to fetch market data"
        )


# =========================================================
# STOCK PRICE HISTORY
# =========================================================

@router.get("/history")
def get_stock_history(
    symbol: str = Query(..., min_length=1),
    period: str = Query(default="1mo"),
    current_user: dict = Depends(get_current_user)
):

    try:

        clean_symbol = (
            symbol
            .strip()
            .upper()
        )


        clean_period = (
            period
            .strip()
            .lower()
        )


        allowed_periods = {
            "1d",
            "5d",
            "1mo",
            "6mo",
            "1y",
            "5y"
        }


        if clean_period not in allowed_periods:

            raise HTTPException(
                status_code=400,
                detail="Invalid chart period"
            )

        interval_map = {
            "1d": "5m",
            "5d": "15m",
            "1mo": "1d",
            "6mo": "1d",
            "1y": "1d",
            "5y": "1wk"
        }

        ticker = yf.Ticker(
            clean_symbol
        )


        history = ticker.history(
            period=clean_period,
            interval=interval_map[clean_period]
        )

        if history.empty:

            raise HTTPException(
                status_code=404,
                detail="Historical market data not found"
            )


        points = []


        for timestamp, row in history.iterrows():

            close_price = row.get(
                "Close"
            )


            if close_price is None:
                continue


            import math
            try:
                price = float(
                    close_price
                )

                if not math.isfinite(price):
                    continue
            except (
                ValueError,
                TypeError
            ):
                continue

            points.append({

                "timestamp":
                    timestamp.isoformat(),

                "price":
                    round(
                        price,
                        2
                    )
            })


        if not points:

            raise HTTPException(
                status_code=404,
                detail="No price history available"
            )


        start_price = (
            points[0]["price"]
        )


        end_price = (
            points[-1]["price"]
        )


        change = (
            end_price -
            start_price
        )


        change_percent = 0


        if start_price != 0:

            change_percent = (
                change /
                start_price
            ) * 100


        return {

            "symbol":
                clean_symbol,

            "period":
                clean_period,

            "start_price":
                start_price,

            "end_price":
                end_price,

            "change":
                round(
                    change,
                    2
                ),

            "change_percent":
                round(
                    change_percent,
                    2
                ),

            "points":
                points
        }


    except HTTPException:
        raise


    except Exception as error:

        print(
            "History error:",
            error
        )

        raise HTTPException(
            status_code=500,
            detail="Unable to fetch stock history"
        )