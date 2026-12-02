"""本地持久化：排除规则、清理历史、界面偏好。

数据统一存在 %LOCALAPPDATA%\\QingfengCleaner\\，不污染安装目录。
"""

from __future__ import annotations

import json
import os
import threading
import time
import uuid

from .paths import ENV, is_under, lower, norm

DATA_DIR = os.path.join(ENV.get("LOCALAPPDATA") or os.path.expanduser("~"), "QingfengCleaner")
HISTORY_FILE = os.path.join(DATA_DIR, "history.json")
EXCLUSIONS_FILE = os.path.join(DATA_DIR, "exclusions.json")
SETTINGS_FILE = os.path.join(DATA_DIR, "settings.json")

MAX_HISTORY = 300

_lock = threading.RLock()


def _ensure_dir() -> None:
    try:
        os.makedirs(DATA_DIR, exist_ok=True)
    except OSError:
        pass


def _read_json(path: str, default):
    try:
        with open(path, "r", encoding="utf-8") as fh:
            return json.load(fh)
    except (OSError, ValueError):
        return default


def _write_json(path: str, payload) -> None:
    _ensure_dir()
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(payload, fh, ensure_ascii=False, indent=2)
    os.replace(tmp, path)


# ------------------------------------------------------------------ 排除规则


def load_exclusions() -> list[dict]:
    with _lock:
        data = _read_json(EXCLUSIONS_FILE, [])
    if not isinstance(data, list):
        return []
    result = []
    for entry in data:
        if isinstance(entry, dict) and entry.get("path"):
            result.append(
                {
                    "path": entry["path"],
                    "note": entry.get("note") or "",
                    "addedAt": entry.get("addedAt") or 0,
                }
            )
    return result


def add_exclusion(path: str, note: str = "") -> dict:
    target = norm(path)
    if not target:
        raise ValueError("路径不能为空")
    with _lock:
        rules = load_exclusions()
        for rule in rules:
            if lower(rule["path"]) == lower(target):
                raise ValueError("这个路径已经在排除列表里了")
        entry = {"path": target, "note": note.strip()[:80], "addedAt": int(time.time() * 1000)}
        rules.append(entry)
        _write_json(EXCLUSIONS_FILE, rules)
    return entry


def remove_exclusion(path: str) -> bool:
    target = lower(path)
    with _lock:
        rules = load_exclusions()
        kept = [r for r in rules if lower(r["path"]) != target]
        if len(kept) == len(rules):
            return False
        _write_json(EXCLUSIONS_FILE, kept)
    return True


def build_exclusion_matcher() -> "callable":
    """返回一个判断路径是否被排除的函数。"""
    rules = load_exclusions()
    normalized = []
    for rule in rules:
        try:
            normalized.append(norm(rule["path"]))
        except (ValueError, OSError):
            continue

    if not normalized:
        def _never(_path: str) -> bool:
            return False

        return _never

    def _match(path: str) -> bool:
        for rule in normalized:
            if lower(path) == lower(rule) or is_under(path, rule):
                return True
        return False

    return _match


# ------------------------------------------------------------------ 清理历史


def load_history() -> list[dict]:
    with _lock:
        data = _read_json(HISTORY_FILE, [])
    if not isinstance(data, list):
        return []
    return [entry for entry in data if isinstance(entry, dict)]


def append_history(
    deleted: int,
    failed: int,
    freed_bytes: int,
    top_items: list[dict] | None = None,
    mode: str = "clean",
) -> dict:
    entry = {
        "id": uuid.uuid4().hex[:12],
        "at": int(time.time() * 1000),
        "deleted": int(deleted),
        "failed": int(failed),
        "freed": int(freed_bytes),
        "mode": mode,
        "top": (top_items or [])[:8],
    }
    with _lock:
        history = load_history()
        history.append(entry)
        if len(history) > MAX_HISTORY:
            history = history[-MAX_HISTORY:]
        _write_json(HISTORY_FILE, history)
    return entry


def clear_history() -> None:
    with _lock:
        _write_json(HISTORY_FILE, [])


def history_summary(history: list[dict]) -> dict:
    now = time.time()

    # 即使没有记录也返回 30 天骨架，图表才不会塌成空白
    buckets: dict[str, int] = {}
    total_freed = 0
    total_deleted = 0
    for entry in history:
        total_freed += int(entry.get("freed") or 0)
        total_deleted += int(entry.get("deleted") or 0)
        stamp = (entry.get("at") or 0) / 1000.0
        if now - stamp > 30 * 86400:
            continue
        day = time.strftime("%Y-%m-%d", time.localtime(stamp))
        buckets[day] = buckets.get(day, 0) + int(entry.get("freed") or 0)

    days = []
    for offset in range(29, -1, -1):
        day = time.strftime("%Y-%m-%d", time.localtime(now - offset * 86400))
        days.append({"date": day, "freed": buckets.get(day, 0)})

    return {
        "count": len(history),
        "totalFreed": total_freed,
        "totalDeleted": total_deleted,
        "lastAt": history[-1].get("at") if history else None,
        "days": days,
    }


# ------------------------------------------------------------------ 设置


def load_settings() -> dict:
    with _lock:
        data = _read_json(SETTINGS_FILE, {})
    return data if isinstance(data, dict) else {}


def update_settings(patch: dict) -> dict:
    with _lock:
        current = load_settings()
        current.update(patch or {})
        _write_json(SETTINGS_FILE, current)
    return current
