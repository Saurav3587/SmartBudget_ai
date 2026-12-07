from datetime import datetime
from fastapi import HTTPException


def parse_month_range(month: str | None) -> tuple[datetime | None, datetime | None]:
    """Parse an optional YYYY-MM string into [start, end) datetime bounds."""
    if not month:
        return None, None

    try:
        start = datetime.strptime(month, "%Y-%m")
    except ValueError:
        raise HTTPException(
            status_code=400,
            detail="Invalid month format. Use YYYY-MM",
        )

    end = (
        datetime(start.year + 1, 1, 1)
        if start.month == 12
        else datetime(start.year, start.month + 1, 1)
    )
    return start, end
