#!/usr/bin/env python
"""开发模式：同时拉起 Python 后端（5180）和 Vite 开发服务器（5173）。

  python scripts/dev.py

Vite 会把 /api 代理到后端，所以页面上一切操作都是真实数据。
"""

from __future__ import annotations

import os
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FRONTEND = os.path.join(ROOT, "frontend")

children: list[subprocess.Popen] = []


def shutdown(code: int = 0) -> None:
    for child in children:
        if child.poll() is None:
            child.terminate()
    sys.exit(code)


def spawn(name: str, args: list[str], cwd: str) -> subprocess.Popen:
    try:
        child = subprocess.Popen(args, cwd=cwd)
    except OSError as err:
        print(f"[{name}] 启动失败：{err}", file=sys.stderr)
        shutdown(1)
        raise
    children.append(child)
    return child


def wait_api(url: str, timeout: float = 20.0) -> bool:
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(url, timeout=1.0) as response:
                if response.status == 200:
                    return True
        except (urllib.error.URLError, OSError, ValueError):
            time.sleep(0.4)
    return False


def main() -> int:
    if not os.path.isdir(os.path.join(FRONTEND, "node_modules")):
        print("缺少前端依赖，请先运行：cd frontend && npm install", flush=True)
        return 1

    npm = shutil.which("npm") or shutil.which("npm.cmd")
    if not npm:
        print("未找到 npm，请安装 Node.js 18+。", flush=True)
        return 1

    print("启动后端 python -m backend …", flush=True)
    spawn("api", [sys.executable, "-m", "backend"], ROOT)

    print("启动前端 vite …", flush=True)
    spawn("web", [npm, "run", "dev"], FRONTEND)

    if wait_api("http://127.0.0.1:5180/api/health"):
        print("\n  开发地址 → http://127.0.0.1:5173   （接口 → 5180）\n")
    else:
        print("\n  后端接口未就绪，请看上面的日志。\n")

    try:
        for child in children:
            child.wait()
    except KeyboardInterrupt:
        pass
    finally:
        shutdown(0)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
