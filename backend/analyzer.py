"""磁盘分析：大文件排行、重复文件检测。

两者都是只读操作，且都在独立线程里跑，带时间与数量上限。
"""

from __future__ import annotations

import hashlib
import os
import stat
import time
from typing import Callable

from .paths import ENV, USER_HOME, is_link_like, pretty_date

Progress = Callable[[dict], None]

# 大文件扫描时永远跳过的目录：全是系统资产，删不了也没意义
SKIP_DIRS = {
    "windows", "winsxs", "servicing", "installer", "$recycle.bin", "system volume information",
    "recovery", "perflogs", "boot", "efi", "driverstore", "assembly", "node_modules",
    "$windows.~bt", "$windows.~ws", "windows.old",
}

DEFAULT_MIN_BIG = 100 * 1024 * 1024  # 100 MB
DEFAULT_MIN_DUP = 1 * 1024 * 1024    # 1 MB

# 这些文件再大也不能删，界面上要标出来
PROTECTED_NAMES = {
    "pagefile.sys", "hiberfil.sys", "swapfile.sys", "ntuser.dat", "ntuser.ini",
    "bootmgr", "bcd", "ntldr", "boot.ini", "desktop.ini", "win.ini", "system.ini",
}

# 落在这些目录里的文件属于聊天记录 / 工作资料，删除要额外提醒
SENSITIVE_MARKERS = (
    "\\documents\\wechat files\\",
    "\\documents\\xwechat_files\\",
    "\\documents\\tencent files\\",
    "\\documents\\wxwork\\",
    "\\appdata\\roaming\\tencent\\",
)


def is_sensitive(path: str) -> bool:
    lowered = path.lower()
    return any(marker in lowered for marker in SENSITIVE_MARKERS)


def _iter_files(root: str, skip: set[str], deadline: float, counter: dict):
    """遍历目录，产出 (path, stat)。不跟随链接，超时即停。"""
    stack = [(root, 0)]
    while stack:
        if time.monotonic() > deadline:
            return
        current, depth = stack.pop()
        try:
            it = os.scandir(current)
        except OSError:
            continue
        counter["dirs"] += 1
        with it:
            for entry in it:
                if time.monotonic() > deadline:
                    return
                try:
                    if entry.is_symlink() or is_link_like(entry.path):
                        continue
                    if entry.is_dir(follow_symlinks=False):
                        name = entry.name.lower()
                        if name in skip or name.startswith("$"):
                            continue
                        if depth >= 26:
                            continue
                        stack.append((entry.path, depth + 1))
                    elif entry.is_file(follow_symlinks=False):
                        st = entry.stat(follow_symlinks=False)
                        counter["files"] += 1
                        yield entry.path, st
                except OSError:
                    continue


# ------------------------------------------------------------------ 大文件


def scan_big_files(
    min_size: int = DEFAULT_MIN_BIG,
    max_items: int = 200,
    root: str = "C:\\",
    max_seconds: float = 150.0,
    on_progress: Progress | None = None,
) -> dict:
    report = on_progress or (lambda _p: None)
    started = time.time()
    deadline = started + max_seconds
    counter = {"dirs": 0, "files": 0}
    found: list[dict] = []
    last_report = 0.0

    for path, st in _iter_files(root, SKIP_DIRS, deadline, counter):
        if st.st_size >= min_size:
            name = os.path.basename(path) or path
            found.append(
                {
                    "path": path,
                    "name": name,
                    "size": st.st_size,
                    "modified": pretty_date(st.st_mtime),
                    "protected": name.lower() in PROTECTED_NAMES,
                }
            )
            # 过大的结果集没必要全留，按当前最大值裁剪
            if len(found) > max_items * 6:
                found.sort(key=lambda i: -i["size"])
                del found[max_items * 3 :]

        now = time.monotonic()
        if now - last_report > 0.4:
            last_report = now
            report(
                {
                    "phase": "walk",
                    "percent": min(96, int((now - started) / max_seconds * 96)),
                    "label": "正在查找大文件…",
                    "current": path,
                    "scannedDirs": counter["dirs"],
                    "scannedFiles": counter["files"],
                    "itemsFound": len(found),
                }
            )

    found.sort(key=lambda i: -i["size"])
    items = found[:max_items]
    truncated = time.monotonic() > deadline

    report(
        {
            "phase": "done",
            "percent": 100,
            "label": "大文件扫描完成",
            "scannedDirs": counter["dirs"],
            "scannedFiles": counter["files"],
            "itemsFound": len(items),
        }
    )
    return {
        "items": items,
        "stats": {
            "durationMs": int((time.time() - started) * 1000),
            "scannedDirs": counter["dirs"],
            "scannedFiles": counter["files"],
            "itemCount": len(items),
            "totalBytes": sum(i["size"] for i in items),
            "minSize": min_size,
            "truncated": truncated,
        },
    }


# ------------------------------------------------------------------ 重复文件


def _hash_file(path: str, chunk: int = 1 << 16) -> str | None:
    digest = hashlib.blake2b(digest_size=16)
    try:
        with open(path, "rb") as fh:
            while True:
                block = fh.read(chunk)
                if not block:
                    break
                digest.update(block)
    except OSError:
        return None
    return digest.hexdigest()


def _hash_head(path: str, limit: int = 65536) -> str | None:
    digest = hashlib.blake2b(digest_size=16)
    try:
        with open(path, "rb") as fh:
            digest.update(fh.read(limit))
    except OSError:
        return None
    return digest.hexdigest()


def _duplicate_roots(scope: str) -> list[str]:
    if scope == "all":
        return ["C:\\"]
    candidates = [
        os.path.join(USER_HOME, "Desktop"),
        os.path.join(USER_HOME, "Documents"),
        os.path.join(USER_HOME, "Downloads"),
        os.path.join(USER_HOME, "Pictures"),
        os.path.join(USER_HOME, "Videos"),
        os.path.join(USER_HOME, "Music"),
    ]
    return [p for p in candidates if os.path.isdir(p)]


def scan_duplicates(
    scope: str = "user",
    min_size: int = DEFAULT_MIN_DUP,
    max_seconds: float = 150.0,
    max_groups: int = 200,
    on_progress: Progress | None = None,
) -> dict:
    report = on_progress or (lambda _p: None)
    started = time.time()
    deadline = started + max_seconds
    counter = {"dirs": 0, "files": 0, "hashed": 0}

    roots = _duplicate_roots(scope)
    skip = SKIP_DIRS if scope == "all" else {"node_modules", ".git"}

    # 第一步：按大小分组
    by_size: dict[int, list[str]] = {}
    last_report = 0.0
    for path, st in _iter_files_root(roots, skip, deadline, counter):
        if st.st_size < min_size:
            continue
        by_size.setdefault(st.st_size, []).append(path)
        now = time.monotonic()
        if now - last_report > 0.4:
            last_report = now
            report(
                {
                    "phase": "size",
                    "percent": min(45, int((now - started) / max_seconds * 45)),
                    "label": "按大小分组…",
                    "current": path,
                    "scannedDirs": counter["dirs"],
                    "scannedFiles": counter["files"],
                    "itemsFound": sum(len(v) for v in by_size.values() if len(v) > 1),
                }
            )

    candidates = {size: paths for size, paths in by_size.items() if len(paths) > 1}
    total_candidates = sum(len(v) for v in candidates.values())

    # 第二步：先比前 64KB，再对可疑项做全量哈希
    groups: list[dict] = []
    processed = 0
    for size, paths in sorted(candidates.items(), key=lambda kv: -kv[0]):
        if time.monotonic() > deadline or len(groups) >= max_groups:
            break

        by_head: dict[str, list[str]] = {}
        for path in paths:
            head = _hash_head(path)
            counter["hashed"] += 1
            processed += 1
            if head:
                by_head.setdefault(head, []).append(path)

        for head, same_head in by_head.items():
            if len(same_head) < 2:
                continue
            if size <= 65536:
                groups.append(_make_group(size, head, same_head))
                continue
            by_full: dict[str, list[str]] = {}
            for path in same_head:
                full = _hash_file(path)
                counter["hashed"] += 1
                if full:
                    by_full.setdefault(full, []).append(path)
            for full, same_full in by_full.items():
                if len(same_full) > 1:
                    groups.append(_make_group(size, full, same_full))

        now = time.monotonic()
        report(
            {
                "phase": "hash",
                "percent": min(96, 45 + int(processed / max(1, total_candidates) * 51)),
                "label": "比对文件内容…",
                "scannedDirs": counter["dirs"],
                "scannedFiles": counter["files"],
                "itemsFound": sum(len(g["files"]) - 1 for g in groups),
            }
        )

    groups.sort(key=lambda g: -g["wasted"])

    report(
        {
            "phase": "done",
            "percent": 100,
            "label": "重复文件扫描完成",
            "scannedDirs": counter["dirs"],
            "scannedFiles": counter["files"],
            "itemsFound": sum(len(g["files"]) - 1 for g in groups),
        }
    )

    wasted = sum(g["wasted"] for g in groups)
    return {
        "groups": groups,
        "stats": {
            "durationMs": int((time.time() - started) * 1000),
            "scannedDirs": counter["dirs"],
            "scannedFiles": counter["files"],
            "hashedFiles": counter["hashed"],
            "scope": scope,
            "groupCount": len(groups),
            "redundantCount": sum(len(g["files"]) - 1 for g in groups),
            "wastedBytes": wasted,
            "minSize": min_size,
            "truncated": time.monotonic() > deadline,
        },
    }


def _iter_files_root(roots: list[str], skip: set[str], deadline: float, counter: dict):
    for root in roots:
        yield from _iter_files(root, skip, deadline, counter)


def _make_group(size: int, digest: str, paths: list[str]) -> dict:
    files = []
    for path in paths:
        try:
            st = os.stat(path)
            mtime = st.st_mtime
        except OSError:
            mtime = None
        files.append(
            {
                "path": path,
                "name": os.path.basename(path) or path,
                "modified": pretty_date(mtime),
                "sensitive": is_sensitive(path),
            }
        )

    # 保留一份，其余视为冗余
    files.sort(key=lambda f: len(f["path"]))
    return {
        "id": digest[:12] + f"-{size}",
        "hash": digest,
        "size": size,
        "files": files,
        "wasted": size * (len(files) - 1),
    }
