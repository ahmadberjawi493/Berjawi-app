// تطبيق محادثة تجريبي — الإصدار 7 — صُمّم هذا التطبيق على يد أحمد برجاوي
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const PORT = process.env.PORT || 3000;
const DATA = path.join(__dirname, 'data.json');
let db = { users: {}, messages: [], typing: {}, calls: [], groups: [], statuses: [], callLogs: [], groupCalls: [] };
try { db = JSON.parse(fs.readFileSync(DATA, 'utf8')); } catch (e) {}
if (!db.users) db.users = {}; if (!db.messages) db.messages = []; if (!db.typing) db.typing = {}; if (!db.calls) db.calls = []; if (!db.groups) db.groups = []; if (!db.statuses) db.statuses = []; if (!db.callLogs) db.callLogs = []; if (!db.groupCalls) db.groupCalls = [];
function save() { try { fs.writeFileSync(DATA, JSON.stringify(db)); } catch (e) {} }
function hashPin(phone, pin) { return crypto.createHash('sha256').update(phone + ':' + pin).digest('hex'); }
function normPhone(cc, num) {
  let n = String(num || '').replace(/[^0-9]/g, '');
  if (n.charAt(0) === '0') n = n.slice(1);
  let c = String(cc || '+961').replace(/[^0-9]/g, '');
  return '+' + c + n;
}
function displayName(name, phone) { const n = String(name || '').trim(); return n || phone || ''; }
function userDisplayName(u, phone) { return displayName(u && u.name, (u && u.phone) || phone); }
function ensureContactNames(u) {
  if (!u) return {};
  if (!u.contactNames || typeof u.contactNames !== 'object' || Array.isArray(u.contactNames)) u.contactNames = {};
  return u.contactNames;
}
function savedNameFor(viewerPhone, targetPhone) {
  if (!viewerPhone || !targetPhone || viewerPhone === targetPhone) return '';
  const v = db.users[viewerPhone];
  return String((v ? ensureContactNames(v)[targetPhone] : '') || '').trim();
}
function nameForViewer(viewerPhone, targetPhone) {
  const saved = savedNameFor(viewerPhone, targetPhone);
  if (saved) return saved;
  const pbName = phoneBookNameFor(viewerPhone, targetPhone);
  if (pbName) return pbName;
  return userDisplayName(db.users[targetPhone], targetPhone);
}
function pubContactNames(u) { return Object.assign({}, ensureContactNames(u)); }
const COUNTRY_CODES = ['961','963','970','962','966','971','974','965','964','967','968','973','212','213','216','218','249','380','44','49','90','33','61','46','31','32','43','41','39','34','30','55','81','86','91','20','7','1'].sort((a, b) => b.length - a.length);
function viewerCountryCode(phone) {
  const d = String(phone || '').replace(/[^0-9]/g, '');
  for (const cc of COUNTRY_CODES) { if (d.indexOf(cc) === 0) return cc; }
  return '961';
}
function ensurePhoneBook(u) {
  if (!u || typeof u !== 'object') return { synced: false, syncedAt: 0, matched: {}, unregistered: [] };
  if (!u.phoneBook || typeof u.phoneBook !== 'object' || Array.isArray(u.phoneBook)) u.phoneBook = { synced: false, syncedAt: 0, matched: {}, unregistered: [] };
  const pb = u.phoneBook;
  if (typeof pb.synced !== 'boolean') pb.synced = false;
  if (typeof pb.syncedAt !== 'number') pb.syncedAt = 0;
  if (!pb.matched || typeof pb.matched !== 'object' || Array.isArray(pb.matched)) pb.matched = {};
  if (!Array.isArray(pb.unregistered)) pb.unregistered = [];
  return pb;
}
function phoneBookNameFor(viewerPhone, targetPhone) {
  if (!viewerPhone || !targetPhone || viewerPhone === targetPhone) return '';
  const v = db.users[viewerPhone];
  return String((v ? ensurePhoneBook(v).matched[targetPhone] : '') || '').trim();
}
function inPhoneBookFor(viewerPhone, targetPhone) {
  if (!viewerPhone || !targetPhone || viewerPhone === targetPhone) return false;
  const v = db.users[viewerPhone];
  return !!(v && Object.prototype.hasOwnProperty.call(ensurePhoneBook(v).matched, targetPhone));
}
function pubPhoneBook(u) {
  const pb = ensurePhoneBook(u);
  return { synced: !!pb.synced, syncedAt: pb.syncedAt || 0, matched: Object.assign({}, pb.matched), matchedCount: Object.keys(pb.matched).length, unregistered: pb.unregistered.map(x => ({ name: String(x.name || ''), phone: String(x.phone || ''), registered: false })) };
}
function normalizeContactPhone(raw, viewerPhone) {
  let t = String(raw || '').trim();
  t = t.replace(/[\u0660-\u0669]/g, d => String(d.charCodeAt(0) - 0x0660)).replace(/[\u06F0-\u06F9]/g, d => String(d.charCodeAt(0) - 0x06F0));
  t = t.replace(/[\s\-().\/]/g, '');
  if (!t) return '';
  if (t.charAt(0) === '+') return '+' + t.slice(1).replace(/[^0-9]/g, '');
  if (t.indexOf('00') === 0) return '+' + t.slice(2).replace(/[^0-9]/g, '');
  let digits = t.replace(/[^0-9]/g, '');
  if (!digits) return '';
  const cc = viewerCountryCode(viewerPhone);
  if (digits.length >= 10 && digits.indexOf(cc) === 0) return '+' + digits;
  if (digits.charAt(0) === '0') digits = digits.slice(1);
  return '+' + cc + digits;
}
function defaultSettings() {
  return {
    about: '',
    privacy: { lastSeen: 'everyone', online: 'everyone', avatar: 'everyone', status: 'everyone', readReceipts: true },
    blocked: [],
    notifications: { sound: true, vibration: true },
    appearance: { theme: 'light' },
    language: 'ar'
  };
}
function ensureSettings(u) {
  if (!u) return defaultSettings();
  const d = defaultSettings();
  if (!u.settings || typeof u.settings !== 'object') u.settings = d;
  const st = u.settings;
  if (typeof st.about !== 'string') st.about = u.about || '';
  if (!st.privacy || typeof st.privacy !== 'object') st.privacy = d.privacy;
  ['lastSeen', 'online', 'avatar', 'status'].forEach(k => { if (['everyone', 'contacts', 'nobody'].indexOf(st.privacy[k]) < 0) st.privacy[k] = 'everyone'; });
  if (typeof st.privacy.readReceipts !== 'boolean') st.privacy.readReceipts = true;
  if (!Array.isArray(st.blocked)) st.blocked = [];
  if (!st.notifications || typeof st.notifications !== 'object') st.notifications = d.notifications;
  if (typeof st.notifications.sound !== 'boolean') st.notifications.sound = true;
  if (typeof st.notifications.vibration !== 'boolean') st.notifications.vibration = true;
  if (!st.appearance || typeof st.appearance !== 'object') st.appearance = d.appearance;
  if (['light', 'dark', 'system'].indexOf(st.appearance.theme) < 0) st.appearance.theme = 'light';
  if (!st.language) st.language = 'ar';
  return st;
}
function isBlockedBy(owner, phone) { return !!(owner && ensureSettings(owner).blocked.indexOf(phone) >= 0); }
function eitherBlocked(aPhone, bPhone) {
  return isBlockedBy(db.users[aPhone], bPhone) || isBlockedBy(db.users[bPhone], aPhone);
}
function isContactOf(ownerPhone, viewerPhone) {
  // "جهات الاتصال" = in the owner's synced phone book, exchanged a direct message, or share a group
  if (inPhoneBookFor(ownerPhone, viewerPhone)) return true;
  if (db.messages.some(m => !m.groupId && ((m.from === ownerPhone && m.to === viewerPhone) || (m.from === viewerPhone && m.to === ownerPhone)))) return true;
  return db.groups.some(g => g.members.indexOf(ownerPhone) >= 0 && g.members.indexOf(viewerPhone) >= 0);
}
function canSee(owner, viewerPhone, kind) {
  if (!owner) return false;
  if (!viewerPhone || owner.phone === viewerPhone) return true;
  if (eitherBlocked(owner.phone, viewerPhone)) return false;
  const v = ensureSettings(owner).privacy[kind] || 'everyone';
  if (v === 'everyone') return true;
  if (v === 'nobody') return false;
  return isContactOf(owner.phone, viewerPhone);
}
function pubSettings(u) { return JSON.parse(JSON.stringify(ensureSettings(u))); }
function pubUser(u, viewerPhone) {
  const viewer = viewerPhone || u.phone;
  const onlineReal = Date.now() - (u.lastSeen || 0) < 15000;
  const showOnline = canSee(u, viewer, 'online');
  const showLast = canSee(u, viewer, 'lastSeen');
  const showAvatar = canSee(u, viewer, 'avatar');
  const meUser = db.users[viewer];
  return {
    name: nameForViewer(viewer, u.phone), rawName: String(u.name || '').trim(), savedName: savedNameFor(viewer, u.phone), phoneBookName: phoneBookNameFor(viewer, u.phone), inPhoneBook: inPhoneBookFor(viewer, u.phone), ownName: userDisplayName(u), phone: u.phone,
    online: showOnline ? onlineReal : false,
    lastSeen: showLast ? (u.lastSeen || 0) : 0,
    avatar: showAvatar ? (u.avatar || '') : '',
    about: showAvatar ? (ensureSettings(u).about || '') : '',
    blocked: meUser ? isBlockedBy(meUser, u.phone) : false
  };
}
function auth(req) {
  const t = (req.headers.authorization || '').replace('Bearer ', '');
  for (const p in db.users) { if (db.users[p].token === t && t) return db.users[p]; }
  return null;
}
function sendJson(res, code, obj) {
  const s = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(s);
}
function readBody(req, cb) {
  let b = '';
  req.on('data', c => { b += c; if (b.length > 26e6) req.destroy(); });
  req.on('end', () => { try { cb(JSON.parse(b || '{}')); } catch (e) { cb({}); } });
}
function msgStatus(m) {
  const sender = db.users[m.from]; const recipient = db.users[m.to];
  const receiptsOn = (!sender || ensureSettings(sender).privacy.readReceipts) && (!recipient || ensureSettings(recipient).privacy.readReceipts);
  if (m.readAt && receiptsOn) return 'read';
  const r = db.users[m.to];
  if (r && (r.lastSeen || 0) > m.at) return 'delivered';
  return 'sent';
}
function previewText(m) {
  if (!m) return '';
  if (m.type === 'image') return '📷 صورة' + (m.text ? ' — ' + m.text : '');
  if (m.type === 'voice') return '🎤 رسالة صوتية';
  return m.text || '';
}
function reactionList(m, me) {
  const counts = {}; const r = m.reactions || {};
  for (const p in r) counts[r[p]] = (counts[r[p]] || 0) + 1;
  return Object.keys(counts).map(e => ({ emoji: e, count: counts[e], mine: r[me] === e }));
}
function pubMsg(m, me) {
  return { id: m.id, from: m.from, to: m.to || '', groupId: m.groupId || '', fromName: nameForViewer(me, m.from), fromAvatar: canSee(db.users[m.from], me, 'avatar') ? ((db.users[m.from] || {}).avatar || '') : '', text: m.text || '', type: m.type || 'text', data: m.data || '', mime: m.mime || '', duration: m.duration || 0, at: m.at, mine: m.from === me, status: m.groupId ? 'sent' : msgStatus(m), reactions: reactionList(m, me) };
}
function groupSummary(g, mePhone) {
  const msgs = db.messages.filter(m => m.groupId === g.id);
  const last = msgs.length ? msgs[msgs.length - 1] : null;
  const unread = msgs.filter(m => m.from !== mePhone && !(m.readBy && m.readBy[mePhone])).length;
  const typingNames = g.members.filter(p => p !== mePhone && db.typing[p + '>group:' + g.id] && Date.now() - db.typing[p + '>group:' + g.id] < 4000).map(p => nameForViewer(mePhone, p));
  return { id: g.id, name: g.name, members: g.members, memberNames: g.members.map(p => nameForViewer(mePhone, p)), memberDetails: g.members.map(p => { const u = db.users[p] || {}; return { phone: p, name: nameForViewer(mePhone, p), savedName: savedNameFor(mePhone, p), ownName: userDisplayName(u, p), avatar: canSee(u, mePhone, 'avatar') ? (u.avatar || '') : '' }; }), createdBy: g.createdBy, at: g.at, unread: unread, lastText: last ? previewText(last) : '', lastAt: last ? last.at : g.at, lastMine: last ? last.from === mePhone : false, lastFromName: last ? nameForViewer(mePhone, last.from) : '', typingNames: typingNames };
}
function myGroups(mePhone) {
  return db.groups.filter(g => g.members.indexOf(mePhone) >= 0).map(g => groupSummary(g, mePhone)).sort((a, b) => b.lastAt - a.lastAt);
}
function updateCallLog(c, status) {
  let log = db.callLogs.find(x => x.id === c.id);
  if (!log) { log = { id: c.id, from: c.from, to: c.to, type: c.type, at: c.at, status: 'ringing', durationSec: 0 }; db.callLogs.push(log); }
  if (status) log.status = status;
  if (c.answeredAt) log.answeredAt = c.answeredAt;
  if (c.endedAt) log.endedAt = c.endedAt;
  log.durationSec = (log.answeredAt && log.endedAt) ? Math.max(0, Math.round((log.endedAt - log.answeredAt) / 1000)) : 0;
  return log;
}
function expireCalls() {
  let changed = false; const now = Date.now();
  db.calls.forEach(c => {
    if (c.status === 'ringing' && now - c.at > 60000) { c.status = 'missed'; c.endedAt = c.at + 60000; updateCallLog(c, 'missed'); changed = true; }
  });
  if (changed) save();
}
function badgesFor(me) {
  expireCalls();
  const direct = db.messages.filter(m => !m.groupId && m.to === me.phone && !m.readAt).length;
  const grp = myGroups(me.phone).reduce((sum, g) => sum + g.unread, 0);
  const missed = db.callLogs.filter(x => x.to === me.phone && x.status === 'missed' && x.at > (me.callsSeenAt || 0)).length;
  const now = Date.now();
  const newStatus = db.statuses.filter(x => x.from !== me.phone && now - x.at < 86400000 && x.at > (me.statusSeenAt || 0) && canSee(db.users[x.from], me.phone, 'status')).length;
  return { chats: direct + grp, calls: missed, status: newStatus };
}
function pubStatus(x, viewerPhone) {
  const u = db.users[x.from] || {};
  return { id: x.id, from: x.from, name: nameForViewer(viewerPhone || x.from, x.from), savedName: savedNameFor(viewerPhone, x.from), ownName: userDisplayName(u, x.from), avatar: canSee(u, viewerPhone || x.from, 'avatar') ? (u.avatar || '') : '', type: x.type || 'text', text: x.text || '', data: x.data || '', mime: x.mime || '', duration: x.duration || 0, at: x.at, expiresAt: x.at + 86400000 };
}
function gcMemberDetail(phone, viewerPhone) {
  const u = db.users[phone] || {};
  return { phone: phone, name: nameForViewer(viewerPhone || phone, phone), savedName: savedNameFor(viewerPhone, phone), ownName: userDisplayName(u, phone), avatar: canSee(u, viewerPhone || phone, 'avatar') ? (u.avatar || '') : '' };
}
function pubGroupCall(c, mePhone) {
  return {
    id: c.id, host: c.host, hostName: nameForViewer(mePhone, c.host), hostAvatar: canSee(db.users[c.host], mePhone, 'avatar') ? ((db.users[c.host] || {}).avatar || '') : '',
    type: c.type, status: c.status, at: c.at, title: c.title || '',
    members: c.members.map(ph => gcMemberDetail(ph, mePhone)),
    joined: Object.keys(c.joined || {}).filter(ph => !(c.left && c.left[ph])),
    left: Object.keys(c.left || {}),
    signals: (c.signals || []).filter(x => x.to === mePhone)
  };
}
function expireGroupCalls() {
  let changed = false; const now = Date.now();
  db.groupCalls.forEach(c => {
    if (c.status === 'ringing' && now - c.at > 90000) { c.status = 'ended'; c.endedAt = now; changed = true; }
    if (c.status === 'active') {
      const joined = Object.keys(c.joined || {}).filter(ph => !(c.left && c.left[ph]));
      if (!joined.length) { c.status = 'ended'; c.endedAt = now; changed = true; }
    }
  });
  if (changed) save();
}
const ICONS = {"192": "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", "512": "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kdEU7tSvNlu9REREpL7sRH0eXgBoBRNbsAacDgMSERGpy/pvDH6YXXtNAYiIiExACgAiIiIKACIiIqIAICIiIgoAIiIiogAgIiIiCgAiIiKiACAiIiIKACIiIqIAICIiIgoAIiIiMpqGfxiQMdu+REREpL7sRH3WCICIiMgEpAAgIiKiACAiIiIKACIiIqIAICIiIgoAIiIiogAgIiIiCgAiIiKiACAiIiIKACIiIqIAICIiIqNpWGcBtAIlazA6C0BERKRuGWPwwzzlZycOA3rJS0REROosAQz/l2oKQEREZAJSABAREVEAEBEREQUAERERUQAQERERBQARERFRABAREREFABEREVEAEBEREQUAERERGUM7sRWw2fYlIiIi9cWYYZd2jQCIiIg0TgIY9q9UABAREZmAFABEREQUAEREREQBQERERBQARERERAFAREREFABEREREAUBEREQUAERERKR+DH8rYE+MJwY8Hu0FLCIiUleMw3uPtX63BQCXKhniXJvJZQKiWGcBiIiI1BvvA5PL4Df3p3ZbABjcFFbCVnO9Hyw2EzsPGgEQERGpwxEA6wO7AYCnDvK6JiIiIrJtXBj2r7zgAi0YFBERqXcXXugB9f5FRERERERERERERERERERERERERERERERERETGr/8P8nHXaaBxRzgAAAAASUVORK5CYII=", "maskable": "iVBORw0KGgoAAAANSUhEUgAAAgAAAAIACAYAAAD0eNT6AABNQUlEQVR42u3dd5xcV33+8c85907fJmlXzZKs5t47NriDTTGGhARimsG0EIqBAL9ACIGQkBDSIIUQwBjjUExs4wIuWLj3IstF1VYvlrSWVltmp9x7zu+POzOSbMmWLWnL7PN+vRZZkrXId2bO9zndZN7/Rx4REREZU6wegYiIiAKAiIiIKACIiIiIAoCIiIgoAIiIiIgCgIiIiCgAiIiIiAKAiIiIKACIiIiIAoCIiIgoAIiIiIgCgIiIiOxTIcboKYiIiGgEQERERBQARERERAFAREREFABEREREAUBEREQUAEREREQBQERERBQARERERAFAREREFABEREREAUBERET2Hd0FICIiMjYDgB6CiIjIWKMpABEREQUAERERUQAQERERBQARERFRABAREREFABEREVEAEBEREQUAERERUQAQERERBQARERFRABAREZH9KjS6DEhEREQjACIiIqIAICIiIgoAIiIiogAgIiIiCgAiIiKiACAiIiIKACIiIqIAICIiIgoAIiIiogAgIiIiCgAiIiKiACAiIiJ7JcTqMiAREdl7hqSeGAO7umjOe/Deg6n9KMMcAERERF5xsU+KvDUW8HigEkV4IIojiONd/CFLmErKTjoIMcZgjMF5j699iQKAiIiMtKJvDLbWs4+co1wpQ7Wa/KYNGN/WTmgNU8ZNYHJ7R9LlN6bxY39pkGUbNwCGTdt6IIrAOwhTpNNpUkGAAWKFAQUAEREZftYYrLWUq1Wq5RJ4Tz5f4OgDZnDS7IM45sBZHDF1GgdPnkohk6Etlyewu15itnWgn9h5Fm1Yy/LNG3li1QoeWL6MhevX0tPbC95h0xly6TQAsXN6AfZXoMt++E8Us0RE5EXqRXygXIJKhQnjJnDmIYdz4XEncfKcuRw0aSphEOzyzzrvSCYK/A4jCJbdrTpb/fxmHlu5nN8seIx5Ty9gxcYNYAy5XB5rDM45VKwUAEREZH/2+GuFvzhYhNhx3JyDeO9pZ/DOk1/LtPETdvp3Y+fweAzJfL5JKv1uC319aN95XyvonsAGO/37fYNFrp//CFfedye3PPU4vhqRyecJrdWIgAKAiIjs84JgDIG19A8OgnO86dgT+Pg553P+UceRDpMZY+ccjmRawLxEoX+l3A7z/jtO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"};
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const p = u.pathname;
  if (p === '/' || p === '/index.html') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    return res.end(PAGE);
  }
  if (p === '/icon-192.png' || p === '/apple-touch-icon.png') { res.writeHead(200, {'Content-Type':'image/png','Cache-Control':'public, max-age=86400'}); return res.end(Buffer.from(ICONS['192'],'base64')); }
  if (p === '/icon-512.png') { res.writeHead(200, {'Content-Type':'image/png','Cache-Control':'public, max-age=86400'}); return res.end(Buffer.from(ICONS['512'],'base64')); }
  if (p === '/icon-maskable-512.png') { res.writeHead(200, {'Content-Type':'image/png','Cache-Control':'public, max-age=86400'}); return res.end(Buffer.from(ICONS['maskable'],'base64')); }
  if (p === '/manifest.json') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ name: 'Berjawi App', short_name: 'Berjawi App', display: 'standalone', start_url: '/', background_color: '#ffffff', theme_color: '#075e54', icons: [{src:'/icon-192.png',sizes:'192x192',type:'image/png',purpose:'any'},{src:'/icon-512.png',sizes:'512x512',type:'image/png',purpose:'any'},{src:'/icon-maskable-512.png',sizes:'512x512',type:'image/png',purpose:'maskable'}] }));
  }
  if (p === '/api/register' && req.method === 'POST') return readBody(req, b => {
    const name = String(b.name || '').trim().slice(0, 60);
    const phone = normPhone(b.cc, b.phone);
    const pin = String(b.pin || '');
    if (phone.length < 8) return sendJson(res, 400, { error: 'اكتب رقم هاتف صحيح' });
    if (!/^[0-9]{4}$/.test(pin)) return sendJson(res, 400, { error: 'الرمز السري لازم يكون 4 أرقام' });
    if (db.users[phone]) return sendJson(res, 400, { error: 'هذا الرقم مسجّل أصلًا، سجّل دخولك' });
    const user = { name, phone, pinHash: hashPin(phone, pin), token: crypto.randomBytes(24).toString('hex'), lastSeen: Date.now(), createdAt: Date.now(), settings: defaultSettings(), contactNames: {}, phoneBook: { synced: false, syncedAt: 0, matched: {}, unregistered: [] } };
    db.users[phone] = user; save();
    sendJson(res, 200, { token: user.token, user: pubUser(user, user.phone), settings: pubSettings(user), contactNames: pubContactNames(user), phoneBook: pubPhoneBook(user) });
  });
  if (p === '/api/login' && req.method === 'POST') return readBody(req, b => {
    const phone = normPhone(b.cc, b.phone);
    const user = db.users[phone];
    if (!user) return sendJson(res, 400, { error: 'هذا الرقم غير مسجّل بعد، اعمل حساب جديد' });
    if (user.pinHash !== hashPin(phone, String(b.pin || ''))) return sendJson(res, 400, { error: 'الرمز السري غلط' });
    user.token = crypto.randomBytes(24).toString('hex'); user.lastSeen = Date.now(); save();
    sendJson(res, 200, { token: user.token, user: pubUser(user, user.phone), settings: pubSettings(user), contactNames: pubContactNames(user), phoneBook: pubPhoneBook(user) });
  });
  const me = auth(req);
  if (p.indexOf('/api/') === 0 && !me) return sendJson(res, 401, { error: 'سجّل دخولك أولًا' });
  if (me) { me.lastSeen = Date.now(); }
  if (p === '/api/me') return sendJson(res, 200, { user: pubUser(me, me.phone), settings: pubSettings(me), contactNames: pubContactNames(me), phoneBook: pubPhoneBook(me) });
  if (p === '/api/ping') { save(); return sendJson(res, 200, { ok: true }); }
  if (p === '/api/contacts') {
    const list = Object.values(db.users).filter(x => x.phone !== me.phone).map(x => {
      const conv = db.messages.filter(m => (m.from === me.phone && m.to === x.phone) || (m.from === x.phone && m.to === me.phone));
      const last = conv.length ? conv[conv.length - 1] : null;
      const unread = conv.filter(m => m.to === me.phone && !m.readAt).length;
      const o = pubUser(x, me.phone);
      o.unread = unread;
      o.lastText = last ? previewText(last) : '';
      o.lastAt = last ? last.at : 0;
      o.lastMine = last ? last.from === me.phone : false;
      o.typing = !!(db.typing[x.phone + '>' + me.phone] && Date.now() - db.typing[x.phone + '>' + me.phone] < 4000);
      return o;
    });
    list.sort((a, b) => (b.lastAt || 0) - (a.lastAt || 0));
    save();
    return sendJson(res, 200, { contacts: list, groups: myGroups(me.phone), me: pubUser(me, me.phone), settings: pubSettings(me), contactNames: pubContactNames(me), phoneBook: pubPhoneBook(me), unregisteredContacts: pubPhoneBook(me).unregistered, badges: badgesFor(me) });
  }
  if (p === '/api/contacts/match' && req.method === 'POST') return readBody(req, b => {
    let input = Array.isArray(b.contacts) ? b.contacts.slice(0, 2000) : [];
    const seen = {}; const matchedMap = {}; const unregistered = [];
    input.forEach(e => {
      if (!e || typeof e !== 'object') return;
      const name = String(e.name || e.displayName || '').trim().slice(0, 60);
      const phone = normalizeContactPhone(e.phone || e.number || e.phoneNumber || '', me.phone);
      if (!/^\+[0-9]{7,15}$/.test(phone) || phone === me.phone) return;
      if (seen[phone]) {
        if (name && !seen[phone].name) { seen[phone].name = name; if (Object.prototype.hasOwnProperty.call(matchedMap, phone)) matchedMap[phone] = name; }
        return;
      }
      const entry = { name: name, phone: phone };
      seen[phone] = entry;
      if (db.users[phone]) matchedMap[phone] = name; else unregistered.push(entry);
    });
    const pb = ensurePhoneBook(me);
    pb.synced = true; pb.syncedAt = Date.now(); pb.matched = matchedMap; pb.unregistered = unregistered;
    save();
    const matched = Object.keys(matchedMap).map(ph => { const o = pubUser(db.users[ph], me.phone); o.registered = true; o.phoneBookName = matchedMap[ph]; o.inPhoneBook = true; return o; })
      .sort((a, b2) => String(a.name).localeCompare(String(b2.name), 'ar'));
    sendJson(res, 200, { ok: true, matched: matched, unregistered: unregistered.map(x => ({ name: x.name, phone: x.phone, registered: false })),
      counts: { received: input.length, matched: matched.length, unregistered: unregistered.length },
      synced: true, syncedAt: pb.syncedAt, phoneBook: pubPhoneBook(me), contactNames: pubContactNames(me) });
  });
  if (p === '/api/contacts/add' && req.method === 'POST') return readBody(req, b => {
    const raw = String(b.phone || '').trim();
    const phone = (raw.charAt(0) === '+' || raw.indexOf('00') === 0) ? normalizeContactPhone(raw, me.phone) : normPhone(b.cc || '+961', raw);
    const name = String(b.name || '').trim().slice(0, 60);
    if (!/^\+[0-9]{7,15}$/.test(phone)) return sendJson(res, 400, { error: 'اكتب رقم هاتف صحيح مع رمز البلد' });
    if (phone === me.phone) return sendJson(res, 400, { error: 'هذا رقمك أنت، جرّب رقم شخص آخر' });
    const pb = ensurePhoneBook(me);
    if (db.users[phone]) {
      if (name) ensureContactNames(me)[phone] = name;
      pb.unregistered = pb.unregistered.filter(x => x.phone !== phone);
      save();
      const user = pubUser(db.users[phone], me.phone); user.registered = true;
      return sendJson(res, 200, { ok: true, registered: true, phone: phone, name: user.name, user: user, contactNames: pubContactNames(me), phoneBook: pubPhoneBook(me) });
    }
    const existing = pb.unregistered.find(x => x.phone === phone);
    if (existing) { if (name) existing.name = name; } else pb.unregistered.push({ name: name, phone: phone });
    save();
    const inviteText = 'مرحبًا' + (name ? ' ' + name : '') + ' 👋 أنا أستخدم Berjawi App للمحادثات والمكالمات. سجّل برقم هاتفك وخلّينا نتواصل هناك.';
    sendJson(res, 200, { ok: true, registered: false, phone: phone, name: name, invite: { phone: phone, name: name, text: inviteText }, phoneBook: pubPhoneBook(me), contactNames: pubContactNames(me) });
  });
  if (p === '/api/messages' && req.method === 'GET') {
    const groupId = u.searchParams.get('group') || '';
    if (groupId) {
      const g = db.groups.find(x => x.id === groupId);
      if (!g || g.members.indexOf(me.phone) < 0) return sendJson(res, 404, { error: 'المجموعة غير موجودة' });
      let changed = false;
      db.messages.forEach(m => { if (m.groupId === groupId && m.from !== me.phone) { if (!m.readBy) m.readBy = {}; if (!m.readBy[me.phone]) { m.readBy[me.phone] = Date.now(); changed = true; } } });
      if (changed) save();
      const gmsgs = db.messages.filter(m => m.groupId === groupId).map(m => pubMsg(m, me.phone));
      const gs = groupSummary(g, me.phone);
      return sendJson(res, 200, { messages: gmsgs, group: gs, typingNames: gs.typingNames });
    }
    const other = u.searchParams.get('with') || '';
    let changed = false;
    db.messages.forEach(m => { if (!m.groupId && m.from === other && m.to === me.phone && !m.readAt) { m.readAt = Date.now(); changed = true; } });
    if (changed) save();
    const msgs = db.messages.filter(m => !m.groupId && ((m.from === me.phone && m.to === other) || (m.from === other && m.to === me.phone))).map(m => pubMsg(m, me.phone));
    const ou = db.users[other];
    return sendJson(res, 200, { messages: msgs, other: ou ? pubUser(ou, me.phone) : null, typing: !!(db.typing[other + '>' + me.phone] && Date.now() - db.typing[other + '>' + me.phone] < 4000) });
  }
  if (p === '/api/messages' && req.method === 'POST') return readBody(req, b => {
    const to = String(b.to || '');
    const groupId = String(b.group || '');
    const type = ['text', 'image', 'voice'].indexOf(b.type) >= 0 ? b.type : 'text';
    const text = String(b.text || '').trim().slice(0, 2000);
    const data = String(b.data || '');
    const mime = String(b.mime || '').slice(0, 60);
    const duration = Math.max(0, Math.min(600, Math.round(Number(b.duration) || 0)));
    let group = null;
    if (groupId) {
      group = db.groups.find(x => x.id === groupId);
      if (!group || group.members.indexOf(me.phone) < 0) return sendJson(res, 404, { error: 'المجموعة غير موجودة' });
    } else if (!db.users[to]) return sendJson(res, 400, { error: 'هذا الشخص غير مسجّل بعد' });
    if (!group && isBlockedBy(me, to)) return sendJson(res, 403, { error: 'لقد حظرت هذا الشخص. ألغِ الحظر من الإعدادات ← الخصوصية حتى تراسله.' });
    if (!group && isBlockedBy(db.users[to], me.phone)) return sendJson(res, 403, { error: 'لا يمكنك مراسلة هذا الشخص' });
    if (type === 'text' && !text) return sendJson(res, 400, { error: 'اكتب رسالة أولًا' });
    if (type === 'image') {
      if (data.indexOf('data:image/') !== 0) return sendJson(res, 400, { error: 'الصورة غير صالحة' });
      if (data.length > 980000) return sendJson(res, 400, { error: 'الصورة كبيرة جدًا، جرّب صورة أصغر' });
    }
    if (type === 'voice') {
      if (data.indexOf('data:audio/') !== 0) return sendJson(res, 400, { error: 'الرسالة الصوتية غير صالحة' });
      if (data.length > 1450000) return sendJson(res, 400, { error: 'الرسالة الصوتية طويلة جدًا، سجّل رسالة أقصر' });
    }
    const m = { id: crypto.randomBytes(8).toString('hex'), from: me.phone, to: group ? '' : to, groupId: group ? group.id : '', type: type, text: text, data: type === 'text' ? '' : data, mime: mime, duration: duration, at: Date.now(), readAt: 0, readBy: {}, reactions: {} };
    m.readBy[me.phone] = Date.now();
    db.messages.push(m); save();
    sendJson(res, 200, { message: pubMsg(m, me.phone) });
  });
  if (p === '/api/typing' && req.method === 'POST') return readBody(req, b => {
    if (!b.group && eitherBlocked(me.phone, String(b.to || ''))) return sendJson(res, 200, { ok: true });
    db.typing[me.phone + '>' + (b.group ? 'group:' + String(b.group) : String(b.to || ''))] = Date.now();
    sendJson(res, 200, { ok: true });
  });
  if (p === '/api/call/start' && req.method === 'POST') return readBody(req, b => {
    const to = String(b.to || '');
    if (!db.users[to]) return sendJson(res, 400, { error: 'هذا الشخص غير مسجّل بعد' });
    if (isBlockedBy(me, to)) return sendJson(res, 403, { error: 'لقد حظرت هذا الشخص. ألغِ الحظر من الإعدادات ← الخصوصية حتى تتصل به.' });
    if (isBlockedBy(db.users[to], me.phone)) return sendJson(res, 403, { error: 'لا يمكنك الاتصال بهذا الشخص' });
    const call = { id: crypto.randomBytes(8).toString('hex'), from: me.phone, to, type: b.type === 'video' ? 'video' : 'voice', offer: b.offer || null, answer: null, candidates: {}, status: 'ringing', at: Date.now() };
    call.candidates[me.phone] = []; call.candidates[to] = [];
    db.calls.push(call); db.callLogs.push({ id: call.id, from: me.phone, to: to, type: call.type, at: call.at, status: 'ringing', durationSec: 0 }); save();
    sendJson(res, 200, { id: call.id, status: call.status });
  });
  if (p === '/api/call/incoming') {
    expireCalls();
    const c = db.calls.filter(x => x.to === me.phone && x.status === 'ringing' && Date.now() - x.at < 60000 && !eitherBlocked(me.phone, x.from)).pop();
    if (!c) return sendJson(res, 200, { call: null });
    const caller = db.users[c.from];
    return sendJson(res, 200, { call: { id: c.id, from: c.from, type: c.type, offer: c.offer, callerName: nameForViewer(me.phone, c.from) } });
  }
  if (p === '/api/call/answer' && req.method === 'POST') return readBody(req, b => {
    const c = db.calls.find(x => x.id === b.id && x.to === me.phone);
    if (!c) return sendJson(res, 404, { error: 'المكالمة غير موجودة' });
    c.answer = b.answer || null; c.status = 'active'; c.answeredAt = Date.now(); updateCallLog(c, 'active'); save();
    sendJson(res, 200, { ok: true, status: c.status });
  });
  if (p === '/api/call/candidate' && req.method === 'POST') return readBody(req, b => {
    const c = db.calls.find(x => x.id === b.id && (x.from === me.phone || x.to === me.phone));
    if (!c) return sendJson(res, 404, { error: 'المكالمة غير موجودة' });
    if (!c.candidates[me.phone]) c.candidates[me.phone] = [];
    if (b.candidate) c.candidates[me.phone].push(b.candidate);
    save();
    sendJson(res, 200, { ok: true });
  });
  if (p === '/api/call/state') {
    const c = db.calls.find(x => x.id === u.searchParams.get('id') && (x.from === me.phone || x.to === me.phone));
    if (!c) return sendJson(res, 404, { error: 'المكالمة غير موجودة' });
    const other = c.from === me.phone ? c.to : c.from;
    return sendJson(res, 200, { id: c.id, status: c.status, type: c.type, offer: c.offer, answer: c.answer, candidates: c.candidates[other] || [] });
  }
  if ((p === '/api/call/end' || p === '/api/call/reject') && req.method === 'POST') return readBody(req, b => {
    const c = db.calls.find(x => x.id === b.id && (x.from === me.phone || x.to === me.phone));
    if (!c) return sendJson(res, 404, { error: 'المكالمة غير موجودة' });
    const wasActive = c.status === 'active'; const isReject = p === '/api/call/reject'; c.status = isReject ? 'rejected' : 'ended'; c.endedAt = Date.now(); updateCallLog(c, isReject ? 'rejected' : (wasActive ? 'completed' : 'missed')); save();
    sendJson(res, 200, { ok: true, status: c.status });
  });
  if (p === '/api/groups' && req.method === 'GET') {
    return sendJson(res, 200, { groups: myGroups(me.phone), badges: badgesFor(me) });
  }
  if (p === '/api/groups' && req.method === 'POST') return readBody(req, b => {
    const name = String(b.name || '').trim().slice(0, 80);
    if (!name) return sendJson(res, 400, { error: 'اكتب اسم المجموعة أولًا' });
    const wanted = Array.isArray(b.members) ? b.members.map(x => String(x)) : [];
    const members = [me.phone];
    wanted.forEach(ph => { if (db.users[ph] && members.indexOf(ph) < 0) members.push(ph); });
    if (members.length < 2) return sendJson(res, 400, { error: 'اختر عضوًا واحدًا على الأقل من المسجّلين' });
    const g = { id: crypto.randomBytes(8).toString('hex'), name: name, members: members, createdBy: me.phone, at: Date.now() };
    db.groups.push(g); save();
    sendJson(res, 200, { group: groupSummary(g, me.phone) });
  });
  if (p === '/api/messages/react' && req.method === 'POST') return readBody(req, b => {
    const allowed = ['❤️', '👍', '😂', '😮', '🙏', '😢'];
    const emoji = String(b.emoji || '');
    if (allowed.indexOf(emoji) < 0) return sendJson(res, 400, { error: 'تفاعل غير صالح' });
    const m = db.messages.find(x => x.id === b.id);
    if (!m) return sendJson(res, 404, { error: 'الرسالة غير موجودة' });
    let allowedUser = (m.from === me.phone || m.to === me.phone);
    if (m.groupId) { const g = db.groups.find(x => x.id === m.groupId); allowedUser = !!(g && g.members.indexOf(me.phone) >= 0); }
    if (!allowedUser) return sendJson(res, 403, { error: 'لا يمكنك التفاعل مع هذه الرسالة' });
    if (!m.reactions) m.reactions = {};
    if (m.reactions[me.phone] === emoji) delete m.reactions[me.phone]; else m.reactions[me.phone] = emoji;
    save();
    sendJson(res, 200, { ok: true, reactions: reactionList(m, me.phone) });
  });
  if (p === '/api/status' && req.method === 'POST') return readBody(req, b => {
    const type = ['text', 'photo', 'video'].indexOf(b.type) >= 0 ? b.type : 'text';
    const text = String(b.text || '').trim().slice(0, 300);
    const data = String(b.data || '');
    const mime = String(b.mime || '').slice(0, 60);
    const duration = Math.max(0, Math.round(Number(b.duration) || 0));
    if (type === 'text' && !text) return sendJson(res, 400, { error: 'اكتب حالتك أولًا' });
    if (type === 'photo') {
      if (data.indexOf('data:image/') !== 0) return sendJson(res, 400, { error: 'صورة الحالة غير صالحة' });
      if (data.length > 1200000) return sendJson(res, 400, { error: 'صورة الحالة كبيرة جدًا، جرّب صورة أصغر' });
    }
    if (type === 'video') {
      if (data.indexOf('data:video/') !== 0) return sendJson(res, 400, { error: 'فيديو الحالة غير صالح' });
      if (duration > 180) return sendJson(res, 400, { error: 'فيديو الحالة أطول من 3 دقائق، اختر فيديو أقصر' });
      if (data.length > 18000000) return sendJson(res, 400, { error: 'فيديو الحالة كبير جدًا (الحد حوالي 13 ميغابايت)، صوّر بجودة أقل أو فيديو أقصر' });
    }
    const st = { id: crypto.randomBytes(8).toString('hex'), from: me.phone, type: type, text: text, data: type === 'text' ? '' : data, mime: mime, duration: type === 'video' ? duration : 0, at: Date.now() };
    db.statuses.push(st); save();
    sendJson(res, 200, { status: pubStatus(st, me.phone) });
  });
  if (p === '/api/status' && req.method === 'GET') {
    const now = Date.now();
    const before = db.statuses.length;
    db.statuses = db.statuses.filter(x => now - x.at < 86400000);
    if (db.statuses.length !== before) save();
    const mine = db.statuses.filter(x => x.from === me.phone).map(x => pubStatus(x, me.phone)).sort((a, b) => b.at - a.at);
    const others = db.statuses.filter(x => x.from !== me.phone && canSee(db.users[x.from], me.phone, 'status')).map(x => pubStatus(x, me.phone)).sort((a, b) => b.at - a.at);
    return sendJson(res, 200, { mine: mine, others: others, badges: badgesFor(me) });
  }
  if (p === '/api/status/delete' && req.method === 'POST') return readBody(req, b => {
    db.statuses = db.statuses.filter(x => !(x.id === b.id && x.from === me.phone));
    save();
    sendJson(res, 200, { ok: true });
  });
  if (p === '/api/call/history') {
    expireCalls();
    const list = db.callLogs.filter(x => x.from === me.phone || x.to === me.phone).map(x => {
      const peer = x.from === me.phone ? x.to : x.from;
      return { id: x.id, peer: peer, peerName: x.title || nameForViewer(me.phone, peer), peerAvatar: canSee(db.users[peer], me.phone, 'avatar') ? ((db.users[peer] || {}).avatar || '') : '', group: !!x.group, direction: x.from === me.phone ? 'outgoing' : 'incoming', type: x.type, status: x.status, at: x.at, durationSec: x.durationSec || 0 };
    }).sort((a, b) => b.at - a.at).slice(0, 100);
    return sendJson(res, 200, { calls: list, badges: badgesFor(me) });
  }
  if (p === '/api/seen' && req.method === 'POST') return readBody(req, b => {
    if (b.what === 'calls') me.callsSeenAt = Date.now();
    if (b.what === 'status') me.statusSeenAt = Date.now();
    save();
    sendJson(res, 200, { ok: true, badges: badgesFor(me) });
  });
  if (p === '/api/summary') return sendJson(res, 200, { me: pubUser(me, me.phone), settings: pubSettings(me), contactNames: pubContactNames(me), phoneBook: pubPhoneBook(me), badges: badgesFor(me) });
  if (p === '/api/contact-names' && req.method === 'GET') {
    return sendJson(res, 200, { contactNames: pubContactNames(me) });
  }
  if (p === '/api/contact-name' && req.method === 'POST') return readBody(req, b => {
    const phone = String(b.phone || '');
    if (!db.users[phone]) return sendJson(res, 400, { error: 'هذا الشخص غير مسجّل بعد' });
    if (phone === me.phone) return sendJson(res, 400, { error: 'لا يمكنك حفظ اسم لنفسك، غيّر اسمك من الملف الشخصي' });
    const name = String(b.name || '').trim().slice(0, 60);
    const map = ensureContactNames(me);
    if (name) map[phone] = name; else delete map[phone];
    save();
    sendJson(res, 200, { ok: true, phone: phone, name: nameForViewer(me.phone, phone), savedName: savedNameFor(me.phone, phone), contactNames: pubContactNames(me) });
  });
  if (p === '/api/profile' && req.method === 'POST') return readBody(req, b => {
    if (b.name !== undefined) {
      const name = String(b.name || '').trim().slice(0, 60);
      me.name = name;
    }
    if (b.avatar !== undefined) {
      const avatar = String(b.avatar || '');
      if (avatar && avatar.indexOf('data:image/') !== 0) return sendJson(res, 400, { error: 'الصورة الشخصية غير صالحة' });
      if (avatar.length > 400000) return sendJson(res, 400, { error: 'الصورة الشخصية كبيرة جدًا، جرّب صورة أصغر' });
      me.avatar = avatar;
    }
    if (b.about !== undefined) ensureSettings(me).about = String(b.about || '').trim().slice(0, 140);
    save();
    sendJson(res, 200, { user: pubUser(me, me.phone), settings: pubSettings(me) });
  });
  if (p === '/api/settings' && req.method === 'GET') {
    const st = pubSettings(me);
    const blockedList = st.blocked.filter(ph => db.users[ph]).map(ph => { const u = db.users[ph]; return { phone: ph, name: nameForViewer(me.phone, ph), savedName: savedNameFor(me.phone, ph), ownName: userDisplayName(u, ph), avatar: canSee(u, me.phone, 'avatar') ? (u.avatar || '') : '' }; });
    return sendJson(res, 200, { settings: st, user: pubUser(me, me.phone), blocked: blockedList, contactNames: pubContactNames(me) });
  }
  if (p === '/api/settings' && req.method === 'POST') return readBody(req, b => {
    const st = ensureSettings(me);
    if (b.about !== undefined) st.about = String(b.about || '').trim().slice(0, 140);
    if (b.privacy && typeof b.privacy === 'object') {
      ['lastSeen', 'online', 'avatar', 'status'].forEach(k => {
        if (b.privacy[k] !== undefined) {
          if (['everyone', 'contacts', 'nobody'].indexOf(b.privacy[k]) < 0) return;
          st.privacy[k] = b.privacy[k];
        }
      });
      if (typeof b.privacy.readReceipts === 'boolean') st.privacy.readReceipts = b.privacy.readReceipts;
    }
    if (b.notifications && typeof b.notifications === 'object') {
      if (typeof b.notifications.sound === 'boolean') st.notifications.sound = b.notifications.sound;
      if (typeof b.notifications.vibration === 'boolean') st.notifications.vibration = b.notifications.vibration;
    }
    if (b.appearance && ['light', 'dark', 'system'].indexOf(b.appearance.theme) >= 0) st.appearance.theme = b.appearance.theme;
    if (b.language !== undefined) st.language = String(b.language || 'ar').slice(0, 10);
    save();
    const blockedList = st.blocked.filter(ph => db.users[ph]).map(ph => { const u = db.users[ph]; return { phone: ph, name: nameForViewer(me.phone, ph), savedName: savedNameFor(me.phone, ph), ownName: userDisplayName(u, ph), avatar: canSee(u, me.phone, 'avatar') ? (u.avatar || '') : '' }; });
    sendJson(res, 200, { settings: pubSettings(me), user: pubUser(me, me.phone), blocked: blockedList, contactNames: pubContactNames(me) });
  });
  if (p === '/api/block' && req.method === 'POST') return readBody(req, b => {
    const phone = String(b.phone || '');
    if (!db.users[phone]) return sendJson(res, 400, { error: 'هذا الشخص غير مسجّل بعد' });
    if (phone === me.phone) return sendJson(res, 400, { error: 'لا يمكنك حظر نفسك' });
    const st = ensureSettings(me);
    const wantBlock = b.blocked !== false;
    if (wantBlock && st.blocked.indexOf(phone) < 0) st.blocked.push(phone);
    if (!wantBlock) st.blocked = st.blocked.filter(x => x !== phone);
    save();
    const blockedList = st.blocked.filter(ph => db.users[ph]).map(ph => { const u = db.users[ph]; return { phone: ph, name: nameForViewer(me.phone, ph), savedName: savedNameFor(me.phone, ph), ownName: userDisplayName(u, ph), avatar: canSee(u, me.phone, 'avatar') ? (u.avatar || '') : '' }; });
    sendJson(res, 200, { ok: true, blocked: wantBlock, settings: pubSettings(me), blockedList: blockedList });
  });
  if (p === '/api/account/change-pin' && req.method === 'POST') return readBody(req, b => {
    if (me.pinHash !== hashPin(me.phone, String(b.currentPin || ''))) return sendJson(res, 400, { error: 'الرمز السري الحالي غلط' });
    const np = String(b.newPin || '');
    if (!/^[0-9]{4}$/.test(np)) return sendJson(res, 400, { error: 'الرمز السري الجديد لازم يكون 4 أرقام' });
    me.pinHash = hashPin(me.phone, np);
    me.token = crypto.randomBytes(24).toString('hex');
    save();
    sendJson(res, 200, { ok: true, token: me.token });
  });
  if (p === '/api/account/delete' && req.method === 'POST') return readBody(req, b => {
    if (me.pinHash !== hashPin(me.phone, String(b.pin || ''))) return sendJson(res, 400, { error: 'الرمز السري غلط، لم يتم حذف الحساب' });
    const phone = me.phone;
    delete db.users[phone];
    db.messages = db.messages.filter(m => m.from !== phone && m.to !== phone);
    db.statuses = db.statuses.filter(x => x.from !== phone);
    db.calls = db.calls.filter(c => c.from !== phone && c.to !== phone);
    db.callLogs = db.callLogs.filter(c => c.from !== phone && c.to !== phone);
    db.groups.forEach(g => { g.members = g.members.filter(ph => ph !== phone); });
    db.groups = db.groups.filter(g => g.members.length > 0);
    Object.keys(db.typing).forEach(k => { if (k.indexOf(phone + '>') === 0) delete db.typing[k]; });
    Object.values(db.users).forEach(u => { delete ensureContactNames(u)[phone]; delete ensurePhoneBook(u).matched[phone]; });
    save();
    sendJson(res, 200, { ok: true, deleted: true });
  });
  if (p === '/api/gcall/start' && req.method === 'POST') return readBody(req, b => {
    expireGroupCalls();
    let members = [me.phone];
    let title = String(b.title || '').trim().slice(0, 80);
    if (b.group) {
      const g = db.groups.find(x => x.id === String(b.group));
      if (!g || g.members.indexOf(me.phone) < 0) return sendJson(res, 404, { error: 'المجموعة غير موجودة' });
      g.members.forEach(ph => { if (db.users[ph] && members.indexOf(ph) < 0) members.push(ph); });
      if (!title) title = g.name;
    }
    (Array.isArray(b.members) ? b.members : []).forEach(ph => { ph = String(ph); if (db.users[ph] && members.indexOf(ph) < 0 && !eitherBlocked(me.phone, ph)) members.push(ph); });
    members = members.filter(ph => ph === me.phone || !eitherBlocked(me.phone, ph));
    if (members.length < 2) return sendJson(res, 400, { error: 'اختر شخصًا واحدًا على الأقل للمكالمة الجماعية' });
    if (members.length > 6) return sendJson(res, 400, { error: 'المكالمة الجماعية لستة أشخاص كحد أقصى' });
    const c = { id: crypto.randomBytes(8).toString('hex'), host: me.phone, type: b.type === 'video' ? 'video' : 'voice', title: title, members: members, joined: {}, left: {}, signals: [], status: 'ringing', at: Date.now() };
    c.joined[me.phone] = Date.now();
    db.groupCalls.push(c);
    db.callLogs.push({ id: c.id + ':' + me.phone, from: me.phone, to: members[1], type: c.type, at: c.at, status: 'ringing', durationSec: 0, group: true, title: title || 'مكالمة جماعية' });
    members.slice(1).forEach(ph => db.callLogs.push({ id: c.id + ':' + ph, from: me.phone, to: ph, type: c.type, at: c.at, status: 'ringing', durationSec: 0, group: true, title: title || 'مكالمة جماعية' }));
    save();
    sendJson(res, 200, { call: pubGroupCall(c, me.phone) });
  });
  if (p === '/api/gcall/incoming') {
    expireGroupCalls();
    const c = db.groupCalls.filter(x => (x.status === 'ringing' || x.status === 'active') && x.members.indexOf(me.phone) >= 0 && x.host !== me.phone && !eitherBlocked(me.phone, x.host) && !(x.joined && x.joined[me.phone]) && !(x.left && x.left[me.phone]) && Date.now() - x.at < 120000).pop();
    if (!c) return sendJson(res, 200, { call: null });
    return sendJson(res, 200, { call: pubGroupCall(c, me.phone) });
  }
  if (p === '/api/gcall/join' && req.method === 'POST') return readBody(req, b => {
    expireGroupCalls();
    const c = db.groupCalls.find(x => x.id === b.id && x.members.indexOf(me.phone) >= 0);
    if (!c) return sendJson(res, 404, { error: 'المكالمة الجماعية غير موجودة' });
    if (c.status === 'ended') return sendJson(res, 400, { error: 'انتهت هذه المكالمة الجماعية' });
    if (c.host !== me.phone && eitherBlocked(me.phone, c.host)) return sendJson(res, 403, { error: 'لا يمكنك الانضمام لهذه المكالمة' });
    const joined = Object.keys(c.joined || {}).filter(ph => !(c.left && c.left[ph]));
    if (!c.joined[me.phone] && joined.length >= 6) return sendJson(res, 400, { error: 'المكالمة ممتلئة، ستة أشخاص كحد أقصى' });
    if (!c.joined) c.joined = {}; if (!c.left) c.left = {};
    c.joined[me.phone] = Date.now(); delete c.left[me.phone];
    c.status = 'active';
    const log = db.callLogs.find(x => x.id === c.id + ':' + me.phone);
    if (log) { log.status = 'completed'; log.answeredAt = Date.now(); }
    save();
    sendJson(res, 200, { call: pubGroupCall(c, me.phone) });
  });
  if (p === '/api/gcall/leave' && req.method === 'POST') return readBody(req, b => {
    const c = db.groupCalls.find(x => x.id === b.id && x.members.indexOf(me.phone) >= 0);
    if (!c) return sendJson(res, 404, { error: 'المكالمة الجماعية غير موجودة' });
    if (!c.left) c.left = {};
    c.left[me.phone] = Date.now();
    const log = db.callLogs.find(x => x.id === c.id + ':' + me.phone);
    if (log) { log.endedAt = Date.now(); if (log.answeredAt) log.durationSec = Math.max(0, Math.round((log.endedAt - log.answeredAt) / 1000)); if (log.status === 'ringing') log.status = 'rejected'; }
    const joined = Object.keys(c.joined || {}).filter(ph => !c.left[ph]);
    if (!joined.length) { c.status = 'ended'; c.endedAt = Date.now(); }
    save();
    sendJson(res, 200, { ok: true, status: c.status });
  });
  if (p === '/api/gcall/end' && req.method === 'POST') return readBody(req, b => {
    const c = db.groupCalls.find(x => x.id === b.id && x.host === me.phone);
    if (!c) return sendJson(res, 404, { error: 'المكالمة الجماعية غير موجودة أو لست من بدأها' });
    c.status = 'ended'; c.endedAt = Date.now();
    db.callLogs.forEach(log => { if (log.id.indexOf(c.id + ':') === 0) { log.endedAt = Date.now(); if (log.answeredAt) log.durationSec = Math.max(0, Math.round((log.endedAt - log.answeredAt) / 1000)); if (log.status === 'ringing') log.status = 'missed'; } });
    save();
    sendJson(res, 200, { ok: true, status: c.status });
  });
  if (p === '/api/gcall/signal' && req.method === 'POST') return readBody(req, b => {
    const c = db.groupCalls.find(x => x.id === b.id && x.members.indexOf(me.phone) >= 0);
    if (!c) return sendJson(res, 404, { error: 'المكالمة الجماعية غير موجودة' });
    const to = String(b.to || '');
    if (c.members.indexOf(to) < 0) return sendJson(res, 400, { error: 'المشارك غير موجود في هذه المكالمة' });
    if (['offer', 'answer', 'candidate'].indexOf(b.kind) < 0) return sendJson(res, 400, { error: 'إشارة مكالمة غير صالحة' });
    if (!c.signals) c.signals = [];
    const sig = { id: crypto.randomBytes(8).toString('hex'), from: me.phone, to: to, kind: b.kind, data: b.data || null, at: Date.now() };
    c.signals.push(sig);
    if (c.signals.length > 600) c.signals = c.signals.slice(-600);
    save();
    sendJson(res, 200, { ok: true, signalId: sig.id });
  });
  if (p === '/api/gcall/state') {
    expireGroupCalls();
    const c = db.groupCalls.find(x => x.id === u.searchParams.get('id') && x.members.indexOf(me.phone) >= 0);
    if (!c) return sendJson(res, 404, { error: 'المكالمة الجماعية غير موجودة' });
    return sendJson(res, 200, { call: pubGroupCall(c, me.phone) });
  }
  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('غير موجود');
});
server.listen(PORT, () => console.log('chat app on ' + PORT));

const PAGE = `<!DOCTYPE html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1">
<title>Berjawi App — الإصدار 7 (نسخة تجريبية)</title>
<link rel="manifest" href="/manifest.json"><link rel="icon" href="/icon-192.png"><link rel="apple-touch-icon" href="/apple-touch-icon.png"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="Berjawi App"><meta name="theme-color" content="#075e54">
<style>
*{box-sizing:border-box;font-family:system-ui,-apple-system,"Segoe UI",Tahoma,Arial,sans-serif;-webkit-tap-highlight-color:transparent}
body{margin:0;background:#d9dbd5;color:#111b21}
button{cursor:pointer;touch-action:manipulation;border:none;background:none;font-family:inherit;color:inherit}
input,textarea{font-family:inherit}
.hidden{display:none!important}
#toast{pointer-events:none;position:fixed;bottom:96px;right:16px;left:16px;background:#111b21;color:#fff;padding:13px 16px;border-radius:12px;text-align:center;z-index:120;display:none;font-size:15px;box-shadow:0 4px 18px rgba(0,0,0,.3)}
#errbar{pointer-events:none;position:fixed;top:0;right:0;left:0;background:#c62828;color:#fff;padding:12px;text-align:center;z-index:130;display:none;font-weight:700}
.wrap{max-width:520px;margin:0 auto;min-height:100vh;background:#fff;display:flex;flex-direction:column;position:relative;box-shadow:0 0 24px rgba(0,0,0,.15)}
.hdr{background:linear-gradient(135deg,#075e54,#128c7e);color:#fff;padding:13px 16px;display:flex;align-items:center;gap:12px;position:sticky;top:0;z-index:40}
.hdr h1{font-size:21px;margin:0;flex:1}
.hdr .sub{font-size:12px;opacity:.88}
.avatar{width:47px;height:47px;border-radius:50%;background:linear-gradient(135deg,#25d366,#128c7e);color:#fff;display:flex;align-items:center;justify-content:center;font-size:20px;font-weight:800;flex:none;position:relative}
.avatar.grp{background:linear-gradient(135deg,#7b5ea7,#5e35b1);font-size:22px}
.avatar.ring{box-shadow:0 0 0 2px #fff,0 0 0 4.5px #25d366}
.dot{position:absolute;bottom:1px;left:1px;width:12px;height:12px;border-radius:50%;background:#25d366;border:2px solid #fff}
.dot.off{background:#b0b0b0}
.searchbar{padding:10px 14px;background:#f0f2f5;display:flex;gap:9px;align-items:center}
.searchbar input{flex:1;padding:12px 16px;border-radius:24px;border:none;background:#fff;font-size:16px;outline:none;min-width:0}
.newgrp{background:#25d366;color:#fff;font-weight:800;padding:11px 14px;border-radius:24px;font-size:14px;flex:none;box-shadow:0 2px 8px rgba(37,211,102,.45)}
.contact{display:flex;gap:12px;padding:12px 16px;align-items:center;border-bottom:1px solid #f0f2f5;width:100%;text-align:right;background:#fff;cursor:pointer}
.contact:active{background:#f0f2f5}
.contact .main{flex:1;min-width:0}
.contact .nm{font-weight:700;font-size:17px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.contact .last{color:#667781;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px}
.contact .meta{text-align:left;flex:none}
.contact .tm{color:#667781;font-size:12px}
.contact .tm.unread-t{color:#25a244;font-weight:800}
.badge{background:#25d366;color:#fff;border-radius:12px;min-width:22px;height:22px;display:inline-flex;align-items:center;justify-content:center;font-size:12px;font-weight:800;padding:0 6px;margin-top:4px}
.typing{color:#25a244!important;font-size:14px}
.empty{text-align:center;color:#667781;padding:46px 24px;line-height:1.9}
.credit{text-align:center;color:#667781;font-size:13px;padding:16px}
.credit b{color:#075e54}
.login{padding:22px}
.login h2{text-align:center;margin:6px 0 2px;color:#075e54}
.login p{text-align:center;color:#667781;margin:4px 0 18px}
.tabs{display:flex;background:#f0f2f5;border-radius:14px;padding:4px;margin-bottom:16px}
.tabs button{flex:1;padding:12px;border-radius:11px;font-size:16px;font-weight:700;color:#667781}
.tabs button.on{background:#fff;color:#075e54;box-shadow:0 1px 4px rgba(0,0,0,.12)}
label{font-weight:700;display:block;margin:14px 0 7px}
.field{width:100%;padding:15px;border:1.5px solid #d9dee2;border-radius:14px;font-size:17px;outline:none;background:#fff}
.field:focus{border-color:#25d366}
.phonerow{display:flex;gap:9px}
.ccbtn{flex:1.1;padding:14px 10px;border:2px solid #25d366;background:#e7f8ee;border-radius:14px;font-size:16px;font-weight:800;color:#075e54}
.phonerow input{flex:1.4;min-width:0}
.bigbtn{width:100%;background:#25d366;color:#fff;padding:16px;border-radius:14px;font-size:18px;font-weight:800;margin-top:22px}
.bigbtn:disabled{opacity:.6}
.bigbtn.red{background:#e53935}
.bigbtn.grey{background:#f0f2f5;color:#075e54}
#homeview{flex:1;display:flex;flex-direction:column;padding-bottom:82px}
.panel{flex:1}
.panel h3.sec{margin:16px 16px 6px;color:#075e54;font-size:16px}
#tabbar{position:fixed;bottom:0;right:0;left:0;max-width:520px;margin:0 auto;background:#fff;border-top:1px solid #e3e6e8;display:flex;z-index:50;padding:6px 2px calc(6px + env(safe-area-inset-bottom));box-shadow:0 -3px 14px rgba(0,0,0,.08)}
.tabbtn{flex:1;display:flex;flex-direction:column;align-items:center;gap:2px;padding:6px 0 3px;color:#667781;font-size:12px;font-weight:700;position:relative;border-radius:12px}
.tabbtn .ic{font-size:22px;line-height:1.15}
.tabbtn.on{color:#075e54}
.tabbtn.on .ic{transform:scale(1.12)}
.tabbadge{position:absolute;top:0;inset-inline-start:calc(50% - 24px);background:#25d366;color:#fff;border-radius:11px;min-width:20px;height:20px;display:none;align-items:center;justify-content:center;font-size:11px;font-weight:800;padding:0 5px}
.rowbtns{display:flex;gap:6px;flex:none}
.roundbtn{width:42px;height:42px;border-radius:50%;background:#e7f8ee;color:#075e54;font-size:19px;display:flex;align-items:center;justify-content:center}
.roundbtn:active{background:#c9f2d8}
.callrow .dir{font-size:15px;font-weight:700}
.missed{color:#e53935!important}
.incall{color:#25a244}
#chatview{flex:1;display:flex;flex-direction:column;min-height:100vh;min-height:100dvh}
.chatbg{flex:1;background:#ece5dd;background-image:radial-gradient(rgba(7,94,84,.07) 1px,transparent 1.4px);background-size:22px 22px;padding:14px 12px;overflow-y:auto;display:flex;flex-direction:column;gap:8px}
.bubble{max-width:80%;padding:8px 11px 5px;border-radius:12px;font-size:16px;line-height:1.55;box-shadow:0 1px 1px rgba(0,0,0,.14);word-break:break-word;position:relative}
.bubble.me{background:#d9fdd3;align-self:flex-start;border-top-right-radius:2px}
.bubble.them{background:#fff;align-self:flex-end;border-top-left-radius:2px}
.sender{font-size:13px;font-weight:800;color:#7b5ea7;margin-bottom:2px}
.bubble img.msgimg{max-width:240px;width:100%;border-radius:9px;display:block;cursor:pointer}
.bubble audio{width:225px;max-width:62vw;height:40px;display:block}
.voicelab{font-size:13px;color:#54656f;margin-top:1px}
.bmeta{font-size:11px;color:#667781;text-align:left;margin-top:3px;direction:ltr;display:flex;gap:5px;align-items:center;justify-content:flex-end}
.ticks{font-size:13px;letter-spacing:-3px}
.ticks.read{color:#53bdeb}
.reactbtn{font-size:14px;opacity:.55;padding:0 2px;direction:rtl}
.reactions{margin-top:3px;display:flex;gap:4px;flex-wrap:wrap}
.reactions span{background:rgba(255,255,255,.75);border:1px solid #e0e0e0;border-radius:12px;padding:0 7px;font-size:13px;line-height:1.7}
.reactions span.mine{border-color:#25d366;background:#e7f8ee}
.composer{display:flex;gap:7px;padding:9px;background:#f0f2f5;align-items:center;position:sticky;bottom:0;z-index:30}
.composer input{flex:1;padding:14px 15px;border-radius:26px;border:none;font-size:16px;outline:none;background:#fff;min-width:0}
.sendbtn{width:50px;height:50px;border-radius:50%;background:#25d366;color:#fff;font-size:20px;flex:none;box-shadow:0 2px 8px rgba(37,211,102,.5)}
.compbtn{width:44px;height:44px;border-radius:50%;background:#fff;font-size:21px;flex:none;display:flex;align-items:center;justify-content:center}
.compbtn.rec{background:#e53935;color:#fff;animation:pulse 1s infinite}
#micBtn{touch-action:none;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none}
.sheet:not(.open),.overlay:not(.open),#callui:not(.open),#statusRec:not(.open){display:none!important;pointer-events:none!important}
#remoteVideo,#localVideo{pointer-events:none}
@keyframes pulse{0%{transform:scale(1)}50%{transform:scale(1.13)}100%{transform:scale(1)}}
#emojirrow{display:none;background:#fff;padding:10px 8px;border-top:1px solid #eee;flex-wrap:wrap;gap:2px}
#emojirrow.open{display:flex}
#emojirrow button{font-size:26px;padding:5px 7px;border-radius:10px}
#recbar{display:none;background:#fdecea;color:#b71c1c;padding:10px 16px;font-weight:800;align-items:center;gap:12px}
#recbar.open{display:flex}
#recbar button{color:#b71c1c;font-weight:800;font-size:15px}
.iconbtn{color:#fff;font-size:21px;padding:8px;border-radius:50%}
.iconbtn:active{background:rgba(255,255,255,.18)}
.backbtn{color:#fff;font-size:24px;padding:4px 8px}
.sheet{position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:70;display:none;align-items:flex-end}
.sheet.open{display:flex}
.sheetbox{background:#fff;width:100%;max-width:520px;margin:0 auto;border-radius:20px 20px 0 0;max-height:82vh;display:flex;flex-direction:column;padding:16px;overflow-y:auto}
.sheetbox h3{margin:2px 0 12px}
.sheetbox input[type=text],.sheetbox .sinput{padding:13px 16px;border:1.5px solid #d9dee2;border-radius:13px;font-size:16px;outline:none;width:100%}
.cclist{overflow-y:auto;margin-top:10px}
.ccitem{display:flex;width:100%;padding:13px 8px;font-size:16px;border-bottom:1px solid #f0f2f5;text-align:right;gap:10px;align-items:center;background:#fff}
.ccitem .code{margin-right:auto;color:#667781;direction:ltr}
.memberitem{display:flex;gap:12px;padding:11px 6px;align-items:center;border-bottom:1px solid #f0f2f5;cursor:pointer}
.memberitem input{width:22px;height:22px;accent-color:#25d366;margin-inline-start:auto}
#reactsheet{align-items:center;justify-content:center}
.reactbox{background:#fff;border-radius:22px;padding:14px 18px;display:flex;gap:8px;box-shadow:0 10px 34px rgba(0,0,0,.3)}
.reactbox button{font-size:34px;padding:4px;border-radius:50%}
.reactbox button:active{background:#e7f8ee;transform:scale(1.2)}
.overlay{position:fixed;inset:0;background:rgba(0,0,0,.92);z-index:90;display:none;flex-direction:column;align-items:center;justify-content:center;padding:22px;color:#fff}
.overlay.open{display:flex}
.overlay img{max-width:100%;max-height:82vh;border-radius:12px}
.overlay .closeov{position:absolute;top:16px;inset-inline-start:16px;color:#fff;font-size:28px;padding:8px}
#statusViewText{font-size:29px;font-weight:800;text-align:center;line-height:1.7;max-width:440px;word-break:break-word}
.statuspost{padding:14px 16px;background:#f7f9f7;border-bottom:8px solid #f0f2f5}
.statuspost textarea{width:100%;padding:13px 15px;border:1.5px solid #d9dee2;border-radius:14px;font-size:16px;outline:none;resize:none;background:#fff}
.profilebox{padding:26px 22px;text-align:center}
.profilebox .avatar{width:104px;height:104px;font-size:48px;margin:0 auto 12px}
.profilebox .phone{direction:ltr;color:#667781;font-size:17px;margin-top:3px}
.delbtn{color:#e53935;font-size:14px;font-weight:800;padding:8px;flex:none}
#callui{position:fixed;inset:0;background:#0b2e2a;color:#fff;z-index:100;display:none;flex-direction:column;align-items:center;padding:28px 18px}
#callui.open{display:flex}
#remoteVideo{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;background:#0b2e2a}
#localVideo{position:absolute;bottom:120px;left:16px;width:104px;height:140px;object-fit:cover;border-radius:14px;border:2px solid #fff;z-index:3;background:#000}
.callinfo{position:relative;z-index:2;text-align:center;margin-top:36px;text-shadow:0 1px 6px rgba(0,0,0,.6)}
.callinfo .avatar{width:96px;height:96px;font-size:42px;margin:0 auto 12px}
.callinfo h2{margin:4px 0;font-size:27px}
.callbtns{position:relative;z-index:2;margin-top:auto;display:flex;gap:18px;align-items:center;padding-bottom:26px}
.cbtn{width:62px;height:62px;border-radius:50%;background:rgba(255,255,255,.2);color:#fff;font-size:25px;display:flex;align-items:center;justify-content:center}
.cbtn.off{background:#fff;color:#111}
.cbtn.end{background:#e53935;width:70px;height:70px}
.cbtn.accept{background:#25d366;width:70px;height:70px}
.cbtnlab{text-align:center;font-size:12px;margin-top:6px}
.avatar img{width:100%;height:100%;object-fit:cover;border-radius:50%;display:block}
.avatar .dot{z-index:2}
.sender img{width:20px;height:20px;border-radius:50%;object-fit:cover;vertical-align:-5px;margin-inline-end:5px}
.statusbtns{display:flex;gap:9px;margin-top:12px}
.statusbtns button{flex:1;padding:13px 6px;border-radius:13px;background:#e7f8ee;color:#075e54;font-weight:800;font-size:15px}
.statusbtns button:active{background:#c9f2d8}
#statusProgressWrap{position:absolute;top:14px;right:16px;left:16px;height:4px;background:rgba(255,255,255,.35);border-radius:4px;overflow:hidden;z-index:5}
#statusProgress{height:100%;width:0;background:#25d366;border-radius:4px}
#statusViewMedia{max-width:100%;max-height:76vh;border-radius:12px;display:none}
#statusMuteBtn{position:absolute;bottom:26px;inset-inline-end:20px;background:rgba(255,255,255,.2);color:#fff;border-radius:24px;padding:10px 18px;font-weight:800;display:none;z-index:5}
#statusRec{position:fixed;inset:0;background:#000;z-index:110;display:none;flex-direction:column}
#statusRec.open{display:flex}
#statusRecVideo{flex:1;width:100%;object-fit:cover;background:#000;min-height:0}
#statusRecBar{padding:16px;display:flex;gap:12px;align-items:center;justify-content:center;background:#0b2e2a;color:#fff}
#statusRecBar button{padding:13px 22px;border-radius:26px;font-weight:800;font-size:16px}
#gcTiles{position:absolute;inset:0;display:none;grid-template-columns:1fr 1fr;gap:8px;padding:86px 10px 150px;overflow-y:auto;align-content:start}
#gcTiles.open{display:grid}
.gctile{position:relative;background:#123f38;border-radius:16px;overflow:hidden;aspect-ratio:3/4;display:flex;align-items:center;justify-content:center}
.gctile video{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;background:#123f38}
.gctile .avatar{width:74px;height:74px;font-size:32px}
.gctile .gname{position:absolute;bottom:8px;inset-inline-start:10px;background:rgba(0,0,0,.55);color:#fff;padding:3px 10px;border-radius:12px;font-size:13px;font-weight:700;z-index:2}
#callui.gc .callinfo{margin-top:6px}
#callui.gc #callAvatar{display:none}
.setsec{background:#fff;border-top:8px solid #f0f2f5;padding:16px}
.setsec h3{margin:2px 0 6px;color:#075e54;font-size:18px}
.setsec .hint{color:#667781;font-size:13px;line-height:1.7;margin-bottom:8px}
.setrow{display:flex;align-items:center;gap:12px;padding:12px 0;border-bottom:1px solid #f0f2f5}
.setrow .lab{flex:1;font-weight:700}
.setrow .sub2{color:#667781;font-size:13px;font-weight:400;margin-top:2px;line-height:1.6}
.setrow select{padding:11px 10px;border:1.5px solid #d9dee2;border-radius:12px;font-size:15px;background:#fff;font-family:inherit;max-width:46%}
.setrow input[type=checkbox]{width:26px;height:26px;accent-color:#25d366;flex:none}
.mediabtns{display:flex;gap:9px;flex-wrap:wrap;margin:10px 0}
.mediabtns button{flex:1;min-width:138px;padding:13px 8px;border-radius:13px;background:#e7f8ee;color:#075e54;font-weight:800;font-size:15px}
.mediabtns button:active{background:#c9f2d8}
.permline{display:flex;align-items:center;gap:10px;padding:10px 0;border-bottom:1px solid #f0f2f5;font-weight:700}
.permline .permval{margin-inline-start:auto;font-weight:800}
.mediasel{width:100%;padding:12px;border:1.5px solid #d9dee2;border-radius:12px;font-size:15px;background:#fff;font-family:inherit}
#camPreview{width:100%;max-height:320px;object-fit:cover;border-radius:14px;background:#000;display:none;margin-top:10px}
#micLevelWrap{height:18px;background:#f0f2f5;border-radius:10px;overflow:hidden;margin-top:10px}
#micLevelBar{height:100%;width:0;background:linear-gradient(90deg,#25d366,#ffc107,#e53935);transition:width .08s}
body.dark{background:#0b141a;color:#e9edef}
body.dark .wrap,body.dark .contact,body.dark .setsec,body.dark .sheetbox,body.dark #tabbar,body.dark .ccitem{background:#111b21;color:#e9edef}
body.dark .contact{border-bottom-color:#222d34}
body.dark .setsec{border-top-color:#0b141a}
body.dark .setrow{border-bottom-color:#222d34}
body.dark .setsec h3,body.dark .panel h3.sec{color:#25d366}
body.dark .field,body.dark .setrow select,body.dark .sheetbox input[type=text],body.dark .sheetbox .sinput,body.dark .statuspost textarea{background:#1f2c34;color:#e9edef;border-color:#2a3942}
body.dark .searchbar,body.dark .composer,body.dark .tabs,body.dark .statuspost{background:#1f2c34}
body.dark .searchbar input,body.dark .composer input,body.dark .compbtn{background:#2a3942;color:#e9edef}
body.dark .chatbg{background:#0b141a}
body.dark .bubble.them{background:#1f2c34;color:#e9edef}
body.dark .bubble.me{background:#005c4b;color:#e9edef}
body.dark .bigbtn.grey{background:#1f2c34;color:#e9edef}
body.dark .statusbtns button{background:#1f2c34;color:#25d366}
body.dark .empty,body.dark .credit,body.dark .setsec .hint,body.dark .setrow .sub2{color:#8696a0}
body.dark #emojirrow{background:#111b21}
body.dark .memberitem{border-bottom-color:#222d34}
body.dark .mediabtns button{background:#1f2c34;color:#25d366}
body.dark .mediasel{background:#1f2c34;color:#e9edef;border-color:#2a3942}
body.dark .permline{border-bottom-color:#222d34}
body.dark #micLevelWrap{background:#1f2c34}

.syncbox{padding:14px 16px 6px;background:#f7f9f7;border-bottom:8px solid #f0f2f5}
.syncbtns{display:flex;gap:9px;flex-wrap:wrap}
.syncbtns button{flex:1;min-width:150px;padding:14px 8px;border-radius:14px;font-weight:800;font-size:15px}
#syncContactsBtn{background:#25d366;color:#fff;box-shadow:0 2px 8px rgba(37,211,102,.45)}
#syncContactsBtn:disabled{opacity:.6}
#addByNumberBtn{background:#e7f8ee;color:#075e54}
.privnote{color:#667781;font-size:13px;line-height:1.75;margin-top:10px}
#syncStatus{color:#075e54;font-size:13px;font-weight:700;margin-top:6px;line-height:1.7}
#syncHelp{background:#fff8e1;border:1px solid #ffe082;border-radius:13px;padding:12px 14px;line-height:1.85;font-size:14px;margin-top:10px}
.addform{margin-top:12px;background:#fff;border:1.5px solid #d9dee2;border-radius:15px;padding:14px}
.addform label{margin-top:10px}
.addform label:first-child{margin-top:0}
#addResult{margin-top:10px;line-height:1.8;font-size:14px}
.chip{display:inline-block;background:#e7f8ee;color:#075e54;border-radius:11px;padding:1px 8px;font-size:11px;font-weight:800;vertical-align:2px;margin-inline-start:6px}
.invitebtn{background:#25d366;color:#fff;font-weight:800;padding:11px 20px;border-radius:22px;font-size:15px;flex:none;box-shadow:0 2px 8px rgba(37,211,102,.4)}
.contact .rowbtns{flex-wrap:wrap;justify-content:flex-end;max-width:104px}
.contact .rowbtns .roundbtn{width:38px;height:38px;font-size:17px}
.secempty{color:#667781;padding:14px 16px 20px;line-height:1.85;font-size:14px}
body.dark .syncbox{background:#111b21;border-bottom-color:#0b141a}
body.dark #addByNumberBtn{background:#1f2c34;color:#25d366}
body.dark .privnote,body.dark .secempty{color:#8696a0}
body.dark #syncStatus{color:#25d366}
body.dark #syncHelp{background:#2a2410;border-color:#5c4d12;color:#e9edef}
body.dark .addform{background:#1f2c34;border-color:#2a3942}
body.dark .chip{background:#1f2c34;color:#25d366}
</style></head><body>
<div id="errbar"></div><div id="toast"></div>
<div class="wrap">
<div id="authview">
<div class="hdr"><img src="/icon-192.png" alt="" style="width:42px;height:42px;border-radius:11px"><h1>Berjawi App</h1><span class="sub">الإصدار 7 — نسخة تجريبية</span></div>
<div class="login">
<img src="/icon-192.png" alt="Berjawi App" style="width:96px;height:96px;border-radius:24px;display:block;margin:18px auto 8px"><h2>أهلًا بك في Berjawi App — برجاوي</h2>
<p>محادثات ومجموعات وحالة ومكالمات صوت وفيديو — الإصدار 7<br>التسجيل برقم الهاتف فقط، والاسم اختياري وتقدر تضيفه لاحقًا من الإعدادات</p>
<div class="tabs"><button type="button" id="tabNew" class="on" onclick="setTab(1)">حساب جديد</button><button type="button" id="tabLogin" onclick="setTab(0)">تسجيل دخول</button></div>
<label>رقم الهاتف</label>
<div class="phonerow"><button type="button" class="ccbtn" id="ccBtn" onclick="openCc('auth')">🇱🇧 لبنان +961 ▾</button><input class="field" id="inPhone" inputmode="tel" placeholder="رقمك بدون الصفر"></div>
<label>رمز سري من 4 أرقام</label><input class="field" id="inPin" inputmode="numeric" maxlength="4" type="password" placeholder="••••">
<button type="button" class="bigbtn" id="authBtn" onclick="doAuth()">إنشاء الحساب</button>
<div class="credit">Berjawi App — الإصدار 7<br>صُمّم هذا التطبيق على يد <b>أحمد برجاوي</b><br>المكالمات تحتاج رابطًا آمنًا HTTPS وإذن الكاميرا والميكروفون</div>
</div></div>
<div id="homeview" class="hidden">
<div class="hdr"><img src="/icon-192.png" alt="" style="width:40px;height:40px;border-radius:10px"><div style="flex:1;min-width:0"><h1 style="font-size:19px">Berjawi App</h1><div class="sub" id="myInfo"></div></div><div class="avatar" id="myAvatar" style="width:40px;height:40px;font-size:17px">؟</div></div>
<div class="panel" id="panel-chats">
<div class="searchbar"><input id="searchIn" placeholder="ابحث في المحادثات…" oninput="renderChats()"><button type="button" class="newgrp" onclick="openGroupSheet()">＋ مجموعة</button></div>
<div id="chatsList"></div>
</div>
<div class="panel hidden" id="panel-calls">
<h3 class="sec">سجل المكالمات</h3>
<div id="callsList"></div>
</div>
<div class="panel hidden" id="panel-contacts">
<div class="searchbar"><input id="contactSearch" placeholder="ابحث عن شخص أو رقم…" oninput="renderContactsTab()"><button type="button" class="newgrp" onclick="openGCallSheet()">📞 جماعية</button></div>
<div class="syncbox">
<div class="syncbtns"><button type="button" id="syncContactsBtn" onclick="syncPhoneContacts()">📱 مزامنة جهات اتصال الهاتف</button><button type="button" id="addByNumberBtn" onclick="toggleAddByNumber()">➕ إضافة برقم</button></div>
<div class="privnote">🔒 خصوصيتك: أرقام جهات اتصالك تُرسل فقط للمطابقة — لنعرف مين منهم مسجّل في Berjawi App ومين تدعوه. الأسماء والأرقام المطابَقة تُحفظ في حسابك أنت فقط وتظهر عندك أنت فقط، وما حدا غيرك بيشوفها.</div>
<div id="syncStatus"></div>
<div id="syncHelp" class="hidden">⚠️ <b>رابط الويب ما بيقدر يقرأ جهات اتصال هاتفك.</b><br>المتصفح ما بيسمح لأي موقع يوصل لأسماء وأرقام هاتفك. لمزامنة جهات اتصالك مثل واتساب، افتح <b>تطبيق Berjawi App المثبّت على أندرويد</b> واضغط «مزامنة جهات اتصال الهاتف» من هناك واسمح بإذن جهات الاتصال.<br>أو من هون: اضغط «➕ إضافة برقم» وأضف أي شخص برقمه يدويًا.</div>
<div id="addForm" class="addform hidden">
<label>إضافة برقم — اختر البلد واكتب الرقم</label>
<div class="phonerow"><button type="button" class="ccbtn" id="addCcBtn" onclick="openCc('add')">🇱🇧 لبنان +961 ▾</button><input class="field" id="addPhoneIn" inputmode="tel" placeholder="الرقم بدون الصفر"></div>
<label>الاسم (اختياري — بيظهر عندك أنت بس)</label><input class="field" id="addNameIn" maxlength="60" placeholder="مثال: أبو علي">
<button type="button" class="bigbtn" id="addSubmitBtn" style="padding:14px" onclick="submitAddByNumber()">إضافة / التحقق من الرقم ✓</button>
<div id="addResult"></div>
</div>
</div>
<div id="contactsList"></div>
</div>
<div class="panel hidden" id="panel-status">
<div class="statuspost">
<label style="margin-top:0">حالتي — تظهر للجميع 24 ساعة</label>
<textarea id="statusIn" rows="2" maxlength="300" placeholder="اكتب حالتك… مثال: الحمد لله على كل حال 🌿"></textarea>
<button type="button" class="bigbtn" style="margin-top:12px;padding:13px" onclick="postStatus()">نشر الحالة النصية</button>
<div class="statusbtns"><button type="button" onclick="pickStatusPhoto()">📷 حالة صورة</button><button type="button" onclick="pickStatusVideo()">🎥 حالة فيديو</button><button type="button" onclick="recordStatusVideo()">🔴 تصوير فيديو</button></div>
<div style="color:#667781;font-size:13px;margin-top:9px">فيديو الحالة حتى 3 دقائق، وكل الحالات تختفي بعد 24 ساعة.</div>
<input type="file" id="statusPhotoFile" accept="image/*" class="hidden" onchange="handleStatusPhoto(this)">
<input type="file" id="statusVideoFile" accept="video/*" class="hidden" onchange="handleStatusVideo(this)">
<div id="myStatus"></div>
</div>
<h3 class="sec">حالات الأصدقاء</h3>
<div id="statusList"></div>
</div>
<div class="panel hidden" id="panel-profile">
<div class="profilebox" style="padding-bottom:8px">
<div class="avatar" id="profAvatar">؟</div>
<div class="statusbtns" style="max-width:360px;margin:12px auto 4px"><button type="button" onclick="pickAvatar()">📷 تغيير الصورة الشخصية</button><button type="button" id="removeAvatarBtn" onclick="removeAvatar()">حذف الصورة</button></div>
<input type="file" id="avatarFile" accept="image/*" class="hidden" onchange="handleAvatar(this)">
<h2 id="profName" style="margin:4px 0"></h2>
<div class="phone" id="profPhone"></div>
<div id="profAbout" style="color:#667781;margin-top:4px"></div>
</div>
<div class="setsec"><h3>👤 الملف الشخصي</h3>
<label>الاسم (اختياري)</label><input class="field" id="profNameIn" placeholder="اتركه فارغًا ليظهر رقم هاتفك بدل الاسم">
<div class="hint">إذا تركت الاسم فارغًا، سيظهر رقم هاتفك للآخرين بدل الاسم.</div>
<label>نبذة عني (تظهر للآخرين حسب الخصوصية)</label><input class="field" id="profAboutIn" maxlength="140" placeholder="مثال: الحمد لله 🌿">
<button type="button" class="bigbtn" style="padding:14px" onclick="saveProfile()">حفظ الملف الشخصي</button>
<button type="button" class="bigbtn grey" style="padding:14px;margin-top:12px" onclick="switchTab('status')">📸 حالتي</button>
</div>
<div class="setsec" id="camMicSec"><h3>🎥 إعدادات الكاميرا والميكروفون</h3>
<div class="hint">من هنا تقدر تسمح بالميكروفون أو الكاميرا كل واحد لوحده، وتجرّبهم، وتختار الجهاز اللي بدك ياه للمكالمات والرسائل الصوتية وتصوير الحالة.</div>
<div class="permline"><span>🎤 إذن الميكروفون</span><span class="permval" id="permMicStatus">جارٍ التحقق…</span></div>
<div class="permline"><span>🎥 إذن الكاميرا</span><span class="permval" id="permCamStatus">جارٍ التحقق…</span></div>
<div class="mediabtns"><button type="button" onclick="requestSinglePermission('mic')">🎤 السماح بالميكروفون</button><button type="button" onclick="requestSinglePermission('cam')">🎥 السماح بالكاميرا</button></div>
<div class="mediabtns"><button type="button" onclick="refreshPermStatus();toast('تم تحديث حالة الأذونات ↻')">↻ حاول من جديد — تحديث حالة الأذونات</button></div>
<div class="hint" id="permGuide" style="font-size:14px;color:inherit"></div>
<div class="hint" style="font-size:14px;color:inherit">
<b>إذا ضلّ الإذن محظورًا، في طبقتين لازم تفعّلهم الاثنين:</b><br>
<b>1) إذن الموقع لهذا الرابط:</b> إذا فتحت التطبيق من Chrome، اضغط على أيقونة القفل 🔒 جنب الرابط فوق ← الأذونات ← فعّل الميكروفون والكاميرا لهذا الموقع. إذا كان محظورًا هنا، المتصفح ما رح يطلب الإذن من جديد حتى تفعّله من هناك.<br>
<b>2) إذن تطبيق الهاتف:</b> من إعدادات الهاتف ← التطبيقات ← Chrome (أو Berjawi App إذا مثبت عندك) ← الأذونات ← فعّل الميكروفون والكاميرا.<br>
بعد ما تفعّلهم، ارجع لهون واضغط «حاول من جديد» ثم زر السماح.
</div>
<label>🎤 الميكروفون المستخدم</label>
<select class="mediasel" id="micDeviceSel" onchange="saveMediaPrefsFromUI()"><option value="">الافتراضي (حسب الهاتف)</option></select>
<label>🎥 الكاميرا المستخدمة</label>
<select class="mediasel" id="camDeviceSel" onchange="saveMediaPrefsFromUI()"><option value="">الافتراضية (حسب الهاتف)</option></select>
<div class="hint">أسماء الأجهزة بتظهر بعد ما تسمح بالإذن. اختيارك بينحفظ على هذا الهاتف وبيُستخدم في المكالمات الفردية والجماعية والرسائل الصوتية وتصوير فيديو الحالة.</div>
<div class="setrow"><div class="lab">إلغاء الصدى (echoCancellation)<div class="sub2">يخفف صدى صوتك عند الطرف الثاني</div></div><input type="checkbox" id="echoCancel" onchange="saveMediaPrefsFromUI()"></div>
<div class="setrow"><div class="lab">تقليل الضوضاء (noiseSuppression)<div class="sub2">يخفف أصوات الخلفية حولك</div></div><input type="checkbox" id="noiseSuppress" onchange="saveMediaPrefsFromUI()"></div>
<label>تجربة الكاميرا والميكروفون</label>
<div class="mediabtns"><button type="button" id="camPreviewBtn" onclick="toggleCamPreview()">🎥 بدء معاينة الكاميرا</button><button type="button" id="micTestBtn" onclick="toggleMicTest()">🎤 بدء تجربة الميكروفون</button></div>
<video id="camPreview" autoplay playsinline muted></video>
<div id="micLevelWrap"><div id="micLevelBar"></div></div>
<div class="hint" id="micLevelText">مستوى صوت الميكروفون: —</div>
<div class="hint" id="mediaTestStatus" style="font-size:14px;color:inherit"></div>
</div>
<div class="setsec"><h3>🔒 الخصوصية</h3>
<div class="hint">«جهات الاتصال» تعني من هم في جهات اتصال هاتفك المزامَنة، أو تبادلت معهم رسائل، أو تشاركهم مجموعة.</div>
<div class="setrow"><div class="lab">آخر ظهور<div class="sub2">من يقدر يشوف آخر وقت كنت فيه بالتطبيق</div></div><select id="privLastSeen" onchange="savePrivacy()"><option value="everyone">الكل</option><option value="contacts">جهات الاتصال</option><option value="nobody">لا أحد</option></select></div>
<div class="setrow"><div class="lab">متصل الآن<div class="sub2">من يقدر يشوف إنك متصل الآن</div></div><select id="privOnline" onchange="savePrivacy()"><option value="everyone">الكل</option><option value="contacts">جهات الاتصال</option><option value="nobody">لا أحد</option></select></div>
<div class="setrow"><div class="lab">الصورة الشخصية والنبذة</div><select id="privAvatar" onchange="savePrivacy()"><option value="everyone">الكل</option><option value="contacts">جهات الاتصال</option><option value="nobody">لا أحد</option></select></div>
<div class="setrow"><div class="lab">الحالة<div class="sub2">من يقدر يشوف حالتك</div></div><select id="privStatus" onchange="savePrivacy()"><option value="everyone">الكل</option><option value="contacts">جهات الاتصال</option><option value="nobody">لا أحد</option></select></div>
<div class="setrow"><div class="lab">علامات القراءة ✓✓ الزرقاء<div class="sub2">إذا أوقفتها، لن يرى الآخرون أنك قرأت رسائلهم ولن ترى أنت قراءتهم لرسائلك</div></div><input type="checkbox" id="privRead" onchange="savePrivacy()"></div>
<label>🚫 المحظورون</label>
<div class="hint">المحظور لا يقدر يراسلك ولا يتصل فيك، ولا يشوف صورتك ولا حالتك ولا آخر ظهورك. تقدر تحظر أي شخص من داخل محادثته (زر ⋮ فوق).</div>
<div id="blockedList"></div>
</div>
<div class="setsec"><h3>👤 الحساب</h3>
<div class="setrow"><div class="lab">رقم الهاتف</div><div id="accPhone" style="direction:ltr;font-weight:800"></div></div>
<label>تغيير الرمز السري — الرمز الحالي</label><input class="field" id="pinCur" inputmode="numeric" maxlength="4" type="password" placeholder="••••">
<label>الرمز السري الجديد (4 أرقام)</label><input class="field" id="pinNew" inputmode="numeric" maxlength="4" type="password" placeholder="••••">
<button type="button" class="bigbtn" style="padding:14px" onclick="changePin()">تغيير الرمز السري</button>
<label style="color:#e53935">حذف الحساب نهائيًا</label>
<div class="hint">بينحذف حسابك ورسائلك وحالاتك. اكتب رمزك السري للتأكيد.</div>
<input class="field" id="pinDel" inputmode="numeric" maxlength="4" type="password" placeholder="رمزك السري">
<button type="button" class="bigbtn red" style="padding:14px" onclick="deleteAccount()">حذف حسابي نهائيًا</button>
</div>
<div class="setsec"><h3>🔔 الإشعارات</h3>
<div class="setrow"><div class="lab">صوت التنبيه<div class="sub2">صوت عند وصول رسالة أو مكالمة والتطبيق مفتوح</div></div><input type="checkbox" id="notifSound" onchange="saveNotifs()"></div>
<div class="setrow"><div class="lab">الاهتزاز<div class="sub2">اهتزاز الهاتف عند المكالمات الواردة</div></div><input type="checkbox" id="notifVib" onchange="saveNotifs()"></div>
</div>
<div class="setsec"><h3>🎨 المظهر</h3>
<div class="setrow"><div class="lab">الوضع</div><select id="themeSel" onchange="saveTheme()"><option value="light">فاتح ☀️</option><option value="dark">داكن 🌙</option><option value="system">حسب النظام</option></select></div>
</div>
<div class="setsec"><h3>🌐 اللغة</h3>
<div class="setrow"><div class="lab">لغة التطبيق</div><select id="langSel" onchange="saveLang()"><option value="ar">العربية</option></select></div>
<div class="hint">العربية هي اللغة المتوفرة حاليًا في النسخة التجريبية، ولغات أخرى جاية لاحقًا.</div>
</div>
<div class="setsec"><h3>❓ المساعدة</h3>
<div class="hint" style="font-size:15px;color:inherit">
• <b>الرسالة الصوتية:</b> اضغط مطولًا على 🎤 وتكلم ثم اتركه للإرسال، أو انقر مرة للتسجيل وانقر ⏹ للإرسال.<br>
• <b>إذا ما اشتغل الميكروفون أو الكاميرا:</b> روح على «الإعدادات ← إعدادات الكاميرا والميكروفون» تحت، وجرّب أزرار السماح والمعاينة هناك. وتذكّر إنو في طبقتين للإذن: إذن الموقع لهذا الرابط من المتصفح، وإذن تطبيق الهاتف (Chrome أو Berjawi App) من إعدادات الهاتف ← التطبيقات ← الأذونات.<br>
• <b>المكالمات</b> تحتاج إنترنت ورابطًا آمنًا HTTPS، والطرف الثاني لازم يكون مسجّلًا بنفس الرابط.<br>
• <b>جهات الاتصال:</b> من تطبيق أندرويد المثبّت اضغط «مزامنة جهات اتصال الهاتف» لتشوف مين من أسماء هاتفك مسجّل ومين تدعوه. رابط الويب ما بيقدر يقرأ جهات اتصال الهاتف، فاستخدم «إضافة برقم» من هون.<br>• <b>الحظر:</b> افتح محادثة الشخص واضغط ⋮ فوق ← حظر.<br>
• النسخة تجريبية: الحسابات ممكن تنمسح عند تحديث الخادم المجاني، سجّل من جديد بنفس رقمك.
</div>
</div>
<div class="setsec"><h3>ℹ️ حول التطبيق</h3>
<div class="hint" style="font-size:15px;color:inherit;text-align:center">
<img src="/icon-192.png" alt="" style="width:72px;height:72px;border-radius:18px;display:block;margin:6px auto"><b>Berjawi App</b> — الإصدار 7 (تجريبي)<br>
محادثات ومجموعات وحالة ومكالمات صوت وفيديو<br>
التسجيل برقم الهاتف فقط، مع مزامنة جهات اتصال الهاتف وإعدادات كاميرا وميكروفون داخل التطبيق<br>
صُمّم هذا التطبيق على يد <b>أحمد برجاوي</b>
</div>
<button type="button" class="bigbtn red" style="padding:14px" onclick="logout()">تسجيل الخروج ⎋</button>
</div>
</div>
<div class="credit">Berjawi App — الإصدار 7<br>صُمّم هذا التطبيق على يد <b>أحمد برجاوي</b></div>
<div id="tabbar">
<button type="button" class="tabbtn on" id="tabbtn-chats" onclick="switchTab('chats')"><span class="tabbadge" id="badge-chats"></span><span class="ic">💬</span>المحادثات</button>
<button type="button" class="tabbtn" id="tabbtn-calls" onclick="switchTab('calls')"><span class="tabbadge" id="badge-calls"></span><span class="ic">📞</span>المكالمات</button>
<button type="button" class="tabbtn" id="tabbtn-contacts" onclick="switchTab('contacts')"><span class="tabbadge" id="badge-contacts"></span><span class="ic">👥</span>جهات الاتصال</button>
<button type="button" class="tabbtn" id="tabbtn-status" onclick="switchTab('status')"><span class="tabbadge" id="badge-status"></span><span class="ic">⭕</span>الحالة</button>
<button type="button" class="tabbtn" id="tabbtn-profile" onclick="switchTab('profile')"><span class="tabbadge" id="badge-profile"></span><span class="ic">⚙️</span>الإعدادات</button>
</div>
</div>
<div id="chatview" class="hidden">
<div class="hdr"><button type="button" class="backbtn" onclick="closeChat()">→</button><div class="avatar" id="chatAvatar" onclick="headerNameTap()" title="حفظ الاسم" style="cursor:pointer">؟</div><div style="flex:1;min-width:0;cursor:pointer" onclick="headerNameTap()" title="حفظ الاسم"><div id="chatName" style="font-weight:800;font-size:17px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis"></div><div class="sub" id="chatStatus" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis"></div></div>
<span id="hdrCallBtns"><button type="button" class="iconbtn" onclick="startCall('video')" title="مكالمة فيديو">🎥</button><button type="button" class="iconbtn" onclick="startCall('voice')" title="مكالمة صوتية">📞</button><button type="button" class="iconbtn" onclick="openChatMenu()" title="خيارات المحادثة">⋮</button></span></div>
<div class="chatbg" id="msgs"></div>
<div id="recbar"><span>🔴 جارٍ التسجيل <span id="recTimer">0:00</span> — اترك الزر للإرسال أو انقر ⏹</span><button type="button" onclick="stopRecord(true)" style="margin-inline-start:auto">إرسال ✓</button><button type="button" onclick="stopRecord(false)">إلغاء ✕</button></div>
<div id="emojirrow"></div>
<div class="composer">
<button type="button" class="compbtn" onclick="toggleEmoji()" title="إيموجي">😊</button>
<button type="button" class="compbtn" onclick="pickImage()" title="صورة">📷</button>
<input id="msgIn" placeholder="اكتب رسالة…" oninput="onTyping()" onkeydown="if(event.key==='Enter')sendMsg()">
<button type="button" class="compbtn" id="micBtn" title="اضغط مطولًا أو انقر للتسجيل" aria-label="تسجيل رسالة صوتية">🎤</button>
<button type="button" class="sendbtn" onclick="sendMsg()" title="إرسال">➤</button>
</div>
<input type="file" id="imgFile" accept="image/*" class="hidden" onchange="handleImage(this)">
</div>
</div>
<div class="sheet" id="savenamesheet" onclick="if(event.target===this)closeSaveName()"><div class="sheetbox"><h3>💾 حفظ الاسم</h3><div id="saveNameHint" style="color:#667781;line-height:1.8;margin-bottom:8px"></div><input type="text" id="saveNameIn" maxlength="60" placeholder="الاسم اللي بدك تشوفه أنت بس… مثال: أبو علي"><div style="color:#667781;margin-top:8px;line-height:1.8;font-size:14px">هذا الاسم بيظهر عندك أنت بس، وما بيغيّر اسم الشخص عند غيرك. إذا مسحته، بيرجع يظهر اسمه اللي حاطه هو بنفسه أو رقم هاتفه.</div><button type="button" class="bigbtn" onclick="submitSaveName(false)">💾 حفظ الاسم</button><button type="button" class="bigbtn grey" style="margin-top:10px" onclick="submitSaveName(true)">مسح الاسم المحفوظ</button><button type="button" class="bigbtn grey" style="margin-top:10px" onclick="closeSaveName()">إلغاء</button></div></div>
<div class="sheet" id="chatmenusheet" onclick="if(event.target===this)closeChatMenu()"><div class="sheetbox"><h3 id="chatMenuTitle">خيارات المحادثة</h3><div id="chatMenuBody"></div><button type="button" class="bigbtn grey" style="margin-top:10px" onclick="closeChatMenu()">إلغاء</button></div></div>
<div class="sheet" id="ccsheet" onclick="if(event.target===this)closeCc()"><div class="sheetbox"><h3>اختر البلد</h3><input type="text" id="ccSearch" placeholder="ابحث عن بلد… مثال: ألمانيا أو 49" oninput="renderCc()"><div class="cclist" id="ccList"></div></div></div>
<div class="sheet" id="groupsheet" onclick="if(event.target===this)closeGroupSheet()"><div class="sheetbox"><h3>مجموعة جديدة 👥</h3><input type="text" id="groupNameIn" placeholder="اسم المجموعة… مثال: العائلة"><label>اختر الأعضاء</label><div id="groupMembers"></div><button type="button" class="bigbtn" onclick="createGroup()">إنشاء المجموعة</button><button type="button" class="bigbtn grey" style="margin-top:10px" onclick="closeGroupSheet()">إلغاء</button></div></div>
<div class="sheet" id="gcallsheet" onclick="if(event.target===this)closeGCallSheet()"><div class="sheetbox"><h3>مكالمة جماعية 📞</h3><div style="color:#667781;margin-bottom:8px">اختر حتى 5 أشخاص معك (المجموع 6 كحد أقصى)</div><label>اختر المشاركين</label><div id="gcallMembers"></div><div class="statusbtns"><button type="button" onclick="startSelectedGCall('voice')">📞 مكالمة صوتية</button><button type="button" onclick="startSelectedGCall('video')">🎥 مكالمة فيديو</button></div><button type="button" class="bigbtn grey" style="margin-top:10px" onclick="closeGCallSheet()">إلغاء</button></div></div>
<div class="sheet" id="reactsheet" onclick="if(event.target===this)closeReact()"><div class="reactbox">
<button type="button" onclick="reactWith('❤️')">❤️</button><button type="button" onclick="reactWith('👍')">👍</button><button type="button" onclick="reactWith('😂')">😂</button><button type="button" onclick="reactWith('😮')">😮</button><button type="button" onclick="reactWith('🙏')">🙏</button><button type="button" onclick="reactWith('😢')">😢</button>
</div></div>
<div class="overlay" id="imgOverlay" onclick="closeOverlay('imgOverlay')"><button type="button" class="closeov">✕</button><img id="imgBig" alt=""><div id="imgCaption" style="margin-top:14px;font-size:17px;text-align:center"></div></div>
<div class="overlay" id="statusOverlay" onclick="closeStatusView()"><div id="statusProgressWrap"><div id="statusProgress"></div></div><button type="button" class="closeov">✕</button><div id="statusViewName" style="opacity:.9;margin-bottom:16px;font-weight:800;z-index:4"></div><img id="statusViewImg" alt="" style="display:none"><video id="statusViewMedia" playsinline></video><div id="statusViewText"></div><div id="statusViewTime" style="opacity:.8;margin-top:18px;font-size:14px;z-index:4"></div><button type="button" id="statusMuteBtn" onclick="event.stopPropagation();toggleStatusMute()">🔇 تشغيل الصوت</button></div>
<div id="statusRec"><video id="statusRecVideo" autoplay playsinline muted></video><div id="statusRecBar"><span id="statusRecTimer" style="font-weight:800">0:00 / 3:00</span><button type="button" style="background:#e53935;color:#fff" onclick="stopStatusRecord(true)">⏹ إنهاء ونشر</button><button type="button" style="background:rgba(255,255,255,.2);color:#fff" onclick="stopStatusRecord(false)">إلغاء</button></div></div>
<div id="callui">
<video id="remoteVideo" autoplay playsinline></video>
<div id="gcTiles"></div>
<video id="localVideo" autoplay playsinline muted></video>
<div class="callinfo"><div class="avatar" id="callAvatar">؟</div><h2 id="callName"></h2><div id="callState"></div><div id="callTimer"></div></div>
<div class="callbtns" id="callBtns"></div>
</div>
<script>
window.onerror=function(m){var e=document.getElementById('errbar');e.style.display='block';e.textContent='حدث خطأ، حدّث الصفحة وحاول مرة أخرى';};
var COUNTRIES=[['لبنان','+961','🇱🇧'],['ألمانيا','+49','🇩🇪'],['سوريا','+963','🇸🇾'],['فلسطين','+970','🇵🇸'],['الأردن','+962','🇯🇴'],['مصر','+20','🇪🇬'],['السعودية','+966','🇸🇦'],['الإمارات','+971','🇦🇪'],['قطر','+974','🇶🇦'],['الكويت','+965','🇰🇼'],['العراق','+964','🇮🇶'],['تركيا','+90','🇹🇷'],['فرنسا','+33','🇫🇷'],['بريطانيا','+44','🇬🇧'],['أمريكا','+1','🇺🇸'],['كندا','+1','🇨🇦'],['أستراليا','+61','🇦🇺'],['السويد','+46','🇸🇪'],['هولندا','+31','🇳🇱'],['بلجيكا','+32','🇧🇪'],['النمسا','+43','🇦🇹'],['سويسرا','+41','🇨🇭'],['إيطاليا','+39','🇮🇹'],['إسبانيا','+34','🇪🇸'],['اليونان','+30','🇬🇷'],['المغرب','+212','🇲🇦'],['الجزائر','+213','🇩🇿'],['تونس','+216','🇹🇳'],['ليبيا','+218','🇱🇾'],['اليمن','+967','🇾🇪'],['عُمان','+968','🇴🇲'],['البحرين','+973','🇧🇭'],['السودان','+249','🇸🇩'],['البرازيل','+55','🇧🇷'],['اليابان','+81','🇯🇵'],['الصين','+86','🇨🇳'],['الهند','+91','🇮🇳'],['روسيا','+7','🇷🇺'],['أوكرانيا','+380','🇺🇦'],['بولندا','+48','🇵🇱']];
var EMOJIS=['😀','😂','🤣','😊','😍','😘','😎','🤔','😢','😭','😮','😴','🥰','😇','🙏','👍','👎','👏','🙌','💪','❤️','💚','🔥','🎉','🌹','🌿','☀️','⭐','✅','💯','🇱🇧','☕','🍰','🎂','🚗','✈️','🏠','📞','💬','👋'];
var mySettings=null,blockedUsers=[],chatBlocked=false,lastChatBadge=0,contactNames={},saveNamePhone='';
var phoneBook={synced:false,syncedAt:0,matched:{},unregistered:[]},addCc='+961',ccTarget='auth',contactsChunkBuffer=[],contactsSyncing=false;
var token='',me=null,isNew=1,cc='+961',contacts=[],groups=[],chatWith=null,chatName='',chatGroup=null,chatGroupName='',lastTypingSent=0,currentTab='chats',callHistory=[],statusData={mine:[],others:[]},lastMsgs=[],reactMsgId=null,badges={chats:0,calls:0,status:0};
try{token=localStorage.getItem('chatToken')||'';}catch(e){}
function $(id){return document.getElementById(id);}
function esc(s){return String(s||'').split('&').join('&amp;').split('<').join('&lt;').split('>').join('&gt;').split('"').join('&quot;');}
function dispName(name,phone){var saved=phone?contactNames[phone]:'';if(saved)return saved;var n=String(name||'').trim();return n||phone||'؟';}
function applyContactNames(j){if(j&&j.contactNames&&typeof j.contactNames==='object')contactNames=j.contactNames;}
function applyPhoneBook(j){if(j&&j.phoneBook&&typeof j.phoneBook==='object'){phoneBook=j.phoneBook;if(!phoneBook.unregistered)phoneBook.unregistered=[];if(!phoneBook.matched)phoneBook.matched={};}updateSyncStatus();}
function updateSyncStatus(){var el=$('syncStatus');if(!el)return;if(phoneBook&&phoneBook.synced){var mc=phoneBook.matchedCount!==undefined?phoneBook.matchedCount:Object.keys(phoneBook.matched||{}).length;el.textContent='✓ تمت مزامنة جهات اتصال هاتفك'+(phoneBook.syncedAt?' — آخر مزامنة '+fmtWhen(phoneBook.syncedAt):'')+' • '+mc+' مسجّل • '+((phoneBook.unregistered||[]).length)+' غير مسجّل';}else{el.textContent='لسا ما زامنت جهات اتصال هاتفك. زامنها من التطبيق المثبّت، أو أضف برقم من هون.';}}
function avatarInitial(name){var n=String(name||'').trim();if(!n)return '👤';var c=n.charAt(0);if(c==='+'||(c>='0'&&c<='9'))return '👤';return c;}
function avatarInner(name,avatar){return avatar?'<img src="'+avatar+'" alt="">':esc(avatarInitial(name));}
function avatarHtml(name,avatar,extra,online){
  var h='<div class="avatar'+(extra?' '+extra:'')+'">'+avatarInner(name,avatar);
  if(online!==undefined&&online!==null)h+='<span class="dot'+(online?'':' off')+'"></span>';
  return h+'</div>';
}
function contactAvatar(phone){var a='';contacts.forEach(function(c){if(c.phone===phone)a=c.avatar||'';});if(me&&me.phone===phone)a=me.avatar||'';return a;}
var toastTimer=null;function toast(m,ms){var t=$('toast');t.textContent=m;t.style.display='block';if(toastTimer)clearTimeout(toastTimer);toastTimer=setTimeout(function(){t.style.display='none';},ms||3400);}
function api(path,method,body){
  var opt={method:method||'GET',headers:{'Content-Type':'application/json','Authorization':'Bearer '+token}};
  if(body)opt.body=JSON.stringify(body);
  return fetch(path,opt).then(function(r){return r.json().then(function(j){if(!r.ok)throw new Error(j.error||'حدث خطأ');return j;});}).catch(function(e){throw new Error(e.message&&e.message!=='Failed to fetch'?e.message:'تعذّر الاتصال بالخادم، انتظر لحظة وحاول من جديد');});
}
function setTab(n){isNew=n;$('tabNew').className=n?'on':'';$('tabLogin').className=n?'':'on';$('authBtn').textContent=n?'إنشاء الحساب':'تسجيل الدخول';}
function openCc(target){ccTarget=target||'auth';$('ccsheet').className='sheet open';renderCc();}
function closeCc(){$('ccsheet').className='sheet';}
function renderCc(){
  var q=$('ccSearch').value.trim();var h='';
  COUNTRIES.forEach(function(c){
    if(q&&c[0].indexOf(q)<0&&c[1].indexOf(q)<0&&c[1].slice(1).indexOf(q)<0)return;
    h+='<button type="button" class="ccitem" onclick="pickCc(this)" data-code="'+c[1]+'" data-label="'+c[2]+' '+c[0]+' '+c[1]+'"><span>'+c[2]+'</span><span>'+c[0]+'</span><span class="code">'+c[1]+'</span></button>';
  });
  $('ccList').innerHTML=h||'<div class="empty">لا يوجد بلد بهذا الاسم</div>';
}
function pickCc(el){var code=el.getAttribute('data-code');if(ccTarget==='add'){addCc=code;$('addCcBtn').textContent=el.getAttribute('data-label')+' ▾';}else{cc=code;$('ccBtn').textContent=el.getAttribute('data-label')+' ▾';}closeCc();}
function doAuth(){
  var btn=$('authBtn');btn.disabled=true;btn.textContent='جارٍ الاتصال… انتظر لحظة';
  var body={cc:cc,phone:$('inPhone').value.trim(),pin:$('inPin').value.trim()};
  api(isNew?'/api/register':'/api/login','POST',body).then(function(j){
    token=j.token;me=j.user;applyContactNames(j);applyPhoneBook(j);if(j.settings){mySettings=j.settings;applyTheme(mySettings.appearance&&mySettings.appearance.theme);}
    try{localStorage.setItem('chatToken',token);}catch(e){}
    btn.disabled=false;setTab(isNew);showHome();
  }).catch(function(e){btn.disabled=false;setTab(isNew);toast(e.message);});
}

function applyTheme(theme){
  var dark=theme==='dark'||(theme==='system'&&window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.body.className=dark?'dark':'';
  try{localStorage.setItem('berjawiTheme',theme||'light');}catch(e){}
}
function beep(){
  if(!mySettings||!mySettings.notifications||!mySettings.notifications.sound)return;
  try{
    var AC=window.AudioContext||window.webkitAudioContext;if(!AC)return;
    var ctx=beep._ctx||(beep._ctx=new AC());
    var o=ctx.createOscillator(),g=ctx.createGain();
    o.frequency.value=880;g.gain.value=0.08;o.connect(g);g.connect(ctx.destination);
    o.start();o.stop(ctx.currentTime+0.18);
  }catch(e){}
}
function vibrateCall(){
  if(mySettings&&mySettings.notifications&&!mySettings.notifications.vibration)return;
  beep();try{if(navigator.vibrate)navigator.vibrate([300,150,300]);}catch(e){}
}
function renderSettings(){
  if(!mySettings)return;
  var pr=mySettings.privacy||{};
  $('privLastSeen').value=pr.lastSeen||'everyone';
  $('privOnline').value=pr.online||'everyone';
  $('privAvatar').value=pr.avatar||'everyone';
  $('privStatus').value=pr.status||'everyone';
  $('privRead').checked=pr.readReceipts!==false;
  $('notifSound').checked=!mySettings.notifications||mySettings.notifications.sound!==false;
  $('notifVib').checked=!mySettings.notifications||mySettings.notifications.vibration!==false;
  $('themeSel').value=(mySettings.appearance&&mySettings.appearance.theme)||'light';
  $('langSel').value=mySettings.language||'ar';
  if(document.activeElement!==$('profAboutIn'))$('profAboutIn').value=mySettings.about||'';
  $('profAbout').textContent=mySettings.about||'';
  if(me)$('accPhone').textContent=me.phone;
  renderBlocked();
}
function renderBlocked(){
  var h='';
  (blockedUsers||[]).forEach(function(u){
    h+='<div class="setrow">'+avatarHtml(dispName(u.name,u.phone),u.avatar,'',null)+'<div class="lab">'+esc(dispName(u.name,u.phone))+'<div class="sub2" style="direction:ltr;text-align:right">'+esc(u.phone)+'</div></div>';
    h+='<button type="button" class="roundbtn" style="width:auto;padding:0 16px;border-radius:22px;font-weight:800" onclick="unblockUser(\\''+esc(u.phone)+'\\')">إلغاء الحظر</button></div>';
  });
  $('blockedList').innerHTML=h||'<div class="hint">لا يوجد أشخاص محظورون.</div>';
}
function loadSettings(){
  if(!token)return;
  api('/api/settings').then(function(j){
    mySettings=j.settings;blockedUsers=j.blocked||[];if(j.user)me=j.user;applyContactNames(j);
    applyTheme(mySettings.appearance&&mySettings.appearance.theme);
    updateMeUI();renderSettings();
  }).catch(function(){});
}
function saveSettings(partial,msg){
  return api('/api/settings','POST',partial).then(function(j){
    mySettings=j.settings;blockedUsers=j.blocked||blockedUsers;if(j.user)me=j.user;applyContactNames(j);
    applyTheme(mySettings.appearance&&mySettings.appearance.theme);
    updateMeUI();renderSettings();
    if(msg)toast(msg);
  }).catch(function(e){toast(e.message,8000);loadSettings();});
}
function savePrivacy(){
  saveSettings({privacy:{lastSeen:$('privLastSeen').value,online:$('privOnline').value,avatar:$('privAvatar').value,status:$('privStatus').value,readReceipts:$('privRead').checked}},'تم حفظ الخصوصية 🔒');
}
function saveNotifs(){
  saveSettings({notifications:{sound:$('notifSound').checked,vibration:$('notifVib').checked}},'تم حفظ الإشعارات 🔔');
}
function saveTheme(){applyTheme($('themeSel').value);saveSettings({appearance:{theme:$('themeSel').value}},'تم حفظ المظهر 🎨');}
function saveLang(){saveSettings({language:$('langSel').value},'اللغة: العربية 🌐');}
function unblockUser(phone){
  api('/api/block','POST',{phone:phone,blocked:false}).then(function(j){
    blockedUsers=j.blockedList||[];mySettings=j.settings||mySettings;renderSettings();loadHomeData();toast('تم إلغاء الحظر ✓');
  }).catch(function(e){toast(e.message,8000);});
}
function blockUser(phone,name){
  name=dispName(name,phone);
  if(!confirm('حظر '+name+'؟ لن يقدر يراسلك ولا يتصل فيك.'))return;
  api('/api/block','POST',{phone:phone,blocked:true}).then(function(j){
    blockedUsers=j.blockedList||[];mySettings=j.settings||mySettings;chatBlocked=true;renderSettings();loadHomeData();toast('تم حظر '+name+' 🚫');
  }).catch(function(e){toast(e.message,8000);});
}
function changePin(){
  var cur=$('pinCur').value.trim(),nw=$('pinNew').value.trim();
  if(!/^[0-9]{4}$/.test(nw)){toast('الرمز السري الجديد لازم يكون 4 أرقام');return;}
  api('/api/account/change-pin','POST',{currentPin:cur,newPin:nw}).then(function(j){
    if(j.token){token=j.token;try{localStorage.setItem('chatToken',token);}catch(e){}}
    $('pinCur').value='';$('pinNew').value='';toast('تم تغيير الرمز السري ✓');
  }).catch(function(e){toast(e.message,8000);});
}
function deleteAccount(){
  var pin=$('pinDel').value.trim();
  if(!confirm('متأكد؟ سيتم حذف حسابك ورسائلك وحالاتك نهائيًا ولا يمكن التراجع.'))return;
  api('/api/account/delete','POST',{pin:pin}).then(function(){
    toast('تم حذف الحساب. مع السلامة 👋',6000);logout();
  }).catch(function(e){toast(e.message,8000);});
}
function openSaveName(phone){
  if(!phone||(me&&phone===me.phone))return;
  saveNamePhone=phone;
  var own='';
  contacts.forEach(function(c){if(c.phone===phone)own=c.ownName||c.name||'';});
  $('saveNameIn').value=contactNames[phone]||'';
  $('saveNameHint').textContent='الرقم: '+phone+(own?' • يظهر عندك حاليًا باسم: '+dispName(own,phone):'');
  $('savenamesheet').className='sheet open';
  setTimeout(function(){try{$('saveNameIn').focus();}catch(e){}},250);
}
function closeSaveName(){$('savenamesheet').className='sheet';saveNamePhone='';}
function submitSaveName(clear){
  var phone=saveNamePhone;if(!phone){closeSaveName();return;}
  var name=clear?'':$('saveNameIn').value.trim();
  api('/api/contact-name','POST',{phone:phone,name:name}).then(function(j){
    applyContactNames(j);closeSaveName();
    toast(name?('تم حفظ الاسم 💾 صار يظهر عندك: '+j.name):'تم مسح الاسم المحفوظ، رجع يظهر اسمه أو رقم هاتفه');
    if(chatWith===phone){chatName=j.name;$('chatName').textContent=chatName;$('chatAvatar').innerHTML=avatarInner(chatName,contactAvatar(phone));}
    loadHomeData();loadCalls();loadStatus();
    if(currentTab==='profile')loadSettings();
    if(chatWith||chatGroup)loadMsgs(false);
  }).catch(function(e){toast(e.message,8000);});
}
function saveNameContact(btn){
  var row=btn.parentNode.parentNode;
  openSaveName(row.getAttribute('data-phone'));
}
function headerNameTap(){
  if(chatGroup){openChatMenu();return;}
  if(chatWith)openSaveName(chatWith);
}

function openChatMenu(){
  var h='';
  if(chatGroup){
    $('chatMenuTitle').textContent=chatGroupName||'المجموعة';
    h+='<div class="hint" style="color:#667781;line-height:1.8">مكالمة جماعية مع أعضاء المجموعة:</div>';
    h+='<div class="statusbtns"><button type="button" onclick="closeChatMenu();startCall(\\'voice\\')">📞 صوت</button><button type="button" onclick="closeChatMenu();startCall(\\'video\\')">🎥 فيديو</button></div>';
    var gg=null;groups.forEach(function(x){if(x.id===chatGroup)gg=x;});
    if(gg&&gg.memberDetails&&gg.memberDetails.length){
      h+='<label>أعضاء المجموعة — احفظ اسم أي عضو عندك</label>';
      gg.memberDetails.forEach(function(m){
        if(me&&m.phone===me.phone)return;
        h+='<div class="setrow">'+avatarHtml(dispName(m.name,m.phone),m.avatar,'',null)+'<div class="lab">'+esc(dispName(m.name,m.phone))+'<div class="sub2" style="direction:ltr;text-align:right">'+esc(m.phone)+'</div></div><button type="button" class="roundbtn" style="width:auto;padding:0 14px;border-radius:22px;font-weight:800;font-size:14px" data-phone="'+esc(m.phone)+'" onclick="closeChatMenu();openSaveName(this.getAttribute(\\'data-phone\\'))">💾 حفظ الاسم</button></div>';
      });
    }
  }else if(chatWith){
    $('chatMenuTitle').textContent=dispName(chatName,chatWith);
    var c=null;contacts.forEach(function(x){if(x.phone===chatWith)c=x;});
    if(c&&c.about)h+='<div style="color:#667781;margin-bottom:8px">'+esc(c.about)+'</div>';
    h+='<div style="direction:ltr;text-align:right;color:#667781;margin-bottom:10px">'+esc(chatWith)+'</div>';
    h+='<button type="button" class="bigbtn grey" style="padding:14px;margin:0 0 12px" onclick="closeChatMenu();openSaveName(chatWith)">💾 حفظ الاسم</button>';
    h+='<div class="statusbtns"><button type="button" onclick="closeChatMenu();startCall(\\'voice\\')">📞 اتصال صوتي</button><button type="button" onclick="closeChatMenu();startCall(\\'video\\')">🎥 اتصال فيديو</button></div>';
    if(chatBlocked||(c&&c.blocked)){
      h+='<button type="button" class="bigbtn" style="padding:14px" onclick="closeChatMenu();unblockUser(\\''+esc(chatWith)+'\\');chatBlocked=false">إلغاء حظر '+esc(dispName(chatName,chatWith))+'</button>';
    }else{
      h+='<button type="button" class="bigbtn red" style="padding:14px" onclick="closeChatMenu();blockUser(\\''+esc(chatWith)+'\\',\\''+esc(chatName)+'\\')">🚫 حظر '+esc(dispName(chatName,chatWith))+'</button>';
    }
  }
  $('chatMenuBody').innerHTML=h;
  $('chatmenusheet').className='sheet open';
}
function closeChatMenu(){$('chatmenusheet').className='sheet';}
function logout(){stopMediaTests();token='';me=null;contactNames={};phoneBook={synced:false,syncedAt:0,matched:{},unregistered:[]};contacts=[];groups=[];chatWith=null;chatGroup=null;try{localStorage.removeItem('chatToken');}catch(e){}$('homeview').className='hidden';$('chatview').className='hidden';$('authview').className='';}
function showHome(){
  $('authview').className='hidden';$('chatview').className='hidden';$('homeview').className='';
  updateMeUI();switchTab(currentTab||'chats');loadHomeData();loadSettings();
}
function updateMeUI(){
  if(!me)return;
  var dn=dispName(me.name,me.phone);
  $('myAvatar').innerHTML=avatarInner(dn,me.avatar);
  $('myInfo').textContent=(dn===me.phone?me.phone:dn+' • '+me.phone);
  $('profAvatar').innerHTML=avatarInner(dn,me.avatar);
  $('removeAvatarBtn').style.display=me.avatar?'':'none';
  $('profName').textContent=dn;
  $('profPhone').textContent=me.phone;
  if(document.activeElement!==$('profNameIn'))$('profNameIn').value=(me.rawName!==undefined?me.rawName:(me.name===me.phone?'':(me.name||'')));
  $('accPhone').textContent=me.phone;
  if(mySettings){$('profAbout').textContent=mySettings.about||'';if(document.activeElement!==$('profAboutIn'))$('profAboutIn').value=mySettings.about||'';}
}
function fmtTime(at){if(!at)return'';var d=new Date(at);var h=d.getHours(),m=d.getMinutes();return (h<10?'0':'')+h+':'+(m<10?'0':'')+m;}
function fmtWhen(at){
  if(!at)return'';
  var d=new Date(at),now=new Date();
  if(d.toDateString()===now.toDateString())return fmtTime(at);
  var y=new Date(now.getTime()-86400000);
  if(d.toDateString()===y.toDateString())return 'أمس '+fmtTime(at);
  return d.getDate()+'/'+(d.getMonth()+1)+' '+fmtTime(at);
}
function fmtDur(s){s=Math.max(0,Math.round(s||0));var m=Math.floor(s/60),r=s%60;return m+':'+(r<10?'0':'')+r;}
function timeAgo(at){
  var mins=Math.floor((Date.now()-at)/60000);
  if(mins<1)return 'الآن';
  if(mins<60)return 'قبل '+mins+' دقيقة';
  var hrs=Math.floor(mins/60);
  if(hrs<24)return 'قبل '+hrs+' ساعة';
  return fmtWhen(at);
}
function lastSeenText(u){
  if(u.online)return 'متصل الآن';
  if(!u.lastSeen)return '';
  var mins=Math.floor((Date.now()-u.lastSeen)/60000);
  if(mins<1)return 'آخر ظهور قبل لحظات';
  if(mins<60)return 'آخر ظهور قبل '+mins+' دقيقة';
  return 'آخر ظهور '+fmtWhen(u.lastSeen);
}
function setBadges(b){
  if(!b)return;badges=b;
  [['chats',b.chats],['calls',b.calls],['status',b.status]].forEach(function(pair){
    var el=$('badge-'+pair[0]);var n=pair[1]||0;
    el.textContent=n>99?'99+':String(n);
    el.style.display=n>0?'inline-flex':'none';
  });
}
function switchTab(name){
  currentTab=name;
  ['chats','calls','contacts','status','profile'].forEach(function(t){
    $('panel-'+t).className='panel'+(t===name?'':' hidden');
    $('tabbtn-'+t).className='tabbtn'+(t===name?' on':'');
  });
  if(name==='calls'){loadCalls();api('/api/seen','POST',{what:'calls'}).then(function(j){setBadges(j.badges);}).catch(function(){});}
  if(name==='status'){loadStatus();api('/api/seen','POST',{what:'status'}).then(function(j){setBadges(j.badges);}).catch(function(){});}
  if(name==='chats'||name==='contacts')loadHomeData();
  if(name!=='profile')stopMediaTests();
  if(name==='profile'){updateMeUI();loadSettings();initMediaSettings();refreshPermStatus();}
  window.scrollTo(0,0);
}
function loadHomeData(){
  if(!token)return;
  api('/api/contacts').then(function(j){
    contacts=j.contacts||[];groups=j.groups||[];me=j.me;applyContactNames(j);applyPhoneBook(j);
    if(j.settings&&!mySettings){mySettings=j.settings;applyTheme(mySettings.appearance&&mySettings.appearance.theme);}
    if(j.badges&&j.badges.chats>lastChatBadge&&lastChatBadge>=0&&token)beep();
    if(j.badges)lastChatBadge=j.badges.chats||0;
    updateMeUI();setBadges(j.badges);renderChats();renderContactsTab();
  }).catch(function(){});
}
function renderChats(){
  var q=($('searchIn').value||'').trim();var items=[];
  groups.forEach(function(g){items.push({kind:'group',g:g,at:g.lastAt||g.at||0});});
  contacts.forEach(function(c){items.push({kind:'user',c:c,at:c.lastAt||0});});
  items.sort(function(a,b){return b.at-a.at;});
  var h='';
  items.forEach(function(it){
    if(it.kind==='group'){
      var g=it.g;
      if(q&&g.name.indexOf(q)<0&&(g.memberNames||[]).join(' ').indexOf(q)<0)return;
      h+='<div class="contact" onclick="openGroupChat(this)" data-id="'+esc(g.id)+'" data-name="'+esc(g.name)+'">';
      h+='<div class="avatar grp">👥</div><div class="main"><div class="nm">'+esc(g.name)+'</div>';
      if(g.typingNames&&g.typingNames.length)h+='<div class="typing">'+esc(g.typingNames.join('، '))+' يكتب الآن…</div>';
      else h+='<div class="last">'+(g.lastText?esc((g.lastMine?'أنت: ':(g.lastFromName?g.lastFromName+': ':''))+g.lastText):esc((g.memberNames||[]).join('، ')))+'</div>';
      h+='</div><div class="meta"><div class="tm'+(g.unread?' unread-t':'')+'">'+fmtWhen(g.lastAt)+'</div>';
      if(g.unread)h+='<span class="badge">'+g.unread+'</span>';
      h+='</div></div>';
    }else{
      var c=it.c;
      if(q&&(c.name||'').indexOf(q)<0&&(c.ownName||'').indexOf(q)<0&&dispName(c.name,c.phone).indexOf(q)<0&&c.phone.indexOf(q)<0)return;
      h+='<div class="contact" onclick="openChat(this)" data-phone="'+esc(c.phone)+'" data-name="'+esc(dispName(c.name,c.phone))+'">';
      h+=avatarHtml(dispName(c.name,c.phone),c.avatar,'',c.online);
      h+='<div class="main"><div class="nm">'+esc(dispName(c.name,c.phone))+'</div>';
      if(c.typing)h+='<div class="typing">يكتب الآن…</div>';
      else h+='<div class="last">'+(c.lastMine?'أنت: ':'')+esc(c.lastText||c.phone)+'</div>';
      h+='</div><div class="meta"><div class="tm'+(c.unread?' unread-t':'')+'">'+fmtWhen(c.lastAt)+'</div>';
      if(c.unread)h+='<span class="badge">'+c.unread+'</span>';
      h+='</div></div>';
    }
  });
  $('chatsList').innerHTML=h||'<div class="empty">لا توجد محادثات بعد.<br>روح على «جهات الاتصال» وابدأ محادثة، أو اعمل مجموعة جديدة 👥</div>';
}
function contactMatchesQuery(c,q){
  if(!q)return true;
  var hay=[c.name||'',c.ownName||'',c.phoneBookName||'',c.savedName||'',dispName(c.name,c.phone),c.phone||''].join(' ').toLowerCase();
  return hay.indexOf(q.toLowerCase())>=0;
}
function registeredContactRow(c,fromPhone){
  var nm=dispName(c.name,c.phone);
  var sub=c.blocked?'محظور':(c.online?'متصل الآن':(lastSeenText(c)||c.about||''));
  sub=(sub?sub+' • ':'')+c.phone;
  var h='<div class="contact" data-phone="'+esc(c.phone)+'" data-name="'+esc(nm)+'">';
  h+='<div onclick="openChat(this.parentNode)">'+avatarHtml(nm,c.avatar,'',c.online)+'</div>';
  h+='<div class="main" onclick="openChat(this.parentNode)"><div class="nm">'+esc(nm)+(fromPhone?'<span class="chip">📱 من هاتفك</span>':'')+(c.blocked?' 🚫':'')+'</div><div class="last">'+esc(sub)+'</div></div>';
  h+='<div class="rowbtns"><button type="button" class="roundbtn" title="محادثة" onclick="openChat(this.parentNode.parentNode)">💬</button><button type="button" class="roundbtn" title="مكالمة صوتية" data-type="voice" onclick="callContact(this)">📞</button><button type="button" class="roundbtn" title="مكالمة فيديو" data-type="video" onclick="callContact(this)">🎥</button><button type="button" class="roundbtn" title="حفظ الاسم" onclick="saveNameContact(this)">💾</button></div>';
  return h+'</div>';
}
function unregisteredContactRow(u){
  var nm=String(u.name||'').trim()||u.phone;
  var h='<div class="contact" data-phone="'+esc(u.phone)+'" data-name="'+esc(nm)+'">';
  h+=avatarHtml(nm,'','',null);
  h+='<div class="main"><div class="nm">'+esc(nm)+'</div><div class="last">'+esc(u.phone)+' • غير مسجّل بعد</div></div>';
  h+='<button type="button" class="invitebtn" data-phone="'+esc(u.phone)+'" data-name="'+esc(u.name||'')+'" onclick="inviteContact(this)">دعوة</button>';
  return h+'</div>';
}
function byDisplayName(a,b){return dispName(a.name,a.phone).localeCompare(dispName(b.name,b.phone));}
function renderContactsTab(){
  var q=($('contactSearch').value||'').trim();
  var registeredPhones={};contacts.forEach(function(c){registeredPhones[c.phone]=1;});
  var matched=contacts.filter(function(c){return c.inPhoneBook;}).filter(function(c){return contactMatchesQuery(c,q);}).sort(byDisplayName);
  var others=contacts.filter(function(c){return !c.inPhoneBook;}).filter(function(c){return contactMatchesQuery(c,q);}).sort(byDisplayName);
  var unreg=(phoneBook.unregistered||[]).filter(function(u){return u&&u.phone&&!registeredPhones[u.phone];})
    .filter(function(u){return !q||(String(u.name||'')+' '+u.phone).toLowerCase().indexOf(q.toLowerCase())>=0;})
    .sort(function(a,b){return String(a.name||a.phone).localeCompare(String(b.name||b.phone));});
  if(q&&!matched.length&&!others.length&&!unreg.length){
    $('contactsList').innerHTML='<div class="empty">لا توجد نتائج عن «'+esc(q)+'».<br>جرّب اسمًا أو رقمًا آخر، أو أضف الشخص برقمه من «➕ إضافة برقم» فوق.</div>';
    return;
  }
  var h='';
  h+='<h3 class="sec">📱 من جهات اتصال هاتفك ('+matched.length+')</h3>';
  if(matched.length)matched.forEach(function(c){h+=registeredContactRow(c,true);});
  else if(phoneBook.synced)h+='<div class="secempty">زامنت جهات اتصالك، بس ولا واحد منهم مسجّل بعد. ادعُهم من قسم «غير مسجّلين» تحت 👇 أو أضف شخصًا برقمه.</div>';
  else h+='<div class="secempty">لسا ما زامنت جهات اتصال هاتفك.<br>الخطوة الجاية: من تطبيق أندرويد المثبّت اضغط «📱 مزامنة جهات اتصال الهاتف» فوق، أو أضف أي شخص برقمه من «➕ إضافة برقم».</div>';
  h+='<h3 class="sec">👥 مسجّلون آخرون ('+others.length+')</h3>';
  if(others.length)others.forEach(function(c){h+=registeredContactRow(c,false);});
  else h+='<div class="secempty">'+(contacts.length?'كل المسجّلين اللي بتعرفهم موجودين أصلًا في جهات اتصال هاتفك فوق ✓':'لا يوجد أشخاص مسجّلون بعد غيرك.<br>الخطوة الجاية: ادعُ أصدقاءك بالرابط أو برقمهم من «➕ إضافة برقم»، وبيظهروا هنا لما يسجّلوا.')+'</div>';
  h+='<h3 class="sec">✉️ غير مسجّلين — ادعُهم ('+unreg.length+')</h3>';
  if(unreg.length)unreg.forEach(function(u){h+=unregisteredContactRow(u);});
  else if(phoneBook.synced)h+='<div class="secempty">ممتاز 🎉 كل جهات اتصال هاتفك مسجّلين، ما في حدا تدعوه.</div>';
  else h+='<div class="secempty">بعد المزامنة من التطبيق المثبّت، بيظهر هون مين من أسماء هاتفك لسا ما سجّل، مع زر «دعوة» لكل واحد. أو أضف رقمًا يدويًا من «➕ إضافة برقم» وادعُه من هون.</div>';
  $('contactsList').innerHTML=h;
}
function setSyncBusy(busy,msg){
  contactsSyncing=busy;
  var btn=$('syncContactsBtn');if(btn){btn.disabled=busy;btn.textContent=busy?'⏳ جارٍ المزامنة…':'📱 مزامنة جهات اتصال الهاتف';}
  if(msg){var el=$('syncStatus');if(el)el.textContent=msg;}
}
function contactsBridge(){try{return (window.BerjawiNative&&typeof window.BerjawiNative.requestContacts==='function')?window.BerjawiNative:null;}catch(e){return null;}}
function syncPhoneContacts(){
  if(contactsSyncing)return;
  var bridge=contactsBridge();
  if(!bridge){
    $('syncHelp').className='';
    toast('رابط الويب ما بيقدر يقرأ جهات اتصال هاتفك. افتح التطبيق المثبّت على أندرويد للمزامنة، أو أضف برقم يدويًا من هون.',9000);
    $('syncHelp').scrollIntoView({behavior:'smooth',block:'center'});
    return;
  }
  $('syncHelp').className='hidden';
  try{
    if(typeof bridge.hasContactsPermission==='function'&&!bridge.hasContactsPermission())toast('اسمح بإذن جهات الاتصال لما يطلبه الهاتف 📱',6000);
  }catch(e){}
  contactsChunkBuffer=[];
  setSyncBusy(true,'⏳ جارٍ قراءة جهات اتصال هاتفك…');
  try{
    var r=bridge.requestContacts();
    if(r&&typeof r.catch==='function')r.catch(function(e){window.__berjawiContactsError(e&&e.message?e.message:String(e||''));});
  }catch(e){window.__berjawiContactsError(e&&e.message?e.message:String(e||''));}
}
function parseContactsPayload(payload){
  var data=payload;
  if(typeof data==='string'){try{data=JSON.parse(data);}catch(e){return null;}}
  if(data&&!Array.isArray(data)&&Array.isArray(data.contacts))data=data.contacts;
  if(!Array.isArray(data))return null;
  return data.map(function(e){
    if(!e||typeof e!=='object')return null;
    return {name:String(e.name||e.displayName||'').trim(),phone:String(e.phone||e.number||e.phoneNumber||'').trim()};
  }).filter(function(e){return e&&e.phone;});
}
function submitPhoneContacts(list){
  if(!token){setSyncBusy(false);toast('سجّل دخولك أولًا ثم زامن جهات اتصالك',7000);return;}
  list=(list||[]).slice(0,2000);
  setSyncBusy(true,'⏳ جارٍ مطابقة '+list.length+' جهة اتصال…');
  toast('جارٍ مزامنة '+list.length+' جهة اتصال… ⏳',6000);
  api('/api/contacts/match','POST',{contacts:list}).then(function(j){
    applyContactNames(j);applyPhoneBook(j);
    var matchedPhones={};(j.matched||[]).forEach(function(u){matchedPhones[u.phone]=u;});
    contacts.forEach(function(c){
      if(matchedPhones[c.phone]){c.inPhoneBook=true;c.phoneBookName=matchedPhones[c.phone].phoneBookName||'';c.name=matchedPhones[c.phone].name||c.name;}
      else c.inPhoneBook=false;
    });
    setSyncBusy(false);
    updateSyncStatus();renderContactsTab();
    var mc=(j.counts&&j.counts.matched)||0,uc=(j.counts&&j.counts.unregistered)||0;
    toast('تمت المزامنة ✓ '+mc+' من جهات اتصالك مسجّلين، و'+uc+' غير مسجّلين تقدر تدعوهم من تحت 👇',8000);
    loadHomeData();
  }).catch(function(e){
    setSyncBusy(false);updateSyncStatus();
    toast('ما تمت المزامنة: '+e.message+' — حاول من جديد',9000);
  });
}
window.__berjawiContacts=function(jsonString){
  var list=parseContactsPayload(jsonString);
  contactsChunkBuffer=[];
  if(!list){window.__berjawiContactsError('وصلت جهات الاتصال بصيغة غير مفهومة');return;}
  submitPhoneContacts(list);
};
window.__berjawiContactsChunk=function(jsonString,isLast){
  var list=parseContactsPayload(jsonString);
  if(!list){window.__berjawiContactsError('وصلت جهات الاتصال بصيغة غير مفهومة');return;}
  contactsChunkBuffer=contactsChunkBuffer.concat(list);
  var last=(isLast===true||isLast===1||isLast==='true'||isLast==='1');
  if(last){
    var all=contactsChunkBuffer;contactsChunkBuffer=[];
    submitPhoneContacts(all);
  }else{
    setSyncBusy(true,'⏳ جارٍ استلام جهات اتصال هاتفك… وصل '+contactsChunkBuffer.length+' حتى الآن');
  }
};
window.__berjawiContactsError=function(msg){
  contactsChunkBuffer=[];
  setSyncBusy(false);updateSyncStatus();
  var m=String(msg||'').trim();
  toast('ما قدرنا نقرأ جهات اتصال هاتفك'+(m?': '+m:'')+'. تأكد إنك سمحت بإذن جهات الاتصال من إعدادات الهاتف ← التطبيقات ← Berjawi App ← الأذونات، ثم حاول من جديد. أو أضف برقم يدويًا.',10000);
};
function toggleAddByNumber(){
  var f=$('addForm');
  f.className=(f.className.indexOf('hidden')>=0)?'addform':'addform hidden';
  if(f.className==='addform')setTimeout(function(){try{$('addPhoneIn').focus();}catch(e){}},200);
}
function submitAddByNumber(){
  var phone=$('addPhoneIn').value.trim(),name=$('addNameIn').value.trim();
  if(!phone){toast('اكتب رقم الهاتف أولًا');return;}
  var btn=$('addSubmitBtn');btn.disabled=true;btn.textContent='جارٍ التحقق…';
  api('/api/contacts/add','POST',{cc:addCc,phone:phone,name:name}).then(function(j){
    btn.disabled=false;btn.textContent='إضافة / التحقق من الرقم ✓';
    applyContactNames(j);applyPhoneBook(j);
    if(j.registered&&j.user){
      var found=false;contacts.forEach(function(c){if(c.phone===j.user.phone){found=true;Object.keys(j.user).forEach(function(k){c[k]=j.user[k];});}});
      if(!found)contacts.push(j.user);
      $('addResult').innerHTML='✅ <b>'+esc(dispName(j.user.name,j.user.phone))+'</b> مسجّل أصلًا، فتحنا لك المحادثة معه.';
      toast('✅ '+dispName(j.user.name,j.user.phone)+' مسجّل، تقدر تراسله وتتصل فيه هلا');
      loadHomeData();
      chatWith=j.user.phone;chatName=dispName(j.user.name,j.user.phone);chatGroup=null;chatBlocked=!!j.user.blocked;
      enterChat(chatName,avatarInitial(chatName),'',false,j.user.avatar||contactAvatar(chatWith));
    }else{
      $('addResult').innerHTML='ℹ️ الرقم <span style="direction:ltr;display:inline-block">'+esc(j.phone)+'</span> لسا غير مسجّل. ابعث له دعوة ليسجّل برقمه: <button type="button" class="invitebtn" data-phone="'+esc(j.phone)+'" data-name="'+esc(j.name||name)+'" onclick="inviteContact(this)">دعوة ✉️</button>';
      toast('هذا الرقم غير مسجّل بعد، ادعُه من زر «دعوة» ✉️',7000);
      renderContactsTab();
    }
  }).catch(function(e){
    btn.disabled=false;btn.textContent='إضافة / التحقق من الرقم ✓';
    toast(e.message,8000);
  });
}
function inviteTextFor(name){
  var link=window.location.origin+'/';
  return 'مرحبًا'+(name?' '+name:'')+' 👋 أنا أستخدم Berjawi App للمحادثات والمكالمات الصوت والفيديو. سجّل برقم هاتفك من هذا الرابط وخلّينا نتواصل هناك: '+link;
}
function inviteContact(btn){inviteByPhone(btn.getAttribute('data-phone'),btn.getAttribute('data-name')||'');}
function inviteByPhone(phone,name){
  if(!phone)return;
  var text=inviteTextFor(name);
  if(navigator.share){
    navigator.share({title:'Berjawi App',text:text,url:window.location.origin+'/'}).catch(function(e){
      if(e&&e.name==='AbortError')return;
      fallbackInvite(phone,text);
    });
    return;
  }
  fallbackInvite(phone,text);
}
function fallbackInvite(phone,text){
  var digits=String(phone).replace(/[^0-9]/g,'');
  var win=null;
  try{win=window.open('https://wa.me/'+digits+'?text='+encodeURIComponent(text),'_blank');}catch(e){}
  if(win)return;
  if(navigator.clipboard&&navigator.clipboard.writeText){
    navigator.clipboard.writeText(text).then(function(){
      toast('نسخنا نص الدعوة ✓ الصقه وابعتُه له بأي طريقة',8000);
    }).catch(function(){smsInvite(phone,text);});
    return;
  }
  smsInvite(phone,text);
}
function smsInvite(phone,text){
  toast('فتحنا لك رسالة SMS جاهزة للإرسال ✉️',6000);
  window.location.href='sms:'+phone+'?&body='+encodeURIComponent(text);
}
function callContact(btn,type){
  var row=btn.parentNode.parentNode;
  startCallWith(row.getAttribute('data-phone'),dispName(row.getAttribute('data-name'),row.getAttribute('data-phone')),type||btn.getAttribute('data-type')||'voice');
}
function openGroupSheet(){
  var h='';
  contacts.forEach(function(c){
    h+='<label class="memberitem" style="margin:0">'+avatarHtml(dispName(c.name,c.phone),c.avatar,'',null)+'<div><div style="font-weight:700">'+esc(dispName(c.name,c.phone))+'</div><div style="color:#667781;font-size:13px;direction:ltr;text-align:right">'+esc(c.phone)+'</div></div><input type="checkbox" class="grpMember" value="'+esc(c.phone)+'"></label>';
  });
  $('groupMembers').innerHTML=h||'<div class="empty">لا يوجد أشخاص مسجّلون بعد لإضافتهم</div>';
  $('groupsheet').className='sheet open';
}
function closeGroupSheet(){$('groupsheet').className='sheet';}
function createGroup(){
  var name=$('groupNameIn').value.trim();
  if(!name){toast('اكتب اسم المجموعة أولًا');return;}
  var boxes=document.querySelectorAll('.grpMember');var members=[];
  for(var i=0;i<boxes.length;i++){if(boxes[i].checked)members.push(boxes[i].value);}
  if(!members.length){toast('اختر عضوًا واحدًا على الأقل');return;}
  api('/api/groups','POST',{name:name,members:members}).then(function(j){
    closeGroupSheet();$('groupNameIn').value='';
    toast('تم إنشاء المجموعة 🎉');
    loadHomeData();
    chatGroup=j.group.id;chatGroupName=j.group.name;chatWith=null;enterChat(j.group.name,'👥',(j.group.memberNames||[]).join('، '),true);
  }).catch(function(e){toast(e.message);});
}
function enterChat(title,avatarTxt,subtitle,isGroup,avatarImg){
  $('homeview').className='hidden';$('authview').className='hidden';$('chatview').className='';
  $('chatName').textContent=title;
  $('chatAvatar').innerHTML=avatarImg?'<img src="'+avatarImg+'" alt="">':esc(avatarTxt);
  $('chatAvatar').className='avatar'+(isGroup?' grp':'');
  $('chatStatus').textContent=subtitle||'';
  $('hdrCallBtns').style.display='';
  $('emojirrow').className='';
  loadMsgs(true);
  setTimeout(function(){try{$('msgIn').focus();}catch(e){}},250);
}
function openChat(el){
  chatWith=el.getAttribute('data-phone');chatName=dispName(el.getAttribute('data-name'),chatWith);chatGroup=null;chatBlocked=false;contacts.forEach(function(c){if(c.phone===chatWith)chatBlocked=!!c.blocked;});
  enterChat(chatName,avatarInitial(chatName),'',false,contactAvatar(chatWith));
}
function openGroupChat(el){
  chatGroup=el.getAttribute('data-id');chatGroupName=el.getAttribute('data-name');chatWith=null;
  var g=null;groups.forEach(function(x){if(x.id===chatGroup)g=x;});
  enterChat(chatGroupName,'👥',g?(g.memberNames||[]).join('، '):'',true);
}
function closeChat(){chatWith=null;chatGroup=null;stopRecord(false);showHome();}
function ticks(st){
  if(st==='read')return '<span class="ticks read">✓✓</span>';
  if(st==='delivered')return '<span class="ticks">✓✓</span>';
  return '<span class="ticks">✓</span>';
}

function bubbleHtml(m){
  var h='<div class="bubble '+(m.mine?'me':'them')+'" ondblclick="openReact(\\''+m.id+'\\')">';
  if(chatGroup&&!m.mine)h+='<div class="sender">'+(m.fromAvatar?'<img src="'+m.fromAvatar+'" alt="">':'')+esc(dispName(m.fromName,m.from))+'</div>';
  if(m.type==='image'&&m.data){
    h+='<img class="msgimg" src="'+m.data+'" alt="صورة" onclick="viewImage(\\''+m.id+'\\')">';
    if(m.text)h+='<div>'+esc(m.text)+'</div>';
  }else if(m.type==='voice'&&m.data){
    h+='<audio controls preload="metadata" src="'+m.data+'"></audio>';
    h+='<div class="voicelab">🎤 رسالة صوتية'+(m.duration?' • '+fmtDur(m.duration):'')+'</div>';
  }else{
    h+='<div>'+esc(m.text)+'</div>';
  }
  if(m.reactions&&m.reactions.length){
    h+='<div class="reactions">';
    m.reactions.forEach(function(r){h+='<span class="'+(r.mine?'mine':'')+'">'+r.emoji+(r.count>1?' '+r.count:'')+'</span>';});
    h+='</div>';
  }
  h+='<div class="bmeta"><button type="button" class="reactbtn" title="تفاعل" onclick="openReact(\\''+m.id+'\\')">☺</button><span>'+fmtTime(m.at)+'</span>'+(m.mine?ticks(m.status):'')+'</div>';
  h+='</div>';
  return h;
}
function loadMsgs(scroll){
  if(!chatWith&&!chatGroup)return;
  var url=chatGroup?('/api/messages?group='+encodeURIComponent(chatGroup)):('/api/messages?with='+encodeURIComponent(chatWith));
  api(url).then(function(j){
    lastMsgs=j.messages||[];
    if(chatGroup){
      if(j.typingNames&&j.typingNames.length)$('chatStatus').textContent=j.typingNames.join('، ')+' يكتب الآن…';
      else if(j.group)$('chatStatus').textContent=(j.group.memberNames||[]).join('، ');
    }else if(j.other){
      chatName=dispName(j.other.name,j.other.phone);$('chatName').textContent=chatName;
      $('chatAvatar').innerHTML=avatarInner(chatName,j.other.avatar);
      chatBlocked=!!j.other.blocked;
      $('chatStatus').textContent=j.typing?'يكتب الآن…':(chatBlocked?'محظور 🚫':(lastSeenText(j.other)||j.other.about||''));
    }
    var h='';
    lastMsgs.forEach(function(m){h+=bubbleHtml(m);});
    var box=$('msgs');var nearBottom=box.scrollHeight-box.scrollTop-box.clientHeight<180;
    var emptyTxt=chatGroup?('ابدأ المحادثة في مجموعة '+esc(chatGroupName)):('ابدأ المحادثة مع '+esc(dispName(chatName,chatWith)));
    if(box.innerHTML!==h||scroll){
      box.innerHTML=h||'<div class="empty">'+emptyTxt+'</div>';
      if(scroll||nearBottom)box.scrollTop=box.scrollHeight;
    }
  }).catch(function(){});
}
function sendPayload(payload){
  if(chatGroup)payload.group=chatGroup;else payload.to=chatWith;
  return api('/api/messages','POST',payload).then(function(){loadMsgs(true);loadHomeData();});
}
function sendMsg(){
  var inp=$('msgIn');var text=inp.value.trim();if(!text||(!chatWith&&!chatGroup))return;
  inp.value='';$('emojirrow').className='';
  sendPayload({type:'text',text:text}).catch(function(e){toast(e.message);inp.value=text;});
}
function onTyping(){
  var now=Date.now();if((!chatWith&&!chatGroup)||now-lastTypingSent<2500)return;lastTypingSent=now;
  api('/api/typing','POST',chatGroup?{group:chatGroup}:{to:chatWith}).catch(function(){});
}
function toggleEmoji(){
  var row=$('emojirrow');
  if(row.className==='open'){row.className='';return;}
  if(!row.innerHTML){
    var h='';
    EMOJIS.forEach(function(e){h+='<button type="button" onclick="insertEmoji(this)">'+e+'</button>';});
    row.innerHTML=h;
  }
  row.className='open';
}
function insertEmoji(btn){var inp=$('msgIn');inp.value=inp.value+btn.textContent;inp.focus();}
function openReact(id){reactMsgId=id;$('reactsheet').className='sheet open';}
function closeReact(){$('reactsheet').className='sheet';reactMsgId=null;}
function reactWith(emoji){
  if(!reactMsgId){closeReact();return;}
  var id=reactMsgId;closeReact();
  api('/api/messages/react','POST',{id:id,emoji:emoji}).then(function(){loadMsgs(false);}).catch(function(e){toast(e.message);});
}
function viewImage(id){
  var m=null;lastMsgs.forEach(function(x){if(x.id===id)m=x;});
  if(!m||!m.data)return;
  $('imgBig').src=m.data;
  $('imgCaption').textContent=m.text||'';
  $('imgOverlay').className='overlay open';
}
function closeOverlay(id){$(id).className='overlay';}
function pickImage(){
  if(!chatWith&&!chatGroup)return;
  $('imgFile').click();
}
function handleImage(input){
  var file=input.files&&input.files[0];
  input.value='';
  if(!file)return;
  if(file.type.indexOf('image/')!==0){toast('اختر ملف صورة من فضلك');return;}
  var url=URL.createObjectURL(file);
  var img=new Image();
  img.onload=function(){
    try{
      var scale=Math.min(1,800/Math.max(img.width,img.height));
      var data='';
      for(var attempt=0;attempt<4;attempt++){
        var w=Math.max(1,Math.round(img.width*scale));
        var hgt=Math.max(1,Math.round(img.height*scale));
        var canvas=document.createElement('canvas');canvas.width=w;canvas.height=hgt;
        canvas.getContext('2d').drawImage(img,0,0,w,hgt);
        data=canvas.toDataURL('image/jpeg',attempt===0?0.72:0.55);
        if(data.length<900000)break;
        scale=scale*0.7;
      }
      URL.revokeObjectURL(url);
      if(data.length>980000){toast('الصورة كبيرة جدًا، جرّب صورة أصغر');return;}
      var caption=$('msgIn').value.trim();$('msgIn').value='';
      toast('جارٍ إرسال الصورة… 📷');
      sendPayload({type:'image',data:data,mime:'image/jpeg',text:caption}).catch(function(e){toast(e.message);});
    }catch(e){toast('تعذّرت قراءة الصورة، جرّب صورة أخرى');}
  };
  img.onerror=function(){URL.revokeObjectURL(url);toast('تعذّرت قراءة الصورة، جرّب صورة أخرى');};
  img.src=url;
}

var mediaPrefs={micId:'',camId:'',echoCancellation:true,noiseSuppression:true};
try{var _mp=JSON.parse(localStorage.getItem('berjawiMediaPrefs')||'{}');if(_mp&&typeof _mp==='object'){if(typeof _mp.micId==='string')mediaPrefs.micId=_mp.micId;if(typeof _mp.camId==='string')mediaPrefs.camId=_mp.camId;if(typeof _mp.echoCancellation==='boolean')mediaPrefs.echoCancellation=_mp.echoCancellation;if(typeof _mp.noiseSuppression==='boolean')mediaPrefs.noiseSuppression=_mp.noiseSuppression;}}catch(e){}
var permStates={mic:'unknown',cam:'unknown'};
var camPreviewStream=null,micTestStream=null,micTestCtx=null,micTestAnalyser=null,micTestSource=null,micTestRaf=null;
function saveMediaPrefs(){try{localStorage.setItem('berjawiMediaPrefs',JSON.stringify(mediaPrefs));}catch(e){}}
function audioConstraintObj(withDevice){var a={echoCancellation:mediaPrefs.echoCancellation,noiseSuppression:mediaPrefs.noiseSuppression,autoGainControl:true};if(withDevice&&mediaPrefs.micId)a.deviceId={ideal:mediaPrefs.micId};return a;}
function videoConstraintObj(withDevice){var v={facingMode:'user',width:{ideal:640},height:{ideal:480}};if(withDevice&&mediaPrefs.camId)v.deviceId={ideal:mediaPrefs.camId};return v;}
function videoConstraintsList(){return [{audio:audioConstraintObj(true),video:videoConstraintObj(true)},{audio:audioConstraintObj(false),video:videoConstraintObj(false)},{audio:true,video:{facingMode:'user'}},{audio:true,video:true}];}
function setSelectValue(sel,val){if(!sel)return;for(var i=0;i<sel.options.length;i++){if(sel.options[i].value===val){sel.value=val;return;}}}
function syncMediaPrefsUI(){
  if(!$('micDeviceSel'))return;
  $('echoCancel').checked=mediaPrefs.echoCancellation;
  $('noiseSuppress').checked=mediaPrefs.noiseSuppression;
  setSelectValue($('micDeviceSel'),mediaPrefs.micId);
  setSelectValue($('camDeviceSel'),mediaPrefs.camId);
}
function saveMediaPrefsFromUI(){
  mediaPrefs.micId=$('micDeviceSel').value;
  mediaPrefs.camId=$('camDeviceSel').value;
  mediaPrefs.echoCancellation=$('echoCancel').checked;
  mediaPrefs.noiseSuppression=$('noiseSuppress').checked;
  saveMediaPrefs();
  $('mediaTestStatus').textContent='تم حفظ اختيارك ✓ سيُستخدم في المكالمات والرسائل الصوتية وتصوير الحالة القادمة.';
}
function permText(state){
  if(state==='granted')return '✅ مسموح';
  if(state==='denied')return '⛔ محظور';
  if(state==='prompt')return '❓ لم يُطلب بعد — اضغط زر السماح';
  return 'غير معروف في هذا المتصفح — جرّب زر السماح';
}
function setPermStatus(kind,state){
  permStates[kind]=state||'unknown';
  var el=$(kind==='mic'?'permMicStatus':'permCamStatus');
  if(el)el.textContent=permText(permStates[kind]);
  updatePermGuide();
}
function updatePermGuide(){
  var el=$('permGuide');if(!el)return;
  if(permStates.mic==='denied'||permStates.cam==='denied'){
    el.textContent='⛔ في إذن محظور حاليًا. المتصفح ما رح يطلبه من جديد لوحده: فعّل إذن الموقع لهذا الرابط من أيقونة القفل 🔒 جنب الرابط، وفعّل إذن تطبيق الهاتف (Chrome أو Berjawi App) من إعدادات الهاتف ← التطبيقات ← الأذونات، وبعدين ارجع واضغط «حاول من جديد» ثم زر السماح.';
  }else if(permStates.mic==='granted'&&permStates.cam==='granted'){
    el.textContent='✅ الميكروفون والكاميرا مسموحين. تقدر تجرّب المعاينة ومستوى الصوت تحت، وتختار الجهاز اللي بدك ياه.';
  }else{
    el.textContent='اضغط «السماح بالميكروفون» أو «السماح بالكاميرا» كل واحد لوحده، ووافق على الطلب اللي بيظهر. إذا ما ظهر طلب، معناها الإذن محظور من إعدادات الموقع أو من إعدادات تطبيق الهاتف — شوف الشرح تحت.';
  }
}
function refreshPermStatus(){
  var nb=nativeBridge();
  if(nb){try{setPermStatus('mic',nb.hasMic()?'granted':'prompt');setPermStatus('cam',nb.hasCam()?'granted':'prompt');}catch(e){}refreshDeviceLists();return;}
  if(!navigator.permissions||!navigator.permissions.query){
    setPermStatus('mic','unknown');setPermStatus('cam','unknown');refreshDeviceLists();return;
  }
  [['mic','microphone'],['cam','camera']].forEach(function(pair){
    try{
      navigator.permissions.query({name:pair[1]}).then(function(res){
        setPermStatus(pair[0],res.state);
        try{res.onchange=function(){setPermStatus(pair[0],res.state);refreshDeviceLists();};}catch(e){}
      }).catch(function(){setPermStatus(pair[0],'unknown');});
    }catch(e){setPermStatus(pair[0],'unknown');}
  });
  refreshDeviceLists();
}
function populateDeviceSelect(sel,devices,kind,defaultLabel,savedId,prefix){
  if(!sel)return;
  var h='<option value="">'+defaultLabel+'</option>';
  var count=0,found=false;
  (devices||[]).forEach(function(d){
    if(d.kind!==kind||!d.deviceId)return;
    count++;
    if(d.deviceId===savedId)found=true;
    h+='<option value="'+esc(d.deviceId)+'">'+esc(d.label||(prefix+' '+count))+'</option>';
  });
  if(savedId&&!found)h+='<option value="'+esc(savedId)+'">الجهاز المحفوظ سابقًا</option>';
  sel.innerHTML=h;
  sel.value=savedId||'';
}
function refreshDeviceLists(){
  if(!navigator.mediaDevices||!navigator.mediaDevices.enumerateDevices){
    populateDeviceSelect($('micDeviceSel'),[],'audioinput','الافتراضي (حسب الهاتف)',mediaPrefs.micId,'ميكروفون');
    populateDeviceSelect($('camDeviceSel'),[],'videoinput','الافتراضية (حسب الهاتف)',mediaPrefs.camId,'كاميرا');
    return;
  }
  navigator.mediaDevices.enumerateDevices().then(function(devices){
    populateDeviceSelect($('micDeviceSel'),devices,'audioinput','الافتراضي (حسب الهاتف)',mediaPrefs.micId,'ميكروفون');
    populateDeviceSelect($('camDeviceSel'),devices,'videoinput','الافتراضية (حسب الهاتف)',mediaPrefs.camId,'كاميرا');
    syncMediaPrefsUI();
  }).catch(function(){});
}
function mediaSupportError(){
  if(!window.isSecureContext){var e=new Error('insecure');e.name='SecurityError';return e;}
  if(!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia){var e2=new Error('getUserMedia unsupported');e2.name='TypeError';return e2;}
  return null;
}
function gumChecked(c){var e=mediaSupportError();if(e)return Promise.reject(e);return navigator.mediaDevices.getUserMedia(c);}
function nativeBridge(){try{return (window.BerjawiNative&&window.BerjawiNative.isNativeApp&&window.BerjawiNative.isNativeApp())?window.BerjawiNative:null;}catch(e){return null;}}
function gumSingleWithFallback(kind){
  var isMic=(kind==='mic');
  var saved=isMic?mediaPrefs.micId:mediaPrefs.camId;
  var first=isMic?{audio:audioConstraintObj(true)}:{video:videoConstraintObj(true)};
  var second=isMic?{audio:audioConstraintObj(false)}:{video:videoConstraintObj(false)};
  return gumChecked(first).catch(function(err){
    if(saved){if(isMic)mediaPrefs.micId='';else mediaPrefs.camId='';saveMediaPrefs();}
    return gumChecked(second).catch(function(){return gumChecked(isMic?{audio:true}:{video:true});});
  });
}
function requestSinglePermission(kind){
  stopMediaTests();
  var isMic=(kind==='mic');
  var what=isMic?'الميكروفون':'الكاميرا';
  $('mediaTestStatus').textContent='جارٍ طلب إذن '+what+' لوحده… وافق على الطلب اللي بيظهر.';
  var nb=nativeBridge(),waitMs=0;
  if(nb){try{if(isMic&&!nb.hasMic()){nb.requestMic();waitMs=1500;}if(!isMic&&!nb.hasCam()){nb.requestCam();waitMs=1500;}}catch(e){}}
  setTimeout(function(){gumSingleWithFallback(kind).then(function(stream){
    stream.getTracks().forEach(function(t){t.stop();});
    toast('✅ تم السماح بـ'+what);
    $('mediaTestStatus').textContent='✅ إذن '+what+' شغّال. تقدر تجرّبه تحت.';
    setPermStatus(kind,'granted');
    refreshPermStatus();refreshDeviceLists();
  }).catch(function(e){
    $('mediaTestStatus').textContent=mediaErrorMessage(e,isMic?'audio':'camera');
    showMediaError(e,isMic?'audio':'camera');
    refreshPermStatus();
  });},waitMs);
}
function stopCamPreview(){
  if(camPreviewStream){camPreviewStream.getTracks().forEach(function(t){t.stop();});camPreviewStream=null;}
  var v=$('camPreview');if(v){v.srcObject=null;v.style.display='none';}
  var b=$('camPreviewBtn');if(b)b.textContent='🎥 بدء معاينة الكاميرا';
}
function toggleCamPreview(){
  if(camPreviewStream){stopCamPreview();$('mediaTestStatus').textContent='تم إيقاف معاينة الكاميرا.';return;}
  $('mediaTestStatus').textContent='جارٍ تشغيل معاينة الكاميرا…';
  gumSingleWithFallback('cam').then(function(stream){
    camPreviewStream=stream;
    var v=$('camPreview');v.srcObject=stream;v.style.display='block';
    var pr=v.play&&v.play();if(pr&&pr.catch)pr.catch(function(){});
    $('camPreviewBtn').textContent='⏹ إيقاف معاينة الكاميرا';
    $('mediaTestStatus').textContent='🎥 المعاينة شغّالة — هيك رح تشوفك الكاميرا المختارة بالمكالمات.';
    setPermStatus('cam','granted');refreshDeviceLists();
  }).catch(function(e){
    stopCamPreview();
    $('mediaTestStatus').textContent=mediaErrorMessage(e,'camera');
    showMediaError(e,'camera');refreshPermStatus();
  });
}
function stopMicTest(){
  if(micTestRaf)cancelAnimationFrame(micTestRaf);micTestRaf=null;
  if(micTestSource){try{micTestSource.disconnect();}catch(e){}micTestSource=null;}
  if(micTestCtx){try{micTestCtx.close();}catch(e){}micTestCtx=null;}
  micTestAnalyser=null;
  if(micTestStream){micTestStream.getTracks().forEach(function(t){t.stop();});micTestStream=null;}
  var bar=$('micLevelBar');if(bar)bar.style.width='0%';
  var txt=$('micLevelText');if(txt)txt.textContent='مستوى صوت الميكروفون: —';
  var b=$('micTestBtn');if(b)b.textContent='🎤 بدء تجربة الميكروفون';
}
function toggleMicTest(){
  if(micTestStream){stopMicTest();$('mediaTestStatus').textContent='تم إيقاف تجربة الميكروفون.';return;}
  $('mediaTestStatus').textContent='جارٍ تشغيل تجربة الميكروفون… تكلم وشوف الشريط بيتحرك.';
  gumSingleWithFallback('mic').then(function(stream){
    micTestStream=stream;
    var AC=window.AudioContext||window.webkitAudioContext;
    if(!AC)throw new Error('WebAudio unsupported');
    micTestCtx=new AC();
    if(micTestCtx.resume)micTestCtx.resume();
    micTestAnalyser=micTestCtx.createAnalyser();
    micTestAnalyser.fftSize=512;
    micTestSource=micTestCtx.createMediaStreamSource(stream);
    micTestSource.connect(micTestAnalyser);
    $('micTestBtn').textContent='⏹ إيقاف تجربة الميكروفون';
    $('mediaTestStatus').textContent='🎤 التجربة شغّالة — تكلم، ولازم شريط مستوى الصوت يتحرك مع صوتك.';
    setPermStatus('mic','granted');refreshDeviceLists();
    var data=new Uint8Array(micTestAnalyser.fftSize);
    function loop(){
      if(!micTestAnalyser)return;
      micTestAnalyser.getByteTimeDomainData(data);
      var sum=0;
      for(var i=0;i<data.length;i++){var v=(data[i]-128)/128;sum+=v*v;}
      var rms=Math.sqrt(sum/data.length);
      var pct=Math.min(100,Math.round(rms*320));
      $('micLevelBar').style.width=pct+'%';
      $('micLevelText').textContent='مستوى صوت الميكروفون: '+pct+'%'+(pct>4?' — عم نسمعك ✓':' — تكلم أقرب للميكروفون');
      micTestRaf=requestAnimationFrame(loop);
    }
    loop();
  }).catch(function(e){
    stopMicTest();
    $('mediaTestStatus').textContent=mediaErrorMessage(e,'audio');
    showMediaError(e,'audio');refreshPermStatus();
  });
}
function stopMediaTests(){stopCamPreview();stopMicTest();}
function initMediaSettings(){
  syncMediaPrefsUI();
  updatePermGuide();
  refreshDeviceLists();
  if(!initMediaSettings._bound){
    initMediaSettings._bound=true;
    window.addEventListener('pagehide',function(){stopMediaTests();});
    if(navigator.mediaDevices&&navigator.mediaDevices.addEventListener){
      try{navigator.mediaDevices.addEventListener('devicechange',function(){refreshDeviceLists();});}catch(e){}
    }
  }
}

function mediaErrorMessage(e,kind){
  var name=(e&&e.name)||'';
  var what=kind==='video'?'الكاميرا والميكروفون':(kind==='camera'?'الكاميرا':'الميكروفون');
  var detail=name?(' ('+name+')'):'';
  if(!window.isSecureContext)return 'لا يمكن استخدام '+what+' لأن الرابط غير آمن. افتح التطبيق من رابط HTTPS'+detail;
  if(name==='NotAllowedError'||name==='SecurityError')return 'تم رفض إذن '+what+detail+'. في طبقتين للإذن: (1) إذن الموقع لهذا الرابط من المتصفح (أيقونة القفل 🔒 جنب الرابط)، و(2) إذن تطبيق الهاتف (Chrome أو Berjawi App) من إعدادات الهاتف ← التطبيقات ← الأذونات. فعّل الاثنين، ثم جرّب من الإعدادات ← إعدادات الكاميرا والميكروفون ← حاول من جديد.';
  if(name==='NotFoundError'||name==='DevicesNotFoundError')return 'لم يتم العثور على '+what+' في هذا الجهاز'+detail;
  if(name==='NotReadableError'||name==='TrackStartError'||name==='AbortError')return what+' مشغول أو تعذّر تشغيله'+detail+'. أغلق أي تطبيق آخر يستخدمه وحاول من جديد.';
  if(name==='OverconstrainedError'||name==='ConstraintNotSatisfiedError')return 'إعدادات '+what+' غير مدعومة في هذا الجهاز'+detail;
  if(name==='TypeError')return 'المتصفح أو التطبيق لا يدعم الوصول إلى '+what+detail+'. جرّب تحديث التطبيق أو افتح الرابط في Chrome.';
  return 'تعذّر تشغيل '+what+detail+((e&&e.message)?': '+e.message:'')+'. حاول من جديد.';
}
function showMediaError(e,kind){toast(mediaErrorMessage(e,kind),9000);}
function gumOnce(c){return navigator.mediaDevices.getUserMedia(c);}
function gumFallback(list){
  if(!window.isSecureContext){var e=new Error('insecure');e.name='SecurityError';return Promise.reject(e);}
  if(!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia){var e2=new Error('getUserMedia unsupported');e2.name='TypeError';return Promise.reject(e2);}
  var i=0,lastErr=null;
  function next(){
    if(i>=list.length)return Promise.reject(lastErr||new Error('no constraints'));
    var c=list[i++];
    return gumOnce(c).catch(function(err){lastErr=err;return next();});
  }
  return next();
}
function audioConstraintsList(){
  return [
    {audio:audioConstraintObj(true)},
    {audio:audioConstraintObj(false)},
    {audio:{echoCancellation:mediaPrefs.echoCancellation,noiseSuppression:mediaPrefs.noiseSuppression}},
    {audio:true}
  ];
}
function pickRecorderMime(candidates){
  if(typeof MediaRecorder==='undefined')return '';
  for(var i=0;i<candidates.length;i++){
    try{if(MediaRecorder.isTypeSupported&&MediaRecorder.isTypeSupported(candidates[i]))return candidates[i];}catch(e){}
  }
  return '';
}
function makeRecorder(stream,candidates,extra){
  var mime=pickRecorderMime(candidates);
  var opts={};if(extra)for(var k in extra)opts[k]=extra[k];
  if(mime)opts.mimeType=mime;
  try{return new MediaRecorder(stream,opts);}catch(e){}
  try{return new MediaRecorder(stream,mime?{mimeType:mime}:undefined);}catch(e2){}
  return new MediaRecorder(stream);
}
var recorder=null,recChunks=[],recStream=null,recStart=0,recTimerInt=null,recSend=false,recStarting=false,recStopQueued=false,recMime='';
function toggleRecord(){
  if(recorder&&recorder.state==='recording'){stopRecord(true);return;}
  if(recStarting){recStopQueued=true;return;}
  startRecord();
}
function resetRecUI(){
  $('recbar').className='';var b=$('micBtn');if(b){b.className='compbtn';b.textContent='🎤';}
  if(recTimerInt)clearInterval(recTimerInt);recTimerInt=null;
}
function startRecord(){
  if(!chatWith&&!chatGroup){toast('افتح محادثة أولًا');return;}
  if(recStarting||(recorder&&recorder.state==='recording'))return;
  if(typeof MediaRecorder==='undefined'){
    toast('التسجيل الصوتي غير مدعوم في هذا التطبيق/المتصفح (MediaRecorder). حدّث Berjawi App أو جرّب Chrome 🎤',9000);
    return;
  }
  stopMediaTests();
  recStarting=true;recStopQueued=false;
  var b=$('micBtn');if(b)b.textContent='…';
  gumFallback(audioConstraintsList()).then(function(stream){
    recStarting=false;recStream=stream;recChunks=[];recSend=false;
    try{
      recorder=makeRecorder(stream,['audio/mp4','audio/webm;codecs=opus','audio/webm','audio/ogg;codecs=opus','audio/aac'],{audioBitsPerSecond:32000});
    }catch(e){
      showMediaError(e,'audio');stream.getTracks().forEach(function(t){t.stop();});recStream=null;resetRecUI();return;
    }
    recMime=recorder.mimeType||'';
    recorder.ondataavailable=function(ev){if(ev.data&&ev.data.size)recChunks.push(ev.data);};
    recorder.onerror=function(ev){toast('حدث خطأ أثناء التسجيل'+(ev&&ev.error&&ev.error.name?' ('+ev.error.name+')':'')+'، حاول من جديد 🎤',8000);stopRecord(false);};
    recorder.onstop=function(){
      var dur=Math.max(1,Math.round((Date.now()-recStart)/1000));
      if(recStream){recStream.getTracks().forEach(function(t){t.stop();});recStream=null;}
      resetRecUI();
      var send=recSend;var mime=recMime;recorder=null;recMime='';
      if(!send){recChunks=[];return;}
      if(!recChunks.length){toast('لم يتم تسجيل أي صوت، اضغط مطولًا على الميكروفون وتكلم ثم اتركه 🎤',8000);return;}
      var blobType=mime||(recChunks[0]&&recChunks[0].type)||'audio/webm';
      var blob=new Blob(recChunks,{type:blobType});
      recChunks=[];
      if(!blob.size){toast('التسجيل فارغ، حاول من جديد 🎤');return;}
      if(blob.size>1000000){toast('الرسالة الصوتية طويلة جدًا، سجّل رسالة أقصر 🎤');return;}
      var reader=new FileReader();
      reader.onload=function(){
        toast('جارٍ إرسال الرسالة الصوتية… 🎤');
        sendPayload({type:'voice',data:String(reader.result||''),mime:blob.type||blobType,duration:dur,text:''}).catch(function(e){toast(e.message,8000);});
      };
      reader.onerror=function(){toast('تعذّر إرسال الرسالة الصوتية، حاول مرة أخرى',8000);};
      reader.readAsDataURL(blob);
    };
    try{recorder.start(250);}catch(e){
      showMediaError(e,'audio');
      stream.getTracks().forEach(function(t){t.stop();});recStream=null;recorder=null;resetRecUI();return;
    }
    recStart=Date.now();
    $('recbar').className='open';$('micBtn').className='compbtn rec';$('micBtn').textContent='⏹';
    $('recTimer').textContent='0:00';
    recTimerInt=setInterval(function(){$('recTimer').textContent=fmtDur((Date.now()-recStart)/1000);},400);
    setTimeout(function(){if(recorder&&recorder.state==='recording')stopRecord(true);},120000);
    if(recStopQueued){recStopQueued=false;setTimeout(function(){stopRecord(true);},350);}
  }).catch(function(e){
    recStarting=false;recStopQueued=false;resetRecUI();showMediaError(e,'audio');
  });
}
function stopRecord(send){
  recSend=!!send;
  if(recStarting){recStopQueued=!!send;return;}
  if(recorder&&recorder.state==='recording'){try{recorder.requestData&&recorder.requestData();}catch(e){}try{recorder.stop();}catch(e){resetRecUI();}}
  else resetRecUI();
}
var micPointerSeen=false,micDownAt=0,micStartedByPress=false,micStoppedByPress=false;
function bindMic(){
  var b=$('micBtn');if(!b||b._bound)return;b._bound=true;
  b.addEventListener('contextmenu',function(ev){ev.preventDefault();});
  if(window.PointerEvent){
    b.addEventListener('pointerdown',function(ev){
      ev.preventDefault();micPointerSeen=true;micDownAt=Date.now();micStartedByPress=false;micStoppedByPress=false;
      try{b.setPointerCapture(ev.pointerId);}catch(e){}
      if(recorder&&recorder.state==='recording'){micStoppedByPress=true;stopRecord(true);}
      else if(!recStarting){micStartedByPress=true;startRecord();}
    });
    function micUp(ev){
      if(ev)ev.preventDefault();
      var held=Date.now()-micDownAt;
      // Press-and-hold: releasing after a hold sends. Short tap: keep recording (tap again to stop/send).
      if(micStartedByPress&&held>=600)stopRecord(true);
      micStartedByPress=false;
    }
    b.addEventListener('pointerup',micUp);
    b.addEventListener('pointercancel',micUp);
  }
  b.addEventListener('click',function(ev){
    // Keyboard / no-PointerEvent fallback only; pointer flow already handled it.
    if(micPointerSeen){micPointerSeen=false;return;}
    toggleRecord();
  });
}
function loadCalls(){
  if(!token)return;
  api('/api/call/history').then(function(j){callHistory=j.calls||[];setBadges(j.badges);renderCalls();}).catch(function(){});
}
function renderCalls(){
  var h='';
  callHistory.forEach(function(c){
    var missed=(c.status==='missed'&&c.direction==='incoming');
    var label='';
    if(missed)label='مكالمة فائتة';
    else if(c.status==='rejected')label=c.direction==='incoming'?'رفضتها':'رُفضت';
    else if(c.status==='completed'||c.status==='ended')label=c.direction==='incoming'?'واردة':'صادرة';
    else label=c.direction==='incoming'?'واردة':'صادرة';
    var arrow=c.direction==='incoming'?'↙':'↗';
    h+='<div class="contact" onclick="callBack(this)" data-phone="'+esc(c.peer)+'" data-name="'+esc(dispName(c.peerName,c.peer))+'" data-type="'+esc(c.type)+'">';
    h+=avatarHtml(dispName(c.peerName,c.peer),c.peerAvatar,'',null);
    h+='<div class="main"><div class="nm'+(missed?' missed':'')+'">'+esc(dispName(c.peerName,c.peer))+'</div>';
    h+='<div class="last"><span class="dir '+(missed?'missed':'incall')+'">'+arrow+'</span> '+label+(c.group?' • 👥 جماعية':'')+' • '+(c.type==='video'?'🎥 فيديو':'📞 صوت')+(c.durationSec?' • '+fmtDur(c.durationSec):'')+'</div></div>';
    h+='<div class="meta"><div class="tm">'+fmtWhen(c.at)+'</div><div style="font-size:19px;margin-top:3px">'+(c.type==='video'?'🎥':'📞')+'</div></div>';
    h+='</div>';
  });
  $('callsList').innerHTML=h||'<div class="empty">لا توجد مكالمات بعد.<br>اتصل بشخص من «جهات الاتصال» أو من داخل المحادثة 📞</div>';
}
function callBack(el){startCallWith(el.getAttribute('data-phone'),dispName(el.getAttribute('data-name'),el.getAttribute('data-phone')),el.getAttribute('data-type')||'voice');}
function loadStatus(){
  if(!token)return;
  api('/api/status').then(function(j){statusData=j;setBadges(j.badges);renderStatus();}).catch(function(){});
}
function statusRow(s,mine){
  var h='<div class="contact" onclick="viewStatus(this)" data-id="'+esc(s.id)+'" data-mine="'+(mine?'1':'0')+'">';
  h+=avatarHtml(dispName(s.name,s.from),s.avatar,'ring',null);
  var prev=s.type==='photo'?('📷 صورة'+(s.text?' — '+s.text:'')):(s.type==='video'?('🎥 فيديو'+(s.duration?' '+fmtDur(s.duration):'')+(s.text?' — '+s.text:'')):s.text);
  h+='<div class="main"><div class="nm">'+esc(mine?'حالتي':dispName(s.name,s.from))+'</div><div class="last">'+esc(prev)+'</div></div>';
  h+='<div class="meta"><div class="tm">'+timeAgo(s.at)+'</div></div>';
  if(mine)h+='<button type="button" class="delbtn" onclick="event.stopPropagation();deleteStatus(\\''+s.id+'\\')">حذف</button>';
  h+='</div>';
  return h;
}
function renderStatus(){
  var mh='';
  (statusData.mine||[]).forEach(function(s){mh+=statusRow(s,true);});
  $('myStatus').innerHTML=mh;
  var h='';
  (statusData.others||[]).forEach(function(s){h+=statusRow(s,false);});
  $('statusList').innerHTML=h||'<div class="empty">لا توجد حالات بعد من الأصدقاء.<br>انشر حالتك وخليهم يشوفوها ⭕</div>';
}
function postStatus(){
  var text=$('statusIn').value.trim();
  if(!text){toast('اكتب حالتك أولًا');return;}
  api('/api/status','POST',{text:text}).then(function(){
    $('statusIn').value='';toast('تم نشر حالتك ⭕');loadStatus();
  }).catch(function(e){toast(e.message);});
}
function deleteStatus(id){
  api('/api/status/delete','POST',{id:id}).then(function(){toast('تم حذف الحالة');loadStatus();}).catch(function(e){toast(e.message);});
}
var statusTimer=null,statusDurMs=5000,statusStart=0;
function closeStatusView(){
  if(statusTimer)clearInterval(statusTimer);statusTimer=null;
  var v=$('statusViewMedia');try{v.pause();v.removeAttribute('src');v.load();}catch(e){}
  $('statusOverlay').className='overlay';
}
function toggleStatusMute(){
  var v=$('statusViewMedia');v.muted=!v.muted;
  $('statusMuteBtn').textContent=v.muted?'🔇 تشغيل الصوت':'🔊 كتم الصوت';
  if(!v.muted){var pr=v.play();if(pr&&pr.catch)pr.catch(function(){});}
}
function viewStatus(el){
  var id=el.getAttribute('data-id');var mine=el.getAttribute('data-mine')==='1';
  var list=mine?(statusData.mine||[]):(statusData.others||[]);
  var s=null;list.forEach(function(x){if(x.id===id)s=x;});
  if(!s)return;
  if(statusTimer)clearInterval(statusTimer);
  $('statusViewName').textContent=mine?'حالتي':dispName(s.name,s.from);
  $('statusViewTime').textContent=fmtWhen(s.at)+' • '+timeAgo(s.at);
  var img=$('statusViewImg'),vid=$('statusViewMedia'),txt=$('statusViewText'),mute=$('statusMuteBtn');
  img.style.display='none';vid.style.display='none';mute.style.display='none';txt.textContent='';
  try{vid.pause();vid.removeAttribute('src');}catch(e){}
  statusDurMs=5000;
  if(s.type==='photo'&&s.data){img.src=s.data;img.style.display='block';txt.textContent=s.text||'';txt.style.fontSize='19px';}
  else if(s.type==='video'&&s.data){
    vid.src=s.data;vid.style.display='block';vid.muted=true;vid.playsInline=true;
    txt.textContent=s.text||'';txt.style.fontSize='19px';
    mute.style.display='block';mute.textContent='🔇 تشغيل الصوت';
    statusDurMs=Math.max(3000,Math.min(180000,(s.duration||30)*1000));
    vid.onloadedmetadata=function(){if(vid.duration&&isFinite(vid.duration))statusDurMs=Math.min(180000,vid.duration*1000);};
    vid.onended=function(){closeStatusView();};
    var pr=vid.play();if(pr&&pr.catch)pr.catch(function(){toast('اضغط تشغيل الصوت لسماع الفيديو');});
  }else{txt.textContent=s.text||'';txt.style.fontSize='29px';}
  $('statusOverlay').className='overlay open';
  statusStart=Date.now();$('statusProgress').style.width='0%';
  statusTimer=setInterval(function(){
    var pct=Math.min(100,(Date.now()-statusStart)/statusDurMs*100);
    $('statusProgress').style.width=pct+'%';
    if(pct>=100)closeStatusView();
  },100);
}
function pickStatusPhoto(){$('statusPhotoFile').click();}
function pickStatusVideo(){$('statusVideoFile').click();}
function compressImageFile(file,maxPx,cb){
  var url=URL.createObjectURL(file);var img=new Image();
  img.onload=function(){
    try{
      var scale=Math.min(1,maxPx/Math.max(img.width,img.height));
      var canvas=document.createElement('canvas');
      canvas.width=Math.max(1,Math.round(img.width*scale));canvas.height=Math.max(1,Math.round(img.height*scale));
      canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);
      var data=canvas.toDataURL('image/jpeg',0.78);
      URL.revokeObjectURL(url);cb(data);
    }catch(e){URL.revokeObjectURL(url);toast('تعذّرت قراءة الصورة، جرّب صورة أخرى');}
  };
  img.onerror=function(){URL.revokeObjectURL(url);toast('تعذّرت قراءة الصورة، جرّب صورة أخرى');};
  img.src=url;
}
function handleStatusPhoto(input){
  var file=input.files&&input.files[0];input.value='';
  if(!file)return;
  if(file.type.indexOf('image/')!==0){toast('اختر ملف صورة من فضلك');return;}
  compressImageFile(file,900,function(data){
    if(data.length>1200000){toast('صورة الحالة كبيرة جدًا، جرّب صورة أصغر');return;}
    toast('جارٍ نشر حالة الصورة… 📷');
    api('/api/status','POST',{type:'photo',data:data,mime:'image/jpeg',text:$('statusIn').value.trim()}).then(function(){
      $('statusIn').value='';toast('تم نشر حالة الصورة ⭕');loadStatus();
    }).catch(function(e){toast(e.message);});
  });
}
function publishStatusVideo(blob,duration){
  if(duration>180){toast('فيديو الحالة أطول من 3 دقائق، اختر فيديو أقصر');return;}
  if(blob.size>13500000){toast('فيديو الحالة كبير جدًا (الحد حوالي 13 ميغابايت)، صوّر بجودة أقل أو فيديو أقصر');return;}
  var reader=new FileReader();
  reader.onload=function(){
    toast('جارٍ نشر حالة الفيديو… 🎥');
    api('/api/status','POST',{type:'video',data:String(reader.result||''),mime:blob.type||'video/mp4',duration:Math.round(duration),text:$('statusIn').value.trim()}).then(function(){
      $('statusIn').value='';toast('تم نشر حالة الفيديو ⭕');loadStatus();
    }).catch(function(e){toast(e.message);});
  };
  reader.onerror=function(){toast('تعذّر نشر الفيديو، حاول مرة أخرى');};
  reader.readAsDataURL(blob);
}
function handleStatusVideo(input){
  var file=input.files&&input.files[0];input.value='';
  if(!file)return;
  if(file.type.indexOf('video/')!==0){toast('اختر ملف فيديو من فضلك');return;}
  if(file.size>13500000){toast('فيديو الحالة كبير جدًا (الحد حوالي 13 ميغابايت)، صوّر بجودة أقل أو فيديو أقصر');return;}
  var url=URL.createObjectURL(file);var v=document.createElement('video');
  v.preload='metadata';
  v.onloadedmetadata=function(){
    var dur=v.duration||0;URL.revokeObjectURL(url);
    if(dur>180){toast('فيديو الحالة أطول من 3 دقائق، اختر فيديو أقصر');return;}
    publishStatusVideo(file,dur);
  };
  v.onerror=function(){URL.revokeObjectURL(url);toast('تعذّرت قراءة الفيديو، جرّب فيديو آخر');};
  v.src=url;
}
var stRecorder=null,stChunks=[],stStream=null,stStart=0,stTimerInt=null,stSend=false;
function recordStatusVideo(){
  if(!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia||typeof MediaRecorder==='undefined'){
    toast('تصوير الفيديو غير مدعوم في هذا المتصفح، اختر فيديو من هاتفك 🎥');return;
  }
  stopMediaTests();
  gumFallback(videoConstraintsList()).then(function(stream){
    stStream=stream;stChunks=[];stSend=false;
    $('statusRecVideo').srcObject=stream;$('statusRec').className='open';
    try{stRecorder=makeRecorder(stream,['video/mp4','video/webm;codecs=vp8,opus','video/webm'],{videoBitsPerSecond:600000,audioBitsPerSecond:64000});}catch(e){toast('تصوير الفيديو غير مدعوم في هذا التطبيق/المتصفح ('+((e&&e.name)||'MediaRecorder')+') 🎥',9000);stopStatusRecord(false);return;}
    stRecorder.ondataavailable=function(ev){if(ev.data&&ev.data.size)stChunks.push(ev.data);};
    stRecorder.onstop=function(){
      var dur=Math.max(1,(Date.now()-stStart)/1000);
      if(stStream){stStream.getTracks().forEach(function(t){t.stop();});stStream=null;}
      $('statusRecVideo').srcObject=null;$('statusRec').className='';
      if(stTimerInt)clearInterval(stTimerInt);stTimerInt=null;
      var send=stSend;var stMime=stRecorder?stRecorder.mimeType:'';stRecorder=null;
      if(!send||!stChunks.length)return;
      var blob=new Blob(stChunks,{type:stMime||(stChunks[0]&&stChunks[0].type)||'video/webm'});stChunks=[];
      publishStatusVideo(blob,Math.min(180,dur));
    };
    stRecorder.start(1000);stStart=Date.now();
    $('statusRecTimer').textContent='0:00 / 3:00';
    stTimerInt=setInterval(function(){$('statusRecTimer').textContent=fmtDur((Date.now()-stStart)/1000)+' / 3:00';},400);
    setTimeout(function(){if(stRecorder&&stRecorder.state==='recording')stopStatusRecord(true);},180000);
  }).catch(function(e){showMediaError(e,'video');});
}
function stopStatusRecord(send){
  stSend=!!send;
  if(stRecorder&&stRecorder.state==='recording'){try{stRecorder.stop();}catch(e){}}
  else{
    if(stStream){stStream.getTracks().forEach(function(t){t.stop();});stStream=null;}
    $('statusRecVideo').srcObject=null;$('statusRec').className='';
    if(stTimerInt)clearInterval(stTimerInt);stTimerInt=null;
  }
}
function pickAvatar(){$('avatarFile').click();}
function handleAvatar(input){
  var file=input.files&&input.files[0];input.value='';
  if(!file)return;
  if(file.type.indexOf('image/')!==0){toast('اختر ملف صورة من فضلك');return;}
  compressImageFile(file,256,function(data){
    if(data.length>400000){toast('الصورة الشخصية كبيرة جدًا، جرّب صورة أصغر');return;}
    toast('جارٍ حفظ الصورة الشخصية… 📷');
    api('/api/profile','POST',{avatar:data}).then(function(j){
      me=j.user;updateMeUI();toast('تم حفظ الصورة الشخصية ✓');loadHomeData();
    }).catch(function(e){toast(e.message);});
  });
}
function removeAvatar(){
  api('/api/profile','POST',{avatar:''}).then(function(j){
    me=j.user;updateMeUI();toast('تم حذف الصورة الشخصية');loadHomeData();
  }).catch(function(e){toast(e.message);});
}
function saveProfile(){
  var name=$('profNameIn').value.trim();
  api('/api/profile','POST',{name:name,about:$('profAboutIn').value.trim()}).then(function(j){me=j.user;if(j.settings)mySettings=j.settings;updateMeUI();renderSettings();toast(name?'تم حفظ الملف الشخصي ✓':'تم حفظ الملف الشخصي ✓ سيظهر رقم هاتفك بدل الاسم');loadHomeData();}).catch(function(e){toast(e.message,8000);});
}
var pc=null,localStream=null,callId=null,callPeer='',callPeerName='',callType='voice',callTimerInt=null,callStart=0,seenCand=0,callPoll=null,muted=false,camOff=false,incomingCall=null;
function rtcConfig(){return {iceServers:[{urls:'stun:stun.l.google.com:19302'}]};}
function getMedia(type){
  stopMediaTests();
  if(type==='video'){
    return gumFallback(videoConstraintsList()).catch(function(videoErr){
      return gumFallback(audioConstraintsList()).then(function(stream){
        camOff=true;
        toast('الكاميرا غير متاحة ('+((videoErr&&videoErr.name)||'خطأ')+')، تم بدء المكالمة صوتًا فقط 📞',9000);
        return stream;
      },function(){throw videoErr;});
    });
  }
  return gumFallback(audioConstraintsList());
}
var callRetryFn=null,callCloseFn=null;
function failCall(e,retryFn,closeFn){
  if(callPoll)clearInterval(callPoll);callPoll=null;
  if(gc&&gc.poll)clearInterval(gc.poll);
  if(pc){try{pc.close();}catch(err){}pc=null;}
  if(gc)Object.keys(gc.peers||{}).forEach(function(ph){try{gc.peers[ph].close();}catch(err){}});
  if(localStream){localStream.getTracks().forEach(function(t){t.stop();});localStream=null;}
  $('remoteVideo').srcObject=null;$('localVideo').srcObject=null;
  callRetryFn=retryFn||null;callCloseFn=closeFn||null;
  $('callui').className='open'+(gc?' gc':'');
  $('callState').textContent=(e&&e.userMessage)||mediaErrorMessage(e,callType==='video'?'video':'audio');
  $('callTimer').textContent='';
  $('callBtns').innerHTML='<div><button type="button" class="cbtn accept" onclick="retryCall()">↻</button><div class="cbtnlab">حاول من جديد</div></div><div><button type="button" class="cbtn end" onclick="closeCallError()">✕</button><div class="cbtnlab">إغلاق</div></div>';
}
function retryCall(){var f=callRetryFn;callRetryFn=null;callCloseFn=null;if(f)f();}
function closeCallError(){var f=callCloseFn;callRetryFn=null;callCloseFn=null;if(f)f();else{cleanupCall();cleanupGroupCall();}}
function showCallUI(name,state,mode,avatarImg){
  name=dispName(name,callPeer);
  $('callui').className='open';$('callName').textContent=name;$('callAvatar').innerHTML=avatarInner(name,avatarImg||contactAvatar(callPeer));$('callState').textContent=state;$('callTimer').textContent='';
  var h='';
  if(mode==='incoming'){
    h+='<div><button type="button" class="cbtn end" onclick="rejectCall()">📞</button><div class="cbtnlab">رفض</div></div>';
    h+='<div><button type="button" class="cbtn accept" onclick="acceptCall()">📞</button><div class="cbtnlab">قبول</div></div>';
  }else{
    h+='<div><button type="button" class="cbtn'+(muted?' off':'')+'" id="muteBtn" onclick="toggleMute()">🎤</button><div class="cbtnlab">كتم</div></div>';
    if(callType==='video')h+='<div><button type="button" class="cbtn'+(camOff?' off':'')+'" id="camBtn" onclick="toggleCam()">🎥</button><div class="cbtnlab">الكاميرا</div></div>';
    h+='<div><button type="button" class="cbtn end" onclick="endCall()">📞</button><div class="cbtnlab">إنهاء</div></div>';
  }
  $('callBtns').innerHTML=h;
  $('localVideo').style.display=callType==='video'?'block':'none';
  $('remoteVideo').style.display=callType==='video'?'block':'none';
}
function hideCallUI(){$('callui').className='';}
function setupPc(){
  pc=new RTCPeerConnection(rtcConfig());
  pc.onicecandidate=function(ev){if(ev.candidate&&callId)api('/api/call/candidate','POST',{id:callId,candidate:ev.candidate}).catch(function(){});};
  pc.ontrack=function(ev){var v=$('remoteVideo');v.srcObject=ev.streams[0];var pr=v.play&&v.play();if(pr&&pr.catch)pr.catch(function(){});};
  pc.onconnectionstatechange=function(){
    if(pc&&(pc.connectionState==='connected')){$('callState').textContent='متصل';startCallTimer();}
    if(pc&&(pc.connectionState==='failed'||pc.connectionState==='disconnected')){$('callState').textContent='انقطع الاتصال…';}
  };
  if(localStream)localStream.getTracks().forEach(function(t){pc.addTrack(t,localStream);});
}
function startCallTimer(){
  if(callTimerInt)return;callStart=Date.now();
  callTimerInt=setInterval(function(){$('callTimer').textContent=fmtDur((Date.now()-callStart)/1000);},500);
}
function cleanupCall(){
  if(callPoll)clearInterval(callPoll);callPoll=null;
  if(callTimerInt)clearInterval(callTimerInt);callTimerInt=null;
  if(pc){try{pc.close();}catch(e){}pc=null;}
  if(localStream){localStream.getTracks().forEach(function(t){t.stop();});localStream=null;}
  $('remoteVideo').srcObject=null;$('localVideo').srcObject=null;
  callId=null;incomingCall=null;seenCand=0;muted=false;camOff=false;callStart=0;hideCallUI();
  if(currentTab==='calls')loadCalls();
  loadHomeData();
}
function pollCallState(){
  if(callPoll)clearInterval(callPoll);
  callPoll=setInterval(function(){
    if(!callId)return;
    api('/api/call/state?id='+encodeURIComponent(callId)).then(function(j){
      if(j.status==='rejected'){toast('رفض الطرف الآخر المكالمة');cleanupCall();return;}
      if(j.status==='ended'||j.status==='missed'){toast('انتهت المكالمة');cleanupCall();return;}
      if(j.answer&&pc&&!pc.currentRemoteDescription){pc.setRemoteDescription(new RTCSessionDescription(j.answer)).catch(function(){});$('callState').textContent='جارٍ الاتصال…';}
      if(pc&&j.candidates){for(var i=seenCand;i<j.candidates.length;i++){pc.addIceCandidate(new RTCIceCandidate(j.candidates[i])).catch(function(){});}seenCand=j.candidates.length;}
    }).catch(function(){});
  },1500);
}
function startCall(type){
  if(chatGroup){startGroupCallFromGroup(type);return;}
  if(!chatWith){toast('افتح محادثة أولًا');return;}
  startCallWith(chatWith,chatName,type);
}
function startCallWith(peer,name,type){
  if(!peer)return;
  if(callId||incomingCall||gc||incomingGCall){toast('في مكالمة جارية الآن');return;}
  callType=type;callPeer=peer;callPeerName=dispName(name,peer);callStart=0;
  showCallUI(callPeerName,type==='video'?'مكالمة فيديو… جارٍ الاتصال':'مكالمة صوتية… جارٍ الاتصال','outgoing');
  getMedia(type).then(function(stream){
    localStream=stream;$('localVideo').srcObject=stream;setupPc();
    return pc.createOffer();
  }).then(function(offer){
    return pc.setLocalDescription(offer).then(function(){return offer;});
  }).then(function(offer){
    return api('/api/call/start','POST',{to:callPeer,type:callType,offer:offer});
  }).then(function(j){
    callId=j.id;seenCand=0;$('callState').textContent='يرنّ عند الطرف الآخر…';pollCallState();
    setTimeout(function(){if(callId&&!callStart){toast('لا يوجد رد');endCall();}},60000);
  }).catch(function(e){
    var peer=callPeer,nm=callPeerName,tp=callType;
    failCall(e,function(){callId=null;incomingCall=null;startCallWith(peer,nm,tp);},function(){if(callId)api('/api/call/end','POST',{id:callId}).catch(function(){});cleanupCall();});
  });
}
function checkIncoming(){
  if(!token||callId||incomingCall||gc||incomingGCall)return;
  api('/api/gcall/incoming').then(function(j){
    if(j.call&&!gc&&!incomingGCall&&!callId&&!incomingCall){
      incomingGCall=j.call;callType=j.call.type;callPeer=j.call.host;callPeerName=dispName(j.call.hostName,j.call.host);
      var others=(j.call.members||[]).filter(function(m){return m.phone!==me.phone;}).map(function(m){return dispName(m.name,m.phone);}).join('، ');
      showCallUI(j.call.title||'مكالمة جماعية',(j.call.type==='video'?'مكالمة فيديو جماعية واردة':'مكالمة صوتية جماعية واردة')+' • من '+dispName(j.call.hostName,j.call.host)+(others?' • '+others:''),'incoming',j.call.hostAvatar);
      $('callBtns').innerHTML='<div><button type="button" class="cbtn end" onclick="rejectGroupCall()">📞</button><div class="cbtnlab">رفض</div></div><div><button type="button" class="cbtn accept" onclick="acceptGroupCall()">📞</button><div class="cbtnlab">انضمام</div></div>';
      beep();vibrateCall();
    }
  }).catch(function(){});
  api('/api/call/incoming').then(function(j){
    if(j.call){incomingCall=j.call;callType=j.call.type;callPeer=j.call.from;callPeerName=dispName(j.call.callerName,j.call.from);
      showCallUI(dispName(j.call.callerName,j.call.from),j.call.type==='video'?'مكالمة فيديو واردة':'مكالمة صوتية واردة','incoming');
      beep();vibrateCall();
    }
  }).catch(function(){});
}
function acceptCall(){
  if(!incomingCall)return;
  var inc=incomingCall;callId=inc.id;seenCand=0;callStart=0;
  showCallUI(dispName(inc.callerName,inc.from),'جارٍ الاتصال…','outgoing');
  getMedia(inc.type).then(function(stream){
    localStream=stream;$('localVideo').srcObject=stream;setupPc();
    return pc.setRemoteDescription(new RTCSessionDescription(inc.offer));
  }).then(function(){return pc.createAnswer();})
  .then(function(ans){return pc.setLocalDescription(ans).then(function(){return ans;});})
  .then(function(ans){return api('/api/call/answer','POST',{id:callId,answer:ans});})
  .then(function(){incomingCall=null;pollCallState();})
  .catch(function(e){
    incomingCall=inc;callId=null;
    failCall(e,function(){acceptCall();},function(){rejectCall();});
  });
}
function rejectCall(){
  if(incomingCall)api('/api/call/reject','POST',{id:incomingCall.id}).catch(function(){});
  cleanupCall();
}
function endCall(){
  if(callId)api('/api/call/end','POST',{id:callId}).catch(function(){});
  cleanupCall();
}
function toggleMute(){
  muted=!muted;
  if(localStream)localStream.getAudioTracks().forEach(function(t){t.enabled=!muted;});
  var b=$('muteBtn');if(b)b.className='cbtn'+(muted?' off':'');
}
function toggleCam(){
  camOff=!camOff;
  if(localStream)localStream.getVideoTracks().forEach(function(t){t.enabled=!camOff;});
  var b=$('camBtn');if(b)b.className='cbtn'+(camOff?' off':'');
}

var gc=null,incomingGCall=null;
function openGCallSheet(){
  var h='';
  contacts.forEach(function(c){
    h+='<label class="memberitem" style="margin:0">'+avatarHtml(dispName(c.name,c.phone),c.avatar,'',c.online)+'<div><div style="font-weight:700">'+esc(dispName(c.name,c.phone))+'</div><div style="color:#667781;font-size:13px;direction:ltr;text-align:right">'+esc(c.phone)+'</div></div><input type="checkbox" class="gcallMember" value="'+esc(c.phone)+'"></label>';
  });
  $('gcallMembers').innerHTML=h||'<div class="empty">لا يوجد أشخاص مسجّلون بعد</div>';
  $('gcallsheet').className='sheet open';
}
function closeGCallSheet(){$('gcallsheet').className='sheet';}
function startSelectedGCall(type){
  var boxes=document.querySelectorAll('.gcallMember');var members=[];
  for(var i=0;i<boxes.length;i++){if(boxes[i].checked)members.push(boxes[i].value);}
  if(!members.length){toast('اختر شخصًا واحدًا على الأقل للمكالمة الجماعية');return;}
  if(members.length>5){toast('المكالمة الجماعية لستة أشخاص كحد أقصى');return;}
  closeGCallSheet();
  startGroupCall(members,type,'مكالمة جماعية','');
}
function startGroupCallFromGroup(type){
  var g=null;groups.forEach(function(x){if(x.id===chatGroup)g=x;});
  if(!g){toast('المجموعة غير موجودة');return;}
  if(g.members.length>6){toast('المكالمة الجماعية لستة أشخاص كحد أقصى، ومجموعتك أكبر');return;}
  startGroupCall([],type,g.name,chatGroup);
}
function gcShowUI(title,state){
  $('callui').className='open gc';
  $('callName').textContent=title||'مكالمة جماعية';
  $('callState').textContent=state;
  $('gcTiles').className='open';
  $('remoteVideo').style.display='none';$('localVideo').style.display='none';
  var h='';
  h+='<div><button type="button" class="cbtn'+(muted?' off':'')+'" id="muteBtn" onclick="toggleMute()">🎤</button><div class="cbtnlab">كتم</div></div>';
  if(gc&&gc.type==='video')h+='<div><button type="button" class="cbtn'+(camOff?' off':'')+'" id="camBtn" onclick="toggleCam()">🎥</button><div class="cbtnlab">الكاميرا</div></div>';
  if(gc&&gc.host===me.phone)h+='<div><button type="button" class="cbtn" onclick="endGroupCallAll()">⏹</button><div class="cbtnlab">إنهاء للجميع</div></div>';
  h+='<div><button type="button" class="cbtn end" onclick="leaveGroupCall()">📞</button><div class="cbtnlab">مغادرة</div></div>';
  $('callBtns').innerHTML=h;
}
function gcTileId(phone){return 'gctile-'+phone.split('+').join('');}
function gcEnsureTile(phone,name,avatar,isMe){
  var id=gcTileId(phone);var tile=$(id);
  if(!tile){
    tile=document.createElement('div');tile.className='gctile';tile.id=id;
    tile.innerHTML=avatarHtml(dispName(name,phone),avatar,'',null)+'<video autoplay playsinline'+(isMe?' muted':'')+'></video><div class="gname">'+esc(isMe?'أنت':dispName(name,phone))+'</div>';
    $('gcTiles').appendChild(tile);
  }
  return tile;
}
function gcSetTileStream(phone,stream){
  var tile=$(gcTileId(phone));if(!tile)return;
  var v=tile.getElementsByTagName('video')[0];
  if(v&&v.srcObject!==stream)v.srcObject=stream;
  if(v)v.style.display=(gc&&gc.type==='video')?'block':'none';
}
function gcRemoveTile(phone){
  var tile=$(gcTileId(phone));if(tile&&tile.parentNode)tile.parentNode.removeChild(tile);
}
function gcPeer(phone){
  if(gc.peers[phone])return gc.peers[phone];
  var peer=new RTCPeerConnection(rtcConfig());
  gc.peers[phone]=peer;
  peer.onicecandidate=function(ev){
    if(ev.candidate&&gc)api('/api/gcall/signal','POST',{id:gc.id,to:phone,kind:'candidate',data:ev.candidate}).catch(function(){});
  };
  peer.ontrack=function(ev){if(ev.streams&&ev.streams[0]){gcSetTileStream(phone,ev.streams[0]);var tile=$(gcTileId(phone));var v=tile&&tile.getElementsByTagName('video')[0];if(v){var pr=v.play&&v.play();if(pr&&pr.catch)pr.catch(function(){});}}};
  peer.onconnectionstatechange=function(){
    if(peer.connectionState==='failed')toast('تعذّر الاتصال بأحد المشاركين، قد تكون شبكته ضعيفة');
  };
  if(localStream)localStream.getTracks().forEach(function(t){peer.addTrack(t,localStream);});
  return peer;
}
function gcOfferTo(phone){
  var peer=gcPeer(phone);
  peer.createOffer().then(function(offer){
    return peer.setLocalDescription(offer).then(function(){return offer;});
  }).then(function(offer){
    return api('/api/gcall/signal','POST',{id:gc.id,to:phone,kind:'offer',data:offer});
  }).catch(function(){toast('تعذّر الاتصال بأحد المشاركين');});
}
function gcHandleSignal(sig){
  if(!gc||gc.seenSignals[sig.id])return;
  gc.seenSignals[sig.id]=1;
  var peer=gcPeer(sig.from);
  if(sig.kind==='offer'){
    peer.setRemoteDescription(new RTCSessionDescription(sig.data)).then(function(){
      return peer.createAnswer();
    }).then(function(ans){
      return peer.setLocalDescription(ans).then(function(){return ans;});
    }).then(function(ans){
      return api('/api/gcall/signal','POST',{id:gc.id,to:sig.from,kind:'answer',data:ans});
    }).catch(function(){toast('تعذّر الاتصال بأحد المشاركين');});
  }else if(sig.kind==='answer'){
    if(!peer.currentRemoteDescription)peer.setRemoteDescription(new RTCSessionDescription(sig.data)).catch(function(){});
  }else if(sig.kind==='candidate'){
    peer.addIceCandidate(new RTCIceCandidate(sig.data)).catch(function(){});
  }
}
function gcApplyState(call,offerToExisting){
  if(!gc)return;
  gc.host=call.host;gc.title=call.title||gc.title;gc.members=call.members||gc.members;
  var joined=call.joined||[];
  var names={};gc.members.forEach(function(m){names[m.phone]=m;});
  joined.forEach(function(phone){
    var m=names[phone]||{name:phone,avatar:''};
    gcEnsureTile(phone,dispName(m.name,phone),m.avatar,phone===me.phone);
    if(phone===me.phone)gcSetTileStream(phone,localStream);
    else if(offerToExisting&&!gc.peers[phone])gcOfferTo(phone);
  });
  Object.keys(gc.peers).forEach(function(phone){
    if(joined.indexOf(phone)<0){
      try{gc.peers[phone].close();}catch(e){}
      delete gc.peers[phone];gcRemoveTile(phone);
    }
  });
  gc.joined=joined;
  $('callState').textContent=(gc.type==='video'?'مكالمة فيديو جماعية':'مكالمة صوتية جماعية')+' • '+joined.length+' مشارك';
  if(joined.length>1)startCallTimer();
}
function gcPoll(){
  if(!gc)return;
  if(gc.poll)clearInterval(gc.poll);
  gc.poll=setInterval(function(){
    if(!gc)return;
    api('/api/gcall/state?id='+encodeURIComponent(gc.id)).then(function(j){
      if(!gc)return;
      if(j.call.status==='ended'){toast('انتهت المكالمة الجماعية');cleanupGroupCall();return;}
      (j.call.signals||[]).forEach(gcHandleSignal);
      gcApplyState(j.call,false);
    }).catch(function(){});
  },1500);
}
function startGroupCall(members,type,title,groupId){
  if(callId||incomingCall||gc||incomingGCall){toast('في مكالمة جارية الآن');return;}
  callType=type;muted=false;camOff=false;callStart=0;
  gc={id:'',type:type,title:title,host:me.phone,members:[],joined:[],peers:{},seenSignals:{},poll:null};
  gcShowUI(title,'جارٍ بدء المكالمة الجماعية…');
  getMedia(type).then(function(stream){
    localStream=stream;
    gcEnsureTile(me.phone,dispName(me.name,me.phone),me.avatar,true);gcSetTileStream(me.phone,stream);
    return api('/api/gcall/start','POST',{members:members,type:type,title:title,group:groupId||''});
  }).then(function(j){
    gc.id=j.call.id;gcApplyState(j.call,false);gcPoll();
    toast('يرنّ عند المشاركين… 📞');
  }).catch(function(e){
    failCall(e,function(){var m=members,tp=type,t=title,g=groupId;cleanupGroupCall();startGroupCall(m,tp,t,g);},function(){cleanupGroupCall();});
  });
}
function acceptGroupCall(){
  if(!incomingGCall)return;
  var inc=incomingGCall;incomingGCall=null;
  callType=inc.type;muted=false;camOff=false;callStart=0;
  gc={id:inc.id,type:inc.type,title:inc.title||'مكالمة جماعية',host:inc.host,members:inc.members||[],joined:[],peers:{},seenSignals:{},poll:null};
  gcShowUI(gc.title,'جارٍ الانضمام…');
  getMedia(inc.type).then(function(stream){
    localStream=stream;
    gcEnsureTile(me.phone,dispName(me.name,me.phone),me.avatar,true);gcSetTileStream(me.phone,stream);
    return api('/api/gcall/join','POST',{id:gc.id});
  }).then(function(j){
    gcApplyState(j.call,true);gcPoll();
  }).catch(function(e){
    incomingGCall=inc;
    failCall(e,function(){var i2=incomingGCall;cleanupGroupCall();incomingGCall=i2;acceptGroupCall();},function(){rejectGroupCall();cleanupGroupCall();});
  });
}
function rejectGroupCall(){
  if(incomingGCall)api('/api/gcall/leave','POST',{id:incomingGCall.id}).catch(function(){});
  incomingGCall=null;hideCallUI();
}
function leaveGroupCall(){
  if(gc&&gc.id)api('/api/gcall/leave','POST',{id:gc.id}).catch(function(){});
  cleanupGroupCall();
}
function endGroupCallAll(){
  if(gc&&gc.id)api('/api/gcall/end','POST',{id:gc.id}).catch(function(){});
  cleanupGroupCall();
}
function cleanupGroupCall(){
  if(gc&&gc.poll)clearInterval(gc.poll);
  if(gc)Object.keys(gc.peers).forEach(function(phone){try{gc.peers[phone].close();}catch(e){}});
  gc=null;incomingGCall=null;
  if(callTimerInt)clearInterval(callTimerInt);callTimerInt=null;callStart=0;
  if(localStream){localStream.getTracks().forEach(function(t){t.stop();});localStream=null;}
  $('gcTiles').innerHTML='';$('gcTiles').className='';
  $('callui').className='';muted=false;camOff=false;
  if(currentTab==='calls')loadCalls();
  loadHomeData();
}

try{applyTheme(localStorage.getItem('berjawiTheme')||'light');}catch(e){}
initMediaSettings();
refreshPermStatus();
bindMic();
setInterval(function(){
  if(!token)return;
  checkIncoming();
  if(chatWith||chatGroup){loadMsgs(false);return;}
  if($('homeview').className.indexOf('hidden')>=0)return;
  loadHomeData();
  if(currentTab==='calls')loadCalls();
  if(currentTab==='status')loadStatus();
},2500);
if(token){
  api('/api/me').then(function(j){me=j.user;applyContactNames(j);applyPhoneBook(j);if(j.settings){mySettings=j.settings;applyTheme(mySettings.appearance&&mySettings.appearance.theme);}showHome();}).catch(function(){token='';});
}
</script></body></html>
`;
