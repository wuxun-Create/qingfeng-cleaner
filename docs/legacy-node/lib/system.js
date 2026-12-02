'use strict';

const fs = require('fs');
const os = require('os');
const { execFile } = require('child_process');
const { ENV } = require('./util');

let cachedDrive = null;
let cachedDriveAt = 0;

function getDriveInfo() {
  if (cachedDrive && Date.now() - cachedDriveAt < 20000) return cachedDrive;
  try {
    const st = fs.statfsSync('C:\\');
    const total = st.bsize * st.blocks;
    const free = st.bsize * st.bavail;
    cachedDrive = {
      letter: 'C:',
      total,
      free,
      used: Math.max(0, total - free),
      usedPercent: total ? Math.round(((total - free) / total) * 100) : 0,
    };
    cachedDriveAt = Date.now();
    return cachedDrive;
  } catch {
    return null;
  }
}

function isAdmin() {
  return new Promise((resolve) => {
    execFile('net', ['session'], { windowsHide: true, timeout: 4000 }, (err) => {
      resolve(!err);
    });
  });
}

async function getSystemInfo() {
  return {
    drive: getDriveInfo(),
    admin: await isAdmin(),
    user: os.userInfo().username,
    hostname: os.hostname(),
    platform: `${os.type()} ${os.release()}`,
    arch: os.arch(),
    node: process.version,
    temp: ENV.TEMP || null,
    localAppData: process.env.LOCALAPPDATA || null,
  };
}

module.exports = { getSystemInfo };
