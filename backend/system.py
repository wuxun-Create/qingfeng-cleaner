"""磁盘、内存、CPU 与权限信息。

尽量走注册表与 ctypes，避免每次都拉起 PowerShell（慢且会闪窗口）。
"""

from __future__ import annotations

import ctypes
import getpass
import os
import platform
import shutil
import threading
import time
from ctypes import wintypes

from .paths import ENV, TEMP_DIR, run_command

_lock = threading.Lock()
_cached_drive: dict | None = None
_cached_at = 0.0
_cached_admin: bool | None = None
_cached_hardware: dict | None = None


# ------------------------------------------------------------------ 磁盘


def drive_info() -> dict | None:
    global _cached_drive, _cached_at
    with _lock:
        if _cached_drive and time.time() - _cached_at < 20:
            return _cached_drive
    try:
        usage = shutil.disk_usage("C:\\")
    except OSError:
        return None
    total, used, free = usage.total, usage.used, usage.free
    info = {
        "letter": "C:",
        "total": total,
        "free": free,
        "used": used,
        "usedPercent": round(used / total * 100) if total else 0,
    }
    with _lock:
        _cached_drive = info
        _cached_at = time.time()
    return info


# ------------------------------------------------------------------ 内存


class _MemoryStatusEx(ctypes.Structure):
    _fields_ = [
        ("dwLength", ctypes.c_ulong),
        ("dwMemoryLoad", ctypes.c_ulong),
        ("ullTotalPhys", ctypes.c_ulonglong),
        ("ullAvailPhys", ctypes.c_ulonglong),
        ("ullTotalPageFile", ctypes.c_ulonglong),
        ("ullAvailPageFile", ctypes.c_ulonglong),
        ("ullTotalVirtual", ctypes.c_ulonglong),
        ("ullAvailVirtual", ctypes.c_ulonglong),
        ("ullAvailExtendedVirtual", ctypes.c_ulonglong),
    ]


def memory_info() -> dict | None:
    try:
        status = _MemoryStatusEx()
        status.dwLength = ctypes.sizeof(_MemoryStatusEx)
        if not ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(status)):
            return None
    except (AttributeError, OSError):
        return None

    total = int(status.ullTotalPhys)
    available = int(status.ullAvailPhys)
    used = max(0, total - available)
    return {
        "total": total,
        "used": used,
        "available": available,
        "usedPercent": int(status.dwMemoryLoad),
    }


def uptime_seconds() -> int | None:
    try:
        return int(ctypes.windll.kernel32.GetTickCount64() // 1000)
    except (AttributeError, OSError):
        return None


# ------------------------------------------------------------------ CPU / 系统


def _reg_read(root, path: str, name: str) -> str | None:
    import winreg

    try:
        with winreg.OpenKey(root, path) as key:
            value, _ = winreg.QueryValueEx(key, name)
            return str(value)
    except (OSError, ValueError):
        return None


def _hardware_static() -> dict:
    """CPU 与系统版本（静态信息，进程生命周期内只读一次）。"""
    global _cached_hardware
    with _lock:
        if _cached_hardware is not None:
            return _cached_hardware

    import winreg

    cpu = _reg_read(
        winreg.HKEY_LOCAL_MACHINE,
        r"HARDWARE\DESCRIPTION\System\CentralProcessor\0",
        "ProcessorNameString",
    )
    cores = None
    try:
        cores = os.cpu_count()
    except (AttributeError, OSError):
        pass

    product = _reg_read(
        winreg.HKEY_LOCAL_MACHINE,
        r"SOFTWARE\Microsoft\Windows NT\CurrentVersion",
        "ProductName",
    )
    build = _reg_read(
        winreg.HKEY_LOCAL_MACHINE,
        r"SOFTWARE\Microsoft\Windows NT\CurrentVersion",
        "CurrentBuild",
    )
    display = _reg_read(
        winreg.HKEY_LOCAL_MACHINE,
        r"SOFTWARE\Microsoft\Windows NT\CurrentVersion",
        "DisplayVersion",
    )

    # Win11 的 ProductName 仍写着 Windows 10，用 build 号纠正
    os_name = product or platform.system()
    try:
        if build and int(build) >= 22000 and "Windows 10" in os_name:
            os_name = os_name.replace("Windows 10", "Windows 11")
    except (TypeError, ValueError):
        pass

    info = {
        "cpu": (cpu or "").strip() or None,
        "cores": cores,
        "os": os_name,
        "osBuild": build,
        "osVersion": display,
    }
    with _lock:
        _cached_hardware = info
    return info


# ------------------------------------------------------------------ 权限


def is_admin() -> bool:
    global _cached_admin
    if _cached_admin is not None:
        return _cached_admin
    elevated = run_command(["net", "session"], timeout=5.0) is not None
    if not elevated:
        output = run_command(["whoami", "/groups"], timeout=5.0) or ""
        elevated = "S-1-16-12288" in output or "High Mandatory Level" in output
    _cached_admin = elevated
    return elevated


def reset_admin_cache() -> None:
    global _cached_admin
    _cached_admin = None


# ------------------------------------------------------------------ 汇总


def system_info() -> dict:
    hardware = _hardware_static()
    return {
        "drive": drive_info(),
        "memory": memory_info(),
        "uptime": uptime_seconds(),
        "cpu": hardware["cpu"],
        "cores": hardware["cores"],
        "os": hardware["os"],
        "osBuild": hardware["osBuild"],
        "osVersion": hardware["osVersion"],
        "admin": is_admin(),
        "user": getpass.getuser(),
        "hostname": platform.node(),
        "platform": f"{platform.system()} {platform.release()}",
        "arch": platform.machine(),
        "python": platform.python_version(),
        "temp": TEMP_DIR,
        "localAppData": ENV.get("LOCALAPPDATA"),
    }
