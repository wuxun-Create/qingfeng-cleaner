'use strict';

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');

// Windows 环境变量不区分大小写，统一转成大写表
const ENV = {};
for (const key of Object.keys(process.env)) {
  ENV[key.toUpperCase()] = process.env[key];
}
const defaults = {
  SYSTEMDRIVE: 'C:',
  SYSTEMROOT: 'C:\\Windows',
  PROGRAMDATA: 'C:\\ProgramData',
  PROGRAMFILES: 'C:\\Program Files',
  'PROGRAMFILES(X86)': 'C:\\Program Files (x86)',
  USERPROFILE: `C:\\Users\\${process.env.USERNAME || ''}`,
  LOCALAPPDATA: `C:\\Users\\${process.env.USERNAME || ''}\\AppData\\Local`,
  APPDATA: `C:\\Users\\${process.env.USERNAME || ''}\\AppData\\Roaming`,
  TEMP: `C:\\Users\\${process.env.USERNAME || ''}\\AppData\\Local\\Temp`,
  WINDIR: 'C:\\Windows',
};
for (const [k, v] of Object.entries(defaults)) {
  if (!ENV[k]) ENV[k] = v;
}
// 父进程（例如某些启动器）可能把 TEMP 重定向到私有目录。
// 清理工具应始终面向 Windows 标准用户临时目录，因此这里强制覆盖。
ENV.TEMP = path.join(ENV.LOCALAPPDATA, 'Temp');

function expandOne(str) {
  if (typeof str !== 'string') return null;
  let missing = false;
  const out = str.replace(/%([^%]+)%/g, (m, name) => {
    const val = ENV[name.toUpperCase()];
    if (!val) {
      missing = true;
      return m;
    }
    return val;
  });
  return missing ? null : out;
}

function norm(input) {
  if (!input) return '';
  let p = path.resolve(input);
  if (p.length > 3 && /[\\/]$/.test(p)) p = p.slice(0, -1);
  return p;
}

function lower(input) {
  return norm(input).toLowerCase();
}

function isUnder(child, parent) {
  const c = lower(child);
  const p = lower(parent);
  if (!c || !p) return false;
  return c.startsWith(p.endsWith('\\') ? p : p + '\\');
}

function wildcardToRegExp(segment) {
  const escaped = segment.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.');
  return new RegExp('^' + escaped + '$', 'i');
}

// 把 %ENV%\a\*\b 展开为真实存在的路径列表
function expandPattern(pattern, limit = 1200) {
  const expanded = expandOne(pattern);
  if (!expanded) return [];
  const parts = expanded.split(/[\\/]+/).filter(Boolean);
  if (!parts.length) return [];

  let bases = [parts[0] + '\\'];
  for (let i = 1; i < parts.length; i++) {
    const segment = parts[i];
    const isLast = i === parts.length - 1;
    const next = [];
    for (const base of bases) {
      if (segment.includes('*') || segment.includes('?')) {
        const re = wildcardToRegExp(segment);
        let entries = [];
        try {
          entries = fs.readdirSync(base, { withFileTypes: true });
        } catch {
          continue;
        }
        for (const ent of entries) {
          if (!re.test(ent.name)) continue;
          if (!isLast && !ent.isDirectory()) continue;
          next.push(path.join(base, ent.name));
          if (next.length >= limit) break;
        }
      } else {
        const p = path.join(base, segment);
        try {
          fs.accessSync(p);
          next.push(p);
        } catch {
          /* not exists */
        }
      }
      if (next.length >= limit) break;
    }
    bases = next;
    if (!bases.length) break;
  }
  return bases.slice(0, limit);
}

// 计算目录/文件大小，带时间与条目上限，避免在最深处卡死
async function dirStats(target, opts = {}) {
  const maxMs = opts.maxMs || 12000;
  const maxEntries = opts.maxEntries || 300000;
  const deadline = Date.now() + maxMs;
  let bytes = 0;
  let files = 0;
  let dirs = 0;
  let entries = 0;
  let truncated = false;

  let rootStat;
  try {
    rootStat = await fsp.lstat(target);
  } catch {
    return { bytes: 0, files: 0, dirs: 0, truncated: false, missing: true };
  }
  if (rootStat.isFile()) {
    return { bytes: rootStat.size, files: 1, dirs: 0, truncated: false, missing: false };
  }
  if (!rootStat.isDirectory()) {
    return { bytes: 0, files: 0, dirs: 0, truncated: false, missing: false };
  }

  const stack = [target];
  while (stack.length) {
    if (Date.now() > deadline || entries > maxEntries) {
      truncated = true;
      break;
    }
    const dir = stack.pop();
    let list;
    try {
      list = await fsp.readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    entries += list.length;
    const filePaths = [];
    for (const ent of list) {
      if (ent.isSymbolicLink()) continue;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        dirs++;
        stack.push(full);
      } else if (ent.isFile()) {
        files++;
        filePaths.push(full);
      }
    }
    for (let i = 0; i < filePaths.length; i += 64) {
      const batch = filePaths.slice(i, i + 64);
      const stats = await Promise.all(batch.map((f) => fsp.lstat(f).catch(() => null)));
      for (const st of stats) {
        if (st && st.isFile()) bytes += st.size;
      }
      if (Date.now() > deadline) {
        truncated = true;
        break;
      }
    }
  }
  return { bytes, files, dirs, truncated, missing: false };
}

async function mapLimit(list, limit, fn) {
  const results = new Array(list.length);
  let index = 0;
  const workers = new Array(Math.max(1, Math.min(limit, list.length))).fill(null).map(async () => {
    while (true) {
      const i = index++;
      if (i >= list.length) return;
      try {
        results[i] = await fn(list[i], i);
      } catch (err) {
        results[i] = null;
      }
    }
  });
  await Promise.all(workers);
  return results;
}

function itemId(ruleId, target) {
  return crypto.createHash('sha1').update(ruleId + '|' + lower(target)).digest('hex').slice(0, 16);
}

function ageDays(mtimeMs) {
  return (Date.now() - mtimeMs) / 86400000;
}

function prettyDate(ms) {
  if (!ms) return null;
  return new Date(ms).toISOString();
}

module.exports = {
  ENV,
  expandOne,
  norm,
  lower,
  isUnder,
  expandPattern,
  dirStats,
  mapLimit,
  itemId,
  ageDays,
  prettyDate,
};
