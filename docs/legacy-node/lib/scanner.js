'use strict';

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { RULES, CATEGORIES } = require('./rules');
const {
  expandPattern,
  dirStats,
  mapLimit,
  itemId,
  ageDays,
  norm,
  lower,
  isUnder,
  prettyDate,
} = require('./util');
const { OwnerResolver } = require('./resolver');

const resolver = new OwnerResolver();

function itemOwnerToJson(owner) {
  return {
    exe: owner.exe || null,
    exePath: owner.exePath || null,
    label: owner.label || null,
    confidence: owner.confidence || 'low',
    basis: owner.basis || null,
  };
}

function makeItem(rule, target, stats, owner) {
  return {
    id: itemId(rule.id, target.path),
    path: target.path,
    name: path.basename(target.path) || target.path,
    isDir: !!target.isDir,
    size: stats.bytes,
    sizeTruncated: !!stats.truncated || !!stats.missing,
    fileCount: stats.files,
    dirCount: stats.dirs,
    modified: prettyDate(target.mtimeMs),
    category: rule.category,
    categoryLabel: (CATEGORIES[rule.category] || {}).label || '其他',
    ruleId: rule.id,
    ruleName: rule.name,
    verdict: rule.verdict,
    reason: rule.reason,
    needsAdmin: !!rule.needsAdmin,
    selectByDefault: rule.verdict === 'safe' && rule.selectByDefault !== false,
    foundBy: rule.foundBy || 'smart',
    owner: itemOwnerToJson(owner),
    scope: target.scope,
  };
}

function baseRuleMeta(rule) {
  return {
    id: rule.id,
    name: rule.name,
    category: rule.category,
    verdict: rule.verdict,
    reason: rule.reason,
    needsAdmin: !!rule.needsAdmin,
    foundBy: rule.foundBy || 'smart',
  };
}

async function collectTargets(rule) {
  const matches = [];
  const seen = new Set();
  const ownedDirs = [];

  for (const pattern of rule.patterns) {
    const found = expandPattern(pattern);
    for (const p of found) {
      const key = lower(p);
      if (seen.has(key)) continue;
      seen.add(key);
      matches.push(p);
    }
  }

  const targets = [];
  for (const match of matches) {
    let stat;
    try {
      stat = await fsp.lstat(match);
    } catch {
      continue;
    }
    if (stat.isSymbolicLink()) continue;

    if (rule.mode === 'children') {
      if (!stat.isDirectory()) continue;
      ownedDirs.push(match);
      let children = [];
      try {
        children = await fsp.readdir(match, { withFileTypes: true });
      } catch {
        continue;
      }
      const candidates = [];
      for (const ent of children) {
        if (ent.isSymbolicLink()) continue;
        const full = path.join(match, ent.name);
        let st;
        try {
          st = await fsp.lstat(full);
        } catch {
          continue;
        }
        if (st.isSymbolicLink()) continue;
        if (rule.minAgeDays && ageDays(st.mtimeMs) < rule.minAgeDays) continue;
        const isDir = st.isDirectory();
        if (!isDir && !st.isFile()) continue;
        if (!isDir && st.size < (rule.minSizeBytes || 0)) continue;
        candidates.push({ path: full, isDir, mtimeMs: st.mtimeMs, sizeHint: st.size, scope: match });
      }
      // 目录优先，再按文件大小，避免对上千个小文件逐一统计
      candidates.sort((a, b) => (b.isDir - a.isDir) || (b.sizeHint - a.sizeHint));
      targets.push(...candidates.slice(0, 500));
    } else {
      const isDir = stat.isDirectory();
      if (rule.mode === 'folder' && !isDir) continue;
      if (rule.mode === 'files' && isDir) continue;
      if (rule.minAgeDays && ageDays(stat.mtimeMs) < rule.minAgeDays) continue;
      if (!isDir && stat.size < (rule.minSizeBytes || 0)) continue;
      // folder 的 scope 取父目录；files 取所在目录
      const scope = rule.mode === 'folder' ? path.dirname(match) : path.dirname(match);
      targets.push({ path: match, isDir, mtimeMs: stat.mtimeMs, sizeHint: stat.size, scope });
      if (rule.mode === 'folder') ownedDirs.push(match);
    }
  }
  return { targets, ownedDirs };
}

async function scanRule(rule, deadline) {
  const { targets, ownedDirs } = await collectTargets(rule);
  if (!targets.length) return { items: [], ownedDirs };

  const perDirMax = rule.mode === 'children' ? 5000 : 9000;
  const measured = await mapLimit(targets, 4, async (target) => {
    if (deadline && Date.now() > deadline) return null;
    const stats = await dirStats(target.path, { maxMs: perDirMax });
    if (stats.missing) return null;
    if (!stats.files && !stats.bytes) return null;
    if (stats.bytes < (rule.minSizeBytes || 0) && !target.isDir) return null;
    const owner = await resolver.resolveForRule(rule, target.path);
    return makeItem(rule, target, stats, owner);
  });

  let items = measured.filter(Boolean);
  items.sort((a, b) => b.size - a.size);
  if (rule.maxItems && items.length > rule.maxItems) {
    items = items.slice(0, rule.maxItems);
  }
  return { items, ownedDirs };
}

function dedupeItems(items) {
  const sorted = items.slice().sort((a, b) => a.path.length - b.path.length);
  const kept = [];
  for (const item of sorted) {
    let nested = false;
    for (const parent of kept) {
      if (lower(item.path) === lower(parent.path) || isUnder(item.path, parent.path)) {
        nested = true;
        break;
      }
    }
    if (!nested) kept.push(item);
  }
  return kept.sort((a, b) => b.size - a.size);
}

function summarize(items, startedAt, extra = {}) {
  const totalBytes = items.reduce((sum, i) => sum + i.size, 0);
  return {
    durationMs: Date.now() - startedAt,
    itemCount: items.length,
    totalBytes,
    safeBytes: items.filter((i) => i.verdict === 'safe').reduce((s, i) => s + i.size, 0),
    reviewBytes: items.filter((i) => i.verdict === 'review').reduce((s, i) => s + i.size, 0),
    riskyBytes: items.filter((i) => i.verdict === 'risky').reduce((s, i) => s + i.size, 0),
    ...extra,
  };
}

async function scanSmart(onProgress = () => {}, opts = {}) {
  const startedAt = Date.now();
  await resolver.ensureIndex();
  onProgress({ phase: 'init', percent: 1, label: '正在建立程序索引…' });

  const allItems = [];
  const seen = new Set();
  const ownedRoots = [];
  const total = RULES.length;
  const deadline = startedAt + (opts.maxMs || 120000);
  let timedOut = false;

  for (let i = 0; i < total; i++) {
    const rule = RULES[i];
    if (Date.now() > deadline) {
      timedOut = true;
      onProgress({ phase: 'rules', percent: 99, label: '扫描时间达到上限，提前汇总结果…' });
      break;
    }
    onProgress({
      phase: 'rules',
      percent: Math.round((i / total) * 100),
      label: `正在扫描：${rule.name}`,
      current: rule.name,
      ruleIndex: i + 1,
      ruleTotal: total,
    });
    try {
      const { items, ownedDirs } = await scanRule(rule, deadline);
      for (const dir of ownedDirs) ownedRoots.push(dir);
      for (const item of items) {
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        allItems.push(item);
      }
      onProgress({ itemsFound: allItems.length, bytesFound: allItems.reduce((s, it) => s + it.size, 0) });
    } catch (err) {
      // 单条规则失败不影响整体扫描
    }
  }

  const items = dedupeItems(allItems);
  const stats = summarize(items, startedAt, { mode: 'smart', rulesTotal: total, ownedRoots, truncated: timedOut });
  onProgress({ phase: 'done', percent: 100, label: '扫描完成', itemsFound: items.length });
  return { items, stats, ownedRoots };
}

const CACHE_DIR_NAMES = new Set([
  'cache', 'cache2', 'caches', 'gpucache', 'code cache', 'shadercache', 'grshadercache',
  'dawncache', 'cachestorage', 'cacheddata', 'tempstate', 'inetcache', 'blob_storage',
  'dxcache', 'glcache', 'nv_cache', 'shader_cache', 'mediacache',
]);
const WEAK_CACHE_NAMES = new Set(['temp', 'tmp']);

const SKIP_DIR_NAMES = new Set([
  'windows', 'winsxs', 'windowsapps', '$recycle.bin', 'system volume information',
  'recovery', 'perflogs', 'node_modules', '.git', '.svn', '.hg', 'boot', 'efi',
  'installer', 'servicing', 'driverstore', 'assembly', 'windows defender',
]);

function isAppDataPath(p) {
  return /[\\/]appdata[\\/]/i.test(p) || /[\\/]programdata[\\/]/i.test(p);
}

function deepFileRule(full, name, st) {
  const ext = path.extname(name).toLowerCase();
  const days = ageDays(st.mtimeMs);
  const size = st.size;
  const isDownloads = /[\\/]downloads[\\/]/i.test(full);

  if (ext === '.tmp' || ext === '.temp') {
    if (days >= 3 && size >= 1048576) {
      return {
        id: 'deep-tmp', name: '深度发现：临时文件', category: 'temp', verdict: 'review',
        reason: '深度扫描发现的临时文件（3 天未修改），可能属于某个程序或安装过程，确认来源后可删除。',
      };
    }
  }
  if (ext === '.log') {
    if (days >= 30 && size >= 5242880) {
      return {
        id: 'deep-log', name: '深度发现：旧日志', category: 'log', verdict: 'review',
        reason: '30 天未更新的日志文件，体积较大。若不需要排查问题可删除。',
      };
    }
  }
  if (ext === '.dmp' && size >= 1048576) {
    return {
      id: 'deep-dump', name: '深度发现：崩溃转储', category: 'log', verdict: 'review',
      reason: '程序崩溃转储文件，仅开发/排查用途，通常可以删除。',
    };
  }
  if ((ext === '.crdownload' || ext === '.part') && days >= 3) {
    return {
      id: 'deep-partial', name: '深度发现：残缺下载', category: 'leftover', verdict: 'review',
      reason: '未完成的下载残留（浏览器/下载器中断产生），确认不需要续传后可删除。',
    };
  }
  if (lower(name) === 'thumbs.db') {
    return {
      id: 'deep-thumbs', name: '深度发现：缩略图数据库', category: 'app', verdict: 'safe',
      reason: 'Windows 自动生成的缩略图缓存，可安全删除并自动重建。',
    };
  }
  if ((ext === '.old' || ext === '.bak') && days >= 90 && size >= 10485760) {
    return {
      id: 'deep-backup', name: '深度发现：旧备份', category: 'leftover', verdict: 'review',
      reason: '90 天未修改的备份文件，体积较大。请确认原文件仍可用后再删除。',
    };
  }
  if ((ext === '.exe' || ext === '.msi') && isDownloads && days >= 30 && size >= 20971520) {
    return {
      id: 'deep-installer', name: '深度发现：旧安装包', category: 'leftover', verdict: 'review',
      reason: '下载目录中 30 天前的安装包，确认不再需要后可删除，之后需重新下载。',
    };
  }
  if (/^~\$/.test(name) && days >= 30) {
    return {
      id: 'deep-office-lock', name: '深度发现：Office 锁文件', category: 'temp', verdict: 'review',
      reason: 'Office 异常退出后留下的临时锁文件，通常可安全删除。',
    };
  }
  return null;
}

async function scanDeep(onProgress = () => {}, opts = {}) {
  const startedAt = Date.now();
  const progressRules = (p) => {
    const percent = p.phase === 'done' ? 30 : Math.min(30, Math.round(((p.percent || 0) / 100) * 30));
    onProgress({ ...p, percent, label: p.label ? `智能扫描阶段 · ${p.label}` : '智能扫描阶段' });
  };

  const smart = await scanSmart(progressRules, opts);
  const items = smart.items.slice();
  const ownedRoots = smart.ownedRoots.slice();
  const coveredSet = new Set(ownedRoots.map((p) => lower(p)));
  const existingIds = new Set(items.map((i) => i.id));
  const budget = Date.now() + (opts.deepMaxMs || 180000);
  const maxExtra = opts.maxExtraItems || 2000;

  let scannedDirs = 0;
  let scannedFiles = 0;
  let extraCount = 0;
  let truncated = false;
  let stop = false;

  const stack = [{ dir: 'C:\\', depth: 0 }];
  let lastProgress = 0;

  while (stack.length && !stop) {
    if (Date.now() > budget || extraCount >= maxExtra) {
      truncated = true;
      break;
    }
    const { dir, depth } = stack.pop();
    let entries;
    try {
      entries = await fsp.readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    scannedDirs++;
    if (scannedDirs - lastProgress >= 150) {
      lastProgress = scannedDirs;
      onProgress({
        phase: 'walk',
        percent: Math.min(96, 30 + Math.round((scannedDirs / 9000) * 66)),
        label: '深度扫描中…',
        current: dir,
        scannedDirs,
        scannedFiles,
        itemsFound: items.length,
        deepTruncated: truncated,
      });
    }

    for (const ent of entries) {
      if (Date.now() > budget || extraCount >= maxExtra) {
        truncated = true;
        stop = true;
        break;
      }
      if (ent.isSymbolicLink()) continue;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        const nameLower = ent.name.toLowerCase();
        if (SKIP_DIR_NAMES.has(nameLower)) continue;
        if (coveredSet.has(lower(full))) continue;
        if (depth >= 30) continue;

        if (CACHE_DIR_NAMES.has(nameLower) || WEAK_CACHE_NAMES.has(nameLower)) {
          if (!isAppDataPath(full)) {
            // AppData / ProgramData 之外的同名目录不按缓存处理，继续正常遍历
            stack.push({ dir: full, depth: depth + 1 });
            continue;
          }
          const stats = await dirStats(full, { maxMs: 6000 });
          scannedFiles += stats.files;
          if (stats.bytes >= 5 * 1024 * 1024) {
            const rule = {
              id: 'deep-cache', name: '深度发现：缓存目录', category: 'app', verdict: 'review',
              reason: '深度扫描发现的缓存目录，删除前请确认对应程序可以自行重建缓存。',
              needsAdmin: false,
            };
            const owner = await resolver.resolveForPath(full);
            const target = {
              path: full,
              isDir: true,
              mtimeMs: Date.now(),
              scope: dir,
            };
            const item = makeItem(rule, target, stats, owner);
            item.foundBy = 'deep';
            if (!existingIds.has(item.id)) {
              existingIds.add(item.id);
              items.push(item);
              extraCount++;
            }
          }
          continue;
        }
        stack.push({ dir: full, depth: depth + 1 });
      } else if (ent.isFile()) {
        scannedFiles++;
        let st;
        try {
          st = await fsp.lstat(full);
        } catch {
          continue;
        }
        if (!st.isFile() || st.isSymbolicLink()) continue;
        const rule = deepFileRule(full, ent.name, st);
        if (!rule) continue;
        const stats = { bytes: st.size, files: 1, dirs: 0, truncated: false };
        const owner = await resolver.resolveForRule({ ...rule, ownerMode: 'filename' }, full);
        const target = { path: full, isDir: false, mtimeMs: st.mtimeMs, scope: dir };
        const item = makeItem(rule, target, stats, owner);
        item.foundBy = 'deep';
        if (!existingIds.has(item.id)) {
          existingIds.add(item.id);
          items.push(item);
          extraCount++;
        }
      }
    }
  }

  const finalItems = dedupeItems(items);
  const stats = summarize(finalItems, startedAt, {
    mode: 'deep',
    rulesTotal: RULES.length,
    ownedRoots,
    scannedDirs,
    scannedFiles,
    truncated,
    deepItems: extraCount,
  });
  onProgress({
    phase: 'done',
    percent: 100,
    label: truncated ? '深度扫描完成（达到时间/数量上限）' : '深度扫描完成',
    scannedDirs,
    scannedFiles,
    itemsFound: finalItems.length,
  });
  return { items: finalItems, stats, ownedRoots };
}

module.exports = { scanSmart, scanDeep, resolver };
