"""HTTP 服务：本地 API + 静态前端。

只监听 127.0.0.1，不对外网开放。
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
import threading
import time
import uuid
import webbrowser
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import unquote, urlparse

# 重型模块（scanner / clean_items）延迟到真正用到时再导入，
# 缩短进程启动到能响应请求的时间。
from .system import system_info


def _scanner():
    from . import scanner

    return scanner


def _clean_items(*args, **kwargs):
    from .cleaner import clean_items

    return clean_items(*args, **kwargs)

HOST = "127.0.0.1"
DEFAULT_PORT = int(os.environ.get("CLEANER_PORT", "5180"))
def _bundle_root() -> str:
    """打包成 exe 后资源在 sys._MEIPASS，源码运行时在项目根目录。"""
    if getattr(sys, "frozen", False):
        return getattr(sys, "_MEIPASS", os.path.dirname(sys.executable))
    return os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


ROOT = _bundle_root()
DIST = os.path.join(ROOT, "frontend", "dist")

MAX_JOBS = 8
MAX_BODY = 4 * 1024 * 1024

MIME = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".mjs": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".webp": "image/webp",
    ".ico": "image/x-icon",
    ".woff2": "font/woff2",
    ".woff": "font/woff",
    ".map": "application/json; charset=utf-8",
    ".txt": "text/plain; charset=utf-8",
}


_SPAWN_FLAGS = getattr(subprocess, "CREATE_NO_WINDOW", 0) | getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)


def _launch_explorer(args: list[str]) -> None:
    """拉起资源管理器，不阻塞请求线程。"""
    subprocess.Popen(
        ["explorer.exe", *args],
        close_fds=True,
        creationflags=_SPAWN_FLAGS,
        stdin=subprocess.DEVNULL,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )


def reveal_path(path: str, mode: str) -> None:
    """在资源管理器中定位或打开一个路径。

    mode=select  选中该项目（文件与文件夹都支持）
    mode=open    打开所在的文件夹（文件夹则直接进入）
    """
    target = os.path.abspath(path)
    is_dir = os.path.isdir(target)
    fallback = target if is_dir else os.path.dirname(target)

    if mode == "select":
        # explorer 的 /select, 语法按逗号切分参数，路径含逗号时会解析错，退回打开父目录
        if "," not in target and os.path.exists(target):
            _launch_explorer([f"/select,{target}"])
            return
        _launch_explorer([fallback])
        return

    _launch_explorer([fallback])


class State:
    def __init__(self) -> None:
        self.lock = threading.RLock()
        self.jobs: dict[str, dict] = {}
        self.known: dict[str, dict] = {}
        # 分析结果里允许删除的单个文件（重复文件 / 大文件），路径白名单
        self.deletable_files: dict[str, dict] = {}
        self.active_job: str | None = None
        self.cleaning = False


STATE = State()


# ------------------------------------------------------------------ 扫描任务


def _progress_writer(job: dict, started: float):
    def report(payload: dict) -> None:
        with STATE.lock:
            job["progress"] = {
                **job["progress"],
                **payload,
                "updatedAt": int(time.time() * 1000),
                "elapsedMs": int((time.time() - started) * 1000),
            }

    return report


DONE_LABEL = {
    "smart": "扫描完成",
    "deep": "深度扫描完成",
    "bigfiles": "大文件扫描完成",
    "duplicates": "重复文件扫描完成",
}


def _run_job(job_id: str) -> None:
    """按 job['kind'] 分派到具体扫描器。"""
    job = STATE.jobs[job_id]
    kind = job["kind"]
    options = job.get("options") or {}
    started = time.time()
    report = _progress_writer(job, started)

    try:
        if kind == "bigfiles":
            from .analyzer import scan_big_files

            result = scan_big_files(
                min_size=int(options.get("minSize") or 100 * 1024 * 1024),
                max_items=int(options.get("maxItems") or 200),
                on_progress=report,
            )
        elif kind == "duplicates":
            from .analyzer import scan_duplicates

            result = scan_duplicates(
                scope=options.get("scope") or "user",
                min_size=int(options.get("minSize") or 1024 * 1024),
                on_progress=report,
            )
        elif kind == "deep":
            result = _scanner().scan_deep(report)
        else:
            result = _scanner().scan_smart(report)

        with STATE.lock:
            job["status"] = "done"
            job["finishedAt"] = int(time.time() * 1000)
            job["stats"] = result["stats"]

            if "items" in result:
                job["items"] = result["items"]
                found = len(result["items"])
                # 只有缓存扫描会更新可删除白名单
                if kind in ("smart", "deep"):
                    STATE.known = {item["id"]: item for item in result["items"]}
            else:
                job["groups"] = result.get("groups") or []
                found = sum(len(g["files"]) - 1 for g in job["groups"])

            # 记录本轮允许删除的单个文件（只认扫描产物，不接受任意路径）
            with STATE.lock:
                if kind == "duplicates":
                    STATE.deletable_files = {}
                    for group in job.get("groups") or []:
                        for entry in group["files"]:
                            STATE.deletable_files[entry["path"]] = {
                                "path": entry["path"],
                                "name": entry["name"],
                                "size": group["size"],
                                "sensitive": entry.get("sensitive", False),
                            }
                elif kind == "bigfiles":
                    STATE.deletable_files = {}
                    for entry in job.get("items") or []:
                        if entry.get("protected"):
                            continue
                        STATE.deletable_files[entry["path"]] = {
                            "path": entry["path"],
                            "name": entry["name"],
                            "size": entry["size"],
                            "sensitive": False,
                        }

            job["progress"] = {
                **job["progress"],
                "phase": "done",
                "percent": 100,
                "label": DONE_LABEL.get(kind, "完成"),
                "itemsFound": found,
                "elapsedMs": int((time.time() - started) * 1000),
            }
    except BaseException as err:  # noqa: BLE001 - 后台线程必须兜住
        with STATE.lock:
            job["status"] = "error"
            job["error"] = str(err) or err.__class__.__name__
            job["finishedAt"] = int(time.time() * 1000)
            job["progress"] = {**job["progress"], "phase": "error", "label": "扫描失败"}
        print(f"[{kind}] failed: {err}", file=sys.stderr)


def start_job(kind: str, options: dict | None = None) -> tuple[dict, bool]:
    """启动一次分析任务。已有任务在跑时直接复用。"""
    with STATE.lock:
        active = STATE.jobs.get(STATE.active_job or "")
        if active and active["status"] == "running":
            return active, True

        job = {
            "id": str(uuid.uuid4()),
            "kind": kind,
            "mode": kind,
            "options": options or {},
            "status": "running",
            "startedAt": int(time.time() * 1000),
            "finishedAt": None,
            "error": None,
            "progress": {"phase": "init", "percent": 0, "label": "准备扫描…"},
            "items": None,
            "groups": None,
            "stats": None,
        }
        STATE.jobs[job["id"]] = job
        STATE.active_job = job["id"]
        if kind in ("smart", "deep"):
            STATE.known = {}

        if len(STATE.jobs) > MAX_JOBS:
            finished = sorted(
                (j for j in STATE.jobs.values() if j["status"] != "running"),
                key=lambda j: j["startedAt"],
            )
            for stale in finished[: len(STATE.jobs) - MAX_JOBS]:
                STATE.jobs.pop(stale["id"], None)

    threading.Thread(target=_run_job, args=(job["id"],), daemon=True).start()
    return job, False


def _public_items(items: list[dict]) -> list[dict]:
    return [{k: v for k, v in item.items() if k != "scope"} for item in items]


def serialize_job(job: dict) -> dict:
    stats = dict(job.get("stats") or {})
    stats.pop("ownedRoots", None)
    payload = {
        "id": job["id"],
        "kind": job.get("kind") or job.get("mode"),
        "mode": job["mode"],
        "status": job["status"],
        "startedAt": job["startedAt"],
        "finishedAt": job["finishedAt"],
        "error": job.get("error"),
        "progress": job["progress"],
        "stats": stats,
        "items": _public_items(job["items"]) if job.get("items") is not None else None,
    }
    if job.get("groups") is not None:
        payload["groups"] = job["groups"]
    return payload


# ------------------------------------------------------------------ HTTP


class Handler(BaseHTTPRequestHandler):
    server_version = "QingfengCleaner/2.0"
    protocol_version = "HTTP/1.1"

    # 关掉默认的逐请求日志，避免刷屏
    def log_message(self, fmt: str, *args) -> None:  # noqa: A003
        return

    # ------------------------------ 响应工具

    def _send_json(self, status: int, payload: dict) -> None:
        body = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _send_error_json(self, status: int, message: str) -> None:
        self._send_json(status, {"error": message})

    def _read_json(self) -> dict:
        length = int(self.headers.get("Content-Length") or 0)
        if length <= 0:
            return {}
        if length > MAX_BODY:
            raise ValueError("请求体过大")
        raw = self.rfile.read(length)
        try:
            return json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, ValueError) as err:
            raise ValueError("JSON 解析失败") from err

    # ------------------------------ 路由

    def do_GET(self) -> None:  # noqa: N802
        parsed = urlparse(self.path)
        path = parsed.path
        try:
            if path.startswith("/api/"):
                self._handle_api_get(path)
            else:
                self._serve_static(path)
        except Exception as err:  # noqa: BLE001
            print(f"[api] failed: {err}", file=sys.stderr)
            self._send_error_json(500, "服务器内部错误")

    def do_HEAD(self) -> None:  # noqa: N802
        self._serve_static(urlparse(self.path).path, body=False)

    def do_POST(self) -> None:  # noqa: N802
        path = urlparse(self.path).path
        try:
            if path == "/api/scan":
                self._handle_scan()
            elif path == "/api/analyze":
                self._handle_analyze()
            elif path == "/api/clean":
                self._handle_clean()
            elif path == "/api/clean/files":
                self._handle_clean_files()
            elif path in ("/api/reveal", "/api/reveal-path"):
                self._handle_reveal()
            elif path == "/api/elevate":
                self._handle_elevate()
            elif path == "/api/shutdown":
                self._handle_shutdown()
            elif path == "/api/history/clear":
                from .store import clear_history

                clear_history()
                self._send_json(200, {"ok": True})
            elif path == "/api/exclusions":
                self._handle_exclusion_add()
            elif path == "/api/exclusions/remove":
                self._handle_exclusion_remove()
            else:
                self._send_error_json(404, "接口不存在")
        except ValueError as err:
            self._send_error_json(400, str(err))
        except Exception as err:  # noqa: BLE001
            print(f"[api] failed: {err}", file=sys.stderr)
            self._send_error_json(500, "服务器内部错误")

    # ------------------------------ API

    def _handle_api_get(self, path: str) -> None:
        if path == "/api/health":
            self._send_json(200, {"ok": True, "time": int(time.time() * 1000)})
            return
        if path == "/api/system":
            self._send_json(200, system_info())
            return
        if path == "/api/history":
            from .store import history_summary, load_history

            history = load_history()
            self._send_json(200, {"entries": list(reversed(history)), "summary": history_summary(history)})
            return
        if path == "/api/exclusions":
            from .store import load_exclusions

            self._send_json(200, {"rules": load_exclusions()})
            return
        if path.startswith("/api/scan/"):
            job_id = path[len("/api/scan/") :].strip("/")
            with STATE.lock:
                job = STATE.jobs.get(job_id)
                if not job:
                    self._send_error_json(404, "扫描任务不存在或已过期")
                    return
                payload = serialize_job(job)
            self._send_json(200, payload)
            return
        self._send_error_json(404, "接口不存在")

    def _handle_scan(self) -> None:
        body = self._read_json()
        mode = "deep" if body.get("mode") == "deep" else "smart"
        job, reused = start_job(mode)
        self._send_json(
            200 if reused else 201,
            {"jobId": job["id"], "mode": job["mode"], "kind": job["kind"], "reused": reused, "status": job["status"]},
        )

    def _handle_analyze(self) -> None:
        body = self._read_json()
        kind = body.get("kind")
        if kind not in ("bigfiles", "duplicates"):
            self._send_error_json(400, "不支持的分析类型")
            return
        options = {
            "minSize": body.get("minSize"),
            "scope": body.get("scope"),
            "maxItems": body.get("maxItems"),
        }
        job, reused = start_job(kind, options)
        self._send_json(
            200 if reused else 201,
            {"jobId": job["id"], "kind": job["kind"], "reused": reused, "status": job["status"]},
        )

    def _handle_clean_files(self) -> None:
        """删除分析结果里的单个文件（重复副本 / 大文件）。

        只接受本轮扫描产出的路径，任何不在白名单里的路径一律拒绝。
        """
        from .cleaner import friendly_error, validate_file_path
        from .store import append_history

        body = self._read_json()
        paths = body.get("paths")
        if not isinstance(paths, list) or not paths:
            self._send_error_json(400, "没有选择要删除的文件")
            return
        paths = [str(p) for p in paths[:200]]

        with STATE.lock:
            if STATE.cleaning:
                self._send_error_json(409, "已有清理任务正在进行，请稍候")
                return
            STATE.cleaning = True
            allowed = {p: STATE.deletable_files.get(p) for p in paths}

        results = []
        freed = 0
        deleted = 0
        failed = 0
        try:
            for path, entry in allowed.items():
                if not entry:
                    failed += 1
                    results.append({"path": path, "ok": False, "error": "不在本次分析结果里，已拒绝"})
                    continue
                reason = validate_file_path(path)
                if reason:
                    failed += 1
                    results.append({"path": path, "ok": False, "error": reason})
                    continue
                try:
                    size = os.path.getsize(path)
                    os.remove(path)
                    freed += size
                    deleted += 1
                    results.append({"path": path, "ok": True, "bytes": size})
                    with STATE.lock:
                        STATE.deletable_files.pop(path, None)
                except OSError as err:
                    failed += 1
                    results.append({"path": path, "ok": False, "error": friendly_error(err)})

            if deleted:
                append_history(
                    deleted=deleted,
                    failed=failed,
                    freed_bytes=freed,
                    top_items=[
                        {"name": os.path.basename(r["path"]), "size": r.get("bytes", 0), "path": r["path"]}
                        for r in results
                        if r["ok"]
                    ],
                    mode="files",
                )
        finally:
            with STATE.lock:
                STATE.cleaning = False

        self._send_json(
            200,
            {"deleted": deleted, "failed": failed, "freedBytes": freed, "results": results},
        )

    def _handle_exclusion_add(self) -> None:
        from .store import add_exclusion

        body = self._read_json()
        path = (body.get("path") or "").strip()
        if not path:
            self._send_error_json(400, "缺少路径")
            return
        try:
            entry = add_exclusion(path, body.get("note") or "")
        except ValueError as err:
            self._send_error_json(400, str(err))
            return
        self._send_json(200, {"ok": True, "rule": entry})

    def _handle_exclusion_remove(self) -> None:
        from .store import remove_exclusion

        body = self._read_json()
        path = (body.get("path") or "").strip()
        if not path:
            self._send_error_json(400, "缺少路径")
            return
        removed = remove_exclusion(path)
        self._send_json(200, {"ok": True, "removed": removed})

    def _handle_clean(self) -> None:
        body = self._read_json()
        ids = body.get("ids")
        if not isinstance(ids, list) or not ids:
            self._send_error_json(400, "没有选择要清理的项目")
            return
        ids = [str(i) for i in ids[:1000]]

        with STATE.lock:
            if STATE.cleaning:
                self._send_error_json(409, "已有清理任务正在进行，请稍候")
                return
            STATE.cleaning = True
            selected = [STATE.known[i] for i in ids if i in STATE.known]
            missing = len(ids) - len(selected)

        try:
            if not selected:
                self._send_error_json(400, "扫描结果已过期，请重新扫描后再清理")
                return
            result = _clean_items(selected, dry_run=bool(body.get("dryRun")))
            removed = {r["id"] for r in result["results"] if r["ok"]}

            if not body.get("dryRun") and result["deleted"] > 0:
                from .store import append_history

                top = [
                    {"name": item["name"], "size": item["size"], "path": item["path"]}
                    for item in sorted(selected, key=lambda i: -i["size"])[:8]
                ]
                append_history(
                    deleted=result["deleted"],
                    failed=result["failed"],
                    freed_bytes=result["freedBytes"],
                    top_items=top,
                )

            with STATE.lock:
                for item_id in removed:
                    STATE.known.pop(item_id, None)
                for job in STATE.jobs.values():
                    if job.get("items"):
                        job["items"] = [i for i in job["items"] if i["id"] not in removed]
            self._send_json(200, {"requested": len(ids), "missing": missing, **result})
        finally:
            with STATE.lock:
                STATE.cleaning = False

    def _handle_reveal(self) -> None:
        """在资源管理器中定位扫描结果里的某一项。"""
        body = self._read_json()
        item_id = body.get("id")
        raw_path = body.get("path")
        mode = "select" if body.get("mode") == "select" else "open"

        if item_id:
            with STATE.lock:
                item = STATE.known.get(str(item_id))
                path = item["path"] if item else None
            if not path:
                self._send_error_json(404, "项目不存在或扫描结果已刷新，请重新扫描")
                return
        elif raw_path:
            # 任意路径：只做定位，不做任何修改，但仍要求是绝对路径
            candidate = str(raw_path)
            if not (len(candidate) >= 3 and candidate[1] == ":" and candidate[2] in "\\/"):
                self._send_error_json(400, "不是绝对路径")
                return
            path = candidate
        else:
            self._send_error_json(400, "缺少项目 ID 或路径")
            return
        if not os.path.exists(path):
            self._send_error_json(410, "路径已不存在（可能被其他程序清理）")
            return

        try:
            reveal_path(path, mode)
        except OSError as err:
            self._send_error_json(500, f"无法打开资源管理器：{err}")
            return

        self._send_json(200, {"ok": True, "path": path, "mode": mode})

    def _handle_elevate(self) -> None:
        """以管理员身份重启自身。

        时序：这里只负责拉起提权进程，**不退出自己**。
        新实例启动后会回连 /api/shutdown 让旧实例退出，
        这样用户点 UAC「否」时旧窗口完全不受影响。
        """
        from .system import is_admin

        if is_admin():
            self._send_error_json(400, "当前已经是管理员权限")
            return

        address = self.server.server_address
        port = int(address[1]) if len(address) > 1 else DEFAULT_PORT

        ok, message = launch_elevated(port)
        if not ok:
            self._send_error_json(500, message)
            return

        self._send_json(
            200,
            {
                "ok": True,
                "port": port,
                "message": "已请求管理员权限，请在系统弹窗中点击「是」",
            },
        )

    def _handle_shutdown(self) -> None:
        """只允许本机调用：让本实例退出（提权交接 / 正常关闭用）。"""
        client = self.client_address[0] if self.client_address else ""
        if client not in ("127.0.0.1", "::1", "localhost"):
            self._send_error_json(403, "仅允许本机调用")
            return

        self._send_json(200, {"ok": True, "message": "正在退出"})
        threading.Timer(0.2, request_shutdown).start()

    # ------------------------------ 静态文件

    def _serve_static(self, path: str, body: bool = True) -> None:
        try:
            path = unquote(path)
        except ValueError:
            self._send_error_json(400, "路径编码错误")
            return
        if path in ("", "/"):
            path = "/index.html"

        candidate = os.path.abspath(os.path.join(DIST, "." + path))
        if not (candidate == DIST or candidate.startswith(DIST + os.sep)):
            self._send_error_json(403, "Forbidden")
            return
        if not os.path.isfile(candidate):
            # SPA 回退：非静态资源路径交给前端路由
            if not os.path.splitext(path)[1]:
                candidate = os.path.join(DIST, "index.html")
            if not os.path.isfile(candidate):
                self._send_text(404, "前端尚未构建：请先运行 npm install && npm run build")
                return

        try:
            with open(candidate, "rb") as fh:
                data = fh.read()
        except OSError:
            self._send_error_json(500, "读取文件失败")
            return

        ext = os.path.splitext(candidate)[1].lower()
        self.send_response(200)
        self.send_header("Content-Type", MIME.get(ext, "application/octet-stream"))
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        if body:
            self.wfile.write(data)

    def _send_text(self, status: int, text: str) -> None:
        data = text.encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "text/plain; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


def _probe_running_instance(port: int) -> bool:
    """端口上是否已经跑着本工具。是的话直接开浏览器，不再起第二个服务。"""
    import urllib.error
    import urllib.request

    try:
        with urllib.request.urlopen(f"http://{HOST}:{port}/api/health", timeout=1.2) as response:
            payload = json.loads(response.read().decode("utf-8"))
            return bool(payload.get("ok"))
    except (urllib.error.URLError, OSError, ValueError):
        return False


# ------------------------------------------------------------------ 提权与退出

_shutdown_hooks: list = []
_shutdown_lock = threading.Lock()
_shutdown_requested = {"flag": False}


def register_shutdown_hook(fn) -> None:
    """注册退出时要做的事（关窗口 / 停服务）。"""
    with _shutdown_lock:
        _shutdown_hooks.append(fn)


def request_shutdown() -> None:
    """执行退出钩子，然后强制结束进程。

    窗口的销毁和 socket 释放都不适合在后台线程里"优雅"完成
    （pywebview 的窗口操作必须在 GUI 线程），直接退出进程最可靠：
    端口一定会释放，WebView2 子进程会跟随父进程结束。
    """

    def run() -> None:
        with _shutdown_lock:
            if _shutdown_requested["flag"]:
                return
            _shutdown_requested["flag"] = True
            hooks = list(_shutdown_hooks)

        for hook in hooks:
            try:
                hook()
            except Exception as err:  # noqa: BLE001 - 退出过程中不能让异常打断
                print(f"[shutdown] {err}", file=sys.stderr)

        # 给 httpd.shutdown 一点时间收尾，然后硬退出确保端口释放
        time.sleep(0.25)
        sys.stdout.flush()
        sys.stderr.flush()
        os._exit(0)

    threading.Thread(target=run, name="qingfeng-shutdown", daemon=True).start()


def _elevate_command(port: int) -> tuple[str, str]:
    """返回 (可执行文件, 参数)，用于以管理员身份重启。"""
    if getattr(sys, "frozen", False):
        return sys.executable, f"--port {port} --handoff {port}"
    return sys.executable, f'-m backend --port {port} --handoff {port}'


def launch_elevated(port: int) -> tuple[bool, str]:
    """通过 UAC 以管理员身份启动新实例，返回 (是否成功, 失败原因)。"""
    import ctypes
    from ctypes import wintypes

    exe, params = _elevate_command(port)
    workdir = os.path.dirname(sys.executable) if getattr(sys, "frozen", False) else ROOT

    if not os.path.isfile(exe):
        return False, f"找不到可执行文件：{exe}"

    try:
        shell32 = ctypes.windll.shell32
        # 显式声明签名，避免 64 位下返回值被截断成 int
        shell32.ShellExecuteW.argtypes = [
            wintypes.HWND,
            wintypes.LPCWSTR,
            wintypes.LPCWSTR,
            wintypes.LPCWSTR,
            wintypes.LPCWSTR,
            ctypes.c_int,
        ]
        shell32.ShellExecuteW.restype = ctypes.c_void_p

        result = shell32.ShellExecuteW(None, "runas", exe, params, workdir, 1)
    except (AttributeError, OSError, ValueError) as err:
        return False, f"无法请求管理员权限：{err}"

    code = int(result) if result else 0
    if code > 32:
        return True, ""

    return False, _elevate_error_text(code)


def _elevate_error_text(code: int) -> str:
    """把 ShellExecuteW 的失败码翻译成能看懂的话。"""
    table = {
        0: "系统资源不足，或调用方式被拒绝",
        2: "找不到文件",
        3: "找不到路径",
        5: "已取消管理员授权",
        11: "无效的 exe 文件",
        26: "文件被占用，无法启动",
        27: "文件关联不完整",
        28: "启动超时",
        29: "启动失败（ShellExecute 被拒绝）",
        30: "文件正在被使用",
        31: "找不到关联的程序",
    }
    return table.get(code, f"提权失败（错误码 {code}）")


def wait_for_port_release(port: int, timeout: float = 25.0) -> bool:
    """等端口真正空出来。用 socket 探测，比 HTTP 更准。"""
    import socket

    deadline = time.time() + timeout
    while time.time() < deadline:
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
            sock.settimeout(0.4)
            # connect_ex 返回 0 表示有人监听
            if sock.connect_ex((HOST, port)) != 0:
                return True
        time.sleep(0.25)
    return False


def request_peer_shutdown(port: int, timeout: float = 3.0) -> bool:
    """让占用该端口的旧实例主动退出（提权交接用）。"""
    import urllib.error
    import urllib.request

    payload = json.dumps({"reason": "elevate-handoff"}).encode("utf-8")
    req = urllib.request.Request(
        f"http://{HOST}:{port}/api/shutdown",
        data=payload,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as response:
            return response.status == 200
    except (urllib.error.URLError, OSError, ValueError):
        # 旧实例可能已经在退出过程中直接断开，这也算成功
        return True


def _ports_in_use(ports: list[int]) -> set[int]:
    """一次性查出一批端口里哪些正在监听。

    用 Windows 的 GetExtendedTcpTable 拿连接表，比逐个 connect 快几个数量级
    （逐个 connect 在未监听端口上要等超时，12 个端口能拖 3 秒）。
    """
    import ctypes
    from ctypes import wintypes

    try:
        iphlpapi = ctypes.windll.iphlpapi
    except (AttributeError, OSError):
        return set()

    AF_INET = 2
    TCP_TABLE_OWNER_PID_LISTENER = 3
    ERROR_INSUFFICIENT_BUFFER = 122

    size = wintypes.DWORD(0)
    iphlpapi.GetExtendedTcpTable(None, ctypes.byref(size), False, AF_INET, TCP_TABLE_OWNER_PID_LISTENER, 0)
    if size.value == 0:
        return set()

    buffer = ctypes.create_string_buffer(size.value)
    result = iphlpapi.GetExtendedTcpTable(
        buffer, ctypes.byref(size), False, AF_INET, TCP_TABLE_OWNER_PID_LISTENER, 0
    )
    if result not in (0, ERROR_INSUFFICIENT_BUFFER):
        return set()

    # MIB_TCPTABLE_OWNER_PID: DWORD dwNumEntries; MIB_TCPROW_OWNER_PID table[];
    # 每行 24 字节：state, localAddr, localPort, remoteAddr, remotePort, owningPid
    count = ctypes.cast(buffer, ctypes.POINTER(ctypes.c_uint32))[0]
    wanted = set(ports)
    found: set[int] = set()

    header = ctypes.sizeof(ctypes.c_uint32)
    row_size = 24
    base = ctypes.addressof(buffer) + header
    for index in range(count):
        row = base + index * row_size
        # localPort 位于行内偏移 8，按大端存放
        port_value = ctypes.cast(row + 8, ctypes.POINTER(ctypes.c_ubyte * 2)).contents
        port = (port_value[0] << 8) | port_value[1]
        if port in wanted:
            found.add(port)
    return found


def _port_open(port: int, timeout: float = 0.05) -> bool:
    """端口是否有进程在监听（单端口兜底方案）。"""
    import socket

    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.settimeout(timeout)
        return sock.connect_ex((HOST, port)) == 0


def _is_our_instance(port: int, timeout: float = 0.6) -> bool:
    import urllib.error
    import urllib.request

    try:
        with urllib.request.urlopen(f"http://{HOST}:{port}/api/health", timeout=timeout) as response:
            return bool(json.loads(response.read().decode("utf-8")).get("ok"))
    except (urllib.error.URLError, OSError, ValueError):
        return False


def find_running_instance(ports: range | None = None) -> int | None:
    """在 5180-5191 范围里找正在运行的实例，返回端口。

    先用系统连接表一次性筛出在监听的端口，再逐个确认是不是本工具，
    通常耗时在个位数毫秒。
    """
    candidates = list(ports or range(DEFAULT_PORT, DEFAULT_PORT + 12))
    listening = _ports_in_use(candidates)

    if not listening:
        # 连接表不可用时退回逐个探测，但只探主端口，避免拖慢启动
        listening = {candidates[0]} if _port_open(candidates[0]) else set()

    for port in candidates:
        if port in listening and _is_our_instance(port):
            return port
    return None



def create_server(port: int = DEFAULT_PORT) -> tuple[ThreadingHTTPServer, str]:
    """绑定端口并返回 (server, url)。端口被占用时自动顺延。"""
    for offset in range(12):
        try:
            httpd = ThreadingHTTPServer((HOST, port + offset), Handler)
        except OSError:
            continue
        chosen = port + offset
        return httpd, f"http://{HOST}:{chosen}"
    raise OSError("端口被占用（5180–5191 都不可用）")


def start_server_in_thread(httpd: ThreadingHTTPServer) -> threading.Thread:
    thread = threading.Thread(target=httpd.serve_forever, name="qingfeng-http", daemon=True)
    thread.start()
    return thread


def serve(port: int = DEFAULT_PORT, open_browser: bool = False) -> None:
    # 已经有一个实例在跑：直接把浏览器指过去
    if _probe_running_instance(port):
        url = f"http://{HOST}:{port}"
        print("")
        print("  清风清理已经在运行")
        print(f"  → {url}")
        print("")
        webbrowser.open(url)
        return

    try:
        httpd, url = create_server(port)
    except OSError as err:
        print(f"启动失败：{err}", file=sys.stderr)
        raise SystemExit(1) from err

    print("")
    print("  清风清理 · C 盘扫描与智能清理")
    print(f"  → {url}")
    if not os.path.isdir(DIST):
        print("  ! frontend/dist 不存在，先执行 npm run build")
    print("")
    print("  只读扫描，删除需在界面上确认。按 Ctrl+C 停止。")
    print("")

    if open_browser:
        threading.Timer(0.6, lambda: webbrowser.open(url)).start()

    register_shutdown_hook(httpd.shutdown)

    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\n已停止。")
    finally:
        httpd.server_close()
