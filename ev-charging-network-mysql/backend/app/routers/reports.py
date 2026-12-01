from fastapi import APIRouter

from ..db import tx
from ..queries import QUERIES

router = APIRouter(prefix="/api/reports", tags=["reports"])


def _run(name: str) -> dict:
    sql = QUERIES[name]
    with tx() as cur:
        cur.execute(sql)
        return {"name": name, "query": sql, "rows": cur.fetchall()}


@router.get("/station-revenue")
def station_revenue():
    """Aggregate + join report grouped by station."""
    return _run("station_revenue")


@router.get("/peak-congestion")
def peak_congestion():
    """Nested-subquery report: stations above 80% port utilisation during 18:00-22:00."""
    return _run("peak_congestion")


@router.get("/health-view")
def health_view():
    """Rows of the Station_Health_Revenue_View database view."""
    return _run("health_view")
