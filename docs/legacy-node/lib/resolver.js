'use strict';

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { execFile } = require('child_process');
const { ENV } = require('./util');

function normName(input) {
  return String(input || '')
    .toLowerCase()
    .replace(/\.exe$/i, '')
    .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '');
}

const ALIAS_DEFS = {
  // 浏览器
  chrome: ['chrome.exe', 'Google Chrome'],
  googlechrome: ['chrome.exe', 'Google Chrome'],
  google: ['chrome.exe', 'Google Chrome'],
  chromium: ['chrome.exe', 'Chromium'],
  edge: ['msedge.exe', 'Microsoft Edge'],
  msedge: ['msedge.exe', 'Microsoft Edge'],
  microsoftedge: ['msedge.exe', 'Microsoft Edge'],
  firefox: ['firefox.exe', 'Mozilla Firefox'],
  mozilla: ['firefox.exe', 'Mozilla Firefox'],
  brave: ['brave.exe', 'Brave'],
  opera: ['opera.exe', 'Opera'],
  vivaldi: ['vivaldi.exe', 'Vivaldi'],
  arc: ['Arc.exe', 'Arc Browser'],
  // 通讯 / 会议
  minecraft: ['javaw.exe', 'Minecraft'],
  '5eclient': ['5EClient.exe', '5E对战平台'],
  '5e对战平台': ['5EClient.exe', '5E对战平台'],
  '5eplay': ['5EClient.exe', '5E对战平台'],
  wechat: ['WeChat.exe', '微信'],
  weixin: ['Weixin.exe', '微信 4.0'],
  wechatapp: ['WeChatAppEx.exe', '微信小程序'],
  qq: ['QQ.exe', 'QQ'],
  tim: ['TIM.exe', 'TIM'],
  dingtalk: ['DingTalk.exe', '钉钉'],
  dingtalkapp: ['DingTalk.exe', '钉钉'],
  feishu: ['Feishu.exe', '飞书'],
  lark: ['Feishu.exe', '飞书'],
  wxwork: ['WXWork.exe', '企业微信'],
  wecom: ['WXWork.exe', '企业微信'],
  telegram: ['Telegram.exe', 'Telegram'],
  discord: ['Discord.exe', 'Discord'],
  slack: ['slack.exe', 'Slack'],
  teams: ['Teams.exe', 'Microsoft Teams'],
  zoom: ['Zoom.exe', 'Zoom'],
  signal: ['Signal.exe', 'Signal'],
  whatsapp: ['WhatsApp.exe', 'WhatsApp'],
  skype: ['Skype.exe', 'Skype'],
  // 开发
  code: ['Code.exe', 'Visual Studio Code'],
  vscode: ['Code.exe', 'Visual Studio Code'],
  cursor: ['Cursor.exe', 'Cursor'],
  windsurf: ['Windsurf.exe', 'Windsurf'],
  idea: ['idea64.exe', 'IntelliJ IDEA'],
  pycharm: ['pycharm64.exe', 'PyCharm'],
  webstorm: ['webstorm64.exe', 'WebStorm'],
  clion: ['clion64.exe', 'CLion'],
  goland: ['goland64.exe', 'GoLand'],
  rider: ['rider64.exe', 'Rider'],
  datagrip: ['datagrip64.exe', 'DataGrip'],
  androidstudio: ['studio64.exe', 'Android Studio'],
  eclipse: ['eclipse.exe', 'Eclipse'],
  node: ['node.exe', 'Node.js'],
  npm: ['node.exe', 'npm / Node.js'],
  npx: ['node.exe', 'npm / Node.js'],
  yarn: ['node.exe', 'Yarn'],
  pnpm: ['node.exe', 'pnpm'],
  python: ['python.exe', 'Python'],
  pip: ['python.exe', 'pip / Python'],
  uv: ['uv.exe', 'uv (Python)'],
  conda: ['python.exe', 'Conda'],
  java: ['java.exe', 'Java'],
  gradle: ['java.exe', 'Gradle'],
  maven: ['java.exe', 'Maven'],
  dotnet: ['dotnet.exe', '.NET'],
  nuget: ['dotnet.exe', 'NuGet'],
  git: ['git.exe', 'Git'],
  go: ['go.exe', 'Go'],
  cargo: ['cargo.exe', 'Cargo / Rust'],
  rustup: ['rustup.exe', 'Rust'],
  docker: ['Docker Desktop.exe', 'Docker Desktop'],
  postman: ['Postman.exe', 'Postman'],
  apifox: ['Apifox.exe', 'Apifox'],
  dbeaver: ['dbeaver.exe', 'DBeaver'],
  navicat: ['navicat.exe', 'Navicat'],
  xshell: ['Xshell.exe', 'Xshell'],
  xftp: ['Xftp.exe', 'Xftp'],
  mobaxterm: ['MobaXterm.exe', 'MobaXterm'],
  finalshell: ['FinalShell.exe', 'FinalShell'],
  tabby: ['Tabby.exe', 'Tabby'],
  // 办公
  office: ['WINWORD.EXE', 'Microsoft Office'],
  microsoftoffice: ['WINWORD.EXE', 'Microsoft Office'],
  word: ['WINWORD.EXE', 'Microsoft Word'],
  excel: ['EXCEL.EXE', 'Microsoft Excel'],
  powerpoint: ['POWERPNT.EXE', 'Microsoft PowerPoint'],
  wps: ['wps.exe', 'WPS Office'],
  kingsoft: ['wps.exe', 'WPS Office'],
  notion: ['Notion.exe', 'Notion'],
  obsidian: ['Obsidian.exe', 'Obsidian'],
  evernote: ['Evernote.exe', 'Evernote'],
  youdao: ['YoudaoNote.exe', '有道笔记'],
  adobe: ['Creative Cloud.exe', 'Adobe Creative Cloud'],
  photoshop: ['Photoshop.exe', 'Adobe Photoshop'],
  illustrator: ['Illustrator.exe', 'Adobe Illustrator'],
  premiere: ['Adobe Premiere Pro.exe', 'Adobe Premiere Pro'],
  aftereffects: ['AfterFX.exe', 'Adobe After Effects'],
  lightroom: ['Lightroom.exe', 'Adobe Lightroom'],
  acrobat: ['Acrobat.exe', 'Adobe Acrobat'],
  // 娱乐 / 工具
  steam: ['steam.exe', 'Steam'],
  epicgames: ['EpicGamesLauncher.exe', 'Epic Games'],
  epicgameslauncher: ['EpicGamesLauncher.exe', 'Epic Games'],
  battle: ['Battle.net.exe', 'Battle.net'],
  wegame: ['wegame.exe', 'WeGame'],
  spotify: ['Spotify.exe', 'Spotify'],
  ghub: ['lghub.exe', 'Logitech G HUB'],
  lghub: ['lghub.exe', 'Logitech G HUB'],
  logitech: ['lghub.exe', 'Logitech G HUB'],
  qqmusic: ['QQMusic.exe', 'QQ 音乐'],
  cloudmusic: ['cloudmusic.exe', '网易云音乐'],
  netease: ['cloudmusic.exe', '网易云音乐'],
  potplayer: ['PotPlayerMini64.exe', 'PotPlayer'],
  vlc: ['vlc.exe', 'VLC'],
  obs: ['obs64.exe', 'OBS Studio'],
  obsstudio: ['obs64.exe', 'OBS Studio'],
  bandizip: ['Bandizip.exe', 'Bandizip'],
  winrar: ['WinRAR.exe', 'WinRAR'],
  '7zip': ['7zFM.exe', '7-Zip'],
  everything: ['Everything.exe', 'Everything'],
  onedrive: ['OneDrive.exe', 'Microsoft OneDrive'],
  dropbox: ['Dropbox.exe', 'Dropbox'],
  baidunetdisk: ['BaiduNetdisk.exe', '百度网盘'],
  baidu: ['BaiduNetdisk.exe', '百度网盘'],
  thunder: ['Thunder.exe', '迅雷'],
  xunlei: ['Thunder.exe', '迅雷'],
  idm: ['idman.exe', 'Internet Download Manager'],
  qbittorrent: ['qbittorrent.exe', 'qBittorrent'],
  todesk: ['ToDesk.exe', 'ToDesk'],
  sunlogin: ['SunloginClient.exe', '向日葵'],
  anydesk: ['AnyDesk.exe', 'AnyDesk'],
  teamviewer: ['TeamViewer.exe', 'TeamViewer'],
  rustdesk: ['RustDesk.exe', 'RustDesk'],
  blender: ['blender.exe', 'Blender'],
  unity: ['Unity.exe', 'Unity'],
  unreal: ['UnrealEditor.exe', 'Unreal Engine'],
  godot: ['Godot.exe', 'Godot'],
  vmware: ['vmware.exe', 'VMware'],
  virtualbox: ['VirtualBox.exe', 'Oracle VirtualBox'],
  powershell: ['powershell.exe', 'PowerShell'],
  windowsterminal: ['WindowsTerminal.exe', 'Windows Terminal'],
  powertoys: ['PowerToys.exe', 'Microsoft PowerToys'],
  snipaste: ['Snipaste.exe', 'Snipaste'],
  wemeet: ['wemeetapp.exe', '腾讯会议'],
  tencentmeeting: ['wemeetapp.exe', '腾讯会议'],
  xiaoyi: ['Xiaoyi.exe', '腾讯会议'],
};

const ALIASES = new Map();
for (const [key, [exe, label]] of Object.entries(ALIAS_DEFS)) {
  ALIASES.set(normName(key), { exe, label });
}

const GENERIC_SEGMENTS = new Set([
  'cache', 'cache2', 'caches', 'code cache', 'gpucache', 'shadercache', 'grshadercache', 'dawncache',
  'cachestorage', 'service worker', 'cacheddata', 'tempstate', 'localcache', 'blob_storage',
  'user data', 'default', 'profile', 'profiles', 'local', 'roaming', 'appdata', 'localappdata',
  'programdata', 'program files', 'program files (x86)', 'users', 'temp', 'tmp', 'ac',
  'localstate', 'logs', 'log', 'microsoft', 'windows', 'packages', 'common', 'data',
  'programs', 'application data', 'netcache', 'inetcache', 'media cache', 'media cache files',
  'resources', 'bin', 'lib', 'libs', 'plugins', 'plugin', 'extensions', 'components', 'modules',
  'dist', 'current', 'versions', 'content', 'assets', 'static', 'web', 'webview', 'saved',
  'desktop', 'userdatadirs', 'app', 'apps',
]);

function prettyPackageName(name) {
  const parts = String(name || '').split('.').filter(Boolean);
  let s = parts[parts.length - 1] || '';
  // 形如 Bandisoft.com.15700C60EE320 的机器编号，退回到厂商名
  if (/^[0-9a-f]{8,}$/i.test(s) && parts.length > 1) s = parts[0];
  s = s.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2');
  return s || String(name || 'Windows 应用');
}

const GENERIC_EXE_PREFIX = /^(unins|uninstall|setup|install|update|updater|helper|bootstrapper|bootstrap|launcher|elevate|crashpad|createdump|report|notification|vc_redist|7z|ffmpeg)/i;

class OwnerResolver {
  constructor() {
    this.exeByNorm = new Map();
    this.dirExes = new Map();
    this.indexPromise = null;
    this.indexReady = false;
    this.packageMap = null;
    this.packagePromise = null;
    this.packageFailed = false;
    this.packageExeCache = new Map();
  }

  async ensureIndex() {
    if (this.indexReady) return this;
    if (!this.indexPromise) this.indexPromise = this.buildIndex();
    await this.indexPromise;
    return this;
  }

  async buildIndex() {
    const deadline = Date.now() + 9000;
    const roots = [ENV.PROGRAMFILES, ENV['PROGRAMFILES(X86)'], path.join(ENV.LOCALAPPDATA, 'Programs')];
    const exes = [];
    for (const root of roots) {
      try {
        const st = await fsp.stat(root);
        if (!st.isDirectory()) continue;
      } catch {
        continue;
      }
      await this.walk(root, [], exes, deadline);
      if (exes.length > 22000 || Date.now() > deadline) break;
    }

    for (const item of exes) {
      const key = normName(item.base);
      if (key && !this.exeByNorm.has(key)) this.exeByNorm.set(key, item);
      for (const segment of item.chain) {
        const dirKey = normName(segment);
        if (!dirKey) continue;
        if (!this.dirExes.has(dirKey)) this.dirExes.set(dirKey, []);
        this.dirExes.get(dirKey).push(item);
      }
    }
    this.indexReady = true;
  }

  async walk(dir, chain, out, deadline) {
    if (out.length >= 22000 || Date.now() > deadline) return;
    let entries;
    try {
      entries = await fsp.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      if (ent.isSymbolicLink()) continue;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        const n = ent.name.toLowerCase();
        if (n === 'windowsapps' || n === 'windows defender' || n === 'winsxs' || n === 'installer' || n === 'common files') continue;
        // 跳过点目录 / 内部更新目录，避免把升级器当成应用主体
        if (ent.name.startsWith('.') || n.startsWith('__')) continue;
        if (chain.length >= 4) continue;
        await this.walk(full, chain.concat(ent.name), out, deadline);
      } else if (ent.isFile() && /\.exe$/i.test(ent.name)) {
        out.push({ base: ent.name, full, chain });
      }
      if (out.length >= 22000 || Date.now() > deadline) return;
    }
  }

  findExePath(exeName) {
    const hit = this.exeByNorm.get(normName(exeName));
    return hit ? hit.full : null;
  }

  fixed(exe, label) {
    return {
      exe: exe || null,
      exePath: exe ? this.findExePath(exe) : null,
      label: label || (exe ? exe.replace(/\.exe$/i, '') : '系统组件'),
      confidence: 'high',
      basis: '缓存规则明确归属',
    };
  }

  matchSegment(segment) {
    const key = normName(segment);
    if (!key) return null;

    const alias = ALIASES.get(key);
    if (alias) {
      return {
        exe: alias.exe,
        exePath: this.findExePath(alias.exe),
        label: alias.label,
        confidence: 'high',
        basis: '应用名称匹配',
      };
    }

    const exeHit = this.exeByNorm.get(key);
    if (exeHit) {
      return {
        exe: exeHit.base,
        exePath: exeHit.full,
        label: exeHit.base.replace(/\.exe$/i, ''),
        confidence: 'high',
        basis: '已安装程序匹配',
      };
    }

    const dirHits = this.dirExes.get(key);
    if (dirHits && dirHits.length) {
      const best = this.pickBest(segment, dirHits);
      if (best) {
        return {
          exe: best.base,
          exePath: best.full,
          label: best.base.replace(/\.exe$/i, ''),
          confidence: best.score >= 60 ? 'high' : 'medium',
          basis: '安装目录匹配',
        };
      }
    }

    // 短关键词：按词边界匹配（npm / pip / uv 等）
    const lowerSeg = segment.toLowerCase();
    for (const shortKey of ['npm', 'npx', 'pnpm', 'yarn', 'pip', 'uv', 'node']) {
      const re = new RegExp(`(^|[^a-z0-9])${shortKey}([^a-z0-9]|$)`, 'i');
      if (re.test(lowerSeg)) {
        const shortAlias = ALIASES.get(shortKey);
        return {
          exe: shortAlias.exe,
          exePath: this.findExePath(shortAlias.exe),
          label: shortAlias.label,
          confidence: 'medium',
          basis: '名称关键词匹配',
        };
      }
    }

    // 模糊匹配：目录名与程序名互相包含（长度至少 5，避免误判）
    if (key.length >= 5) {
      let bestKey = null;
      let bestScore = -1;
      for (const [k] of ALIASES) {
        if (k.length >= 5 && (key.includes(k) || k.includes(key))) {
          const score = Math.min(k.length, key.length);
          if (score > bestScore) {
            bestScore = score;
            bestKey = k;
          }
        }
      }
      if (bestKey && bestScore >= 5) {
        const alias2 = ALIASES.get(bestKey);
        return {
          exe: alias2.exe,
          exePath: this.findExePath(alias2.exe),
          label: alias2.label,
          confidence: 'medium',
          basis: '名称相似匹配',
        };
      }
      for (const [k, list] of this.dirExes) {
        if (k.length >= 5 && (key.includes(k) || k.includes(key))) {
          const best = this.pickBest(segment, list);
          if (best) {
            return {
              exe: best.base,
              exePath: best.full,
              label: best.base.replace(/\.exe$/i, ''),
              confidence: 'medium',
              basis: '目录名相似匹配',
            };
          }
        }
      }
    }
    return null;
  }

  pickBest(dirName, candidates) {
    const dn = normName(dirName);
    let best = null;
    let bestScore = -Infinity;
    for (const c of candidates) {
      const en = normName(c.base);
      let score = 0;
      if (en === dn) score += 100;
      if (en.startsWith(dn) || dn.startsWith(en)) score += 40;
      if (en.includes(dn) || dn.includes(en)) score += 20;
      if (/^(unins|setup|install|update|crash|helper|report|elevat|squirrel|createdump|notification|vc_redist)/i.test(c.base)) score -= 80;
      if (score > bestScore) {
        bestScore = score;
        best = c;
      }
    }
    return best;
  }

  matchFileName(baseName) {
    const base = String(baseName || '');
    // xxx.exe.1234.dmp → 直接取 exe
    const dumpMatch = base.match(/([^\\/]+?\.exe)(?:\.\d+)?\.dmp$/i);
    if (dumpMatch) {
      const exe = dumpMatch[1];
      return {
        exe,
        exePath: this.findExePath(exe),
        label: exe.replace(/\.exe$/i, ''),
        confidence: 'high',
        basis: '转储文件名中的进程名',
      };
    }

    const key = normName(base);
    if (!key) return null;
    let best = null;
    let bestLen = 0;
    const lowerBase = base.toLowerCase();
    for (const shortKey of ['npm', 'npx', 'pnpm', 'yarn', 'pip', 'uv', 'node']) {
      const re = new RegExp(`(^|[^a-z0-9])${shortKey}([^a-z0-9]|$)`, 'i');
      if (re.test(lowerBase)) {
        const shortAlias = ALIASES.get(shortKey);
        if (shortKey.length > bestLen) {
          best = shortAlias;
          bestLen = shortKey.length;
        }
      }
    }
    for (const [aliasKey, alias] of ALIASES) {
      if (aliasKey.length < 4) continue;
      if (key.includes(aliasKey) && aliasKey.length > bestLen) {
        best = alias;
        bestLen = aliasKey.length;
      }
    }
    for (const [exeKey, item] of this.exeByNorm) {
      if (exeKey.length < 5) continue;
      if (GENERIC_EXE_PREFIX.test(exeKey)) continue;
      if (key.includes(exeKey) && exeKey.length > bestLen) {
        best = { exe: item.base, label: item.base.replace(/\.exe$/i, '') };
        bestLen = exeKey.length;
      }
    }
    if (best) {
      return {
        exe: best.exe,
        exePath: best.exePath || this.findExePath(best.exe),
        label: best.label,
        confidence: bestLen >= 6 ? 'medium' : 'low',
        basis: '文件名关键词推断',
      };
    }
    return null;
  }

  async loadPackageMap() {
    if (this.packageMap) return this.packageMap;
    if (this.packageFailed) return null;
    if (!this.packagePromise) {
      this.packagePromise = new Promise((resolve) => {
        const cmd = 'Get-AppxPackage | Select-Object PackageFamilyName,Name,InstallLocation | ConvertTo-Json -Compress';
        execFile(
          'powershell.exe',
          ['-NoProfile', '-NonInteractive', '-Command', cmd],
          { timeout: 15000, maxBuffer: 32 * 1024 * 1024, windowsHide: true },
          (err, stdout) => {
            if (err || !stdout) {
              this.packageFailed = true;
              this.packageMap = new Map();
              resolve(this.packageMap);
              return;
            }
            const map = new Map();
            try {
              const parsed = JSON.parse(String(stdout).replace(/^\uFEFF/, '').trim() || '[]');
              const list = Array.isArray(parsed) ? parsed : [parsed];
              for (const p of list) {
                if (!p || !p.PackageFamilyName) continue;
                map.set(String(p.PackageFamilyName).toLowerCase(), {
                  name: p.Name,
                  display: prettyPackageName(p.Name),
                  install: p.InstallLocation || null,
                });
              }
            } catch {
              this.packageFailed = true;
            }
            this.packageMap = map;
            resolve(map);
          },
        );
      });
    }
    return this.packagePromise;
  }

  async resolvePackagePath(fullPath) {
    const segments = fullPath.split(/[\\/]/).filter(Boolean);
    const idx = segments.findIndex((s) => s.toLowerCase() === 'packages');
    if (idx === -1 || !segments[idx + 1]) return null;
    const family = segments[idx + 1];
    const map = await this.loadPackageMap();
    if (!map) return null;
    const pkg = map.get(family.toLowerCase());
    if (!pkg) {
      const name = family.split('_')[0];
      return {
        exe: null,
        exePath: null,
        label: prettyPackageName(name),
        confidence: 'low',
        basis: 'Windows 应用包名推断',
      };
    }
    let exePath = this.packageExeCache.get(family.toLowerCase()) || null;
    if (!exePath && pkg.install) {
      try {
        const files = await fsp.readdir(pkg.install, { withFileTypes: true });
        const cand = files.find((f) => f.isFile() && /\.exe$/i.test(f.name));
        if (cand) exePath = path.join(pkg.install, cand.name);
      } catch {
        /* ignore */
      }
      this.packageExeCache.set(family.toLowerCase(), exePath);
    }
    return {
      exe: exePath ? path.basename(exePath) : null,
      exePath,
      label: pkg.display || prettyPackageName(pkg.name),
      confidence: 'medium',
      basis: exePath ? 'Windows 应用安装目录' : 'Windows 应用包',
    };
  }

  async resolveForPath(fullPath) {
    await this.ensureIndex();
    if (/[\\/]packages[\\/]/i.test(fullPath)) {
      const pkg = await this.resolvePackagePath(fullPath);
      if (pkg) return pkg;
    }
    const segments = String(fullPath || '').split(/[\\/]/).filter(Boolean).slice(1);
    for (let i = segments.length - 1; i >= 0; i--) {
      const seg = segments[i];
      if (GENERIC_SEGMENTS.has(seg.toLowerCase())) continue;
      const hit = this.matchSegment(seg);
      if (hit) return hit;
    }
    const fileHit = this.matchFileName(path.basename(fullPath || ''));
    if (fileHit) return fileHit;
    return {
      exe: null,
      exePath: null,
      label: '未能确定来源',
      confidence: 'low',
      basis: '路径中没有可识别的程序信息',
    };
  }

  async resolveForRule(rule, fullPath) {
    await this.ensureIndex();
    if (rule.ownerMode === 'fixed') {
      return this.fixed(rule.owner && rule.owner.exe, rule.owner && rule.owner.label);
    }
    if (rule.ownerMode === 'filename') {
      const hit = this.matchFileName(path.basename(fullPath));
      if (hit) return hit;
      return {
        exe: null,
        exePath: null,
        label: '未能确定来源',
        confidence: 'low',
        basis: '临时文件名中没有可识别的程序名',
      };
    }
    if (rule.ownerMode === 'package') {
      const pkg = await this.resolvePackagePath(fullPath);
      if (pkg) return pkg;
      return {
        exe: null,
        exePath: null,
        label: 'Windows 应用',
        confidence: 'low',
        basis: '应用包信息不可用',
      };
    }
    return this.resolveForPath(fullPath);
  }
}

module.exports = { OwnerResolver, normName };
