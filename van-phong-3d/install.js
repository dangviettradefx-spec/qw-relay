// Gan hook vao Claude Code tren may nay (file ~/.claude/settings.json).
//   node install.js          -> gan hook
//   node install.js --go     -> go hook ra
// Chay lai nhieu lan khong sao: hook cu cua van phong 3D se duoc thay.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

const remove = process.argv.includes('--go') || process.argv.includes('--remove');
const dir = path.join(os.homedir(), '.claude');
const file = path.join(dir, 'settings.json');
const hookPath = path.join(__dirname, 'hook.js').replace(/\\/g, '/');
const command = `node "${hookPath}"`;
const EVENTS = ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'Notification', 'SubagentStop', 'Stop', 'SessionEnd'];
const WITH_MATCHER = new Set(['PreToolUse', 'PostToolUse']);
const isOurs = (h) => h && typeof h.command === 'string' && /van-phong-3d/.test(h.command) && /hook\.js/.test(h.command);

fs.mkdirSync(dir, { recursive: true });
let settings = {};
if (fs.existsSync(file)) {
  const raw = fs.readFileSync(file, 'utf8');
  try { settings = raw.trim() ? JSON.parse(raw) : {}; }
  catch (e) { console.error('Không đọc được ' + file + ' (JSON lỗi). Sửa file đó trước rồi chạy lại.'); process.exit(1); }
  fs.writeFileSync(file + '.bak-van-phong-3d', raw);
}
settings.hooks = settings.hooks || {};

// go hook cu cua minh
for (const ev of Object.keys(settings.hooks)) {
  const groups = Array.isArray(settings.hooks[ev]) ? settings.hooks[ev] : [];
  const kept = [];
  for (const g of groups) {
    const hs = (g.hooks || []).filter((h) => !isOurs(h));
    if (hs.length) kept.push({ ...g, hooks: hs });
  }
  if (kept.length) settings.hooks[ev] = kept; else delete settings.hooks[ev];
}

if (!remove) {
  for (const ev of EVENTS) {
    const group = { hooks: [{ type: 'command', command, timeout: 5 }] };
    if (WITH_MATCHER.has(ev)) group.matcher = '*';
    (settings.hooks[ev] = settings.hooks[ev] || []).push(group);
  }
}
if (!Object.keys(settings.hooks).length) delete settings.hooks;
fs.writeFileSync(file, JSON.stringify(settings, null, 2));

console.log(remove ? 'Đã gỡ hook văn phòng 3D khỏi Claude Code.' : 'Đã gắn hook văn phòng 3D vào Claude Code.');
console.log('File: ' + file + (fs.existsSync(file + '.bak-van-phong-3d') ? '  (bản sao lưu: settings.json.bak-van-phong-3d)' : ''));
if (!remove) console.log('Mở lại Claude Code để hook có hiệu lực, rồi chạy: node server.js');
