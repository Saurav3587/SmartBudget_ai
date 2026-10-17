import math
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
# SINGLE MARKET QUOTE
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

        # Remove rows where Close is NaN
        history = history.dropna(
            subset=["Close"]
        )

        if history.empty:

            raise HTTPException(
                status_code=404,
                detail="Valid market price not found"
            )


        # =========================================
        # SAFE NUMBER FUNCTION
        # =========================================

        def safe_float(value):

            try:

                number = float(value)

                if not math.isfinite(number):
                    return None

                return number

            except (
                TypeError,
                ValueError
            ):

                return None


        # =========================================
        # CURRENT PRICE
        # =========================================

        current_price = safe_float(
            history["Close"].iloc[-1]
        )

        if current_price is None:

            raise HTTPException(
                status_code=404,
                detail="Current market price unavailable"
            )


        # =========================================
        # OPEN / HIGH / LOW
        # =========================================

        open_price = safe_float(
            history["Open"].iloc[-1]
        )

        high_price = safe_float(
            history["High"].iloc[-1]
        )

        low_price = safe_float(
            history["Low"].iloc[-1]
        )


        # =========================================
        # PREVIOUS CLOSE
        # =========================================

        if len(history) >= 2:

            previous_close = safe_float(
                history["Close"].iloc[-2]
            )

        else:

            previous_close = current_price


        if previous_close is None:

            previous_close = current_price


        # =========================================
        # CHANGE
        # =========================================

        change = (
            current_price -
            previous_close
        )


        if previous_close != 0:

            change_percent = (
                change /
                previous_close
            ) * 100

        else:

            change_percent = 0.0


        # =========================================
        # COMPANY INFORMATION
        # =========================================

        try:

            info = (
                ticker.info
                or {}
            )

        except Exception as error:

            print(
                f"Ticker info error for {clean_symbol}:",
                error
            )

            info = {}


        # =========================================
        # SAFE INFO NUMBERS
        # =========================================

        fifty_two_week_high = safe_float(
            info.get(
                "fiftyTwoWeekHigh"
            )
        )

        fifty_two_week_low = safe_float(
            info.get(
                "fiftyTwoWeekLow"
            )
        )

        market_cap = safe_float(
            info.get(
                "marketCap"
            )
        )

        pe_ratio = safe_float(
            info.get(
                "trailingPE"
            )
        )

        if pe_ratio is None:

            pe_ratio = safe_float(
                info.get(
                    "forwardPE"
                )
            )


        employees = safe_float(
            info.get(
                "fullTimeEmployees"
            )
        )


        # =========================================
        # FINAL RESPONSE
        # =========================================

        return {

            "symbol":
                clean_symbol,

            "name":
                (
                    info.get("longName")
                    or info.get("shortName")
                    or clean_symbol
                ),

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
                (
                    round(
                        open_price,
                        2
                    )
                    if open_price is not None
                    else None
                ),

            "high":
                (
                    round(
                        high_price,
                        2
                    )
                    if high_price is not None
                    else None
                ),

            "low":
                (
                    round(
                        low_price,
                        2
                    )
                    if low_price is not None
                    else None
                ),

            "fifty_two_week_high":
                (
                    round(
                        fifty_two_week_high,
                        2
                    )
                    if fifty_two_week_high is not None
                    else None
                ),

            "fifty_two_week_low":
                (
                    round(
                        fifty_two_week_low,
                        2
                    )
                    if fifty_two_week_low is not None
                    else None
                ),

            "market_cap":
                market_cap,

            "pe_ratio":
                (
                    round(
                        pe_ratio,
                        2
                    )
                    if pe_ratio is not None
                    else None
                ),

            "sector":
                info.get(
                    "sector"
                ),

            "industry":
                info.get(
                    "industry"
                ),

            "website":
                info.get(
                    "website"
                ),

            "business_summary":
                info.get(
                    "longBusinessSummary"
                ),

            "employees":
                (
                    int(employees)
                    if employees is not None
                    else None
                ),

            "country":
                info.get(
                    "country"
                ),

            "city":
                info.get(
                    "city"
                ),

            "currency":
                (
                    info.get("currency")
                    or "INR"
                ),

            "exchange":
                (
                    info.get("exchange")
                    or ""
                )
        }


    except HTTPException:

        raise


    except Exception as error:

        print(
            f"Market quote error for {symbol}:",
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
            symbol.strip().upper()
            for symbol in symbols.split(",")
            if symbol.strip()
        ]

        if not symbol_list:
            return []

        # Remove duplicates
        symbol_list = list(
            dict.fromkeys(symbol_list)
        )

        print(
            "Loading market symbols:",
            symbol_list
        )

        results = []


        for symbol in symbol_list:

            try:

                ticker = yf.Ticker(
                    symbol
                )

                history = ticker.history(
                    period="5d",
                    interval="1d",
                    auto_adjust=False
                )

                # Remove invalid rows
                if not history.empty:

                    history = history.dropna(
                        subset=["Close"]
                    )


                if history.empty:

                    print(
                        f"No market data for {symbol}"
                    )

                    results.append({
                        "symbol": symbol,
                        "available": False
                    })

                    continue


                current_price = float(
                    history["Close"].iloc[-1]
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


                # Try to get exchange/currency/name,
                # but don't fail quote if info is unavailable.
                try:

                    info = (
                        ticker.info
                        or {}
                    )

                except Exception:

                    info = {}


                results.append({

                    "symbol":
                        symbol,

                    "available":
                        True,

                    "name":
                        (
                            info.get("longName")
                            or info.get("shortName")
                            or symbol
                        ),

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

                    "currency":
                        (
                            info.get("currency")
                            or "INR"
                        ),

                    "exchange":
                        (
                            info.get("exchange")
                            or ""
                        )
                })


            except Exception as error:

                print(
                    f"Quote error for {symbol}:",
                    error
                )

                results.append({
                    "symbol": symbol,
                    "available": False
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