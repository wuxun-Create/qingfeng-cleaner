"""白名单校验与安全删除。

删除只发生在用户确认之后，且只接受本次扫描生成的项目 ID。
"""

from __future__ import annotations

import os
import shutil
import stat

from .paths import ENV, TEMP_DIR, USER_HOME, basename, is_link_like, is_under, lower, norm

_PROTECTED_PATHS = {
    "c:\\",
    "c:\\windows",
    "c:\\windows\\system32",
    "c:\\windows\\syswow64",
    "c:\\windows\\winsxs",
    "c:\\windows\\servicing",
    "c:\\windows\\installer",
    "c:\\program files",
    "c:\\program files (x86)",
    "c:\\programdata",
    "c:\\programdata\\microsoft",
    "c:\\users",
    "c:\\$recycle.bin",
    "c:\\system volume information",
    "c:\\recovery",
    USER_HOME,
    os.path.join(USER_HOME, "Desktop"),
    os.path.join(USER_HOME, "Documents"),
    os.path.join(USER_HOME, "Downloads"),
    os.path.join(USER_HOME, "Pictures"),
    os.path.join(USER_HOME, "Videos"),
    os.path.join(USER_HOME, "Music"),
    os.path.join(USER_HOME, "AppData"),
    os.path.join(USER_HOME, "AppData", "Local"),
    os.path.join(USER_HOME, "AppData", "Roaming"),
    TEMP_DIR,
}
PROTECTED_PATHS = {lower(p) for p in _PROTECTED_PATHS if p}

# 任何情况下都不允许清理的系统关键子树（即使白名单被人为篡改）
PROTECTED_TREES = [
    lower(p)
    for p in (
        "c:\\windows\\system32",
        "c:\\windows\\syswow64",
        "c:\\windows\\winsxs",
        "c:\\windows\\servicing",
        "c:\\windows\\assembly",
        "c:\\windows\\boot",
        "c:\\windows\\installer",
        "c:\\windows\\system32\\config",
        "c:\\program files\\windowsapps",
        "c:\\programdata\\microsoft\\windows\\appx",
        "c:\\system volume information",
        "c:\\$recycle.bin",
        "c:\\recovery",
    )
]

BLOCKED_BASENAMES = {
    "pagefile.sys",
    "hiberfil.sys",
    "swapfile.sys",
    "ntuser.dat",
    "ntuser.ini",
    "bootmgr",
    "bcd",
    "ntldr",
    "boot.ini",
    "win.ini",
    "system.ini",
    "desktop.ini",
    "bootsect.bak",
}

_ILLEGAL_CHARS = set('*?<>|')


def friendly_error(err: BaseException) -> str:
    if isinstance(err, PermissionError):
        return "权限不足或被程序占用（可尝试以管理员身份运行，或先关闭相关程序）"
    if isinstance(err, FileNotFoundError):
        return "文件已不存在（可能被其他程序清理）"
    if isinstance(err, OSError):
        if err.errno == 32:  # ERROR_SHARING_VIOLATION
            return "文件正在被使用，请关闭相关程序后重试"
        if err.errno == 145:  # ERROR_DIR_NOT_EMPTY
            return "目录内仍有无法删除的文件"
        if err.errno == 19:  # ERROR_WRITE_PROTECT
            return "文件位于只读位置"
        return err.strerror or str(err)
    return str(err)


def validate_item(item: dict) -> str | None:
    """返回拒绝原因；可以删除时返回 None。"""
    if not item or not item.get("path"):
        return "缺少文件路径"
    if item.get("verdict") == "risky":
        return "该文件被判定为不建议删除"

    target = norm(item["path"])
    low = lower(target)
    if len(target) < 5:
        return "路径过短，已拒绝"
    if not (len(target) >= 3 and target[1] == ":" and target[2] == "\\"):
        return "不是绝对路径"
    if len(target.rstrip("\\")) <= 3:
        return "不能删除磁盘根目录"
    if basename(target).lower() in BLOCKED_BASENAMES:
        return "系统关键文件，禁止删除"
    if low in PROTECTED_PATHS:
        return "受保护的系统 / 用户目录，禁止删除"
    for tree in PROTECTED_TREES:
        if low == tree or is_under(target, tree):
            return "位于系统关键目录内，禁止删除"
    scope = item.get("scope")
    if not scope:
        return "缺少来源范围，无法验证"
    if not is_under(target, scope):
        return "路径不在扫描来源范围内，已拒绝"
    if any(ch in _ILLEGAL_CHARS for ch in target):
        return "路径包含非法字符"
    return None


def validate_file_path(path: str) -> str | None:
    """校验"删除单个文件"的路径。返回拒绝原因，通过返回 None。"""
    if not path:
        return "缺少文件路径"
    target = norm(path)
    low = lower(target)

    if len(target) < 5:
        return "路径过短，已拒绝"
    if not (len(target) >= 3 and target[1] == ":" and target[2] == "\\"):
        return "不是绝对路径"
    if basename(target).lower() in BLOCKED_BASENAMES:
        return "系统关键文件，禁止删除"
    if low in PROTECTED_PATHS:
        return "受保护的系统 / 用户目录，禁止删除"
    for tree in PROTECTED_TREES:
        if low == tree or is_under(target, tree):
            return "位于系统关键目录内，禁止删除"
    if not os.path.isfile(target):
        return "文件不存在或不是普通文件"
    if is_link_like(target):
        return "是符号链接 / 目录联接，已拒绝"
    if any(ch in _ILLEGAL_CHARS for ch in target):
        return "路径包含非法字符"
    return None


def safe_remove(target: str) -> dict:
    """删除文件或目录。不跟随符号链接 / 目录联接。"""
    state = {"bytes": 0, "files": 0}
    _remove(target, state)
    return state


def _remove(path: str, state: dict) -> None:
    st = os.lstat(path)
    if is_link_like(path, st) or not stat.S_ISDIR(st.st_mode):
        os.unlink(path)
        if not is_link_like(path, st):
            state["files"] += 1
            state["bytes"] += st.st_size
        return

    try:
        it = os.scandir(path)
    except OSError:
        raise
    with it:
        for entry in it:
            child = entry.path
            try:
                cst = os.lstat(child)
            except FileNotFoundError:
                continue
            if is_link_like(child, cst) or not stat.S_ISDIR(cst.st_mode):
                os.unlink(child)
                if not is_link_like(child, cst):
                    state["files"] += 1
                    state["bytes"] += cst.st_size
            else:
                _remove(child, state)
    os.rmdir(path)


def clean_items(items: list[dict], dry_run: bool = False) -> dict:
    results: list[dict] = []
    freed = 0
    deleted = 0
    failed = 0

    for item in items:
        reason = validate_item(item)
        if reason:
            failed += 1
            results.append({"id": item.get("id"), "path": item.get("path"), "ok": False, "error": reason})
            continue
        try:
            if dry_run:
                results.append(
                    {
                        "id": item["id"],
                        "path": item["path"],
                        "ok": True,
                        "dryRun": True,
                        "bytes": item.get("size", 0),
                    }
                )
                freed += item.get("size", 0)
                deleted += 1
                continue
            state = safe_remove(norm(item["path"]))
            freed += state["bytes"]
            deleted += 1
            results.append(
                {
                    "id": item["id"],
                    "path": item["path"],
                    "ok": True,
                    "bytes": state["bytes"],
                    "files": state["files"],
                }
            )
        except BaseException as err:  # noqa: BLE001 - 每个项目独立处理
            failed += 1
            results.append(
                {"id": item.get("id"), "path": item.get("path"), "ok": False, "error": friendly_error(err)}
            )

    return {
        "dryRun": dry_run,
        "deleted": deleted,
        "failed": failed,
        "freedBytes": freed,
        "results": results,
    }
