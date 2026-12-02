"""路径、环境变量与文件系统工具。

后端只依赖 Python 标准库，不需要 pip install。
"""

from __future__ import annotations

import fnmatch
import hashlib
import os
import re
import stat
import time
from datetime import datetime, timezone

# ---------------------------------------------------------------- 环境变量

_ENV_RAW = {k.upper(): v for k, v in os.environ.items()}

_USER = os.environ.get("USERNAME") or os.environ.get("USER") or ""


def _default(key: str, value: str) -> str:
    if _ENV_RAW.get(key):
        return _ENV_RAW[key]
    _ENV_RAW[key] = value
    return value


_SYSTEM_DRIVE = _default("SYSTEMDRIVE", "C:")
_default("SYSTEMROOT", _SYSTEM_DRIVE + "\\Windows")
_default("WINDIR", _SYSTEM_DRIVE + "\\Windows")
_default("PROGRAMDATA", _SYSTEM_DRIVE + "\\ProgramData")
_default("PROGRAMFILES", _SYSTEM_DRIVE + "\\Program Files")
_default("PROGRAMFILES(X86)", _SYSTEM_DRIVE + "\\Program Files (x86)")
_USER_HOME = _default("USERPROFILE", _SYSTEM_DRIVE + "\\Users\\" + _USER)
_default("LOCALAPPDATA", _USER_HOME + "\\AppData\\Local")
_default("APPDATA", _USER_HOME + "\\AppData\\Roaming")

# 父进程可能把 TEMP 重定向到私有目录。清理工具始终面向 Windows 标准用户临时目录。
_ENV_RAW["TEMP"] = os.path.join(_ENV_RAW["LOCALAPPDATA"], "Temp")
_ENV_RAW.setdefault("TMP", _ENV_RAW["TEMP"])

ENV = _ENV_RAW

USER_HOME = os.path.abspath(_USER_HOME)
TEMP_DIR = os.path.abspath(_ENV_RAW["TEMP"])
SYSTEM_ROOT = os.path.abspath(_ENV_RAW["SYSTEMROOT"])


# ---------------------------------------------------------------- 路径处理


def norm(path: str) -> str:
    """规范化路径：绝对路径，去掉末尾分隔符。"""
    if not path:
        return ""
    p = os.path.abspath(path)
    if len(p) > 3 and (p.endswith("\\") or p.endswith("/")):
        p = p[:-1]
    return p


def lower(path: str) -> str:
    return norm(path).lower()


def is_under(child: str, parent: str) -> bool:
    """child 是否位于 parent 目录之内（不含相等）。"""
    c = lower(child)
    p = lower(parent)
    if not c or not p:
        return False
    if not p.endswith("\\"):
        p += "\\"
    return c.startswith(p)


def basename(path: str) -> str:
    name = os.path.basename(path.rstrip("\\/"))
    return name or path


def expand_one(pattern: str) -> str | None:
    """展开 %VAR% 形式的环境变量；有未定义变量则返回 None。"""

    def repl(match):
        key = match.group(1).upper()
        value = ENV.get(key)
        if not value:
            raise KeyError(key)
        return value

    try:
        return re.sub(r"%([^%]+)%", repl, pattern)
    except KeyError:
        return None


def expand_pattern(pattern: str, limit: int = 1200) -> list[str]:
    """把 %ENV%\\a\\*\\b 展开成实际存在的路径列表。

    自己按路径段展开，而不是用 glob：glob 默认不匹配以点开头的目录
    （.minecraft / .gradle 之类），在 Windows 上会造成漏扫。
    """
    expanded = expand_one(pattern)
    if not expanded:
        return []

    parts = [p for p in re.split(r"[\\/]+", expanded) if p]
    if not parts:
        return []

    bases = [parts[0] + "\\"]
    for index in range(1, len(parts)):
        segment = parts[index]
        is_last = index == len(parts) - 1
        wildcard = "*" in segment or "?" in segment
        next_bases: list[str] = []

        for base in bases:
            if wildcard:
                try:
                    with os.scandir(base) as it:
                        for entry in it:
                            if not fnmatch.fnmatch(entry.name, segment):
                                continue
                            if not is_last and not entry.is_dir(follow_symlinks=False):
                                continue
                            next_bases.append(os.path.join(base, entry.name))
                            if len(next_bases) >= limit:
                                break
                except OSError:
                    continue
            else:
                candidate = os.path.join(base, segment)
                if os.path.exists(candidate):
                    next_bases.append(candidate)
            if len(next_bases) >= limit:
                break

        bases = next_bases
        if not bases:
            break

    return bases[:limit]


# ---------------------------------------------------------------- 文件属性

FILE_ATTRIBUTE_REPARSE_POINT = 0x400


def is_link_like(path: str, st: os.stat_result | None = None) -> bool:
    """符号链接或目录联接（junction）都算，删除时必须只删链接本身。"""
    try:
        st = st or os.lstat(path)
    except OSError:
        return False
    if stat.S_ISLNK(st.st_mode):
        return True
    attrs = getattr(st, "st_file_attributes", 0)
    return bool(attrs & FILE_ATTRIBUTE_REPARSE_POINT)


def age_days(mtime: float) -> float:
    return (time.time() - mtime) / 86400.0


def pretty_date(mtime: float | None) -> str | None:
    if not mtime:
        return None
    return datetime.fromtimestamp(mtime, tz=timezone.utc).isoformat().replace("+00:00", "Z")


# ---------------------------------------------------------------- 目录统计


def dir_stats(target: str, max_seconds: float = 9.0, max_entries: int = 300_000) -> dict:
    """统计目录/文件的大小。带时间与条目上限，避免在深处卡死。"""
    deadline = time.monotonic() + max_seconds
    try:
        root = os.lstat(target)
    except OSError:
        return {"bytes": 0, "files": 0, "dirs": 0, "truncated": False, "missing": True}

    if stat.S_ISLNK(root.st_mode):
        return {"bytes": 0, "files": 0, "dirs": 0, "truncated": False, "missing": False}

    if not stat.S_ISDIR(root.st_mode):
        if stat.S_ISREG(root.st_mode):
            return {"bytes": root.st_size, "files": 1, "dirs": 0, "truncated": False, "missing": False}
        return {"bytes": 0, "files": 0, "dirs": 0, "truncated": False, "missing": False}

    total = 0
    files = 0
    dirs = 0
    entries = 0
    truncated = False
    stack = [target]

    while stack:
        if time.monotonic() > deadline or entries > max_entries:
            truncated = True
            break
        current = stack.pop()
        try:
            it = os.scandir(current)
        except OSError:
            continue
        try:
            with it:
                for entry in it:
                    entries += 1
                    try:
                        if entry.is_dir(follow_symlinks=False):
                            dirs += 1
                            stack.append(entry.path)
                        elif entry.is_file(follow_symlinks=False):
                            files += 1
                            total += entry.stat(follow_symlinks=False).st_size
                    except OSError:
                        continue
                    if entries > max_entries:
                        truncated = True
                        break
        except OSError:
            continue
        if time.monotonic() > deadline:
            truncated = True
            break

    return {"bytes": total, "files": files, "dirs": dirs, "truncated": truncated, "missing": False}


# ---------------------------------------------------------------- 杂项


def item_id(rule_id: str, target: str) -> str:
    raw = (rule_id + "|" + lower(target)).encode("utf-8", "surrogatepass")
    return hashlib.sha1(raw).hexdigest()[:16]


def run_command(args: list[str], timeout: float = 15.0) -> str | None:
    """执行外部命令，失败返回 None。"""
    import subprocess

    try:
        completed = subprocess.run(
            args,
            capture_output=True,
            timeout=timeout,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
    except (OSError, subprocess.SubprocessError):
        return None
    if completed.returncode != 0:
        return None
    for encoding in ("utf-8-sig", "utf-8", "mbcs"):
        try:
            return completed.stdout.decode(encoding)
        except (UnicodeDecodeError, LookupError):
            continue
    return completed.stdout.decode("utf-8", "replace")
