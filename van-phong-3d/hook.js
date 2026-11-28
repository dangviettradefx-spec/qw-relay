// Hook cua Claude Code: gui moi su kien sang server van phong 3D.
// Khong in gi ra man hinh (de khong lam phien Claude), luon thoat ma 0.
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');

let port = 4317;
try { port = JSON.parse(fs.readFileSync(path.join(__dirname, 'config', 'xuong.json'), 'utf8')).port || port; } catch (_) {}
if (process.env.VP_PORT) port = Number(process.env.VP_PORT);

let body = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (c) => { body += c; });
process.stdin.on('end', send);
setTimeout(() => process.exit(0), 3000).unref();

function send() {
  if (!body.trim()) return process.exit(0);
  const req = http.request(
    { host: '127.0.0.1', port, path: '/hook', method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) }, timeout: 1500 },
    (res) => { res.resume(); res.on('end', () => process.exit(0)); }
  );
  req.on('error', () => process.exit(0)); // server chua bat -> bo qua
  req.on('timeout', () => { req.destroy(); process.exit(0); });
  req.end(body);
}
