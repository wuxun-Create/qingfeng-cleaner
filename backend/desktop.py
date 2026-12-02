"""桌面窗口模式：用 WebView2 把界面装进独立窗口，不打开浏览器。

界面仍然走本机的 HTTP 接口，只是渲染容器从浏览器换成了内嵌的 WebView2。
"""

from __future__ import annotations

import os
import sys
import threading
import time

from .server import (
    DEFAULT_PORT,
    DIST,
    HOST,
    create_server,
    find_running_instance,
    register_shutdown_hook,
    request_peer_shutdown,
    start_server_in_thread,
    wait_for_port_release,
)

APP_TITLE = "清风清理"
WINDOW_MIN = (880, 600)
WINDOW_DEFAULT = (1180, 800)


def _fit_to_screen(width: int, height: int) -> tuple[int, int]:
    """把窗口尺寸限制在屏幕可用区域内（任务栏之外的部分）。"""
    try:
        import ctypes
        from ctypes import wintypes

        user32 = ctypes.windll.user32
        # 取主屏工作区，扣掉任务栏
        rect = wintypes.RECT()
        SPI_GETWORKAREA = 0x0030
        if user32.SystemParametersInfoW(SPI_GETWORKAREA, 0, ctypes.byref(rect), 0):
            avail_w = rect.right - rect.left
            avail_h = rect.bottom - rect.top
        else:
            raise OSError
    except (AttributeError, OSError):
        return width, height

    # 留一点边距，避免窗口紧贴屏幕边缘
    fitted_w = min(width, max(WINDOW_MIN[0], avail_w - 60))
    fitted_h = min(height, max(WINDOW_MIN[1], avail_h - 80))
    return int(fitted_w), int(fitted_h)


def _prewarm_webview2() -> None:
    """提前把 WebView2 的 CLR 与运行时加载起来。

    pythonnet 首次加载 .NET 运行时约 1-2 秒，让它和窗口创建重叠，
    而不是在用户看到窗口后才开始。
    """
    import threading

    def warm() -> None:
        try:
            import clr  # noqa: F401  pythonnet 的入口，加载即预热
        except (ImportError, OSError):
            return
        try:
            from webview.platforms import winforms  # noqa: F401
        except (ImportError, OSError):
            pass

    threading.Thread(target=warm, name="webview2-prewarm", daemon=True).start()


_webview2_cache: bool | None = None


def _webview2_available() -> bool:
    """检查 WebView2 运行时是否已安装。结果缓存，避免每次启动扫注册表。"""
    global _webview2_cache
    if _webview2_cache is not None:
        return _webview2_cache
    _webview2_cache = _detect_webview2()
    return _webview2_cache


def _detect_webview2() -> bool:
    import winreg

    candidates = [
        (winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F1E7E2D0-7D2E-4A8C-9A1B-0F1E7D3A2C50}"),
        (winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\Microsoft\EdgeUpdate\Clients\{F1E7E2D0-7D2E-4A8C-9A1B-0F1E7D3A2C50}"),
        (winreg.HKEY_CURRENT_USER, r"SOFTWARE\Microsoft\EdgeUpdate\Clients\{F1E7E2D0-7D2E-4A8C-9A1B-0F1E7D3A2C50}"),
    ]
    for root, path in candidates:
        try:
            with winreg.OpenKey(root, path):
                return True
        except OSError:
            continue

    # 注册表找不到时，直接看安装目录
    for base in (
        os.path.join(os.environ.get("ProgramFiles(x86)", ""), "Microsoft", "EdgeWebView", "Application"),
        os.path.join(os.environ.get("ProgramFiles", ""), "Microsoft", "EdgeWebView", "Application"),
    ):
        if base and os.path.isdir(base):
            for name in os.listdir(base):
                if os.path.isfile(os.path.join(base, name, "msedgewebview2.exe")):
                    return True
    return False


def _probe_any_instance() -> int | None:
    """尽力找一下还有没有本工具在跑。"""
    return find_running_instance()


def _focus_existing_window(port: int | None = None) -> None:
    """把已经打开的清风清理窗口提到前台。"""
    try:
        import ctypes
        from ctypes import wintypes

        user32 = ctypes.windll.user32
        found: list[int] = []

        @ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
        def enum_proc(hwnd, _lparam):
            if not user32.IsWindowVisible(hwnd):
                return True
            length = user32.GetWindowTextLengthW(hwnd)
            if length <= 0:
                return True
            buf = ctypes.create_unicode_buffer(length + 1)
            user32.GetWindowTextW(hwnd, buf, length + 1)
            if buf.value == APP_TITLE:
                found.append(hwnd)
                return False
            return True

        user32.EnumWindows(enum_proc, 0)
        if found:
            SW_RESTORE = 9
            user32.ShowWindow(found[0], SW_RESTORE)
            user32.SetForegroundWindow(found[0])
    except (AttributeError, OSError):
        pass


def _boot_log(label: str) -> None:
    """启动耗时诊断：只在设置了 QF_BOOT_LOG 环境变量时记录。"""
    path = os.environ.get("QF_BOOT_LOG")
    if not path:
        return
    try:
        with open(path, "a", encoding="utf-8") as fh:
            fh.write("%.3f %s\n" % (time.time(), label))
    except OSError:
        pass


def run_window(
    port: int = DEFAULT_PORT,
    fallback_browser: bool = True,
    handoff_port: int | None = None,
) -> int:
    """启动服务并显示桌面窗口。返回进程退出码。

    handoff_port：提权重启时传入，先等旧实例让出端口再启动。
    """
    if not os.path.isdir(DIST):
        print("错误：找不到前端产物 frontend/dist，请先运行 npm run build。", file=sys.stderr)
        return 1

    if handoff_port:
        # 提权重启：先让旧实例主动退出，再等端口真正释放
        request_peer_shutdown(handoff_port)
        if not wait_for_port_release(handoff_port):
            # 旧实例还在：说明提权那一侧没真正接上，别再开第二个窗口
            print("旧实例仍占用端口，本次启动取消。", file=sys.stderr)
            if _probe_any_instance() is not None:
                _focus_existing_window()
            return 0
    else:
        # 普通启动：已有实例就聚焦，不开第二个
        running = find_running_instance()
        if running is not None:
            _focus_existing_window(running)
            return 0

    try:
        import webview
    except ImportError:
        print("缺少 pywebview，请运行：python -m pip install pywebview pythonnet", file=sys.stderr)
        return 1

    if not _webview2_available():
        print("未检测到 WebView2 运行时，改用浏览器模式。", file=sys.stderr)
        if fallback_browser:
            from .server import serve

            serve(port=port, open_browser=True)
            return 0
        return 1

    # 端口绑定很快（~10ms），但 WebView2 初始化要 2-3 秒。
    # 先把服务拉起来，再立刻建窗口，两件事并行，不要让窗口干等接口。
    try:
        httpd, url = create_server(port)
    except OSError as err:
        print(f"启动失败：{err}", file=sys.stderr)
        return 1

    _boot_log("server-up")
    start_server_in_thread(httpd)

    width, height = _fit_to_screen(*WINDOW_DEFAULT)
    window = webview.create_window(
        APP_TITLE,
        url,
        width=width,
        height=height,
        min_size=WINDOW_MIN,
        background_color="#f6f6f7",
        text_select=True,
        confirm_close=False,
    )

    # 提权重启时：先关窗口，再让出端口
    register_shutdown_hook(window.destroy)
    register_shutdown_hook(httpd.shutdown)

    _boot_log("window-created")
    # 预热 WebView2：在窗口正式开始渲染前，先把运行时准备好。
    _prewarm_webview2()

    try:
        # gui='edgechromium' 用 WebView2；debug 关闭，避免右键出现开发者菜单
        _boot_log("webview-start-called")
        webview.start(gui="edgechromium", debug=False)
        _boot_log("webview-exited")
    except Exception as err:  # noqa: BLE001 - 后端初始化失败要能降级
        print(f"窗口启动失败：{err}", file=sys.stderr)
        if fallback_browser:
            print("改用浏览器模式。", file=sys.stderr)
            import webbrowser

            webbrowser.open(url)
            try:
                while True:
                    time.sleep(1)
            except KeyboardInterrupt:
                pass
        return 1
    finally:
        httpd.shutdown()
        httpd.server_close()

    return 0


def _wait_ready(url: str, timeout: float = 12.0) -> bool:
    import urllib.error
    import urllib.request

    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(f"{url}/api/health", timeout=1.0) as response:
                if response.status == 200:
                    return True
        except (urllib.error.URLError, OSError, ValueError):
            time.sleep(0.15)
    return False
