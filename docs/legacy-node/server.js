#!/usr/bin/env node
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { scanSmart, scanDeep } = require('./lib/scanner');
const { cleanItems } = require('./lib/cleaner');
const { getSystemInfo } = require('./lib/system');

const PUBLIC_DIR = path.join(__dirname, 'public');
const BASE_PORT = Number(process.env.PORT || 5180);
const HOST = '127.0.0.1';

const jobs = new Map();
const knownItems = new Map();
let activeJobId = null;
let cleaning = false;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

function json(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readBody(req, limit = 4 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error('请求体过大'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const text = chunks.length ? Buffer.concat(chunks).toString('utf8') : '';
        resolve(text ? JSON.parse(text) : {});
      } catch {
        reject(new Error('JSON 解析失败'));
      }
    });
    req.on('error', reject);
  });
}

function serializeItems(items) {
  return items.map((item) => {
    const copy = { ...item };
    delete copy.scope;
    return copy;
  });
}

function serializeJob(job) {
  const stats = { ...(job.stats || {}) };
  delete stats.ownedRoots;
  return {
    id: job.id,
    mode: job.mode,
    status: job.status,
    startedAt: job.startedAt,
    finishedAt: job.finishedAt,
    error: job.error || null,
    progress: job.progress,
    stats,
    items: job.items ? serializeItems(job.items) : null,
  };
}

function pruneJobs() {
  if (jobs.size <= 8) return;
  const sorted = [...jobs.values()].sort((a, b) => b.startedAt - a.startedAt);
  for (const job of sorted.slice(8)) {
    if (job.status !== 'running') jobs.delete(job.id);
  }
}

async function startScan(mode) {
  const running = activeJobId ? jobs.get(activeJobId) : null;
  if (running && running.status === 'running') {
    return { job: running, reused: true };
  }

  knownItems.clear();

  const job = {
    id: crypto.randomUUID(),
    mode,
    status: 'running',
    startedAt: Date.now(),
    finishedAt: null,
    error: null,
    progress: { phase: 'init', percent: 0, label: '准备扫描…' },
    items: null,
    stats: null,
  };
  jobs.set(job.id, job);
  activeJobId = job.id;
  pruneJobs();

  const onProgress = (progress) => {
    job.progress = {
      ...job.progress,
      ...progress,
      updatedAt: Date.now(),
      elapsedMs: Date.now() - job.startedAt,
    };
  };

  const runner = mode === 'deep' ? scanDeep : scanSmart;
  runner(onProgress)
    .then((result) => {
      job.items = result.items;
      job.stats = result.stats;
      job.status = 'done';
      job.finishedAt = Date.now();
      job.progress = {
        ...job.progress,
        phase: 'done',
        percent: 100,
        label: mode === 'deep' ? '深度扫描完成' : '扫描完成',
        itemsFound: result.items.length,
        elapsedMs: job.finishedAt - job.startedAt,
      };
      for (const item of result.items) knownItems.set(item.id, item);
    })
    .catch((err) => {
      console.error('[scan] failed:', err);
      job.status = 'error';
      job.error = err.message || String(err);
      job.finishedAt = Date.now();
      job.progress = { ...job.progress, phase: 'error', label: '扫描失败' };
    });

  return { job, reused: false };
}

async function handleApi(req, res, url) {
  const pathname = url.pathname;

  if (pathname === '/api/health' && req.method === 'GET') {
    return json(res, 200, { ok: true, time: Date.now() });
  }

  if (pathname === '/api/system' && req.method === 'GET') {
    return json(res, 200, await getSystemInfo());
  }

  if (pathname === '/api/scan' && req.method === 'POST') {
    let body;
    try {
      body = await readBody(req);
    } catch (err) {
      return json(res, 400, { error: err.message });
    }
    const mode = body.mode === 'deep' ? 'deep' : 'smart';
    const { job, reused } = await startScan(mode);
    return json(res, reused ? 200 : 201, { jobId: job.id, mode: job.mode, reused, status: job.status });
  }

  const scanMatch = pathname.match(/^\/api\/scan\/([a-f0-9-]+)$/i);
  if (scanMatch && req.method === 'GET') {
    const job = jobs.get(scanMatch[1]);
    if (!job) return json(res, 404, { error: '扫描任务不存在或已过期' });
    return json(res, 200, serializeJob(job));
  }

  if (pathname === '/api/clean' && req.method === 'POST') {
    if (cleaning) return json(res, 409, { error: '已有清理任务正在进行，请稍候' });
    let body;
    try {
      body = await readBody(req);
    } catch (err) {
      return json(res, 400, { error: err.message });
    }
    const ids = Array.isArray(body.ids) ? body.ids.slice(0, 1000) : [];
    if (!ids.length) return json(res, 400, { error: '没有选择要清理的项目' });

    const items = [];
    const missing = [];
    for (const id of ids) {
      const item = knownItems.get(id);
      if (item) items.push(item);
      else missing.push(id);
    }
    if (!items.length) {
      return json(res, 400, { error: '扫描结果已过期，请重新扫描后再清理' });
    }

    cleaning = true;
    try {
      const result = await cleanItems(items, { dryRun: !!body.dryRun });
      const removed = new Set(result.results.filter((r) => r.ok).map((r) => r.id));
      for (const id of removed) knownItems.delete(id);
      for (const job of jobs.values()) {
        if (job.items) job.items = job.items.filter((it) => !removed.has(it.id));
      }
      return json(res, 200, {
        requested: ids.length,
        missing: missing.length,
        ...result,
      });
    } catch (err) {
      console.error('[clean] failed:', err);
      return json(res, 500, { error: err.message || '清理失败' });
    } finally {
      cleaning = false;
    }
  }

  return json(res, 404, { error: '接口不存在' });
}

function serveStatic(req, res, url) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405);
    return res.end('Method Not Allowed');
  }
  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    res.writeHead(400);
    return res.end('Bad Request');
  }
  if (pathname === '/' || pathname === '') pathname = '/index.html';
  const filePath = path.resolve(PUBLIC_DIR, '.' + pathname);
  if (filePath !== PUBLIC_DIR && !filePath.startsWith(PUBLIC_DIR + path.sep)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }
  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Not Found');
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Length': stat.size,
      'Cache-Control': 'no-store',
    });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(filePath).pipe(res);
  });
}

const server = http.createServer((req, res) => {
  let url;
  try {
    url = new URL(req.url, 'http://localhost');
  } catch {
    res.writeHead(400);
    return res.end('Bad Request');
  }
  if (url.pathname.startsWith('/api/')) {
    handleApi(req, res, url).catch((err) => {
      console.error('[api] failed:', err);
      json(res, 500, { error: '服务器内部错误' });
    });
    return;
  }
  serveStatic(req, res, url);
});

function listen(port, attempts = 0) {
  server.once('error', (err) => {
    if (err.code === 'EADDRINUSE' && attempts < 12) {
      console.log(`端口 ${port} 被占用，尝试 ${port + 1} …`);
      listen(port + 1, attempts + 1);
    } else {
      console.error('启动失败：', err.message);
      process.exit(1);
    }
  });
  server.listen(port, HOST, () => {
    const address = server.address();
    const actual = typeof address === 'object' && address ? address.port : port;
    console.log('');
    console.log('  清风清理 · C 盘扫描与智能清理');
    console.log(`  → http://${HOST}:${actual}`);
    console.log('');
    console.log('  只读扫描，删除需在界面上确认。按 Ctrl+C 停止。');
    console.log('');

    if (process.argv.includes('--open') || process.env.QINGFENG_OPEN === '1') {
      const url = `http://${HOST}:${actual}`;
      require('child_process').exec(`start "" "${url}"`, { windowsHide: true }, () => {});
    }
  });
}

listen(BASE_PORT);

process.on('SIGINT', () => {
  console.log('\n已停止。');
  process.exit(0);
});
