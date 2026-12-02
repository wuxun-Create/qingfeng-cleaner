'use strict';

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { norm, lower, isUnder, ENV } = require('./util');

const USER_HOME = ENV.USERPROFILE;

const PROTECTED_PATHS = new Set(
  [
    'c:\\',
    'c:\\windows',
    'c:\\windows\\system32',
    'c:\\windows\\syswow64',
    'c:\\windows\\winsxs',
    'c:\\windows\\servicing',
    'c:\\windows\\installer',
    'c:\\program files',
    'c:\\program files (x86)',
    'c:\\programdata',
    'c:\\programdata\\microsoft',
    'c:\\users',
    'c:\\$recycle.bin',
    'c:\\system volume information',
    'c:\\recovery',
    USER_HOME,
    path.join(USER_HOME, 'Desktop'),
    path.join(USER_HOME, 'Documents'),
    path.join(USER_HOME, 'Downloads'),
    path.join(USER_HOME, 'Pictures'),
    path.join(USER_HOME, 'Videos'),
    path.join(USER_HOME, 'Music'),
    path.join(USER_HOME, 'AppData'),
    path.join(USER_HOME, 'AppData', 'Local'),
    path.join(USER_HOME, 'AppData', 'Roaming'),
    ENV.TEMP,
  ]
    .filter(Boolean)
    .map((p) => lower(p))
);

// 任何情况下都不允许清理的系统关键子树（即使白名单被人为篡改）
const PROTECTED_TREES = [
  'c:\\windows\\system32',
  'c:\\windows\\syswow64',
  'c:\\windows\\winsxs',
  'c:\\windows\\servicing',
  'c:\\windows\\assembly',
  'c:\\windows\\boot',
  'c:\\windows\\installer',
  'c:\\windows\\system32\\config',
  'c:\\program files\\windowsapps',
  'c:\\programdata\\microsoft\\windows\\appx',
  'c:\\system volume information',
  'c:\\$recycle.bin',
  'c:\\recovery',
].map((p) => lower(p));

const BLOCKED_BASENAMES = new Set([
  'pagefile.sys',
  'hiberfil.sys',
  'swapfile.sys',
  'ntuser.dat',
  'ntuser.ini',
  'bootmgr',
  'bcd',
  'ntldr',
  'boot.ini',
  'win.ini',
  'system.ini',
  'desktop.ini',
  'bootsect.bak',
]);

function friendlyError(err) {
  const code = err && err.code;
  if (code === 'EPERM' || code === 'EACCES') {
    return '权限不足或被程序占用（可尝试以管理员身份运行，或先关闭相关程序）';
  }
  if (code === 'EBUSY') return '文件正在被使用，请关闭相关程序后重试';
  if (code === 'ENOENT') return '文件已不存在（可能被其他程序清理）';
  if (code === 'ENOTEMPTY') return '目录内仍有无法删除的文件';
  if (code === 'EROFS') return '文件位于只读位置';
  return (err && err.message) || '删除失败';
}

function validateItem(item) {
  if (!item || !item.path) return '缺少文件路径';
  if (item.verdict === 'risky') return '该文件被判定为不建议删除';
  const target = norm(item.path);
  const low = lower(target);
  if (!/^[a-z]:\\/i.test(target)) return '不是绝对路径';
  if (/^[a-z]:\\?$/i.test(target)) return '不能删除磁盘根目录';
  if (target.length < 5) return '路径过短，已拒绝';
  if (BLOCKED_BASENAMES.has(path.basename(target).toLowerCase())) return '系统关键文件，禁止删除';
  if (PROTECTED_PATHS.has(low)) return '受保护的系统 / 用户目录，禁止删除';
  for (const tree of PROTECTED_TREES) {
    if (low === tree || isUnder(target, tree)) return '位于系统关键目录内，禁止删除';
  }
  if (!item.scope) return '缺少来源范围，无法验证';
  if (!isUnder(target, item.scope)) return '路径不在扫描来源范围内，已拒绝';

  // 防御性检查：路径中不允许出现通配符 / 相对路径残留
  if (/[*?<>|]/.test(target)) return '路径包含非法字符';
  return null;
}

async function safeRemove(target, state = { bytes: 0, files: 0 }) {
  const st = await fsp.lstat(target);
  if (st.isSymbolicLink()) {
    await fsp.unlink(target);
    return state;
  }
  if (!st.isDirectory()) {
    await fsp.unlink(target);
    state.files += 1;
    state.bytes += st.size;
    return state;
  }
  const entries = await fsp.readdir(target, { withFileTypes: true });
  for (const ent of entries) {
    const child = path.join(target, ent.name);
    let cst;
    try {
      cst = await fsp.lstat(child);
    } catch (err) {
      if (err.code === 'ENOENT') continue;
      throw err;
    }
    if (cst.isSymbolicLink()) {
      await fsp.unlink(child);
      continue;
    }
    if (cst.isDirectory()) {
      await safeRemove(child, state);
    } else {
      await fsp.unlink(child);
      state.files += 1;
      state.bytes += cst.size;
    }
  }
  await fsp.rmdir(target);
  return state;
}

async function cleanItems(items, opts = {}) {
  const dryRun = !!opts.dryRun;
  const results = [];
  let freedBytes = 0;
  let deleted = 0;
  let failed = 0;

  for (const item of items) {
    const invalid = validateItem(item);
    if (invalid) {
      failed++;
      results.push({ id: item.id, path: item.path, ok: false, error: invalid });
      continue;
    }
    try {
      if (dryRun) {
        results.push({
          id: item.id,
          path: item.path,
          ok: true,
          dryRun: true,
          bytes: item.size,
          sizeTruncated: item.sizeTruncated,
        });
        freedBytes += item.size;
        deleted++;
        continue;
      }
      const state = await safeRemove(norm(item.path));
      freedBytes += state.bytes;
      deleted++;
      results.push({ id: item.id, path: item.path, ok: true, bytes: state.bytes, files: state.files });
    } catch (err) {
      failed++;
      results.push({ id: item.id, path: item.path, ok: false, error: friendlyError(err) });
    }
  }

  return {
    dryRun,
    deleted,
    failed,
    freedBytes,
    results,
  };
}

module.exports = { cleanItems, validateItem, safeRemove };
