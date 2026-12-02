# 清风清理 · C 盘扫描与智能清理

<img src="assets/icon-256.png" width="96" alt="清风清理图标">

一个本地运行的 C 盘缓存扫描工具。扫描缓存、临时文件、开发缓存与升级残留，识别每个项目来自哪个 exe、是否属于缓存、能不能安全删除，并支持勾选后一键清理。

**技术栈**：Python 3 后端 + React 19 / Vite 8 前端，界面跑在 WebView2 独立窗口里，不占用浏览器。

- **桌面窗口**：双击 `清风清理.exe` 直接开独立窗口，无控制台黑窗，不跳浏览器。想用浏览器可以加 `--browser`。
- **四个功能区**：缓存清理 / 大文件 / 重复文件 / 清理历史，顶部还有一块实时系统信息条。

- **只读扫描**：扫描阶段只读取目录结构和文件大小，不读取文件内容、不修改任何文件。
- **来源可追溯**：每个缓存目录尽量对应到具体 `xxx.exe`、安装路径与判断依据，并标出置信度。
- **三级判断**：`可安全清理` / `需确认` / `不建议删除`。聊天记录、微信文件、pnpm 仓库等会被锁定，无法勾选。
- **白名单删除**：前端只提交项目 ID，服务端用本次扫描生成的白名单反查真实路径，并再次校验来源范围与关键文件名单。
- **本地运行**：服务只监听 `127.0.0.1`，不上传任何数据。

## 目录结构

```
清理C盘项目/
├── 清风清理.exe          打包好的单文件版本（可直接拷走）
├── start.bat            双击启动（缺前端产物会自动构建）
├── package.json         根命令：dev / build / start
├── backend/             Python 后端
│   ├── __main__.py        命令行入口（python -m backend）
│   ├── server.py          HTTP 服务：API + 托管前端产物
│   ├── rules.py           缓存识别规则库
│   ├── scanner.py         智能扫描与深度扫描
│   ├── resolver.py        路径 → exe 归属推断
│   ├── desktop.py         WebView2 桌面窗口
│   ├── analyzer.py        大文件排行与重复文件检测
│   ├── store.py           排除规则、清理历史、设置的本地持久化
│   ├── cleaner.py         白名单校验与安全删除
│   ├── paths.py           环境变量、路径展开、目录统计
│   └── system.py          磁盘与权限信息
├── frontend/            React 前端
│   ├── index.html         HTML 入口
│   ├── vite.config.js     构建与开发代理配置
│   ├── src/
│   │   ├── App.jsx          主界面与状态管理
│   │   ├── api.js           接口封装
│   │   ├── format.js        字节 / 时间格式化
│   │   ├── constants.js     分级与筛选项
│   │   ├── styles.css       极简浅色主题
│   │   └── components/      界面组件
│   ├── dist/              构建产物（后端托管这个目录）
│   └── node_modules/      前端依赖
├── scripts/
│   ├── dev.py           开发模式：同时拉起后端与 Vite
│   ├── build_exe.py     打包成 exe
│   └── make_icon.py     生成应用图标
├── build/               打包中间产物与产物（app.ico / out/）
└── docs/
    └── legacy-node/     第一版 Node 实现（归档备查）
```

## 下载即用

不想装环境，直接去 [Releases](https://github.com/wuxun-Create/qingfeng-cleaner/releases) 下载最新版的 `qingfeng-cleaner-Windows.zip`，解压后双击 `清风清理.exe` 即可。

## 打包成 exe

想自己构建，或者脱离 Python 环境双击就能用：

```bash
python -m pip install pyinstaller pillow pywebview pythonnet
python scripts/build_exe.py            # 默认分目录打包（启动最快）
python scripts/build_exe.py --no-build # 前端已构建好时跳过构建
python scripts/build_exe.py --onefile  # 单文件，便于分发但启动慢
```

桌面快捷方式已指向 `build/out/清风清理/清风清理.exe`。

- **启动约 0.6 秒**（分目录版）。单文件版每次运行要把内容解压到临时目录，会多 3 秒左右。
- 整个 `build/out/清风清理/` 文件夹约 29 MB，可直接拷给别人使用。
- 已内嵌前端、图标与 WebView2 桥接，目标机器无需安装 Python / Node。
- **双击直接弹出独立窗口**，不是浏览器标签页，也没有控制台黑窗。
- 重复双击只会聚焦已打开的那个窗口，不会起第二个实例。
- 需要管理员权限的缓存项目，右键 exe「以管理员身份运行」即可。

> 想自己设置启动耗时的详细日志：设置环境变量 `QF_BOOT_LOG` 指向一个文件路径即可。

> 依赖：`pyinstaller`（打包）、`pillow`（图标）、`pywebview` + `pythonnet`（窗口）
> ```bash
> python -m pip install pyinstaller pillow pywebview pythonnet
> ```
> 窗口使用系统自带的 WebView2 运行时（Win10/11 默认已装）；若缺失会自动退回浏览器模式。

## 从源码运行

需要 Python 3.10+。日常使用不需要 Node.js；只有改前端或首次构建才需要 Node 18+。

```bash
git clone https://github.com/wuxun-Create/qingfeng-cleaner.git
cd qingfeng-cleaner
python -m pip install pywebview pythonnet
python -m backend
```

### 方式一：双击 `start.bat`

缺少前端产物时会自动 `npm install && npm run build`，然后打开独立窗口。

### 方式二：命令行

```bash
python -m backend            # 独立窗口（默认）
python -m backend --browser  # 改用浏览器打开
python -m backend --port 8080
```

### 方式三：开发模式（前端热更新）

```bash
cd frontend && npm install   # 首次
cd .. && python scripts/dev.py
```

同时拉起后端（5180）和 Vite 开发服务器（5173），`/api` 自动代理到后端。

## 构建前端

```bash
npm run build            # 等价于 cd frontend && npm run build
```

产物输出到 `frontend/dist/`，后端启动时直接托管。

## 功能

### 系统信息条

顶部常驻，显示磁盘占用、内存占用、开机时长、系统版本与 CPU。数据走 ctypes 与注册表读取，不调用 PowerShell，不会闪黑窗。

右上角「排除规则」可以管理白名单路径。

### 缓存清理

识别缓存、临时文件、升级残留，标出每个目录来自哪个 exe、能否删除。带空间分布条形图（按类型占比）。

### 大文件排行

扫整个 C 盘找出最大的文件，可按 100 MB / 500 MB / 1 GB 阈值过滤。`pagefile.sys` 这类系统文件会标记「系统文件」并禁止勾选。

### 重复文件

按大小分组 → 比对前 64 KB → 对可疑项做完整哈希，逐层收窄，避免全量读取。可以只扫用户文件夹（快）或整个 C 盘（慢）。

- 每组默认保留路径最短的一份
- 落在微信 / QQ / 企业微信目录的副本会标「聊天记录」，自动选中时会跳过
- 「自动选中多余副本」只选每组第 2 份之后

### 清理历史

累计释放总量、最近 30 天柱状图、每次清理的明细。记录存在 `%LOCALAPPDATA%\QingfengCleaner\history.json`。

### 排除规则

把路径加进来后，该目录及其子目录不会被扫描，也不会出现在清理列表。适合保护自己放资料的目录。

## 使用

1. 打开页面后点「智能扫描」。
2. 智能扫描覆盖常见缓存位置：浏览器、Electron 应用、Windows 应用包、临时目录、开发工具缓存等。
3. 「深度扫描」会在智能扫描基础上遍历整个 C 盘，额外寻找 AppData 里的未知缓存目录、旧日志、转储、残缺下载和下载目录里的旧安装包。默认上限约 3 分钟。
4. 扫描完成后按「安全 / 需确认 / 不建议删除」筛选，点行查看详情。
4.5 **右键任意项目**会弹出菜单，可以直接跳到它在资源管理器里的位置：
   - 在资源管理器中显示（选中该项）
   - 打开所在文件夹
   - 复制完整路径
   - 查看详情
   - 加入 / 移出清理列表

   详情弹窗里也有「在资源管理器中显示」和「打开所在文件夹」两个按钮。
5. 默认勾选「安全且当前权限可删」的项目；可以自己调整，或点「全选安全项」。
6. 点「一键清理」，确认后永久删除。删除不进回收站。
7. 被占用的文件会失败并列出原因，关闭对应程序后可重新扫描再试。

## 它是怎么判断的

- **缓存来源**：内置规则库把已知缓存路径映射到程序（如 Chrome 缓存 → `chrome.exe`）。
- **未知目录**：根据路径中的程序目录名，与 `Program Files`、`Program Files (x86)`、`AppData\Local\Programs` 里的 exe 索引匹配；UWP 应用读取 `Get-AppxPackage` 的包信息。
- **缓存识别**：按目录名（Cache、GPUCache、Code Cache、ShaderCache、TempState 等）与规则库识别；深度扫描只把 `AppData / ProgramData` 下的同名目录当作缓存，避免误伤项目目录。
- **可删性**：根据目录类型与用途分级。清理缓存通常只会让应用重新生成数据；用户数据、模型权重、pnpm 全局仓库、安装器缓存等会被标红锁定。

## 安全设计

- 只监听本机回环地址，不对外网开放。
- 桌面窗口只加载本机 `127.0.0.1` 页面，不加载任何外部站点。
- 扫描引擎不执行任何删除；删除只发生在用户点击确认之后。
- 删除请求只接受扫描结果里的项目 ID，不接受任意路径。
- 「在资源管理器中显示」同样只接受扫描结果里的项目 ID，服务端反查真实路径后才调用 `explorer.exe`；不使用 shell，不存在命令拼接。
- 大文件 / 重复文件的删除走独立接口：只接受本轮分析产出的路径（路径白名单），不在名单里的路径一律拒绝，且独立做系统关键文件与目录子树校验。
- 提权接口只重启自身（固定 exe 路径 + 固定参数），不接受任何外部传入的命令行。
- 服务端二次校验：项目是否属于本次扫描、路径是否在来源范围内、是否为系统关键文件 / 受保护目录 / 系统关键子树。
- 永远不碰：`pagefile.sys`、`hiberfil.sys`、`System32`、`WinSxS`、`WindowsApps`、回收站、桌面 / 文档 / 下载根目录等。
- 删除目录时使用自写的安全遍历，不跟随符号链接 / 目录联接，避免误删链接目标。

## 权限说明

普通权限即可扫描与清理用户级缓存。以下位置通常需要管理员身份才能删除：

- `C:\Windows\Temp`
- `C:\Windows\SoftwareDistribution\Download`
- `C:\Windows\Prefetch`
- `C:\Windows.old`
- 系统日志与内存转储

界面会给这些项目标注「需管理员」。普通权限下删除失败会自动跳过并给出原因，不会中断其他项目。

### 一键提权

右上角的权限徽章在普通权限下是可点击的：点它 → 确认弹窗 → 点「继续」，Windows 会弹出 UAC 授权窗口。点「是」后程序会以管理员权限重新打开，当前窗口自动关闭。

- 实现方式是 `ShellExecuteW(..., "runas", ...)` 重启自身，新实例带 `--handoff <port>` 先等旧实例让出端口再接管。
- 在 UAC 弹窗里点「否」不会影响当前窗口，会提示「已取消管理员授权」。
- 扫描结果不会跨进程保留，提权后需要重新扫描一次。

## 说明

- 清理浏览器缓存建议先关闭浏览器；被占用的文件会自动跳过。
- Windows 更新缓存、旧版 Windows 等系统级清理，建议确认系统稳定后再操作。
- 这个工具不会清理回收站、休眠文件和虚拟内存，这些交给系统自带功能更安全。
- 大文件列表里的 `pagefile.sys` / `hiberfil.sys` 只做展示，不能勾选删除（关掉虚拟内存和休眠请走系统设置）。
- 重复文件默认只扫用户文件夹；扫整个 C 盘会明显变慢。
