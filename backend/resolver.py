"""路径 → exe 归属推断。

思路：
  1. 规则库写死的归属优先；
  2. 否则用 Program Files / AppData\\Local\\Programs 里的 exe 建索引，
     拿路径中的目录名去匹配（精确 → 目录命中 → 短关键词 → 模糊包含）；
  3. AppData\\Local\\Packages 下的 UWP 应用读 Get-AppxPackage 的包信息。
"""

from __future__ import annotations

import json
import os
import re
import threading
import time
from typing import Optional

from .paths import ENV, SYSTEM_ROOT, basename, lower, run_command

_ALIAS_DEFS: dict[str, tuple[str, str]] = {
    # 浏览器
    "chrome": ("chrome.exe", "Google Chrome"),
    "googlechrome": ("chrome.exe", "Google Chrome"),
    "google": ("chrome.exe", "Google Chrome"),
    "chromium": ("chrome.exe", "Chromium"),
    "edge": ("msedge.exe", "Microsoft Edge"),
    "msedge": ("msedge.exe", "Microsoft Edge"),
    "microsoftedge": ("msedge.exe", "Microsoft Edge"),
    "firefox": ("firefox.exe", "Mozilla Firefox"),
    "mozilla": ("firefox.exe", "Mozilla Firefox"),
    "brave": ("brave.exe", "Brave"),
    "opera": ("opera.exe", "Opera"),
    "vivaldi": ("vivaldi.exe", "Vivaldi"),
    "arc": ("Arc.exe", "Arc Browser"),
    # 游戏 / 平台
    "minecraft": ("javaw.exe", "Minecraft"),
    "5eclient": ("5EClient.exe", "5E对战平台"),
    "5e对战平台": ("5EClient.exe", "5E对战平台"),
    "5eplay": ("5EClient.exe", "5E对战平台"),
    "steam": ("steam.exe", "Steam"),
    "epicgames": ("EpicGamesLauncher.exe", "Epic Games"),
    "epicgameslauncher": ("EpicGamesLauncher.exe", "Epic Games"),
    "battle": ("Battle.net.exe", "Battle.net"),
    "wegame": ("wegame.exe", "WeGame"),
    "perfectworldarena": ("5EClient.exe", "完美世界竞技平台"),
    "heybox": ("heybox.exe", "小黑盒"),
    "heyboxdesktop": ("HeyboxDesktop.exe", "小黑盒"),
    # 通讯 / 会议
    "wechat": ("WeChat.exe", "微信"),
    "weixin": ("Weixin.exe", "微信 4.0"),
    "wechatapp": ("WeChatAppEx.exe", "微信小程序"),
    "qq": ("QQ.exe", "QQ"),
    "tim": ("TIM.exe", "TIM"),
    "dingtalk": ("DingTalk.exe", "钉钉"),
    "feishu": ("Feishu.exe", "飞书"),
    "lark": ("Feishu.exe", "飞书"),
    "wxwork": ("WXWork.exe", "企业微信"),
    "wecom": ("WXWork.exe", "企业微信"),
    "telegram": ("Telegram.exe", "Telegram"),
    "discord": ("Discord.exe", "Discord"),
    "slack": ("slack.exe", "Slack"),
    "teams": ("Teams.exe", "Microsoft Teams"),
    "zoom": ("Zoom.exe", "Zoom"),
    "signal": ("Signal.exe", "Signal"),
    "whatsapp": ("WhatsApp.exe", "WhatsApp"),
    "skype": ("Skype.exe", "Skype"),
    # 开发
    "code": ("Code.exe", "Visual Studio Code"),
    "vscode": ("Code.exe", "Visual Studio Code"),
    "cursor": ("Cursor.exe", "Cursor"),
    "windsurf": ("Windsurf.exe", "Windsurf"),
    "idea": ("idea64.exe", "IntelliJ IDEA"),
    "pycharm": ("pycharm64.exe", "PyCharm"),
    "webstorm": ("webstorm64.exe", "WebStorm"),
    "clion": ("clion64.exe", "CLion"),
    "goland": ("goland64.exe", "GoLand"),
    "rider": ("rider64.exe", "Rider"),
    "datagrip": ("datagrip64.exe", "DataGrip"),
    "androidstudio": ("studio64.exe", "Android Studio"),
    "eclipse": ("eclipse.exe", "Eclipse"),
    "node": ("node.exe", "Node.js"),
    "npm": ("node.exe", "npm / Node.js"),
    "npx": ("node.exe", "npm / Node.js"),
    "yarn": ("node.exe", "Yarn"),
    "pnpm": ("node.exe", "pnpm"),
    "python": ("python.exe", "Python"),
    "pip": ("python.exe", "pip / Python"),
    "uv": ("uv.exe", "uv (Python)"),
    "conda": ("python.exe", "Conda"),
    "java": ("java.exe", "Java"),
    "gradle": ("java.exe", "Gradle"),
    "maven": ("java.exe", "Maven"),
    "dotnet": ("dotnet.exe", ".NET"),
    "nuget": ("dotnet.exe", "NuGet"),
    "git": ("git.exe", "Git"),
    "go": ("go.exe", "Go"),
    "cargo": ("cargo.exe", "Cargo / Rust"),
    "rustup": ("rustup.exe", "Rust"),
    "docker": ("Docker Desktop.exe", "Docker Desktop"),
    "postman": ("Postman.exe", "Postman"),
    "apifox": ("Apifox.exe", "Apifox"),
    "dbeaver": ("dbeaver.exe", "DBeaver"),
    "navicat": ("navicat.exe", "Navicat"),
    "xshell": ("Xshell.exe", "Xshell"),
    "xftp": ("Xftp.exe", "Xftp"),
    "mobaxterm": ("MobaXterm.exe", "MobaXterm"),
    "finalshell": ("FinalShell.exe", "FinalShell"),
    "tabby": ("Tabby.exe", "Tabby"),
    # 办公
    "office": ("WINWORD.EXE", "Microsoft Office"),
    "microsoftoffice": ("WINWORD.EXE", "Microsoft Office"),
    "word": ("WINWORD.EXE", "Microsoft Word"),
    "excel": ("EXCEL.EXE", "Microsoft Excel"),
    "powerpoint": ("POWERPNT.EXE", "Microsoft PowerPoint"),
    "wps": ("wps.exe", "WPS Office"),
    "kingsoft": ("wps.exe", "WPS Office"),
    "notion": ("Notion.exe", "Notion"),
    "obsidian": ("Obsidian.exe", "Obsidian"),
    "evernote": ("Evernote.exe", "Evernote"),
    "youdao": ("YoudaoNote.exe", "有道笔记"),
    "adobe": ("Creative Cloud.exe", "Adobe Creative Cloud"),
    "photoshop": ("Photoshop.exe", "Adobe Photoshop"),
    "illustrator": ("Illustrator.exe", "Adobe Illustrator"),
    "premiere": ("Adobe Premiere Pro.exe", "Adobe Premiere Pro"),
    "aftereffects": ("AfterFX.exe", "Adobe After Effects"),
    "lightroom": ("Lightroom.exe", "Adobe Lightroom"),
    "acrobat": ("Acrobat.exe", "Adobe Acrobat"),
    # 工具 / 娱乐
    "spotify": ("Spotify.exe", "Spotify"),
    "ghub": ("lghub.exe", "Logitech G HUB"),
    "lghub": ("lghub.exe", "Logitech G HUB"),
    "logitech": ("lghub.exe", "Logitech G HUB"),
    "qqmusic": ("QQMusic.exe", "QQ 音乐"),
    "cloudmusic": ("cloudmusic.exe", "网易云音乐"),
    "netease": ("cloudmusic.exe", "网易云音乐"),
    "potplayer": ("PotPlayerMini64.exe", "PotPlayer"),
    "vlc": ("vlc.exe", "VLC"),
    "obs": ("obs64.exe", "OBS Studio"),
    "obsstudio": ("obs64.exe", "OBS Studio"),
    "bandizip": ("Bandizip.exe", "Bandizip"),
    "winrar": ("WinRAR.exe", "WinRAR"),
    "7zip": ("7zFM.exe", "7-Zip"),
    "everything": ("Everything.exe", "Everything"),
    "onedrive": ("OneDrive.exe", "Microsoft OneDrive"),
    "dropbox": ("Dropbox.exe", "Dropbox"),
    "baidunetdisk": ("BaiduNetdisk.exe", "百度网盘"),
    "baidu": ("BaiduNetdisk.exe", "百度网盘"),
    "thunder": ("Thunder.exe", "迅雷"),
    "xunlei": ("Thunder.exe", "迅雷"),
    "idm": ("idman.exe", "Internet Download Manager"),
    "qbittorrent": ("qbittorrent.exe", "qBittorrent"),
    "todesk": ("ToDesk.exe", "ToDesk"),
    "sunlogin": ("SunloginClient.exe", "向日葵"),
    "anydesk": ("AnyDesk.exe", "AnyDesk"),
    "teamviewer": ("TeamViewer.exe", "TeamViewer"),
    "rustdesk": ("RustDesk.exe", "RustDesk"),
    "blender": ("blender.exe", "Blender"),
    "unity": ("Unity.exe", "Unity"),
    "unreal": ("UnrealEditor.exe", "Unreal Engine"),
    "godot": ("Godot.exe", "Godot"),
    "vmware": ("vmware.exe", "VMware"),
    "virtualbox": ("VirtualBox.exe", "Oracle VirtualBox"),
    "powershell": ("powershell.exe", "PowerShell"),
    "windowsterminal": ("WindowsTerminal.exe", "Windows Terminal"),
    "powertoys": ("PowerToys.exe", "Microsoft PowerToys"),
    "snipaste": ("Snipaste.exe", "Snipaste"),
    "wemeet": ("wemeetapp.exe", "腾讯会议"),
    "tencentmeeting": ("wemeetapp.exe", "腾讯会议"),
    "quark": ("quark.exe", "夸克"),
    "arduinoide": ("arduino-ide.exe", "Arduino IDE"),
}


def norm_name(value: str) -> str:
    """把名称压成可比较的键：小写、去 .exe、只留字母数字与中文。"""
    text = str(value or "").lower()
    text = re.sub(r"\.exe$", "", text)
    return re.sub(r"[^a-z0-9一-鿿]+", "", text)


ALIASES = {norm_name(key): {"exe": exe, "label": label} for key, (exe, label) in _ALIAS_DEFS.items()}

GENERIC_SEGMENTS = {
    "cache", "cache2", "caches", "code cache", "gpucache", "shadercache", "grshadercache", "dawncache",
    "cachestorage", "service worker", "cacheddata", "tempstate", "localcache", "blob_storage",
    "user data", "default", "profile", "profiles", "local", "roaming", "appdata", "localappdata",
    "programdata", "program files", "program files (x86)", "users", "temp", "tmp", "ac",
    "localstate", "logs", "log", "microsoft", "windows", "packages", "common", "data",
    "programs", "application data", "netcache", "inetcache", "media cache", "media cache files",
    "resources", "bin", "lib", "libs", "plugins", "plugin", "extensions", "components", "modules",
    "dist", "current", "versions", "content", "assets", "static", "web", "webview", "saved",
    "desktop", "userdatadirs", "app", "apps",
}

SHORT_KEYS = ("npm", "npx", "pnpm", "yarn", "pip", "uv", "node")

GENERIC_EXE_PREFIX = re.compile(
    r"^(unins|uninstall|setup|install|update|updater|helper|bootstrapper|bootstrap|launcher|"
    r"elevate|crashpad|createdump|report|notification|vc_redist|7z|ffmpeg)",
    re.IGNORECASE,
)

SKIP_INDEX_DIRS = {"windowsapps", "windows defender", "winsxs", "installer", "common files"}

_DUMP_RE = re.compile(r"([^\\/]+?\.exe)(?:\.\d+)?\.dmp$", re.IGNORECASE)


def pretty_package_name(name: str) -> str:
    parts = [p for p in str(name or "").split(".") if p]
    tail = parts[-1] if parts else ""
    if re.fullmatch(r"[0-9a-f]{8,}", tail or "", re.IGNORECASE) and len(parts) > 1:
        tail = parts[0]
    tail = re.sub(r"([a-z0-9])([A-Z])", r"\1 \2", tail)
    tail = re.sub(r"([A-Z]+)([A-Z][a-z])", r"\1 \2", tail)
    return tail or str(name or "Windows 应用")


def _word_boundary(word: str) -> re.Pattern:
    return re.compile(r"(^|[^a-z0-9])" + re.escape(word) + r"([^a-z0-9]|$)", re.IGNORECASE)


_SHORT_RES = {key: _word_boundary(key) for key in SHORT_KEYS}


class OwnerResolver:
    def __init__(self) -> None:
        self.exe_by_norm: dict[str, dict] = {}
        self.dir_exes: dict[str, list[dict]] = {}
        self.index_ready = False
        self._index_lock = threading.Lock()
        self.package_map: Optional[dict[str, dict]] = None
        self.package_failed = False
        self._package_lock = threading.Lock()
        self._package_exe_cache: dict[str, Optional[str]] = {}

    # -------------------------------------------------------- 索引

    def ensure_index(self) -> None:
        if self.index_ready:
            return
        with self._index_lock:
            if self.index_ready:
                return
            self._build_index()
            self.index_ready = True

    def _build_index(self) -> None:
        deadline = time.monotonic() + 9.0
        roots = [
            ENV.get("PROGRAMFILES"),
            ENV.get("PROGRAMFILES(X86)"),
            os.path.join(ENV["LOCALAPPDATA"], "Programs"),
        ]
        found: list[dict] = []
        for root in roots:
            if not root or not os.path.isdir(root):
                continue
            self._walk(root, [], found, deadline)
            if len(found) >= 22000 or time.monotonic() > deadline:
                break

        for item in found:
            key = norm_name(item["base"])
            if key and key not in self.exe_by_norm:
                self.exe_by_norm[key] = item
            for segment in item["chain"]:
                dir_key = norm_name(segment)
                if not dir_key:
                    continue
                self.dir_exes.setdefault(dir_key, []).append(item)

    def _walk(self, directory: str, chain: list[str], out: list[dict], deadline: float) -> None:
        if len(out) >= 22000 or time.monotonic() > deadline:
            return
        try:
            it = os.scandir(directory)
        except OSError:
            return
        with it:
            for entry in it:
                if len(out) >= 22000 or time.monotonic() > deadline:
                    return
                try:
                    if entry.is_symlink():
                        continue
                    if entry.is_dir(follow_symlinks=False):
                        name = entry.name.lower()
                        if name in SKIP_INDEX_DIRS:
                            continue
                        if entry.name.startswith(".") or name.startswith("__"):
                            continue
                        if len(chain) >= 4:
                            continue
                        self._walk(entry.path, chain + [entry.name], out, deadline)
                    elif entry.is_file(follow_symlinks=False) and entry.name.lower().endswith(".exe"):
                        out.append({"base": entry.name, "full": entry.path, "chain": list(chain)})
                except OSError:
                    continue

    def find_exe_path(self, exe_name: str | None) -> Optional[str]:
        if not exe_name:
            return None
        hit = self.exe_by_norm.get(norm_name(exe_name))
        return hit["full"] if hit else None

    # -------------------------------------------------------- 归属构造

    def _fixed(self, exe: str | None, label: str | None) -> dict:
        return {
            "exe": exe,
            "exePath": self.find_exe_path(exe),
            "label": label or (exe[:-4] if exe else "系统组件"),
            "confidence": "high",
            "basis": "缓存规则明确归属",
        }

    def _from_item(self, item: dict, basis: str, confidence: str) -> dict:
        return {
            "exe": item["base"],
            "exePath": item["full"],
            "label": item["base"][:-4],
            "confidence": confidence,
            "basis": basis,
        }

    # -------------------------------------------------------- 目录名匹配

    def match_segment(self, segment: str) -> Optional[dict]:
        key = norm_name(segment)
        if not key:
            return None

        alias = ALIASES.get(key)
        if alias:
            return {
                "exe": alias["exe"],
                "exePath": self.find_exe_path(alias["exe"]),
                "label": alias["label"],
                "confidence": "high",
                "basis": "应用名称匹配",
            }

        exe_hit = self.exe_by_norm.get(key)
        if exe_hit:
            return self._from_item(exe_hit, "已安装程序匹配", "high")

        dir_hits = self.dir_exes.get(key)
        if dir_hits:
            best = self._pick_best(segment, dir_hits)
            if best:
                return self._from_item(best, "安装目录匹配", "high")

        for short_key in SHORT_KEYS:
            if _SHORT_RES[short_key].search(segment):
                short_alias = ALIASES.get(short_key)
                if short_alias:
                    return {
                        "exe": short_alias["exe"],
                        "exePath": self.find_exe_path(short_alias["exe"]),
                        "label": short_alias["label"],
                        "confidence": "medium",
                        "basis": "名称关键词匹配",
                    }

        if len(key) >= 5:
            best_key = None
            best_score = -1
            for candidate in ALIASES:
                if len(candidate) >= 5 and (candidate in key or key in candidate):
                    score = min(len(candidate), len(key))
                    if score > best_score:
                        best_score = score
                        best_key = candidate
            if best_key and best_score >= 5:
                alias_hit = ALIASES[best_key]
                return {
                    "exe": alias_hit["exe"],
                    "exePath": self.find_exe_path(alias_hit["exe"]),
                    "label": alias_hit["label"],
                    "confidence": "medium",
                    "basis": "名称相似匹配",
                }
            for candidate, items in self.dir_exes.items():
                if len(candidate) >= 5 and (candidate in key or key in candidate):
                    best = self._pick_best(segment, items)
                    if best:
                        return self._from_item(best, "目录名相似匹配", "medium")
        return None

    @staticmethod
    def _pick_best(dir_name: str, candidates: list[dict]) -> Optional[dict]:
        target = norm_name(dir_name)
        best = None
        best_score = float("-inf")
        for cand in candidates:
            name = norm_name(cand["base"])
            score = 0
            if name == target:
                score += 100
            if name.startswith(target) or target.startswith(name):
                score += 40
            if target in name or name in target:
                score += 20
            if GENERIC_EXE_PREFIX.match(cand["base"]):
                score -= 80
            if score > best_score:
                best_score = score
                best = cand
        return best

    # -------------------------------------------------------- 文件名匹配

    def match_file_name(self, name: str) -> Optional[dict]:
        base = str(name or "")
        dump = _DUMP_RE.search(base)
        if dump:
            exe = dump.group(1)
            return {
                "exe": exe,
                "exePath": self.find_exe_path(exe),
                "label": exe[:-4],
                "confidence": "high",
                "basis": "转储文件名中的进程名",
            }

        key = norm_name(base)
        if not key:
            return None

        best = None
        best_len = 0
        for short_key in SHORT_KEYS:
            if _SHORT_RES[short_key].search(base) and len(short_key) > best_len:
                best = ALIASES.get(short_key)
                best_len = len(short_key)

        for alias_key, alias in ALIASES.items():
            if len(alias_key) < 4:
                continue
            if alias_key in key and len(alias_key) > best_len:
                best = alias
                best_len = len(alias_key)

        for exe_key, item in self.exe_by_norm.items():
            if len(exe_key) < 5 or GENERIC_EXE_PREFIX.match(exe_key):
                continue
            if exe_key in key and len(exe_key) > best_len:
                best = {"exe": item["base"], "label": item["base"][:-4], "exePath": item["full"]}
                best_len = len(exe_key)

        if best:
            return {
                "exe": best["exe"],
                "exePath": best.get("exePath") or self.find_exe_path(best["exe"]),
                "label": best["label"],
                "confidence": "medium" if best_len >= 6 else "low",
                "basis": "文件名关键词推断",
            }
        return None

    # -------------------------------------------------------- UWP 应用

    def _load_package_map(self) -> dict[str, dict]:
        if self.package_map is not None:
            return self.package_map
        with self._package_lock:
            if self.package_map is not None:
                return self.package_map
            if self.package_failed:
                self.package_map = {}
                return self.package_map

            script = (
                "Get-AppxPackage | Select-Object PackageFamilyName,Name,InstallLocation "
                "| ConvertTo-Json -Compress"
            )
            output = run_command(
                [
                    "powershell.exe",
                    "-NoProfile",
                    "-NonInteractive",
                    "-Command",
                    script,
                ],
                timeout=18.0,
            )
            mapping: dict[str, dict] = {}
            if output:
                try:
                    parsed = json.loads(output.lstrip("\ufeff").strip() or "[]")
                    items = parsed if isinstance(parsed, list) else [parsed]
                    for pkg in items:
                        family = pkg.get("PackageFamilyName") if isinstance(pkg, dict) else None
                        if not family:
                            continue
                        mapping[family.lower()] = {
                            "name": pkg.get("Name"),
                            "display": pretty_package_name(pkg.get("Name") or ""),
                            "install": pkg.get("InstallLocation"),
                        }
                except (ValueError, TypeError):
                    self.package_failed = True
            else:
                self.package_failed = True
            self.package_map = mapping
            return mapping

    def resolve_package_path(self, full_path: str) -> Optional[dict]:
        segments = [s for s in re.split(r"[\\/]+", full_path) if s]
        index = -1
        for i, seg in enumerate(segments):
            if seg.lower() == "packages":
                index = i
                break
        if index == -1 or index + 1 >= len(segments):
            return None
        family = segments[index + 1]
        mapping = self._load_package_map()
        pkg = mapping.get(family.lower())
        if not pkg:
            return {
                "exe": None,
                "exePath": None,
                "label": pretty_package_name(family.split("_")[0]),
                "confidence": "low",
                "basis": "Windows 应用包名推断",
            }

        cache_key = family.lower()
        exe_path = self._package_exe_cache.get(cache_key)
        if exe_path is None and cache_key not in self._package_exe_cache:
            install = pkg.get("install")
            if install and os.path.isdir(install):
                try:
                    with os.scandir(install) as it:
                        for entry in it:
                            if entry.is_file(follow_symlinks=False) and entry.name.lower().endswith(".exe"):
                                exe_path = entry.path
                                break
                except OSError:
                    pass
            self._package_exe_cache[cache_key] = exe_path

        return {
            "exe": basename(exe_path) if exe_path else None,
            "exePath": exe_path,
            "label": pkg.get("display") or "Windows 应用",
            "confidence": "medium",
            "basis": "Windows 应用安装目录" if exe_path else "Windows 应用包",
        }

    # -------------------------------------------------------- 对外入口

    def resolve_for_path(self, full_path: str) -> dict:
        self.ensure_index()
        if re.search(r"[\\/]packages[\\/]", full_path, re.IGNORECASE):
            pkg = self.resolve_package_path(full_path)
            if pkg:
                return pkg

        segments = [s for s in re.split(r"[\\/]+", full_path) if s][1:]
        for segment in reversed(segments):
            if segment.lower() in GENERIC_SEGMENTS:
                continue
            hit = self.match_segment(segment)
            if hit:
                return hit

        file_hit = self.match_file_name(basename(full_path))
        if file_hit:
            return file_hit
        return {
            "exe": None,
            "exePath": None,
            "label": "未能确定来源",
            "confidence": "low",
            "basis": "路径中没有可识别的程序信息",
        }

    def resolve_for_rule(self, rule: dict, full_path: str) -> dict:
        self.ensure_index()
        mode = rule.get("owner_mode", "auto")
        if mode == "fixed":
            owner = rule.get("owner") or {}
            return self._fixed(owner.get("exe"), owner.get("label"))
        if mode == "filename":
            hit = self.match_file_name(basename(full_path))
            if hit:
                return hit
            return {
                "exe": None,
                "exePath": None,
                "label": "未能确定来源",
                "confidence": "low",
                "basis": "临时文件名中没有可识别的程序名",
            }
        if mode == "package":
            pkg = self.resolve_package_path(full_path)
            if pkg:
                return pkg
            return {
                "exe": None,
                "exePath": None,
                "label": "Windows 应用",
                "confidence": "low",
                "basis": "应用包信息不可用",
            }
        return self.resolve_for_path(full_path)


RESOLVER = OwnerResolver()
