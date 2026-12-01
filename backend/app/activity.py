"""Activity log: every data change is written to the activity_log table (same transaction as the change)
and printed to the backend console once that transaction has committed."""
import json
import logging
from contextvars import ContextVar
from typing import Any

ENSURE_SQL = """
CREATE TABLE IF NOT EXISTS activity_log (
    log_id     INT          NOT NULL AUTO_INCREMENT PRIMARY KEY,
    created_at DATETIME(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    action     VARCHAR(20)  NOT NULL,
    entity     VARCHAR(30)  NOT NULL,
    entity_id  INT          NULL,
    summary    TEXT         NOT NULL,
    details    JSON         NULL
) ENGINE = InnoDB
"""

logger = logging.getLogger("ev.activity")
if not logger.handlers:
    _h = logging.StreamHandler()
    _h.setFormatter(logging.Formatter("%(asctime)s | ACTIVITY | %(message)s", "%H:%M:%S"))
    logger.addHandler(_h)
    logger.setLevel(logging.INFO)
    logger.propagate = False

_pending: ContextVar[list[str] | None] = ContextVar("pending_activity", default=None)


def _dumps(o: Any) -> str:
    return json.dumps(o, default=str)


def log_event(cur, action: str, entity: str, entity_id: int | None, summary: str,
              details: dict[str, Any] | None = None) -> None:
    cur.execute(
        "INSERT INTO activity_log (action, entity, entity_id, summary, details) VALUES (%s,%s,%s,%s,%s)",
        (action, entity, entity_id, summary, _dumps(details) if details is not None else None),
    )
    pending = _pending.get()
    if pending is not None:
        pending.append(f"{action:<13} {entity} #{entity_id} | {summary}" + (f" | {_dumps(details)}" if details else ""))


def begin():
    return _pending.set([])


def flush() -> None:
    for line in _pending.get() or []:
        logger.info(line)


def end(token) -> None:
    _pending.reset(token)
