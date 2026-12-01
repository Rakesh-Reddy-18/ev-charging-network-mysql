"""MySQL access (PyMySQL) with a tiny connection pool. DECIMAL columns are returned as float."""
import os
import queue
from contextlib import contextmanager
from pathlib import Path
from typing import Iterator

import pymysql
from pymysql.constants import FIELD_TYPE
from pymysql.converters import conversions
from pymysql.cursors import DictCursor

from . import activity


def _load_env_file() -> None:
    """Read backend/.env (KEY=VALUE lines) without overriding variables already set in the shell."""
    path = Path(__file__).resolve().parents[1] / ".env"
    if not path.exists():
        return
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if line and not line.startswith("#") and "=" in line:
            k, v = line.split("=", 1)
            os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


_load_env_file()

_CONV = dict(conversions)
_CONV[FIELD_TYPE.NEWDECIMAL] = float
_CONV[FIELD_TYPE.DECIMAL] = float

_pool: "queue.LifoQueue[pymysql.connections.Connection]" = queue.LifoQueue(maxsize=10)


def _connect() -> pymysql.connections.Connection:
    return pymysql.connect(
        host=os.getenv("DB_HOST", "localhost"), port=int(os.getenv("DB_PORT", "3306")),
        user=os.getenv("DB_USER", "root"), password=os.getenv("DB_PASSWORD", ""),
        database=os.getenv("DB_NAME", "ev_network"), charset="utf8mb4",
        cursorclass=DictCursor, autocommit=False, conv=_CONV,
        # IST wall-clock times; READ COMMITTED so reads after a row lock always see the latest data
        init_command="SET time_zone = '+05:30', transaction_isolation = 'READ-COMMITTED'",
    )


@contextmanager
def tx() -> Iterator[pymysql.cursors.DictCursor]:
    """One transaction per API call: commits on success, rolls back on any exception."""
    try:
        conn = _pool.get_nowait()
        conn.ping(reconnect=True)
    except queue.Empty:
        conn = _connect()
    token = activity.begin()
    try:
        with conn.cursor() as cur:
            yield cur
        conn.commit()
        activity.flush()          # only reached when the transaction committed
    except BaseException:
        conn.rollback()
        raise
    finally:
        activity.end(token)
        try:
            _pool.put_nowait(conn)
        except queue.Full:
            conn.close()
