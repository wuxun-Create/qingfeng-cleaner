"""命令行入口：python -m backend

默认打开独立的桌面窗口（WebView2），不跳浏览器。

  python -m backend                    桌面窗口模式（默认）
  python -m backend --browser          用浏览器打开
  python -m backend --port 8080        指定端口
  python -m backend --handoff 5180     等旧实例让出该端口后再启动（提权重启用）
"""

from __future__ import annotations

import argparse
import io
import sys

from .server import DEFAULT_PORT


class _NullWriter(io.TextIOBase):
    """打包成窗口程序后没有控制台，把 print 的输出丢进黑洞。"""

    def write(self, _text):  # noqa: D102
        return 0

    def flush(self):  # noqa: D102
        return None

    def isatty(self):  # noqa: D102
        return False


def _silence_std_streams() -> None:
    if not getattr(sys, "frozen", False):
        return
    if sys.stdout is None or not getattr(sys.stdout, "write", None):
        sys.stdout = _NullWriter()
    if sys.stderr is None or not getattr(sys.stderr, "write", None):
        sys.stderr = _NullWriter()


def _report_error(message: str) -> None:
    """打包成窗口程序后没有控制台，错误要用弹窗告知用户。"""
    print(message, file=sys.stderr)
    if getattr(sys, "frozen", False):
        try:
            import ctypes

            MB_ICONERROR = 0x00000010
            ctypes.windll.user32.MessageBoxW(None, message, "清风清理", MB_ICONERROR)
        except Exception:  # noqa: BLE001
            pass


def main() -> int:
    _silence_std_streams()
    parser = argparse.ArgumentParser(prog="python -m backend", description="清风清理 · C 盘扫描与智能清理")
    parser.add_argument("--port", type=int, default=DEFAULT_PORT, help="监听端口（默认 5180）")
    parser.add_argument("--browser", action="store_true", help="在浏览器中打开，而不是独立窗口")
    parser.add_argument("--open", action="store_true", help="兼容旧参数，等同 --browser")
    parser.add_argument("--handoff", type=int, default=None, help="等旧实例让出该端口后再启动")
    args = parser.parse_args()

    if sys.platform != "win32":
        _report_error("这个工具依赖 Windows 的路径与权限模型，需要在 Windows 上运行。")
        return 1

    use_browser = args.browser or args.open
    if use_browser:
        from .server import serve, wait_for_port_release

        if args.handoff:
            wait_for_port_release(args.handoff)
        serve(port=args.port, open_browser=True)
        return 0

    try:
        from .desktop import run_window

        return run_window(
            port=args.port,
            fallback_browser=True,
            handoff_port=args.handoff,
        )
    except Exception as err:  # noqa: BLE001 - 窗口模式失败要能降级到浏览器
        _report_error(f"窗口启动失败：{err}\n\n将改用浏览器打开。")
        try:
            from .server import serve

            serve(port=args.port, open_browser=True)
            return 0
        except Exception as inner:  # noqa: BLE001
            _report_error(f"启动失败：{inner}")
            return 1


if __name__ == "__main__":
    raise SystemExit(main())
