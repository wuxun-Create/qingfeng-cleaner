#!/usr/bin/env python
"""把项目打包成单个 exe。

  python scripts/build_exe.py            分目录打包（默认，启动最快）
  python scripts/build_exe.py --no-build 跳过前端构建，直接用现有 dist
  python scripts/build_exe.py --onefile  打包成单文件（便于分发，启动慢约 3 秒）

产物：build/out/清风清理/清风清理.exe（--onefile 时为 build/out/清风清理.exe）
"""

from __future__ import annotations

import argparse
import os
import shutil
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FRONTEND = os.path.join(ROOT, "frontend")
DIST_WEB = os.path.join(FRONTEND, "dist")
BUILD = os.path.join(ROOT, "build")
APP_NAME = "清风清理"
ENTRY = os.path.join(BUILD, "entry.py")
ICON = os.path.join(BUILD, "app.ico")


def fail(message: str) -> None:
    print(f"\n失败：{message}\n", file=sys.stderr)
    raise SystemExit(1)


def ensure_web_build(skip: bool) -> None:
    index = os.path.join(DIST_WEB, "index.html")
    if skip and os.path.isfile(index):
        print("跳过前端构建，使用现有 frontend/dist")
        return
    if skip and not os.path.isfile(index):
        fail("指定了 --no-build 但 frontend/dist 不存在")

    npm = shutil.which("npm") or shutil.which("npm.cmd")
    if not npm:
        if os.path.isfile(index):
            print("未找到 npm，沿用现有 frontend/dist")
            return
        fail("未找到 npm，无法构建前端。请安装 Node.js 18+ 或先手动构建。")

    if not os.path.isdir(os.path.join(FRONTEND, "node_modules")):
        print("安装前端依赖 …", flush=True)
        code = subprocess.call([npm, "install"], cwd=FRONTEND)
        if code != 0:
            fail("npm install 失败")

    print("构建前端 …", flush=True)
    code = subprocess.call([npm, "run", "build"], cwd=FRONTEND)
    if code != 0:
        fail("前端构建失败")
    if not os.path.isfile(index):
        fail("前端构建完成但找不到 frontend/dist/index.html")


def ensure_icon() -> None:
    if os.path.isfile(ICON):
        return
    try:
        import PIL  # noqa: F401
    except ImportError:
        print("未安装 Pillow，打包时将不带自定义图标")
        return
    subprocess.call([sys.executable, os.path.join(ROOT, "scripts", "make_icon.py")])


def write_entry() -> None:
    """PyInstaller 需要一个脚本入口；这里生成一个最小启动器。"""
    source = '''"""打包入口（由 scripts/build_exe.py 自动生成）。"""

import multiprocessing
import sys


def main() -> int:
    multiprocessing.freeze_support()
    from backend.__main__ import main as backend_main

    return backend_main()


if __name__ == "__main__":
    sys.exit(main())
'''
    with open(ENTRY, "w", encoding="utf-8") as fh:
        fh.write(source)


def run_pyinstaller(onedir: bool) -> str:
    args = [
        sys.executable,
        "-m",
        "PyInstaller",
        "--noconfirm",
        "--clean",
        "--name",
        APP_NAME,
        "--distpath",
        os.path.join(BUILD, "out"),
        "--workpath",
        os.path.join(BUILD, "work"),
        "--specpath",
        BUILD,
        # 前端产物必须一起打进去
        "--add-data",
        f"{DIST_WEB}{os.pathsep}frontend/dist",
        # 隐式导入：后端各模块由 __main__ 动态访问
        "--hidden-import",
        "backend.cleaner",
        "--hidden-import",
        "backend.scanner",
        "--hidden-import",
        "backend.resolver",
        "--hidden-import",
        "backend.system",
        "--hidden-import",
        "backend.desktop",
        # 桌面窗口依赖
        "--hidden-import",
        "webview",
        "--hidden-import",
        "webview.platforms.winforms",
        "--hidden-import",
        "clr",  # pythonnet，WebView2 桥接需要
        # 这些系统库在 Windows 上常被漏掉
        "--hidden-import",
        "encodings.idna",
        "--collect-submodules",
        "backend",
        "--collect-all",
        "webview",
        "--onedir" if onedir else "--onefile",
        # 双击时不弹控制台黑窗
        "--windowed",
    ]
    if os.path.isfile(ICON):
        # --specpath 会让 PyInstaller 把相对 icon 路径再拼一次，
        # 这里传入的必须是干净的绝对路径
        args += ["--icon", os.path.abspath(ICON)]

    args.append(ENTRY)

    print("\n运行 PyInstaller …\n", flush=True)
    code = subprocess.call(args, cwd=ROOT)
    if code != 0:
        fail("PyInstaller 打包失败")

    if onedir:
        return os.path.join(BUILD, "out", APP_NAME, f"{APP_NAME}.exe")
    return os.path.join(BUILD, "out", f"{APP_NAME}.exe")


def main() -> int:
    parser = argparse.ArgumentParser(description="打包清风清理为 exe")
    parser.add_argument("--no-build", action="store_true", help="跳过前端构建")
    parser.add_argument("--onedir", action="store_true", help="分目录打包（默认，保留兼容）")
    parser.add_argument("--onefile", action="store_true", help="打包成单文件（启动较慢）")
    args = parser.parse_args()

    # 默认分目录：启动快 6 倍以上，代价是产物是一个文件夹
    onedir = not args.onefile

    os.makedirs(BUILD, exist_ok=True)

    ensure_web_build(args.no_build)
    ensure_icon()
    write_entry()
    exe = run_pyinstaller(onedir)

    if not os.path.isfile(exe):
        fail(f"未找到产物：{exe}")

    size_mb = os.path.getsize(exe) / 1048576
    print("\n打包完成")
    print(f"  产物：{exe}")
    print(f"  大小：{size_mb:.1f} MB")
    print("\n双击即可运行，会自动打开浏览器。\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
