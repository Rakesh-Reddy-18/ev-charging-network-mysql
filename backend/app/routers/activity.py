import json

from fastapi import APIRouter, Query

from ..db import tx

router = APIRouter(prefix="/api", tags=["activity"])


@router.get("/activity")
def list_activity(limit: int = Query(100, ge=1, le=500),
                  entity: str | None = Query(None, description="comma-separated: user,vehicle,tariff,session,port,station")):
    """Newest-first log of every create / update / delete / session / port event."""
    ents = tuple(e for e in (entity or "").split(",") if e)
    with tx() as cur:
        if ents:
            cur.execute("SELECT * FROM activity_log WHERE entity IN %s ORDER BY log_id DESC LIMIT %s", (ents, limit))
        else:
            cur.execute("SELECT * FROM activity_log ORDER BY log_id DESC LIMIT %s", (limit,))
        rows = cur.fetchall()
    for r in rows:      # MySQL returns JSON columns as text
        if isinstance(r["details"], (str, bytes)):
            r["details"] = json.loads(r["details"])
    return rows
