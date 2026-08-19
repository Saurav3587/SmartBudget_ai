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


FINNHUB_API_KEY = os.getenv(
    "FINNHUB_API_KEY"
)


def check_api_key():

    if not FINNHUB_API_KEY:

        raise HTTPException(
            status_code=500,
            detail="Finnhub API key is not configured"
        )


# =========================================================
# SEARCH ASSETS
# =========================================================

@router.get("/search")
def search_assets(
    q: str = Query(
        ...,
        min_length=2
    ),
    current_user: dict = Depends(
        get_current_user
    )
):

    check_api_key()

    try:

        response = requests.get(
            "https://finnhub.io/api/v1/search",
            params={
                "q": q,
                "token": FINNHUB_API_KEY
            },
            timeout=10
        )


        if response.status_code == 429:

            raise HTTPException(
                status_code=429,
                detail="Finnhub rate limit reached"
            )


        response.raise_for_status()


        data = response.json()


        results = []


        for item in data.get(
            "result",
            []
        )[:10]:

            results.append({

                "symbol":
                    item.get(
                        "symbol",
                        ""
                    ),

                "name":
                    item.get(
                        "description",
                        item.get(
                            "symbol",
                            ""
                        )
                    ),

                "type":
                    item.get(
                        "type",
                        ""
                    ),

                "exchange":
                    ""

            })


        return results


    except HTTPException:
        raise


    except requests.RequestException as error:

        print(
            "Finnhub search error:",
            error
        )

        raise HTTPException(
            status_code=502,
            detail="Unable to connect to market data provider"
        )


# =========================================================
# MARKET QUOTE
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

    check_api_key()

    try:

        response = requests.get(
            "https://finnhub.io/api/v1/quote",
            params={
                "symbol":
                    symbol.upper(),

                "token":
                    FINNHUB_API_KEY
            },
            timeout=10
        )


        if response.status_code == 429:

            raise HTTPException(
                status_code=429,
                detail="Finnhub rate limit reached"
            )


        response.raise_for_status()


        data =response.json()


        current_price =float(
                data.get(
                    "c",
                    0
                ) or 0
            )


        previous_close = float(
                data.get(
                    "pc",
                    0
                ) or 0
            )


        if (
            current_price == 0 and
            previous_close == 0
        ):

            raise HTTPException(
                status_code=404,
                detail="Market data not found for this symbol"
            )


        change = float(
                data.get(
                    "d",
                    0
                ) or 0
            )


        change_percent = float(
                data.get(
                    "dp",
                    0
                ) or 0
            )


        return {

            "symbol":
                symbol.upper(),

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

            "high":
                round(
                    float(
                        data.get(
                            "h",
                            0
                        ) or 0
                    ),
                    2
                ),

            "low":
                round(
                    float(
                        data.get(
                            "l",
                            0
                        ) or 0
                    ),
                    2
                ),

            "open":
                round(
                    float(
                        data.get(
                            "o",
                            0
                        ) or 0
                    ),
                    2
                )

        }


    except HTTPException:
        raise


    except requests.RequestException as error:

        print(
            "Finnhub quote error:",
            error
        )

        raise HTTPException(
            status_code=502,
            detail="Unable to connect to market data provider"
        )