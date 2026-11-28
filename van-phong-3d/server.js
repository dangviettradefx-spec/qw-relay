// Server nho cua Van phong 3D - chay tren may ban (localhost).
// Nhan su kien tu hook Claude Code, chia viec cho cac phong, day trang thai len trinh duyet.
// Khong can cai them goi npm nao: chi can Node.js 18+.
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const CONFIG_PATH = path.join(ROOT, 'config', 'xuong.json');
const DATA_DIR = path.join(ROOT, 'data');
const STATE_PATH = path.join(DATA_DIR, 'state.json');
const PUBLIC_DIR = path.join(ROOT, 'public');

const config = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
const PORT = Number(process.env.VP_PORT || config.port || 4317);
fs.mkdirSync(DATA_DIR, { recursive: true });

// ---------- Nhan su (sinh tu config, client dung cung quy tac dat id) ----------
const staff = [];
for (const z of config.zones) {
  for (const g of z.staff || []) {
    for (let i = 0; i < g.count; i++) {
      staff.push({
        id: `${z.id}-${g.role}-${i + 1}`,
        zone: z.id,
        role: g.role,
        name: (g.names && g.names[i]) || `${g.label} ${i + 1}`,
      });
    }
  }
}
const staffById = Object.fromEntries(staff.map((s) => [s.id, s]));
const zoneById = Object.fromEntries(config.zones.map((z) => [z.id, z]));
const COORD = config.coordinator;

// ---------- Trang thai ----------
let state = { tasks: [], feed: [], sessions: {}, seq: 1, stats: {} };
try {
  const saved = JSON.parse(fs.readFileSync(STATE_PATH, 'utf8'));
  state = Object.assign(state, saved);
  // nguoi da bi xoa khoi config -> giao lai
  for (const t of state.tasks) if (t.status === 'doing' && !staffById[t.staffId]) t.staffId = pickStaff(t.zone, t.role);
} catch (_) {}

const today = () => new Date().toISOString().slice(0, 10);
const now = () => Date.now();
const short = (s, n = 70) => {
  s = String(s || '').replace(/\s+/g, ' ').trim();
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
};

function addFeed(text, zone, staffId, kind = 'info') {
  state.feed.unshift({ t: now(), text, zone, staffId, kind });
  if (state.feed.length > 120) state.feed.length = 120;
}

function doingCount(id) {
  let n = 0;
  for (const t of state.tasks) if (t.status === 'doing' && t.staffId === id) n++;
  return n;
}

function pickStaff(zoneId, role) {
  let pool = staff.filter((s) => s.zone === zoneId && s.id !== COORD);
  if (role) {
    const r = pool.filter((s) => s.role === role);
    if (r.length) pool = r;
  }
  if (!pool.length) {
    const d = config.default;
    if (zoneId === d.zone) return COORD;
    return pickStaff(d.zone, d.role);
  }
  let best = pool[0], bestN = Infinity;
  for (const s of pool) {
    const n = doingCount(s.id);
    if (n < bestN) { best = s; bestN = n; }
  }
  return best.id;
}

const wordRe = (w) => new RegExp(`(^|[^\\p{L}\\p{N}])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}\\p{N}])`, 'iu');
const keywordRules = (config.keywords || []).map((k) => ({ ...k, res: k.words.map(wordRe) }));
function classify(text) {
  const s = String(text || '').normalize('NFC');
  for (const k of keywordRules) if (k.res.some((r) => r.test(s))) return { zone: k.zone, role: k.role };
  return { ...config.default };
}

function createTask({ title, zone, role, staffId, source, session, project, parent, kind }) {
  const sid = staffId && staffById[staffId] ? staffId : pickStaff(zone, role);
  const st = staffById[sid];
  const t = {
    id: 't' + state.seq++,
    title: short(title, 90),
    zone: st ? st.zone : zone,
    role: st ? st.role : role,
    staffId: sid,
    status: 'doing',
    source: source || 'tay',
    session: session || null,
    project: project || null,
    parent: parent || null,
    kind: kind || 'main',
    activity: '',
    createdAt: now(),
  };
  state.tasks.push(t);
  addFeed(`Điều hành giao "${t.title}" → ${st ? st.name : '?'} (${zoneById[t.zone]?.label || t.zone})`, t.zone, sid, 'giao');
  return t;
}

function finishTask(t, note) {
  if (!t || t.status !== 'doing') return;
  t.status = 'done';
  t.doneAt = now();
  const d = today();
  state.stats[d] = state.stats[d] || {};
  state.stats[d][t.zone] = (state.stats[d][t.zone] || 0) + 1;
  addFeed(`${staffById[t.staffId]?.name || '?'} xong: ${t.title}${note ? ' — ' + note : ''}`, t.zone, t.staffId, 'xong');
}

function pruneTasks() {
  const done = state.tasks.filter((t) => t.status === 'done');
  if (done.length > 60) {
    const drop = new Set(done.slice(0, done.length - 60).map((t) => t.id));
    state.tasks = state.tasks.filter((t) => !drop.has(t.id));
  }
}

// ---------- Xu ly su kien hook ----------
const TOOL_TEXT = {
  Bash: () => 'Chạy lệnh',
  PowerShell: () => 'Chạy lệnh',
  Read: (i) => 'Đọc ' + base(i.file_path),
  Edit: (i) => 'Sửa ' + base(i.file_path),
  MultiEdit: (i) => 'Sửa ' + base(i.file_path),
  Write: (i) => 'Viết ' + base(i.file_path),
  NotebookEdit: () => 'Sửa notebook',
  Grep: () => 'Tìm trong file',
  Glob: () => 'Tìm file',
  WebFetch: () => 'Đọc trang web',
  WebSearch: () => 'Tra cứu web',
  TodoWrite: () => 'Lên danh sách việc',
  TaskCreate: () => 'Lên danh sách việc',
};
function base(p) { return p ? String(p).split(/[\\/]/).pop() : 'file'; }
function toolText(name, input) {
  if (TOOL_TEXT[name]) return TOOL_TEXT[name](input || {});
  if (/Google_Sheets/i.test(name)) return 'Làm Google Sheet';
  if (/Google_Drive/i.test(name)) return 'Làm Google Drive';
  if (/Google_Docs|Claude_Docs/i.test(name)) return 'Soạn tài liệu';
  if (/Browser|chrome/i.test(name)) return 'Thao tác trình duyệt';
  if (/computer/i.test(name)) return 'Điều khiển máy tính';
  if (name.startsWith('mcp__')) return 'Dùng ' + name.split('__').slice(1).join(' ');
  return 'Dùng ' + name;
}

function sess(id) {
  const k = id || 'khong-ro';
  if (!state.sessions[k]) state.sessions[k] = { main: null, agents: [], waiting: false, last: now() };
  state.sessions[k].last = now();
  return state.sessions[k];
}
function taskById(id) { return state.tasks.find((t) => t.id === id); }
function sessionTasks(sid) { return state.tasks.filter((t) => t.session === sid && t.status === 'doing'); }

function handleHook(ev) {
  const name = ev.hook_event_name;
  const sid = ev.session_id || 'khong-ro';
  const project = ev.cwd ? base(ev.cwd) : null;
  const S = sess(sid);
  const main = S.main && taskById(S.main);
  const activeTask = () => {
    const ag = S.agents.map(taskById).filter((t) => t && t.status === 'doing');
    return ag[ag.length - 1] || (main && main.status === 'doing' ? main : null);
  };

  switch (name) {
    case 'SessionStart':
      addFeed(`Mở phiên Claude mới${project ? ' (' + project + ')' : ''}`, 'dieu_hanh', COORD);
      break;

    case 'UserPromptSubmit': {
      S.waiting = false;
      const prompt = ev.prompt || '';
      if (main && main.status === 'doing') { main.activity = 'Nhận thêm lệnh: ' + short(prompt, 40); break; }
      const c = classify(prompt);
      const t = createTask({ title: prompt || 'Lệnh mới', zone: c.zone, role: c.role, source: 'claude', session: sid, project, kind: 'main' });
      S.main = t.id;
      S.agents = [];
      break;
    }

    case 'PreToolUse': {
      const tool = ev.tool_name || '';
      const input = ev.tool_input || {};
      if (tool === 'Skill') {
        const skill = String(input.skill || input.name || '').split(':').pop();
        const rule = config.skills[skill];
        const label = rule?.label || skill;
        if (main && main.status === 'doing') {
          if (rule && (rule.zone !== main.zone || (rule.role && rule.role !== main.role))) {
            const t = createTask({ title: `${label}: ${main.title}`, zone: rule.zone, role: rule.role, source: 'claude', session: sid, project, parent: main.id, kind: 'skill' });
            S.agents.push(t.id);
          } else {
            main.activity = 'Dùng skill ' + label;
          }
        } else if (rule) {
          const t = createTask({ title: label, zone: rule.zone, role: rule.role, source: 'claude', session: sid, project, kind: 'main' });
          S.main = t.id;
        }
        break;
      }
      if (tool === 'Agent' || tool === 'Task') {
        const text = `${input.description || ''} ${input.prompt || ''}`;
        const c = classify(text);
        const t = createTask({ title: input.description || short(input.prompt, 50) || 'Việc phụ', zone: c.zone, role: c.role, source: 'claude', session: sid, project, parent: main?.id, kind: 'agent' });
        t.toolUseId = ev.tool_use_id || null;
        S.agents.push(t.id);
        break;
      }
      const at = activeTask();
      if (at) at.activity = toolText(tool, input);
      break;
    }

    case 'PostToolUse': {
      const tool = ev.tool_name || '';
      if (tool === 'Agent' || tool === 'Task') {
        const ag = S.agents.map(taskById).filter((t) => t && t.status === 'doing' && t.kind === 'agent');
        const t = ag.find((x) => ev.tool_use_id && x.toolUseId === ev.tool_use_id) || ag[0];
        finishTask(t);
      }
      break;
    }

    case 'SubagentStop': {
      const ag = S.agents.map(taskById).filter((t) => t && t.status === 'doing' && t.kind === 'agent');
      if (ag.length && !ev.tool_use_id) {
        // PostToolUse thuong toi sau; chi ghi nhan
        ag[0].activity = 'Gần xong';
      }
      break;
    }

    case 'Notification': {
      S.waiting = true;
      const at = activeTask();
      if (at) at.activity = '⏳ Chờ anh duyệt';
      addFeed(`Claude đang chờ: ${short(ev.message || 'cần anh xác nhận', 60)}`, 'dieu_hanh', COORD, 'cho');
      break;
    }

    case 'Stop':
    case 'SessionEnd': {
      S.waiting = false;
      for (const t of sessionTasks(sid).sort((a, b) => (b.kind === 'main') - (a.kind === 'main'))) finishTask(t);
      S.main = null;
      S.agents = [];
      if (name === 'SessionEnd') delete state.sessions[sid];
      break;
    }
  }
  // don phien cu
  for (const [k, v] of Object.entries(state.sessions)) if (now() - v.last > 12 * 3600e3) delete state.sessions[k];
  pruneTasks();
  changed();
}

// ---------- Nhat ky (log) ----------
function logEvent(ev) {
  const line = JSON.stringify({
    t: new Date().toISOString(),
    e: ev.hook_event_name,
    s: ev.session_id,
    tool: ev.tool_name,
    in: ev.tool_input ? short(JSON.stringify(ev.tool_input), 300) : undefined,
    prompt: ev.prompt ? short(ev.prompt, 500) : undefined,
    cwd: ev.cwd,
  });
  fs.appendFile(path.join(DATA_DIR, `nhat-ky-${today()}.jsonl`), line + '\n', () => {});
}

// ---------- Day len trinh duyet (SSE) ----------
const clients = new Set();
let pushTimer = null, saveTimer = null;
function publicState() {
  return {
    title: config.title,
    staff,
    tasks: state.tasks,
    feed: state.feed.slice(0, 60),
    today: state.stats[today()] || {},
    waiting: Object.values(state.sessions).some((s) => s.waiting),
    sessions: Object.keys(state.sessions).length,
  };
}
function changed() {
  if (!pushTimer) pushTimer = setTimeout(() => {
    pushTimer = null;
    const msg = `data: ${JSON.stringify(publicState())}\n\n`;
    for (const res of clients) res.write(msg);
  }, 120);
  if (!saveTimer) saveTimer = setTimeout(() => {
    saveTimer = null;
    fs.writeFile(STATE_PATH, JSON.stringify(state), () => {});
  }, 800);
}

// ---------- Chay thu (demo) ----------
let demoRunning = false;
function runDemo() {
  if (demoRunning) return;
  demoRunning = true;
  const sid = 'demo-' + now();
  const steps = [
    [0, { hook_event_name: 'UserPromptSubmit', prompt: 'Đơn hàng mới: bản vẽ trục dẫn hướng SUS304, lập kế hoạch và làm CAM' }],
    [2500, { hook_event_name: 'PreToolUse', tool_name: 'Skill', tool_input: { skill: 'an-binh-ke-hoach-san-xuat' } }],
    [5000, { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_input: { description: 'Dựng 3D trục từ bản vẽ PDF' }, tool_use_id: 'd1' }],
    [6500, { hook_event_name: 'PreToolUse', tool_name: 'Skill', tool_input: { skill: 'an-binh-fusion-cam' } }],
    [8000, { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_input: { description: 'Lên chương trình cắt laser ống phi 60' }, tool_use_id: 'd2' }],
    [9500, { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_input: { description: 'Soạn biên bản đo kiểm QC lô trục' }, tool_use_id: 'd3' }],
    [11000, { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_input: { description: 'Hàn khung đế máy theo bản vẽ' }, tool_use_id: 'd4' }],
    [13000, { hook_event_name: 'PreToolUse', tool_name: 'Read', tool_input: { file_path: 'C:/ban-ve/truc-dan-huong.pdf' } }],
    [17000, { hook_event_name: 'PostToolUse', tool_name: 'Agent', tool_use_id: 'd1' }],
    [20000, { hook_event_name: 'PostToolUse', tool_name: 'Agent', tool_use_id: 'd2' }],
    [22000, { hook_event_name: 'Notification', message: 'Xin phép ghi vào Google Sheet kế hoạch' }],
    [25000, { hook_event_name: 'PreToolUse', tool_name: 'mcp__Google_Sheets__update_values', tool_input: {} }],
    [27000, { hook_event_name: 'PostToolUse', tool_name: 'Agent', tool_use_id: 'd3' }],
    [29000, { hook_event_name: 'PostToolUse', tool_name: 'Agent', tool_use_id: 'd4' }],
    [33000, { hook_event_name: 'Stop' }],
  ];
  for (const [ms, ev] of steps) setTimeout(() => handleHook({ session_id: sid, cwd: '/chay-thu', ...ev }), ms);
  setTimeout(() => { demoRunning = false; delete state.sessions[sid]; }, 34000);
}

// ---------- HTTP ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' };

function readBody(req) {
  return new Promise((resolve) => {
    let b = '';
    req.on('data', (c) => { b += c; if (b.length > 2e6) req.destroy(); });
    req.on('end', () => { try { resolve(JSON.parse(b || '{}')); } catch (_) { resolve({}); } });
  });
}
function json(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(obj));
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  try {
    if (req.method === 'POST' && p === '/hook') {
      const ev = await readBody(req);
      json(res, 200, { ok: true });
      logEvent(ev);
      handleHook(ev);
      return;
    }
    if (req.method === 'GET' && p === '/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
      res.write(`data: ${JSON.stringify(publicState())}\n\n`);
      clients.add(res);
      const ka = setInterval(() => res.write(': ping\n\n'), 20000);
      req.on('close', () => { clearInterval(ka); clients.delete(res); });
      return;
    }
    if (req.method === 'GET' && p === '/api/state') return json(res, 200, publicState());
    if (req.method === 'GET' && p === '/config.json') return json(res, 200, config);
    if (req.method === 'POST' && p === '/api/task') {
      const b = await readBody(req);
      if (!b.title || !zoneById[b.zone]) return json(res, 400, { error: 'Thiếu tên việc hoặc phòng' });
      const t = createTask({ title: b.title, zone: b.zone, role: b.role, staffId: b.staffId, source: 'tay', kind: 'main' });
      changed();
      return json(res, 200, t);
    }
    let m;
    if (req.method === 'POST' && (m = p.match(/^\/api\/task\/(t\d+)\/(done|delete)$/))) {
      const t = taskById(m[1]);
      if (!t) return json(res, 404, { error: 'Không thấy việc' });
      if (m[2] === 'done') finishTask(t);
      else state.tasks = state.tasks.filter((x) => x !== t);
      changed();
      return json(res, 200, { ok: true });
    }
    if (req.method === 'POST' && p === '/api/demo') { runDemo(); return json(res, 200, { ok: true }); }
    if (req.method === 'POST' && p === '/api/clear') {
      state.tasks = state.tasks.filter((t) => t.status === 'doing' && t.source === 'tay');
      state.feed = [];
      state.sessions = {};
      changed();
      return json(res, 200, { ok: true });
    }
    // file tinh
    if (req.method !== 'GET') return json(res, 405, { error: 'method' });
    const rel = p === '/' ? 'index.html' : decodeURIComponent(p).replace(/^\/+/, '');
    const fp = path.join(PUBLIC_DIR, rel);
    if (!fp.startsWith(PUBLIC_DIR)) return json(res, 403, { error: 'cấm' });
    fs.readFile(fp, (err, data) => {
      if (err) return json(res, 404, { error: 'không thấy' });
      res.writeHead(200, { 'Content-Type': MIME[path.extname(fp)] || 'application/octet-stream' });
      res.end(data);
    });
  } catch (e) {
    json(res, 500, { error: String(e) });
  }
});

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') console.log(`Cổng ${PORT} đang bận — có thể văn phòng đã chạy rồi. Mở http://localhost:${PORT}`);
  else console.error(e);
  process.exit(1);
});
server.listen(PORT, '127.0.0.1', () => {
  console.log(`\n  ${config.title} — Văn phòng 3D đang chạy`);
  console.log(`  Mở trình duyệt: http://localhost:${PORT}\n`);
  console.log('  (Để cửa sổ này mở. Tắt bằng Ctrl+C)\n');
});
