import os
import requests

from fastapi import (
    APIRouter,
    Depends,
    HTTPException,
    Query
)

from dotenv import load_dotenv

from ..security import get_current_user


load_dotenv()


router = APIRouter(
    prefix="/api/market",
    tags=["Market"]
)


ALPHA_VANTAGE_API_KEY = os.getenv(
    "ALPHA_VANTAGE_API_KEY"
)


ALPHA_VANTAGE_URL = (
    "https://www.alphavantage.co/query"
)


# =========================================================
# CHECK API KEY
# =========================================================

def check_api_key():

    if not ALPHA_VANTAGE_API_KEY:

        raise HTTPException(
            status_code=500,
            detail="Alpha Vantage API key is not configured"
        )


# =========================================================
# ALPHA VANTAGE REQUEST
# =========================================================

def alpha_request(params: dict):

    check_api_key()

    params["apikey"] = (
        ALPHA_VANTAGE_API_KEY
    )

    try:

        response = requests.get(
            ALPHA_VANTAGE_URL,
            params=params,
            timeout=15
        )

        response.raise_for_status()

        data = response.json()


        # API limit message
        if "Note" in data:

            raise HTTPException(
                status_code=429,
                detail="Alpha Vantage API limit reached"
            )


        # API information/error
        if "Information" in data:

            raise HTTPException(
                status_code=429,
                detail=data["Information"]
            )


        if "Error Message" in data:

            raise HTTPException(
                status_code=404,
                detail="Market data not found"
            )


        return data


    except HTTPException:
        raise


    except requests.RequestException as error:

        print(
            "Alpha Vantage error:",
            error
        )

        raise HTTPException(
            status_code=502,
            detail="Unable to connect to market data provider"
        )

# =========================================================
# SEARCH ASSETS
# =========================================================

@router.get("/search")
def search_assets(
    q: str = Query(..., min_length=2),
    current_user: dict = Depends(get_current_user)
):

    query = q.strip()

    if not query:
        return []

    data = alpha_request({
        "function": "SYMBOL_SEARCH",
        "keywords": query
    })

    # Debug temporarily
    print("ALPHA SEARCH RESPONSE:", data)

    matches = data.get(
        "bestMatches",
        []
    )

    results = []

    for item in matches:

        symbol = (
            item.get("1. symbol")
            or ""
        )

        name = (
            item.get("2. name")
            or symbol
        )

        asset_type = (
            item.get("3. type")
            or "Stock"
        )

        region = (
            item.get("4. region")
            or ""
        )

        currency = (
            item.get("8. currency")
            or ""
        )

        if not symbol:
            continue

        results.append({
            "symbol": symbol,
            "name": name,
            "type": asset_type,
            "region": region,
            "currency": currency
        })

    return results[:10]

# =========================================================
# QUOTE
# =========================================================

@router.get("/quote")
def get_quote(
    symbol: str = Query(
        ...,
        min_length=1
    ),
    current_user: dict = Depends(
        get_current_user
    )
):

    data = alpha_request({

        "function":
            "GLOBAL_QUOTE",

        "symbol":
            symbol.strip()

    })


    quote = data.get(
        "Global Quote",
        {}
    )


    if not quote:

        raise HTTPException(
            status_code=404,
            detail="Market data not found for this symbol"
        )


    price = float(
        quote.get(
            "05. price",
            0
        ) or 0
    )


    previous_close = float(
        quote.get(
            "08. previous close",
            0
        ) or 0
    )


    change = float(
        quote.get(
            "09. change",
            0
        ) or 0
    )


    percent_text = (
        quote.get(
            "10. change percent",
            "0%"
        )
        .replace(
            "%",
            ""
        )
    )


    try:

        change_percent = float(
            percent_text
        )

    except ValueError:

        change_percent = 0.0


    return {

        "symbol":
            quote.get(
                "01. symbol",
                symbol
            ),

        "price":
            round(
                price,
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
                float(
                    quote.get(
                        "02. open",
                        0
                    ) or 0
                ),
                2
            ),

        "high":
            round(
                float(
                    quote.get(
                        "03. high",
                        0
                    ) or 0
                ),
                2
            ),

        "low":
            round(
                float(
                    quote.get(
                        "04. low",
                        0
                    ) or 0
                ),
                2
            )

    }