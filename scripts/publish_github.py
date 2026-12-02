#!/usr/bin/env python
"""把仓库推到 GitHub 并创建 Release。

token 从环境变量 GH_TOKEN 或 --token-file 指定的文件读取，绝不打印。
用法：
  python scripts/publish_github.py --owner wuxun-Create --repo qingfeng-cleaner
  python scripts/publish_github.py --owner X --repo Y --token-file C:/token.txt
"""

from __future__ import annotations

import argparse
import json
import mimetypes
import os
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request

API = "https://api.github.com"
UPLOADS = "https://uploads.github.com"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# 本项目在这台机器上需要关掉吊销检查（Steam++ 的本地代理不提供吊销列表）
CURL_INSECURE = ["--ssl-no-revoke"]


def redact(text: str, token: str) -> str:
    if not token:
        return text
    return text.replace(token, "ghp_***REDACTED***")


def api(token: str, method: str, path: str, payload: dict | None = None) -> tuple[int, dict]:
    url = path if path.startswith("http") else API + path
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    req = urllib.request.Request(url, data=data, method=method)
    req.add_header("Authorization", f"Bearer {token}")
    req.add_header("Accept", "application/vnd.github+json")
    req.add_header("X-GitHub-Api-Version", "2022-11-28")
    if data:
        req.add_header("Content-Type", "application/json")

    try:
        with urllib.request.urlopen(req, timeout=120) as resp:
            body = resp.read().decode("utf-8")
            return resp.status, (json.loads(body) if body else {})
    except urllib.error.HTTPError as err:
        body = err.read().decode("utf-8", "replace")
        try:
            parsed = json.loads(body)
        except ValueError:
            parsed = {"message": body[:400]}
        return err.code, parsed


def upload_asset(token: str, upload_url: str, path: str) -> tuple[int, dict]:
    """上传 Release 附件。upload_url 形如 .../releases/1/assets{?name,label}"""
    base = upload_url.split("{")[0]
    name = os.path.basename(path)
    url = f"{base}?name={urllib.parse.quote(name)}"
    ctype = mimetypes.guess_type(name)[0] or "application/octet-stream"
    with open(path, "rb") as fh:
        blob = fh.read()

    req = urllib.request.Request(url, data=blob, method="POST")
    req.add_header("Authorization", f"Bearer {token}")
    req.add_header("Accept", "application/vnd.github+json")
    req.add_header("Content-Type", ctype)
    req.add_header("Content-Length", str(len(blob)))

    try:
        with urllib.request.urlopen(req, timeout=600) as resp:
            return resp.status, json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as err:
        body = err.read().decode("utf-8", "replace")
        return err.code, {"message": body[:400]}


def run(cmd: list[str], token: str) -> tuple[int, str]:
    env = dict(os.environ)
    env["GIT_TERMINAL_PROMPT"] = "0"
    proc = subprocess.run(cmd, cwd=ROOT, capture_output=True, text=True, env=env)
    out = (proc.stdout or "") + (proc.stderr or "")
    return proc.returncode, redact(out, token)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--owner", required=True)
    parser.add_argument("--repo", default="qingfeng-cleaner")
    parser.add_argument("--token-file")
    parser.add_argument("--asset", default=os.path.join("release", "qingfeng-cleaner-Windows.zip"))
    parser.add_argument("--tag", default="v2.0.0")
    parser.add_argument("--skip-release", action="store_true")
    args = parser.parse_args()

    token = os.environ.get("GH_TOKEN", "").strip()
    if not token and args.token_file:
        with open(args.token_file, encoding="utf-8") as fh:
            token = fh.read().strip()
    if not token:
        print("错误：没有拿到 token（设置 GH_TOKEN 或传 --token-file）", file=sys.stderr)
        return 2

    owner, repo = args.owner, args.repo

    # 1. 校验身份
    code, me = api(token, "GET", "/user")
    if code != 200:
        print(f"token 无效或权限不足（HTTP {code}）：{me.get('message')}", file=sys.stderr)
        return 1
    print(f"[1/5] 已认证：{me.get('login')}")

    # 2. 创建仓库（已存在则复用）
    code, data = api(token, "POST", "/user/repos", {
        "name": repo,
        "description": "清风清理 · C 盘扫描与智能清理（Python + React + WebView2）",
        "private": False,
        "has_issues": True,
        "has_wiki": False,
        "auto_init": False,
    })
    if code == 201:
        print(f"[2/5] 仓库已创建：{data.get('html_url')}")
    elif code == 422:
        print(f"[2/5] 仓库已存在，继续使用")
    else:
        print(f"创建仓库失败（HTTP {code}）：{data.get('message')}", file=sys.stderr)
        return 1

    # 3. 推送（token 只出现在这一次命令里，之后立刻改回干净地址）
    push_url = f"https://x-access-token:{token}@github.com/{owner}/{repo}.git"
    code, out = run(["git", "push", "--force", push_url, "HEAD:main"], token)
    if code != 0:
        print(f"推送失败：\n{out}", file=sys.stderr)
        return 1
    run(["git", "remote", "remove", "origin"], token)
    run(["git", "remote", "add", "origin", f"https://github.com/{owner}/{repo}.git"], token)
    print(f"[3/5] 代码已推送")

    if args.skip_release:
        print("跳过 Release")
        return 0

    # 4. 创建 Release
    tag = args.tag
    code, data = api(token, "POST", f"/repos/{owner}/{repo}/releases", {
        "tag_name": tag,
        "name": f"清风清理 {tag}",
        "body": (
            "## 清风清理 v2.0\n\n"
            "C 盘扫描与智能清理工具。识别缓存、追溯来源、分级判断可删除性。\n\n"
            "### 亮点\n"
            "- **冷启动约 0.6 秒**，WebView2 独立窗口，不占浏览器\n"
            "- 四个功能区：缓存清理 / 大文件 / 重复文件 / 清理历史\n"
            "- 45 条缓存规则，可追溯到具体 exe\n"
            "- 白名单删除，敏感目录锁定，扫描阶段只读\n"
            "- UAC 一键提权，权限无缝交接\n\n"
            "### 下载\n"
            "下载 `qingfeng-cleaner-Windows.zip`，解压后双击 `清风清理.exe`。\n\n"
            "需要和同目录的 `_internal` 文件夹一起使用，单独拖出 exe 无法运行。\n\n"
            "### 系统要求\n"
            "Windows 10 / 11（需 WebView2 运行时，系统默认自带）"
        ),
        "draft": False,
        "prerelease": False,
    })
    if code == 201:
        print(f"[4/5] Release 已创建：{data.get('html_url')}")
    elif code == 422:
        print(f"[4/5] Release {tag} 已存在，尝试复用")
        code, data = api(token, "GET", f"/repos/{owner}/{repo}/releases/tags/{tag}")
        if code != 200:
            print(f"获取已有 Release 失败（HTTP {code}）", file=sys.stderr)
            return 1
    else:
        print(f"创建 Release 失败（HTTP {code}）：{data.get('message')}", file=sys.stderr)
        return 1

    upload_url = data.get("upload_url", "")
    release_url = data.get("html_url", "")

    # 5. 上传附件
    asset = os.path.join(ROOT, args.asset)
    if not os.path.isfile(asset):
        print(f"附件不存在：{asset}", file=sys.stderr)
        return 1
    size_mb = os.path.getsize(asset) / 1048576
    print(f"[5/5] 上传附件 {os.path.basename(asset)}（{size_mb:.1f} MB）…")

    code, up = upload_asset(token, upload_url, asset)
    if code == 201:
        print(f"      完成：{up.get('browser_download_url')}")
    elif code == 422:
        print("      附件已存在，跳过")
    else:
        print(f"      上传失败（HTTP {code}）：{up.get('message')}", file=sys.stderr)
        return 1

    print(f"\n全部完成：{release_url}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
