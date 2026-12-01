"""Loads the named SQL blocks from db/queries.sql (single source of truth for the reports)."""
import os
import re
from pathlib import Path

_DEFAULT = Path(__file__).resolve().parents[2] / "db" / "queries.sql"


def load_queries() -> dict[str, str]:
    text = Path(os.getenv("QUERIES_PATH", str(_DEFAULT))).read_text(encoding="utf-8")
    parts = re.split(r"^-- name:\s*(\w+)\s*$", text, flags=re.M)
    return {parts[i]: parts[i + 1].strip() for i in range(1, len(parts), 2)}


QUERIES = load_queries()
