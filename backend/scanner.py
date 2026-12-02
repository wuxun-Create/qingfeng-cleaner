"""扫描引擎：智能扫描（已知缓存位置）+ 深度扫描（全盘扩展）。"""

from __future__ import annotations

import concurrent.futures
import os
import re
import time
from typing import Callable, Iterable

from .paths import (
    age_days,
    basename,
    dir_stats,
    expand_pattern,
    is_link_like,
    is_under,
    item_id,
    lower,
    pretty_date,
)
from .resolver import RESOLVER
from .rules import CATEGORIES, RULES
from .store import build_exclusion_matcher

Progress = Callable[[dict], None]

MAX_CHILDREN_PER_RULE = 500
MAX_ITEMS_PER_DIR = 6000
MAX_ITEMS_PER_DIR_WIDE = 9000


# ------------------------------------------------------------------ 组装结果


def _owner_json(owner: dict) -> dict:
    return {
        "exe": owner.get("exe"),
        "exePath": owner.get("exePath"),
        "label": owner.get("label"),
        "confidence": owner.get("confidence") or "low",
        "basis": owner.get("basis"),
    }


def _make_item(rule: dict, path: str, is_dir: bool, stats: dict, mtime: float, scope: str, owner: dict) -> dict:
    return {
        "id": item_id(rule["id"], path),
        "path": path,
        "name": basename(path),
        "isDir": is_dir,
        "size": stats["bytes"],
        "sizeTruncated": bool(stats.get("truncated")),
        "fileCount": stats["files"],
        "dirCount": stats["dirs"],
        "modified": pretty_date(mtime),
        "category": rule["category"],
        "categoryLabel": CATEGORIES.get(rule["category"], "其他"),
        "ruleId": rule["id"],
        "ruleName": rule["name"],
        "verdict": rule["verdict"],
        "reason": rule["reason"],
        "needsAdmin": bool(rule.get("needs_admin")),
        "selectByDefault": rule["verdict"] == "safe" and rule.get("select_by_default", True),
        "foundBy": rule.get("found_by", "smart"),
        "owner": _owner_json(owner),
        "scope": scope,
    }


# ------------------------------------------------------------------ 收集目标


def _collect_targets(rule: dict) -> tuple[list[dict], list[str]]:
    matches: list[str] = []
    seen: set[str] = set()
    for pattern in rule["patterns"]:
        for found in expand_pattern(pattern):
            key = lower(found)
            if key in seen:
                continue
            seen.add(key)
            matches.append(found)

    targets: list[dict] = []
    owned_dirs: list[str] = []
    mode = rule.get("mode", "folder")

    for match in matches:
        try:
            st = os.lstat(match)
        except OSError:
            continue
        if is_link_like(match, st):
            continue
        is_dir = os.path.isdir(match) and not is_link_like(match, st)

        if mode == "children":
            if not is_dir:
                continue
            owned_dirs.append(match)
            candidates = []
            try:
                it = os.scandir(match)
            except OSError:
                continue
            with it:
                for entry in it:
                    try:
                        if entry.is_symlink() or is_link_like(entry.path):
                            continue
                        est = entry.stat(follow_symlinks=False)
                        child_is_dir = entry.is_dir(follow_symlinks=False)
                        if not child_is_dir and not entry.is_file(follow_symlinks=False):
                            continue
                        min_age = rule.get("min_age_days")
                        if min_age and age_days(est.st_mtime) < min_age:
                            continue
                        if not child_is_dir and est.st_size < rule.get("min_size_bytes", 0):
                            continue
                        candidates.append(
                            {
                                "path": entry.path,
                                "isDir": child_is_dir,
                                "mtime": est.st_mtime,
                                "sizeHint": est.st_size,
                                "scope": match,
                            }
                        )
                    except OSError:
                        continue
            candidates.sort(key=lambda c: (0 if c["isDir"] else 1, -c["sizeHint"]))
            targets.extend(candidates[:MAX_CHILDREN_PER_RULE])
            continue

        if mode == "folder" and not is_dir:
            continue
        if mode == "files" and is_dir:
            continue

        min_age = rule.get("min_age_days")
        if min_age and age_days(st.st_mtime) < min_age:
            continue
        if not is_dir and st.st_size < rule.get("min_size_bytes", 0):
            continue

        targets.append(
            {
                "path": match,
                "isDir": is_dir,
                "mtime": st.st_mtime,
                "sizeHint": st.st_size,
                "scope": os.path.dirname(match),
            }
        )
        if mode == "folder":
            owned_dirs.append(match)

    return targets, owned_dirs


# ------------------------------------------------------------------ 单条规则


def _scan_rule(rule: dict, deadline: float | None) -> tuple[list[dict], list[str]]:
    targets, owned_dirs = _collect_targets(rule)
    if not targets:
        return [], owned_dirs

    wide = rule.get("mode") != "children"
    budget = MAX_ITEMS_PER_DIR_WIDE if wide else MAX_ITEMS_PER_DIR

    def measure(target: dict) -> dict | None:
        if deadline and time.monotonic() > deadline:
            return None
        stats = dir_stats(target["path"], max_seconds=budget / 1000.0)
        if stats.get("missing"):
            return None
        if not stats["files"] and not stats["bytes"]:
            return None
        if not target["isDir"] and stats["bytes"] < rule.get("min_size_bytes", 0):
            return None
        owner = RESOLVER.resolve_for_rule(rule, target["path"])
        return _make_item(rule, target["path"], target["isDir"], stats, target["mtime"], target["scope"], owner)

    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        measured = list(pool.map(measure, targets))

    items = [item for item in measured if item]
    items.sort(key=lambda i: -i["size"])
    limit = rule.get("max_items")
    if limit and len(items) > limit:
        items = items[:limit]
    return items, owned_dirs


# ------------------------------------------------------------------ 去重


def _dedupe(items: list[dict]) -> list[dict]:
    ordered = sorted(items, key=lambda i: len(i["path"]))
    kept: list[dict] = []
    for item in ordered:
        path = item["path"]
        if any(lower(path) == lower(k["path"]) or is_under(path, k["path"]) for k in kept):
            continue
        kept.append(item)
    kept.sort(key=lambda i: -i["size"])
    return kept


def _summarize(items: list[dict], started: float, **extra) -> dict:
    total = sum(i["size"] for i in items)
    return {
        "durationMs": int((time.time() - started) * 1000),
        "itemCount": len(items),
        "totalBytes": total,
        "safeBytes": sum(i["size"] for i in items if i["verdict"] == "safe"),
        "reviewBytes": sum(i["size"] for i in items if i["verdict"] == "review"),
        "riskyBytes": sum(i["size"] for i in items if i["verdict"] == "risky"),
        **extra,
    }


# ------------------------------------------------------------------ 智能扫描


def scan_smart(on_progress: Progress | None = None, max_seconds: float = 120.0) -> dict:
    report = on_progress or (lambda _p: None)
    started = time.time()
    RESOLVER.ensure_index()
    report({"phase": "init", "percent": 1, "label": "正在建立程序索引…"})

    all_items: list[dict] = []
    seen: set[str] = set()
    owned_roots: list[str] = []
    total_rules = len(RULES)
    deadline = time.monotonic() + max_seconds
    timed_out = False

    for index, rule in enumerate(RULES):
        if time.monotonic() > deadline:
            timed_out = True
            report({"phase": "rules", "percent": 99, "label": "扫描时间达到上限，提前汇总结果…"})
            break
        report(
            {
                "phase": "rules",
                "percent": int(index / total_rules * 100),
                "label": f"正在扫描：{rule['name']}",
                "current": rule["name"],
                "ruleIndex": index + 1,
                "ruleTotal": total_rules,
            }
        )
        try:
            items, owned = _scan_rule(rule, deadline)
        except Exception:  # 单条规则失败不影响整体
            continue
        owned_roots.extend(owned)
        for item in items:
            if item["id"] in seen:
                continue
            seen.add(item["id"])
            all_items.append(item)
        report({"itemsFound": len(all_items)})

    items = _dedupe(all_items)

    # 应用用户设置的排除规则
    excluded = build_exclusion_matcher()
    before = len(items)
    items = [item for item in items if not excluded(item["path"])]
    excluded_count = before - len(items)

    stats = _summarize(
        items,
        started,
        mode="smart",
        rulesTotal=total_rules,
        ownedRoots=owned_roots,
        truncated=timed_out,
        excludedCount=excluded_count,
    )
    report({"phase": "done", "percent": 100, "label": "扫描完成", "itemsFound": len(items)})
    return {"items": items, "stats": stats}


# ------------------------------------------------------------------ 深度扫描

CACHE_DIR_NAMES = {
    "cache", "cache2", "caches", "gpucache", "code cache", "shadercache", "grshadercache",
    "dawncache", "cachestorage", "cacheddata", "tempstate", "inetcache", "blob_storage",
    "dxcache", "glcache", "nv_cache", "shader_cache", "mediacache",
}
WEAK_CACHE_NAMES = {"temp", "tmp"}

SKIP_DIR_NAMES = {
    "windows", "winsxs", "windowsapps", "$recycle.bin", "system volume information",
    "recovery", "perflogs", "node_modules", ".git", ".svn", ".hg", "boot", "efi",
    "installer", "servicing", "driverstore", "assembly", "windows defender",
}

_APPDATA_RE = re.compile(r"[\\/](appdata|programdata)[\\/]", re.IGNORECASE)


def _is_appdata(path: str) -> bool:
    return bool(_APPDATA_RE.search(path))


def _deep_file_rule(full: str, name: str, st: os.stat_result) -> dict | None:
    ext = os.path.splitext(name)[1].lower()
    days = age_days(st.st_mtime)
    size = st.st_size
    in_downloads = bool(re.search(r"[\\/]downloads[\\/]", full, re.IGNORECASE))

    if ext in (".tmp", ".temp") and days >= 3 and size >= 1048576:
        return {
            "id": "deep-tmp",
            "name": "深度发现：临时文件",
            "category": "temp",
            "verdict": "review",
            "reason": "深度扫描发现的临时文件（3 天未修改），可能属于某个程序或安装过程，确认来源后可删除。",
        }
    if ext == ".log" and days >= 30 and size >= 5242880:
        return {
            "id": "deep-log",
            "name": "深度发现：旧日志",
            "category": "log",
            "verdict": "review",
            "reason": "30 天未更新的日志文件，体积较大。若不需要排查问题可删除。",
        }
    if ext == ".dmp" and size >= 1048576:
        return {
            "id": "deep-dump",
            "name": "深度发现：崩溃转储",
            "category": "log",
            "verdict": "review",
            "reason": "程序崩溃转储文件，仅开发 / 排查用途，通常可以删除。",
        }
    if ext in (".crdownload", ".part") and days >= 3:
        return {
            "id": "deep-partial",
            "name": "深度发现：残缺下载",
            "category": "leftover",
            "verdict": "review",
            "reason": "未完成的下载残留（浏览器 / 下载器中断产生），确认不需要续传后可删除。",
        }
    if name.lower() == "thumbs.db":
        return {
            "id": "deep-thumbs",
            "name": "深度发现：缩略图数据库",
            "category": "app",
            "verdict": "safe",
            "reason": "Windows 自动生成的缩略图缓存，可安全删除并自动重建。",
        }
    if ext in (".old", ".bak") and days >= 90 and size >= 10485760:
        return {
            "id": "deep-backup",
            "name": "深度发现：旧备份",
            "category": "leftover",
            "verdict": "review",
            "reason": "90 天未修改的备份文件，体积较大。请确认原文件仍可用后再删除。",
        }
    if ext in (".exe", ".msi") and in_downloads and days >= 30 and size >= 20971520:
        return {
            "id": "deep-installer",
            "name": "深度发现：旧安装包",
            "category": "leftover",
            "verdict": "review",
            "reason": "下载目录中 30 天前的安装包，确认不再需要后可删除，之后需重新下载。",
        }
    if name.startswith("~$") and days >= 30:
        return {
            "id": "deep-office-lock",
            "name": "深度发现：Office 锁文件",
            "category": "temp",
            "verdict": "review",
            "reason": "Office 异常退出后留下的临时锁文件，通常可安全删除。",
        }
    return None


def scan_deep(
    on_progress: Progress | None = None,
    max_seconds: float = 120.0,
    deep_max_seconds: float = 180.0,
    max_extra_items: int = 2000,
) -> dict:
    report = on_progress or (lambda _p: None)
    started = time.time()

    def smart_progress(payload: dict) -> None:
        percent = 30 if payload.get("phase") == "done" else min(30, int(payload.get("percent", 0) * 0.3))
        label = payload.get("label") or "智能扫描阶段"
        report({**payload, "percent": percent, "label": f"智能扫描阶段 · {label}"})

    base = scan_smart(smart_progress, max_seconds=max_seconds)
    items: list[dict] = list(base["items"])
    owned_roots = base["stats"]["ownedRoots"]
    covered = {lower(p) for p in owned_roots}
    existing = {i["id"] for i in items}

    budget = time.monotonic() + deep_max_seconds
    scanned_dirs = 0
    scanned_files = 0
    extra = 0
    truncated = False
    last_report = 0

    stack = [("C:\\", 0)]
    while stack:
        if time.monotonic() > budget or extra >= max_extra_items:
            truncated = True
            break
        current, depth = stack.pop()
        try:
            it = os.scandir(current)
        except OSError:
            continue
        scanned_dirs += 1
        if scanned_dirs - last_report >= 150:
            last_report = scanned_dirs
            report(
                {
                    "phase": "walk",
                    "percent": min(96, 30 + int(scanned_dirs / 9000 * 66)),
                    "label": "深度扫描中…",
                    "current": current,
                    "scannedDirs": scanned_dirs,
                    "scannedFiles": scanned_files,
                    "itemsFound": len(items),
                    "deepTruncated": truncated,
                }
            )

        with it:
            for entry in it:
                if time.monotonic() > budget or extra >= max_extra_items:
                    truncated = True
                    break
                try:
                    if entry.is_symlink() or is_link_like(entry.path):
                        continue
                    if entry.is_dir(follow_symlinks=False):
                        name_lower = entry.name.lower()
                        if name_lower in SKIP_DIR_NAMES:
                            continue
                        if lower(entry.path) in covered:
                            continue
                        if depth >= 30:
                            continue

                        if name_lower in CACHE_DIR_NAMES or name_lower in WEAK_CACHE_NAMES:
                            if not _is_appdata(entry.path):
                                stack.append((entry.path, depth + 1))
                                continue
                            stats = dir_stats(entry.path, max_seconds=6.0)
                            scanned_files += stats["files"]
                            if stats["bytes"] >= 5 * 1024 * 1024:
                                rule = {
                                    "id": "deep-cache",
                                    "name": "深度发现：缓存目录",
                                    "category": "app",
                                    "verdict": "review",
                                    "reason": "深度扫描发现的缓存目录，删除前请确认对应程序可以自行重建缓存。",
                                }
                                owner = RESOLVER.resolve_for_path(entry.path)
                                item = _make_item(
                                    rule, entry.path, True, stats, entry.stat(follow_symlinks=False).st_mtime, current, owner
                                )
                                item["foundBy"] = "deep"
                                if item["id"] not in existing:
                                    existing.add(item["id"])
                                    items.append(item)
                                    extra += 1
                            continue
                        stack.append((entry.path, depth + 1))
                    elif entry.is_file(follow_symlinks=False):
                        scanned_files += 1
                        st = entry.stat(follow_symlinks=False)
                        rule = _deep_file_rule(entry.path, entry.name, st)
                        if not rule:
                            continue
                        rule["owner_mode"] = "filename"
                        stats = {"bytes": st.st_size, "files": 1, "dirs": 0, "truncated": False}
                        owner = RESOLVER.resolve_for_rule(rule, entry.path)
                        item = _make_item(rule, entry.path, False, stats, st.st_mtime, current, owner)
                        item["foundBy"] = "deep"
                        if item["id"] not in existing:
                            existing.add(item["id"])
                            items.append(item)
                            extra += 1
                except OSError:
                    continue

    final_items = _dedupe(items)

    excluded = build_exclusion_matcher()
    before = len(final_items)
    final_items = [item for item in final_items if not excluded(item["path"])]
    excluded_count = before - len(final_items)

    stats = _summarize(
        final_items,
        started,
        mode="deep",
        rulesTotal=len(RULES),
        ownedRoots=owned_roots,
        scannedDirs=scanned_dirs,
        scannedFiles=scanned_files,
        truncated=truncated,
        deepItems=extra,
        excludedCount=excluded_count,
    )
    report(
        {
            "phase": "done",
            "percent": 100,
            "label": "深度扫描完成（达到时间 / 数量上限）" if truncated else "深度扫描完成",
            "scannedDirs": scanned_dirs,
            "scannedFiles": scanned_files,
            "itemsFound": len(final_items),
        }
    )
    return {"items": final_items, "stats": stats}
