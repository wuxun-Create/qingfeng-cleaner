# legacy-node · 第一版实现（归档）

这是「清风清理」的第一版，Node.js 后端 + 原生 HTML/CSS/JS 前端，零依赖。

保留原因：逻辑与当前 Python 版一致，可作为对照参考；如果 Python 版出问题，这个版本可以直接跑起来。

## 运行

需要 Node.js 18+。

```bash
cd docs/legacy-node
node server.js          # http://127.0.0.1:5180
node server.js --open   # 顺便打开浏览器
```

或双击 `start.bat`。

## 与当前版本的关系

| | legacy-node | 当前版本 |
| --- | --- | --- |
| 后端 | Node.js（`lib/`） | Python（`backend/`） |
| 前端 | 原生 JS（`public/`） | React + Vite（`frontend/`） |
| 依赖 | 无 | 仅前端构建需要 npm |

规则库、归属推断、删除校验的思路相同；当前版本在此基础上补了 UWP 包解析、隐藏目录展开、目录联接防护等细节。
