// BushiChat الذهبي — تطبيق محادثة تجريبي — الإصدار 13 — صُمّم هذا التطبيق على يد أحمد برجاوي
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const PORT = process.env.PORT || 3000;
const DATA = path.join(__dirname, 'data.json');
let db = { users: {}, messages: [], typing: {}, calls: [], groups: [], statuses: [], callLogs: [], groupCalls: [], scheduled: [] };
try { db = JSON.parse(fs.readFileSync(DATA, 'utf8')); } catch (e) {}
if (!db.users) db.users = {}; if (!db.messages) db.messages = []; if (!db.typing) db.typing = {}; if (!db.calls) db.calls = []; if (!db.groups) db.groups = []; if (!db.statuses) db.statuses = []; if (!db.callLogs) db.callLogs = []; if (!db.groupCalls) db.groupCalls = []; if (!Array.isArray(db.scheduled)) db.scheduled = [];
let saveTimer = null;
function save() {
  // v12: debounce. db can hold tens of MB of base64 status media; stringifying+writing
  // it on every ping/contact poll stalled the free-tier CPU and made status viewing hang.
  if (saveTimer) return;
  saveTimer = setTimeout(() => { saveTimer = null; try { fs.writeFileSync(DATA, JSON.stringify(db)); } catch (e) {} }, 300);
  if (saveTimer.unref) saveTimer.unref();
}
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
    privacy: { lastSeen: 'everyone', online: 'everyone', avatar: 'everyone', status: 'everyone', readReceipts: true, hideTyping: false, freezeLastSeen: false, frozenLastSeenAt: 0, antiDelete: true },
    blocked: [],
    notifications: { sound: true, vibration: true },
    appearance: { theme: 'light', colorTheme: 'gold' },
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
  if (typeof st.privacy.hideTyping !== 'boolean') st.privacy.hideTyping = false;
  if (typeof st.privacy.freezeLastSeen !== 'boolean') st.privacy.freezeLastSeen = false;
  if (typeof st.privacy.frozenLastSeenAt !== 'number') st.privacy.frozenLastSeenAt = 0;
  if (typeof st.privacy.antiDelete !== 'boolean') st.privacy.antiDelete = true;
  if (!Array.isArray(st.blocked)) st.blocked = [];
  if (!st.notifications || typeof st.notifications !== 'object') st.notifications = d.notifications;
  if (typeof st.notifications.sound !== 'boolean') st.notifications.sound = true;
  if (typeof st.notifications.vibration !== 'boolean') st.notifications.vibration = true;
  if (!st.appearance || typeof st.appearance !== 'object') st.appearance = d.appearance;
  if (['light', 'dark', 'system'].indexOf(st.appearance.theme) < 0) st.appearance.theme = 'light';
  if (['gold', 'black', 'green', 'violet'].indexOf(st.appearance.colorTheme) < 0) st.appearance.colorTheme = 'gold';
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
  const priv = ensureSettings(u).privacy;
  const frozen = !!priv.freezeLastSeen && viewer !== u.phone;
  const onlineReal = !frozen && (Date.now() - (u.lastSeen || 0) < 15000);
  const showOnline = canSee(u, viewer, 'online');
  const showLast = canSee(u, viewer, 'lastSeen');
  const lastSeenShown = frozen ? (priv.frozenLastSeenAt || 0) : (u.lastSeen || 0);
  const showAvatar = canSee(u, viewer, 'avatar');
  const meUser = db.users[viewer];
  return {
    name: nameForViewer(viewer, u.phone), rawName: String(u.name || '').trim(), savedName: savedNameFor(viewer, u.phone), phoneBookName: phoneBookNameFor(viewer, u.phone), inPhoneBook: inPhoneBookFor(viewer, u.phone), ownName: userDisplayName(u), phone: u.phone,
    online: showOnline ? onlineReal : false,
    lastSeen: showLast ? lastSeenShown : 0,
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
  req.on('data', c => { b += c; if (b.length > 48e6) req.destroy(); });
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
function previewText(m, viewerPhone) {
  if (!m) return '';
  if (m.deletedAt) {
    const keep = viewerPhone && m.from !== viewerPhone && db.users[viewerPhone] && ensureSettings(db.users[viewerPhone]).privacy.antiDelete;
    if (!keep) return '🚫 تم حذف هذه الرسالة';
  }
  if (m.type === 'image') return '📷 صورة' + (m.text ? ' — ' + m.text : '');
  if (m.type === 'voice') return '🎤 رسالة صوتية';
  return m.text || '';
}
function reactionList(m, me) {
  const counts = {}; const r = m.reactions || {};
  for (const p in r) counts[r[p]] = (counts[r[p]] || 0) + 1;
  return Object.keys(counts).map(e => ({ emoji: e, count: counts[e], mine: r[me] === e }));
}
function typingVisible(phone) { const u = db.users[phone]; return !(u && ensureSettings(u).privacy.hideTyping); }
function pubMsg(m, me) {
  const deleted = !!m.deletedAt;
  const keepDeleted = deleted && m.from !== me && db.users[me] && ensureSettings(db.users[me]).privacy.antiDelete;
  const hideContent = deleted && !keepDeleted;
  return { id: m.id, from: m.from, to: m.to || '', groupId: m.groupId || '', fromName: nameForViewer(me, m.from), fromAvatar: canSee(db.users[m.from], me, 'avatar') ? ((db.users[m.from] || {}).avatar || '') : '', text: hideContent ? '' : (m.text || ''), type: m.type || 'text', data: hideContent ? '' : (m.data || ''), mime: m.mime || '', duration: hideContent ? 0 : (m.duration || 0), at: m.at, mine: m.from === me, status: m.groupId ? 'sent' : msgStatus(m), reactions: reactionList(m, me), deleted: deleted, deletedAt: m.deletedAt || 0, antiDeleteKept: !!keepDeleted };
}
function groupSummary(g, mePhone) {
  const msgs = db.messages.filter(m => m.groupId === g.id);
  const last = msgs.length ? msgs[msgs.length - 1] : null;
  const unread = msgs.filter(m => m.from !== mePhone && !(m.readBy && m.readBy[mePhone])).length;
  const typingNames = g.members.filter(p => p !== mePhone && typingVisible(p) && db.typing[p + '>group:' + g.id] && Date.now() - db.typing[p + '>group:' + g.id] < 4000).map(p => nameForViewer(mePhone, p));
  return { id: g.id, name: g.name, members: g.members, memberNames: g.members.map(p => nameForViewer(mePhone, p)), memberDetails: g.members.map(p => { const u = db.users[p] || {}; return { phone: p, name: nameForViewer(mePhone, p), savedName: savedNameFor(mePhone, p), ownName: userDisplayName(u, p), avatar: canSee(u, mePhone, 'avatar') ? (u.avatar || '') : '' }; }), createdBy: g.createdBy, at: g.at, unread: unread, lastText: last ? previewText(last, mePhone) : '', lastAt: last ? last.at : g.at, lastMine: last ? last.from === mePhone : false, lastFromName: last ? nameForViewer(mePhone, last.from) : '', typingNames: typingNames };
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
function mediaSecret() {
  if (!db.mediaSecret) { db.mediaSecret = crypto.randomBytes(32).toString('hex'); save(); }
  return db.mediaSecret;
}
function statusMediaSig(id, viewerPhone) {
  return crypto.createHmac('sha256', mediaSecret()).update('status:' + id + ':' + viewerPhone).digest('hex').slice(0, 40);
}
function pubStatus(x, viewerPhone) {
  const u = db.users[x.from] || {};
  const viewer = viewerPhone || x.from;
  // v10: never inline huge base64 media in JSON (Android WebView choked on data: video src).
  // Media is streamed from /api/status-media/:id with Range support via a signed per-viewer URL.
  const mediaUrl = x.data ? ('/api/status-media/' + x.id + '?v=' + encodeURIComponent(viewer) + '&s=' + statusMediaSig(x.id, viewer)) : '';
  return { id: x.id, from: x.from, name: nameForViewer(viewer, x.from), savedName: savedNameFor(viewerPhone, x.from), ownName: userDisplayName(u, x.from), avatar: canSee(u, viewer, 'avatar') ? (u.avatar || '') : '', type: x.type || 'text', text: x.text || '', data: '', mediaUrl: mediaUrl, mediaSize: x.data ? Math.max(0, Math.floor((x.data.length - x.data.indexOf(',') - 1) * 3 / 4) - (x.data.endsWith('==') ? 2 : x.data.endsWith('=') ? 1 : 0)) : 0, mime: x.mime || '', duration: x.duration || 0, at: x.at, expiresAt: x.at + 86400000 };
}
const statusMediaCache = new Map(); let statusMediaCacheBytes = 0;
const STATUS_CHUNK_SIZE = 512 * 1024;
const statusUploads = new Map(); // v12 chunked status-video uploads (in-memory, 30 min)
function statusMediaBuffer(x) {
  const hit = statusMediaCache.get(x.id);
  if (hit) { statusMediaCache.delete(x.id); statusMediaCache.set(x.id, hit); return hit; }
  const m = /^data:([^;,]+)?(;base64)?,/.exec(x.data || '');
  if (!m) return null;
  let mime = String(x.mime || m[1] || 'application/octet-stream').split(';')[0].trim().toLowerCase();
  const MIME_ALIAS={'video/x-matroska':'video/webm','video/avi':'video/x-msvideo','video/x-m4v':'video/mp4','video/3gpp':'video/mp4'}; if(MIME_ALIAS[mime])mime=MIME_ALIAS[mime]; if (['video/mp4','video/webm','video/quicktime','video/3gpp','video/x-msvideo','video/mpeg','video/ogg','image/jpeg','image/png','image/webp','image/gif'].indexOf(mime) < 0) mime = 'application/octet-stream';
  const buf = Buffer.from(String(x.data).slice(m[0].length), 'base64');
  const entry = { buf: buf, mime: mime };
  if (buf.length <= 40 * 1024 * 1024) {
    statusMediaCache.set(x.id, entry); statusMediaCacheBytes += buf.length;
    while (statusMediaCacheBytes > 96 * 1024 * 1024 && statusMediaCache.size > 1) {
      const k = statusMediaCache.keys().next().value;
      statusMediaCacheBytes -= statusMediaCache.get(k).buf.length; statusMediaCache.delete(k);
    }
  }
  return entry;
}
function range0(req) { return String(req.headers.range || '').trim(); }
function seedStatusMediaCache(id, buf, mime) {
  if (buf.length > 40 * 1024 * 1024) return;
  const old = statusMediaCache.get(id);
  if (old) statusMediaCacheBytes -= old.buf.length;
  statusMediaCache.set(id, { buf: buf, mime: mime }); statusMediaCacheBytes += buf.length;
  while (statusMediaCacheBytes > 96 * 1024 * 1024 && statusMediaCache.size > 1) {
    const k = statusMediaCache.keys().next().value;
    statusMediaCacheBytes -= statusMediaCache.get(k).buf.length; statusMediaCache.delete(k);
  }
}
function normalizeStatusVideoMime(mime) {
  let vm = String(mime || '').split(';')[0].trim().toLowerCase();
  const VALIAS = { 'video/x-m4v': 'video/mp4', 'video/3gpp': 'video/mp4', 'video/x-matroska': 'video/webm', 'video/avi': 'video/x-msvideo' };
  if (VALIAS[vm]) vm = VALIAS[vm];
  return ['video/mp4','video/webm','video/quicktime','video/x-msvideo','video/mpeg','video/ogg'].indexOf(vm) >= 0 ? vm : '';
}
function serveStatusMedia(req, res, u, p) {
  const id = decodeURIComponent(p.slice('/api/status-media/'.length));
  const x = db.statuses.find(z => z.id === id);
  if (!x || !x.data || Date.now() - x.at >= 86400000) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('الحالة غير موجودة أو انتهت'); }
  const viewer = String(u.searchParams.get('v') || '');
  const sig = String(u.searchParams.get('s') || '');
  const bearer = auth(req);
  const okSig = viewer && sig && sig === statusMediaSig(id, viewer);
  const viewerPhone = okSig ? viewer : (bearer ? bearer.phone : '');
  if (!viewerPhone || (viewerPhone !== x.from && !canSee(db.users[x.from], viewerPhone, 'status'))) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('غير مسموح');
  }
  const entry = statusMediaBuffer(x);
  if (!entry) { res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('وسائط الحالة تالفة'); }
  const total = entry.buf.length;
  const ext = entry.mime.indexOf('webm') >= 0 ? 'webm' : entry.mime.indexOf('quicktime') >= 0 ? 'mov' : entry.mime.indexOf('msvideo') >= 0 ? 'avi' : entry.mime.indexOf('mpeg') >= 0 ? 'mpg' : entry.mime.indexOf('ogg') >= 0 ? 'ogv' : entry.mime.indexOf('image/png') >= 0 ? 'png' : entry.mime.indexOf('image/') === 0 ? 'jpg' : 'mp4';
  const etag = '"' + x.id + '-' + total + '"';
  // v12: a status is immutable for its 24h life, so let the phone cache it hard;
  // repeat views then start instantly instead of re-downloading from the free server.
  const headers = { 'Content-Type': entry.mime, 'Accept-Ranges': 'bytes', 'Cache-Control': 'private, max-age=86400, immutable', 'ETag': etag };
  if (String(req.headers['if-none-match'] || '') === etag && !range0(req)) { res.writeHead(304, headers); return res.end(); }
  if (u.searchParams.get('dl') === '1') headers['Content-Disposition'] = 'attachment; filename="bushichat-status-' + id + '.' + ext + '"';
  const range = String(req.headers.range || '');
  const rm = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
  if (rm && (rm[1] !== '' || rm[2] !== '')) {
    let start, end;
    if (rm[1] === '') { const suffix = parseInt(rm[2], 10); start = Math.max(0, total - suffix); end = total - 1; }
    else { start = parseInt(rm[1], 10); end = rm[2] === '' ? total - 1 : Math.min(parseInt(rm[2], 10), total - 1); }
    if (!(start >= 0 && start < total && end >= start)) {
      res.writeHead(416, { 'Content-Range': 'bytes */' + total }); return res.end();
    }
    headers['Content-Range'] = 'bytes ' + start + '-' + end + '/' + total;
    headers['Content-Length'] = end - start + 1;
    res.writeHead(206, headers);
    if (req.method === 'HEAD') return res.end();
    return res.end(entry.buf.slice(start, end + 1));
  }
  headers['Content-Length'] = total;
  res.writeHead(200, headers);
  if (req.method === 'HEAD') return res.end();
  return res.end(entry.buf);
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
const ICONS = {"192": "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", "512": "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", "maskable": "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", "apple": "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"};
function processScheduled() {
  const now = Date.now(); let changed = false;
  db.scheduled.forEach(x => {
    if (x.sentAt || x.at > now) return;
    const sender = db.users[x.from]; if (!sender) { x.sentAt = now; x.failed = true; changed = true; return; }
    let group = null;
    if (x.groupId) { group = db.groups.find(g => g.id === x.groupId); if (!group || group.members.indexOf(x.from) < 0) { x.sentAt = now; x.failed = true; changed = true; return; } }
    else if (!db.users[x.to] || eitherBlocked(x.from, x.to)) { x.sentAt = now; x.failed = true; changed = true; return; }
    const m = { id: crypto.randomBytes(8).toString('hex'), from: x.from, to: group ? '' : x.to, groupId: group ? group.id : '', type: 'text', text: x.text, data: '', mime: '', duration: 0, at: now, readAt: 0, readBy: {}, reactions: {}, scheduled: true };
    m.readBy[x.from] = now;
    db.messages.push(m); x.sentAt = now; x.messageId = m.id; changed = true;
  });
  if (changed) save();
}
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const p = u.pathname;
  if (p === '/' || p === '/index.html') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    return res.end(PAGE);
  }
  if (p === '/icon-192.png') { res.writeHead(200, {'Content-Type':'image/png','Cache-Control':'public, max-age=86400'}); return res.end(Buffer.from(ICONS['192'],'base64')); }
  if (p === '/apple-touch-icon.png') { res.writeHead(200, {'Content-Type':'image/png','Cache-Control':'public, max-age=86400'}); return res.end(Buffer.from(ICONS['apple'],'base64')); }
  if (p === '/icon-512.png') { res.writeHead(200, {'Content-Type':'image/png','Cache-Control':'public, max-age=86400'}); return res.end(Buffer.from(ICONS['512'],'base64')); }
  if (p === '/icon-maskable-512.png') { res.writeHead(200, {'Content-Type':'image/png','Cache-Control':'public, max-age=86400'}); return res.end(Buffer.from(ICONS['maskable'],'base64')); }
  if (p === '/manifest.json') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ name: 'BushiChat الذهبي', short_name: 'BushiChat', description: 'BushiChat الذهبي — محادثات ومجموعات وحالة ومكالمات صوت وفيديو', lang: 'ar', dir: 'rtl', display: 'standalone', start_url: '/', background_color: '#0d0a05', theme_color: '#141005', icons: [{src:'/icon-192.png',sizes:'192x192',type:'image/png',purpose:'any'},{src:'/icon-512.png',sizes:'512x512',type:'image/png',purpose:'any'},{src:'/icon-maskable-512.png',sizes:'512x512',type:'image/png',purpose:'maskable'}] }));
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
  if (p.indexOf('/api/status-media/') === 0 && (req.method === 'GET' || req.method === 'HEAD')) return serveStatusMedia(req, res, u, p);
  const me = auth(req);
  if (p.indexOf('/api/') === 0 && !me) return sendJson(res, 401, { error: 'سجّل دخولك أولًا' });
  if (me) { me.lastSeen = Date.now(); processScheduled(); }
  if (p === '/api/me') return sendJson(res, 200, { user: pubUser(me, me.phone), settings: pubSettings(me), contactNames: pubContactNames(me), phoneBook: pubPhoneBook(me) });
  if (p === '/api/ping') { save(); return sendJson(res, 200, { ok: true }); }
  if (p === '/api/contacts') {
    const list = Object.values(db.users).filter(x => x.phone !== me.phone).map(x => {
      const conv = db.messages.filter(m => (m.from === me.phone && m.to === x.phone) || (m.from === x.phone && m.to === me.phone));
      const last = conv.length ? conv[conv.length - 1] : null;
      const unread = conv.filter(m => m.to === me.phone && !m.readAt).length;
      const o = pubUser(x, me.phone);
      o.unread = unread;
      o.lastText = last ? previewText(last, me.phone) : '';
      o.lastAt = last ? last.at : 0;
      o.lastMine = last ? last.from === me.phone : false;
      o.typing = typingVisible(x.phone) && !!(db.typing[x.phone + '>' + me.phone] && Date.now() - db.typing[x.phone + '>' + me.phone] < 4000);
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
    const inviteText = 'مرحبًا' + (name ? ' ' + name : '') + ' 👋 أنا أستخدم BushiChat للمحادثات والمكالمات. سجّل برقم هاتفك وخلّينا نتواصل هناك.';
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
    return sendJson(res, 200, { messages: msgs, other: ou ? pubUser(ou, me.phone) : null, typing: typingVisible(other) && !!(db.typing[other + '>' + me.phone] && Date.now() - db.typing[other + '>' + me.phone] < 4000) });
  }
  if (p === '/api/messages' && req.method === 'POST') return readBody(req, b => {
    const to = String(b.to || '');
    const groupId = String(b.group || '');
    const type = ['text', 'image', 'voice'].indexOf(b.type) >= 0 ? b.type : 'text';
    const text = String(b.text || '').trim().slice(0, 5000);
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
      if (data.length > 6000000) return sendJson(res, 400, { error: 'الصورة كبيرة جدًا (الحد الذهبي حوالي 4.5 ميغابايت)، جرّب صورة أصغر' });
    }
    if (type === 'voice') {
      if (data.indexOf('data:audio/') !== 0) return sendJson(res, 400, { error: 'الرسالة الصوتية غير صالحة' });
      if (data.length > 24000000) return sendJson(res, 400, { error: 'الرسالة الصوتية طويلة جدًا (الحد 10 دقائق)، سجّل رسالة أقصر' });
    }
    const m = { id: crypto.randomBytes(8).toString('hex'), from: me.phone, to: group ? '' : to, groupId: group ? group.id : '', type: type, text: text, data: type === 'text' ? '' : data, mime: mime, duration: duration, at: Date.now(), readAt: 0, readBy: {}, reactions: {} };
    m.readBy[me.phone] = Date.now();
    db.messages.push(m); save();
    sendJson(res, 200, { message: pubMsg(m, me.phone) });
  });
  if (p === '/api/messages/delete' && req.method === 'POST') return readBody(req, b => {
    const m = db.messages.find(x => x.id === b.id);
    if (!m) return sendJson(res, 404, { error: 'الرسالة غير موجودة' });
    if (m.from !== me.phone) return sendJson(res, 403, { error: 'تقدر تحذف رسائلك أنت فقط' });
    if (!m.deletedAt) { m.deletedAt = Date.now(); save(); }
    sendJson(res, 200, { ok: true, message: pubMsg(m, me.phone) });
  });
  if (p === '/api/messages/schedule' && req.method === 'POST') return readBody(req, b => {
    const to = String(b.to || ''); const groupId = String(b.group || '');
    const text = String(b.text || '').trim().slice(0, 5000);
    const at = Math.round(Number(b.at) || 0);
    if (!text) return sendJson(res, 400, { error: 'اكتب الرسالة أولًا' });
    if (!at || at < Date.now() + 5000) return sendJson(res, 400, { error: 'اختر وقتًا في المستقبل للإرسال المجدول' });
    if (at > Date.now() + 30 * 86400000) return sendJson(res, 400, { error: 'أقصى جدولة 30 يومًا من الآن' });
    if (groupId) { const g = db.groups.find(x => x.id === groupId); if (!g || g.members.indexOf(me.phone) < 0) return sendJson(res, 404, { error: 'المجموعة غير موجودة' }); }
    else if (!db.users[to]) return sendJson(res, 400, { error: 'هذا الشخص غير مسجّل بعد' });
    if (!groupId && eitherBlocked(me.phone, to)) return sendJson(res, 403, { error: 'لا يمكنك مراسلة هذا الشخص' });
    const x = { id: crypto.randomBytes(8).toString('hex'), from: me.phone, to: groupId ? '' : to, groupId: groupId, text: text, at: at, createdAt: Date.now(), sentAt: 0 };
    db.scheduled.push(x); save();
    sendJson(res, 200, { ok: true, scheduled: { id: x.id, to: x.to, groupId: x.groupId, text: x.text, at: x.at } });
  });
  if (p === '/api/messages/scheduled' && req.method === 'GET') {
    processScheduled();
    const list = db.scheduled.filter(x => x.from === me.phone && !x.sentAt).sort((a, b2) => a.at - b2.at)
      .map(x => ({ id: x.id, to: x.to, groupId: x.groupId, toName: x.groupId ? ((db.groups.find(g => g.id === x.groupId) || {}).name || 'مجموعة') : nameForViewer(me.phone, x.to), text: x.text, at: x.at }));
    return sendJson(res, 200, { scheduled: list });
  }
  if (p === '/api/messages/schedule/cancel' && req.method === 'POST') return readBody(req, b => {
    const before = db.scheduled.length;
    db.scheduled = db.scheduled.filter(x => !(x.id === b.id && x.from === me.phone && !x.sentAt));
    save();
    sendJson(res, 200, { ok: db.scheduled.length !== before });
  });
  if (p === '/api/typing' && req.method === 'POST') return readBody(req, b => {
    if (ensureSettings(me).privacy.hideTyping) return sendJson(res, 200, { ok: true, hidden: true });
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
  // v12: chunked binary status-video upload. The old path sent the whole video as
  // base64 inside JSON (+33% bytes, no progress, one failure = start over).
  // Chunks are 512KB, idempotent (re-sending an index replaces it), and kept in
  // memory for 30 min so a dropped connection resumes instead of restarting.
  if (p === '/api/status-upload/init' && req.method === 'POST') return readBody(req, b => {
    const size = Math.round(Number(b.size) || 0);
    const duration = Math.max(0, Math.round(Number(b.duration) || 0));
    const vm = normalizeStatusVideoMime(b.mime);
    if (!vm) return sendJson(res, 400, { error: 'صيغة فيديو الحالة غير مدعومة، جرّب فيديو MP4' });
    if (size <= 0 || size > 30000000) return sendJson(res, 400, { error: 'فيديو الحالة كبير جدًا (الحد الذهبي حوالي 30 ميغابايت)، صوّر بجودة أقل أو فيديو أقصر' });
    if (duration > 240) return sendJson(res, 400, { error: 'فيديو الحالة أطول من 4 دقائق، اختر فيديو أقصر' });
    const now = Date.now();
    for (const [k, up] of statusUploads) { if (now - up.at > 1800000 || up.from === me.phone) statusUploads.delete(k); }
    const uploadId = crypto.randomBytes(12).toString('hex');
    statusUploads.set(uploadId, { from: me.phone, size: size, duration: duration, mime: vm, text: String(b.text || '').trim().slice(0, 300), chunks: new Map(), at: now });
    sendJson(res, 200, { uploadId: uploadId, chunkSize: STATUS_CHUNK_SIZE, chunks: Math.ceil(size / STATUS_CHUNK_SIZE) });
  });
  if (p === '/api/status-upload/chunk' && req.method === 'POST') {
    const up = statusUploads.get(String(u.searchParams.get('id') || ''));
    const index = parseInt(u.searchParams.get('index') || '-1', 10);
    if (!up || up.from !== me.phone) return sendJson(res, 404, { error: 'جلسة الرفع انتهت، حاول من جديد' });
    const totalChunks = Math.ceil(up.size / STATUS_CHUNK_SIZE);
    if (!(index >= 0 && index < totalChunks)) return sendJson(res, 400, { error: 'جزء رفع غير صالح' });
    const expected = Math.min(STATUS_CHUNK_SIZE, up.size - index * STATUS_CHUNK_SIZE);
    const parts = []; let got = 0;
    req.on('data', c => { got += c.length; if (got > STATUS_CHUNK_SIZE + 65536) { req.destroy(); return; } parts.push(c); });
    req.on('end', () => {
      const buf = Buffer.concat(parts);
      if (buf.length !== expected) return sendJson(res, 400, { error: 'جزء الرفع ناقص، رح نعيد إرساله' });
      up.chunks.set(index, buf); up.at = Date.now();
      let received = 0; up.chunks.forEach(c => { received += c.length; });
      sendJson(res, 200, { ok: true, receivedBytes: received, receivedChunks: up.chunks.size, chunks: totalChunks });
    });
    return;
  }
  if (p === '/api/status-upload/state' && req.method === 'GET') {
    const up = statusUploads.get(String(u.searchParams.get('id') || ''));
    if (!up || up.from !== me.phone) return sendJson(res, 404, { error: 'جلسة الرفع انتهت، حاول من جديد' });
    let received = 0; up.chunks.forEach(c => { received += c.length; });
    return sendJson(res, 200, { received: Array.from(up.chunks.keys()).sort((a, b) => a - b), receivedBytes: received, size: up.size, chunkSize: STATUS_CHUNK_SIZE });
  }
  if (p === '/api/status-upload/complete' && req.method === 'POST') return readBody(req, b => {
    const up = statusUploads.get(String(b.uploadId || ''));
    if (!up || up.from !== me.phone) return sendJson(res, 404, { error: 'جلسة الرفع انتهت، حاول من جديد' });
    const totalChunks = Math.ceil(up.size / STATUS_CHUNK_SIZE);
    if (up.chunks.size !== totalChunks) return sendJson(res, 400, { error: 'الرفع ما اكتمل بعد (' + up.chunks.size + '/' + totalChunks + ')' });
    const ordered = []; for (let i = 0; i < totalChunks; i++) ordered.push(up.chunks.get(i));
    const buf = Buffer.concat(ordered);
    if (buf.length !== up.size) return sendJson(res, 400, { error: 'الرفع ما اكتمل بعد' });
    statusUploads.delete(String(b.uploadId || ''));
    const st = { id: crypto.randomBytes(8).toString('hex'), from: me.phone, type: 'video', text: up.text, data: 'data:' + up.mime + ';base64,' + buf.toString('base64'), mime: up.mime, duration: up.duration, at: Date.now() };
    db.statuses.push(st); save();
    seedStatusMediaCache(st.id, buf, up.mime); // first view streams from RAM, no base64 decode wait
    sendJson(res, 200, { status: pubStatus(st, me.phone) });
  });
  if (p === '/api/status' && req.method === 'POST') return readBody(req, b => {
    const type = ['text', 'photo', 'video'].indexOf(b.type) >= 0 ? b.type : 'text';
    const text = String(b.text || '').trim().slice(0, 300);
    const data = String(b.data || '');
    const mime = String(b.mime || '').slice(0, 60);
    const duration = Math.max(0, Math.round(Number(b.duration) || 0)); let vm = '';
    if (type === 'text' && !text) return sendJson(res, 400, { error: 'اكتب حالتك أولًا' });
    if (type === 'photo') {
      if (data.indexOf('data:image/') !== 0) return sendJson(res, 400, { error: 'صورة الحالة غير صالحة' });
      if (data.length > 4000000) return sendJson(res, 400, { error: 'صورة الحالة كبيرة جدًا، جرّب صورة أصغر' });
    }
    if (type === 'video') {
      if (data.indexOf('data:video/') !== 0) return sendJson(res, 400, { error: 'فيديو الحالة غير صالح' });
      const dm = /^data:([^;,]+)/.exec(data); vm = String(mime || (dm && dm[1]) || '').split(';')[0].trim().toLowerCase();
      const VALIAS = { 'video/x-m4v': 'video/mp4', 'video/3gpp': 'video/mp4', 'video/x-matroska': 'video/webm', 'video/avi': 'video/x-msvideo' };
      if (VALIAS[vm]) vm = VALIAS[vm];
      if (['video/mp4','video/webm','video/quicktime','video/x-msvideo','video/mpeg','video/ogg'].indexOf(vm) < 0) return sendJson(res, 400, { error: 'صيغة فيديو الحالة غير مدعومة، جرّب فيديو MP4' });
      if (duration > 240) return sendJson(res, 400, { error: 'فيديو الحالة أطول من 4 دقائق، اختر فيديو أقصر' });
      if (data.length > 40000000) return sendJson(res, 400, { error: 'فيديو الحالة كبير جدًا (الحد الذهبي حوالي 30 ميغابايت)، صوّر بجودة أقل أو فيديو أقصر' });
    }
    const st = { id: crypto.randomBytes(8).toString('hex'), from: me.phone, type: type, text: text, data: type === 'text' ? '' : data, mime: type === 'video' ? vm : mime, duration: type === 'video' ? duration : 0, at: Date.now() };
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
      if (avatar.length > 900000) return sendJson(res, 400, { error: 'الصورة الشخصية كبيرة جدًا، جرّب صورة أصغر' });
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
      if (typeof b.privacy.hideTyping === 'boolean') st.privacy.hideTyping = b.privacy.hideTyping;
      if (typeof b.privacy.antiDelete === 'boolean') st.privacy.antiDelete = b.privacy.antiDelete;
      if (typeof b.privacy.freezeLastSeen === 'boolean') {
        if (b.privacy.freezeLastSeen && !st.privacy.freezeLastSeen) st.privacy.frozenLastSeenAt = Date.now();
        if (!b.privacy.freezeLastSeen) st.privacy.frozenLastSeenAt = 0;
        st.privacy.freezeLastSeen = b.privacy.freezeLastSeen;
      }
    }
    if (b.notifications && typeof b.notifications === 'object') {
      if (typeof b.notifications.sound === 'boolean') st.notifications.sound = b.notifications.sound;
      if (typeof b.notifications.vibration === 'boolean') st.notifications.vibration = b.notifications.vibration;
    }
    if (b.appearance && typeof b.appearance === 'object') {
      if (['light', 'dark', 'system'].indexOf(b.appearance.theme) >= 0) st.appearance.theme = b.appearance.theme;
      if (['gold', 'black', 'green', 'violet'].indexOf(b.appearance.colorTheme) >= 0) st.appearance.colorTheme = b.appearance.colorTheme;
    }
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
    db.scheduled = db.scheduled.filter(x => x.from !== phone);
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
<title>BushiChat الذهبي — الإصدار 13 (نسخة تجريبية)</title>
<link rel="manifest" href="/manifest.json"><link rel="icon" href="/icon-192.png"><link rel="apple-touch-icon" href="/apple-touch-icon.png"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="BushiChat"><meta name="theme-color" content="#141005">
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
#statusViewMedia{max-width:100%;max-height:76vh;border-radius:12px;display:none;background:#000}
#statusLoading{display:none;flex-direction:column;align-items:center;gap:12px;z-index:6;font-weight:800;pointer-events:none}
#statusLoading .spin{width:46px;height:46px;border-radius:50%;border:5px solid rgba(255,255,255,.25);border-top-color:#d4af37;animation:stspin .8s linear infinite}
@keyframes stspin{to{transform:rotate(360deg)}}
#statusPlayBtn{display:none;z-index:6;background:linear-gradient(120deg,#b8912a,#d4af37);color:#141005;border-radius:50%;width:84px;height:84px;font-size:34px;font-weight:900;box-shadow:0 8px 28px rgba(0,0,0,.5)}
#statusErr{display:none;z-index:6;background:rgba(20,16,5,.92);border:1px solid #d4af37;border-radius:16px;padding:18px;text-align:center;max-width:340px;line-height:1.7}
#statusErr button{margin:10px 5px 0;padding:11px 20px;border-radius:24px;font-weight:900;background:linear-gradient(120deg,#b8912a,#d4af37);color:#141005}
.statusnav{position:absolute;top:50%;transform:translateY(-50%);z-index:6;width:44px;height:64px;border-radius:14px;background:rgba(255,255,255,.14);color:#fff;font-size:30px;font-weight:900;display:none}
#statusMuteBtn{position:absolute;bottom:26px;inset-inline-end:20px;background:rgba(255,255,255,.2);color:#fff;border-radius:24px;padding:12px 20px;font-weight:800;display:none;z-index:8;pointer-events:auto;min-height:48px;font-size:16px}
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

/* ===== BushiChat v8 premium design ===== */
:root{--bc-teal:#063f3a;--bc-emerald:#0a9d76;--bc-violet:#6d3fc4;--bc-gold:#f5b041;--bc-ink:#10201d;--bc-muted:#63756f;--bc-soft:#eef5f2;--bc-card:#ffffff;--bc-line:#e2ece8;--bc-grad:linear-gradient(120deg,#063f3a 0%,#0a7d68 55%,#0a9d76 78%,#5b3fa8 130%)}
html{scroll-behavior:smooth}
body{background:linear-gradient(160deg,#dcefe8 0%,#eef3f1 42%,#e7e2f4 100%);color:var(--bc-ink)}
.wrap{background:linear-gradient(180deg,#fbfdfc,#f4f8f6);box-shadow:0 0 0 1px rgba(6,63,58,.06),0 18px 60px rgba(6,63,58,.22)}
.hdr{background:var(--bc-grad);padding:15px 18px;box-shadow:0 6px 22px rgba(6,63,58,.28),inset 0 -2px 0 rgba(245,176,65,.75)}
.hdr h1{font-size:22px;font-weight:900;letter-spacing:.2px}
.hdr .sub{opacity:.92;font-weight:600}
.hdr img,.login img{box-shadow:0 8px 22px rgba(6,63,58,.35),0 0 0 2px rgba(255,255,255,.35)}
.avatar{background:linear-gradient(135deg,#0a9d76,#0a7d68 55%,#6d3fc4 135%);box-shadow:0 4px 12px rgba(10,125,104,.35)}
.avatar.ring{box-shadow:0 0 0 2px #fff,0 0 0 4.5px var(--bc-emerald),0 0 0 6.5px rgba(245,176,65,.8)}
.dot{background:#22c55e}
.searchbar{background:transparent;padding:14px 14px 6px}
.searchbar input{background:var(--bc-card);border:1px solid var(--bc-line);box-shadow:0 3px 12px rgba(6,63,58,.07);padding:13px 17px}
.searchbar input:focus{outline:none;border-color:var(--bc-emerald);box-shadow:0 0 0 3px rgba(10,157,118,.18)}
.newgrp,.invitebtn,#syncContactsBtn{background:linear-gradient(120deg,#0a9d76,#0a7d68);box-shadow:0 6px 16px rgba(10,157,118,.38)}
.contact{width:calc(100% - 24px);margin:7px 12px;padding:13px 14px;background:var(--bc-card);border:1px solid var(--bc-line);border-radius:19px;box-shadow:0 3px 12px rgba(6,63,58,.06);transition:transform .12s ease,box-shadow .12s ease}
.contact:active{background:#eef7f3;transform:scale(.99)}
.contact .nm{font-weight:800}
.contact .last{color:var(--bc-muted)}
.badge,.tabbadge{background:linear-gradient(120deg,#12b981,#0a9d76);box-shadow:0 3px 8px rgba(10,157,118,.4)}
.panel h3.sec{color:var(--bc-teal);font-weight:900;margin:18px 18px 4px}
.credit{color:var(--bc-muted);line-height:1.9}
.credit b{color:var(--bc-teal)}
#authview{background:radial-gradient(560px 320px at 85% -60px,rgba(109,63,196,.16),transparent 65%),radial-gradient(560px 340px at 8% 0,rgba(10,157,118,.18),transparent 65%)}
.login{padding:24px 22px 30px}
.login h2{font-size:27px;font-weight:900;background:linear-gradient(100deg,#063f3a,#0a9d76 60%,#6d3fc4);-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent;color:#063f3a}
.login p{color:var(--bc-muted);line-height:1.85}
.tabs{background:#e6efec;border-radius:16px;padding:5px}
.tabs button{border-radius:12px;transition:all .15s ease}
.tabs button.on{color:var(--bc-teal);box-shadow:0 4px 12px rgba(6,63,58,.14)}
.field{border:1.5px solid var(--bc-line);border-radius:16px;background:#fff;transition:border-color .15s ease,box-shadow .15s ease}
.field:focus{border-color:var(--bc-emerald);box-shadow:0 0 0 3px rgba(10,157,118,.18)}
.ccbtn{border:2px solid rgba(10,157,118,.55);background:#e7f6f0;border-radius:16px;color:var(--bc-teal)}
.bigbtn{background:linear-gradient(120deg,#0a9d76,#0a7d68 70%,#0b6e5c);border-radius:16px;box-shadow:0 10px 24px rgba(10,157,118,.35);transition:transform .12s ease,box-shadow .12s ease}
.bigbtn:active{transform:scale(.985)}
.bigbtn.red{background:linear-gradient(120deg,#e53935,#c62828);box-shadow:0 10px 24px rgba(229,57,53,.3)}
.bigbtn.grey{background:#e9f2ef;color:var(--bc-teal);box-shadow:none}
#homeview{padding-bottom:104px}
#tabbar{bottom:calc(10px + env(safe-area-inset-bottom));right:12px;left:12px;background:rgba(255,255,255,.92);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);border:1px solid var(--bc-line);border-radius:24px;padding:7px 6px;box-shadow:0 14px 36px rgba(6,63,58,.2)}
.tabbtn{border-radius:17px;padding:7px 0 5px;color:var(--bc-muted);transition:all .15s ease}
.tabbtn.on{color:var(--bc-teal);background:linear-gradient(140deg,#e2f4ec,#ece7f8)}
.roundbtn{background:#e7f6f0;color:var(--bc-teal);transition:transform .12s ease}
.roundbtn:active{background:#cdeee0;transform:scale(.94)}
.chatbg{background:linear-gradient(170deg,#e9f2ee,#eef0ea 55%,#eae6f4);background-image:radial-gradient(rgba(6,63,58,.06) 1px,transparent 1.4px),linear-gradient(170deg,#e9f2ee,#eef0ea 55%,#eae6f4);background-size:22px 22px,100% 100%}
.bubble{border-radius:19px;padding:9px 13px 6px;box-shadow:0 3px 10px rgba(6,63,58,.1)}
.bubble.me{background:linear-gradient(140deg,#d3f5e3,#c2eed8);border-top-right-radius:5px}
.bubble.them{background:#fff;border-top-left-radius:5px}
.sender{color:var(--bc-violet)}
.composer{background:linear-gradient(180deg,rgba(244,248,246,0),#eef4f1 38%);padding:12px 10px calc(12px + env(safe-area-inset-bottom))}
.composer input{border:1px solid var(--bc-line);box-shadow:0 4px 14px rgba(6,63,58,.09);padding:15px 17px}
.composer input:focus{outline:none;border-color:var(--bc-emerald);box-shadow:0 0 0 3px rgba(10,157,118,.18)}
.sendbtn{background:linear-gradient(135deg,#12b981,#0a7d68);box-shadow:0 8px 18px rgba(10,157,118,.42);transition:transform .12s ease}
.sendbtn:active{transform:scale(.93)}
.compbtn{background:#fff;box-shadow:0 4px 12px rgba(6,63,58,.1)}
#recbar{margin:8px 12px 0;border-radius:16px;background:linear-gradient(120deg,#fdecea,#fff3e0);box-shadow:0 6px 16px rgba(183,28,28,.14)}
.sheet{background:rgba(4,32,30,.52);backdrop-filter:blur(3px);-webkit-backdrop-filter:blur(3px)}
.sheetbox{border-radius:26px 26px 0 0;padding:20px 18px;box-shadow:0 -14px 44px rgba(0,0,0,.3)}
.reactbox{border-radius:26px;box-shadow:0 18px 44px rgba(4,32,30,.35)}
.statuspost,.syncbox{margin:12px;background:var(--bc-card);border:1px solid var(--bc-line);border-radius:20px;padding:16px;box-shadow:0 4px 14px rgba(6,63,58,.06)}
.statuspost textarea{border:1.5px solid var(--bc-line);border-radius:16px}
.statusbtns button,.mediabtns button,#addByNumberBtn{background:#e7f6f0;color:var(--bc-teal);border-radius:15px}
.setsec{margin:12px;background:var(--bc-card);border:1px solid var(--bc-line);border-top:1px solid var(--bc-line);border-radius:20px;padding:18px;box-shadow:0 4px 14px rgba(6,63,58,.06)}
.setsec h3{color:var(--bc-teal);font-weight:900}
.setrow{border-bottom:1px solid #eef3f1}
.setrow select,.mediasel{border:1.5px solid var(--bc-line);border-radius:14px}
.addform{border:1.5px solid var(--bc-line);border-radius:18px;background:#fbfdfc}
.chip{background:#ece7f8;color:var(--bc-violet)}
#toast{border-radius:16px;background:linear-gradient(120deg,#063f3a,#0a4a44);box-shadow:0 14px 36px rgba(4,32,30,.4);bottom:112px}
#callui{background:radial-gradient(700px 460px at 80% -80px,rgba(109,63,196,.4),transparent 65%),linear-gradient(170deg,#06302d,#04211f)}
.cbtn{backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px)}
.cbtn.accept{background:linear-gradient(135deg,#12b981,#0a7d68)}
.gctile{border-radius:20px}
#statusProgress{background:linear-gradient(90deg,#12b981,var(--bc-gold))}
.empty{color:var(--bc-muted)}
button:focus-visible,input:focus-visible,textarea:focus-visible,select:focus-visible{outline:3px solid rgba(109,63,196,.45);outline-offset:2px}
/* dark mode refined */
body.dark{background:linear-gradient(160deg,#07151a,#0a1a20 55%,#141126);color:#e8f0ee}
body.dark .wrap{background:linear-gradient(180deg,#0d1d23,#0a171d);box-shadow:0 0 0 1px rgba(255,255,255,.05),0 18px 60px rgba(0,0,0,.55)}
body.dark .contact,body.dark .setsec,body.dark .sheetbox,body.dark .ccitem,body.dark .statuspost,body.dark .syncbox{background:#12242c;color:#e8f0ee;border-color:#1e3742;box-shadow:none}
body.dark .contact:active{background:#18303a}
body.dark .setsec{border-top-color:#1e3742}
body.dark #tabbar{background:rgba(16,34,42,.92);border-color:#1e3742;box-shadow:0 14px 36px rgba(0,0,0,.55)}
body.dark .tabbtn{color:#8fa8a2}
body.dark .tabbtn.on{color:#4ade9e;background:linear-gradient(140deg,#123a30,#241d42)}
body.dark .searchbar,body.dark .tabs{background:transparent}
body.dark .tabs{background:#12242c}
body.dark .tabs button.on{background:#1c3641;color:#4ade9e}
body.dark .searchbar input,body.dark .composer input,body.dark .compbtn{background:#1a303a;color:#e8f0ee;border-color:#274552}
body.dark .composer{background:linear-gradient(180deg,rgba(10,23,29,0),#0d1d23 38%)}
body.dark .chatbg{background:#0a171d;background-image:radial-gradient(rgba(255,255,255,.045) 1px,transparent 1.4px),linear-gradient(170deg,#0b1b21,#0a171d 60%,#100d22);background-size:22px 22px,100% 100%}
body.dark .bubble.them{background:#1c303a;color:#e8f0ee}
body.dark .bubble.me{background:linear-gradient(140deg,#075e4a,#064e40);color:#eafff5}
body.dark .field,body.dark .setrow select,body.dark .sheetbox input[type=text],body.dark .sheetbox .sinput,body.dark .statuspost textarea,body.dark .mediasel{background:#1a303a;color:#e8f0ee;border-color:#274552}
body.dark .ccbtn{background:#123a30;color:#4ade9e;border-color:rgba(74,222,158,.5)}
body.dark .roundbtn,body.dark .statusbtns button,body.dark .mediabtns button,body.dark #addByNumberBtn{background:#123a30;color:#4ade9e}
body.dark .bigbtn.grey{background:#1a303a;color:#e8f0ee}
body.dark .addform{background:#0f222a;border-color:#274552}
body.dark .chip{background:#241d42;color:#c4b5fd}
body.dark .panel h3.sec,body.dark .setsec h3{color:#4ade9e}
body.dark .login h2{background:linear-gradient(100deg,#4ade9e,#2dd4bf 55%,#a78bfa);-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent;color:#4ade9e}
body.dark #authview{background:radial-gradient(560px 320px at 85% -60px,rgba(109,63,196,.28),transparent 65%),radial-gradient(560px 340px at 8% 0,rgba(10,157,118,.24),transparent 65%)}
body.dark #recbar{background:linear-gradient(120deg,#3a1717,#33240f);color:#ffb4ab}
body.dark #recbar button{color:#ffb4ab}

/* ===== BushiChat Gold v9 ===== */
body{--gold:#d4af37;--gold2:#f0cd5f;--goldink:#141005}
body[data-ctheme="gold"]{background:linear-gradient(160deg,#171204,#241a06 55%,#0d0a05)}
body[data-ctheme="gold"] .hdr{background:linear-gradient(120deg,#141005 0%,#2a1f08 55%,#4a3608 100%);box-shadow:0 6px 22px rgba(0,0,0,.45),inset 0 -2px 0 var(--gold)}
body[data-ctheme="gold"] .bigbtn,body[data-ctheme="gold"] .sendbtn,body[data-ctheme="gold"] .newgrp,body[data-ctheme="gold"] .invitebtn,body[data-ctheme="gold"] #syncContactsBtn{background:linear-gradient(120deg,#b8912a,#d4af37 55%,#f0cd5f);color:#141005;box-shadow:0 8px 20px rgba(212,175,55,.4)}
body[data-ctheme="gold"] .avatar{background:linear-gradient(135deg,#8a6d1f,#d4af37 60%,#f0cd5f);color:#141005}
body[data-ctheme="gold"] .badge,body[data-ctheme="gold"] .tabbadge{background:linear-gradient(120deg,#b8912a,#d4af37);color:#141005}
body[data-ctheme="gold"] .tabbtn.on{color:#8a6d1f;background:linear-gradient(140deg,#f7ecc8,#fdf6dd)}
body[data-ctheme="gold"] .bubble.me{background:linear-gradient(140deg,#f7ecc8,#f1dfa8)}
body[data-ctheme="gold"] .login h2{background:linear-gradient(100deg,#8a6d1f,#d4af37 60%,#141005);-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent;color:#8a6d1f}
body[data-ctheme="gold"] .ccbtn{border-color:rgba(212,175,55,.7);background:#fdf6dd;color:#6b5410}
body[data-ctheme="gold"] .roundbtn,body[data-ctheme="gold"] .statusbtns button,body[data-ctheme="gold"] .mediabtns button,body[data-ctheme="gold"] #addByNumberBtn{background:#fdf6dd;color:#6b5410}
body[data-ctheme="gold"] .setsec h3,body[data-ctheme="gold"] .panel h3.sec{color:#8a6d1f}
body[data-ctheme="gold"] #toast{background:linear-gradient(120deg,#141005,#2a1f08);color:#f7ecc8}
body[data-ctheme="gold"] .avatar.ring{box-shadow:0 0 0 2px #fff,0 0 0 4.5px var(--gold),0 0 0 6.5px rgba(20,16,5,.85)}
body[data-ctheme="gold"] #statusProgress{background:linear-gradient(90deg,#b8912a,#f0cd5f)}
body[data-ctheme="gold"].dark .tabbtn.on{color:#f0cd5f;background:linear-gradient(140deg,#33270a,#241a06)}
body[data-ctheme="gold"].dark .bubble.me{background:linear-gradient(140deg,#5c4712,#4a3608);color:#fdf6dd}
body[data-ctheme="gold"].dark .roundbtn,body[data-ctheme="gold"].dark .statusbtns button,body[data-ctheme="gold"].dark .mediabtns button,body[data-ctheme="gold"].dark #addByNumberBtn{background:#33270a;color:#f0cd5f}
body[data-ctheme="gold"].dark .setsec h3,body[data-ctheme="gold"].dark .panel h3.sec{color:#f0cd5f}
body[data-ctheme="black"]{background:linear-gradient(160deg,#000,#111 60%,#000)}
body[data-ctheme="black"] .hdr{background:linear-gradient(120deg,#000,#1c1c1c);box-shadow:0 6px 22px rgba(0,0,0,.5),inset 0 -2px 0 #444}
body[data-ctheme="black"] .bigbtn,body[data-ctheme="black"] .sendbtn,body[data-ctheme="black"] .newgrp,body[data-ctheme="black"] .invitebtn,body[data-ctheme="black"] #syncContactsBtn{background:linear-gradient(120deg,#111,#333);color:#fff;box-shadow:0 8px 20px rgba(0,0,0,.4)}
body[data-ctheme="black"] .avatar{background:linear-gradient(135deg,#222,#555)}
body[data-ctheme="black"] .badge,body[data-ctheme="black"] .tabbadge{background:#111}
body[data-ctheme="black"] .tabbtn.on{color:#111;background:#e8e8e8}
body[data-ctheme="black"] .bubble.me{background:#e3e3e3}
body[data-ctheme="black"].dark .tabbtn.on{color:#fff;background:#2a2a2a}
body[data-ctheme="black"].dark .bubble.me{background:#333;color:#fff}
body[data-ctheme="violet"] .hdr{background:linear-gradient(120deg,#2a1454,#5b21b6 60%,#7c3aed);box-shadow:0 6px 22px rgba(91,33,182,.35),inset 0 -2px 0 #c4b5fd}
body[data-ctheme="violet"] .bigbtn,body[data-ctheme="violet"] .sendbtn,body[data-ctheme="violet"] .newgrp,body[data-ctheme="violet"] .invitebtn,body[data-ctheme="violet"] #syncContactsBtn{background:linear-gradient(120deg,#6d28d9,#7c3aed);box-shadow:0 8px 20px rgba(124,58,237,.4)}
body[data-ctheme="violet"] .avatar{background:linear-gradient(135deg,#7c3aed,#a78bfa)}
body[data-ctheme="violet"] .badge,body[data-ctheme="violet"] .tabbadge{background:linear-gradient(120deg,#7c3aed,#a78bfa)}
body[data-ctheme="violet"] .tabbtn.on{color:#5b21b6;background:#ede9fe}
body[data-ctheme="violet"] .bubble.me{background:linear-gradient(140deg,#ede9fe,#ddd6fe)}
body[data-ctheme="violet"].dark .tabbtn.on{color:#c4b5fd;background:#2a1454}
body[data-ctheme="violet"].dark .bubble.me{background:linear-gradient(140deg,#4c1d95,#3b1478);color:#f5f3ff}
.goldsec{border:1.5px solid rgba(212,175,55,.65)!important;background:linear-gradient(170deg,#fffdf4,#fdf6dd)!important}
body.dark .goldsec{background:linear-gradient(170deg,#1d1607,#141005)!important}
.themepick{display:flex;gap:9px;flex-wrap:wrap;margin-top:8px}
.themepick button{flex:1;min-width:104px;padding:14px 6px;border-radius:15px;font-weight:900;font-size:15px;border:2px solid transparent}
.themepick button.on{border-color:#141005;box-shadow:0 0 0 2px #fff,0 0 0 4.5px var(--gold)}
.tp-gold{background:linear-gradient(120deg,#141005,#4a3608);color:#f0cd5f}
.tp-black{background:linear-gradient(120deg,#000,#333);color:#fff}
.tp-green{background:linear-gradient(120deg,#063f3a,#0a9d76);color:#fff}
.tp-violet{background:linear-gradient(120deg,#2a1454,#7c3aed);color:#fff}
.deletednote{color:#b71c1c;font-size:13px;font-weight:800;margin-top:4px}
body.dark .deletednote{color:#ffb4ab}
#schedbar{display:none;background:#fdf6dd;border-top:1px solid #e8d48a;padding:10px 12px;align-items:center;gap:9px;flex-wrap:wrap}
#schedbar.open{display:flex}
body.dark #schedbar{background:#241a06;border-top-color:#4a3608}
#schedbar input{padding:11px;border:1.5px solid #d9c98a;border-radius:12px;font-size:15px;font-family:inherit;background:#fff;color:#141005}
#schedList{width:100%;font-size:13px;line-height:1.9}
#statusDlBtn{position:absolute;bottom:26px;inset-inline-start:20px;background:linear-gradient(120deg,#b8912a,#d4af37);color:#141005;border-radius:24px;padding:12px 20px;font-weight:900;display:none;z-index:8;pointer-events:auto;min-height:48px}
</style></head><body>
<div id="errbar"></div><div id="toast"></div>
<div class="wrap">
<div id="authview">
<div class="hdr"><img src="/icon-192.png" alt="" style="width:42px;height:42px;border-radius:11px"><h1>BushiChat <span style="color:#f0cd5f">الذهبي</span> 👑</h1><span class="sub">الإصدار 13 — النسخة الذهبية التجريبية</span></div>
<div class="login">
<img src="/icon-192.png" alt="BushiChat" style="width:96px;height:96px;border-radius:24px;display:block;margin:18px auto 8px"><h2>أهلًا بك في BushiChat الذهبي 👑</h2>
<p>محادثات ومجموعات وحالة ومكالمات صوت وفيديو — الإصدار 13<br>التسجيل برقم الهاتف فقط، والاسم اختياري وتقدر تضيفه لاحقًا من الإعدادات</p>
<div class="tabs"><button type="button" id="tabNew" class="on" onclick="setTab(1)">حساب جديد</button><button type="button" id="tabLogin" onclick="setTab(0)">تسجيل دخول</button></div>
<label>رقم الهاتف</label>
<div class="phonerow"><button type="button" class="ccbtn" id="ccBtn" onclick="openCc('auth')">🇱🇧 لبنان +961 ▾</button><input class="field" id="inPhone" inputmode="tel" placeholder="رقمك بدون الصفر"></div>
<label>رمز سري من 4 أرقام</label><input class="field" id="inPin" inputmode="numeric" maxlength="4" type="password" placeholder="••••">
<button type="button" class="bigbtn" id="authBtn" onclick="doAuth()">إنشاء الحساب</button>
<div class="credit">BushiChat — الإصدار 13<br>صُمّم هذا التطبيق على يد <b>أحمد برجاوي</b><br>المكالمات تحتاج رابطًا آمنًا HTTPS وإذن الكاميرا والميكروفون</div>
</div></div>
<div id="homeview" class="hidden">
<div class="hdr"><img src="/icon-192.png" alt="" style="width:40px;height:40px;border-radius:10px"><div style="flex:1;min-width:0"><h1 style="font-size:19px">BushiChat <span style="color:#f0cd5f">الذهبي</span> 👑</h1><div class="sub" id="myInfo"></div></div><div class="avatar" id="myAvatar" style="width:40px;height:40px;font-size:17px">؟</div></div>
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
<div class="privnote">🔒 خصوصيتك: أرقام جهات اتصالك تُرسل فقط للمطابقة — لنعرف مين منهم مسجّل في BushiChat ومين تدعوه. الأسماء والأرقام المطابَقة تُحفظ في حسابك أنت فقط وتظهر عندك أنت فقط، وما حدا غيرك بيشوفها.</div>
<div id="syncStatus"></div>
<div id="syncHelp" class="hidden">⚠️ <b>رابط الويب ما بيقدر يقرأ جهات اتصال هاتفك.</b><br>المتصفح ما بيسمح لأي موقع يوصل لأسماء وأرقام هاتفك. لمزامنة جهات اتصالك مثل واتساب، افتح <b>تطبيق BushiChat المثبّت على أندرويد</b> واضغط «مزامنة جهات اتصال الهاتف» من هناك واسمح بإذن جهات الاتصال.<br>أو من هون: اضغط «➕ إضافة برقم» وأضف أي شخص برقمه يدويًا.</div>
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
<div style="color:#667781;font-size:13px;margin-top:9px">تقدر تنشر أكثر من حالة (نص وصور وفيديو)، وفيديو الحالة حتى 4 دقائق، وكل الحالات تختفي بعد 24 ساعة.</div>
<div style="margin-top:10px;font-size:14px">جودة فيديو الحالة:
<select id="statusQuality" style="padding:9px;border-radius:10px;font-weight:800">
<option value="fast" selected>⚡ سريعة 480p — رفع وتشغيل أسرع</option>
<option value="high">✨ أعلى 720p — أبطأ</option>
</select></div>
<div id="statusUploadBox" class="hidden" style="margin-top:12px;background:#141005;color:#f5e7bd;border:1px solid #d4af37;border-radius:14px;padding:13px">
<div id="statusUploadText" style="font-weight:900;margin-bottom:9px">جارٍ رفع الفيديو… 0%</div>
<div style="height:12px;background:rgba(255,255,255,.18);border-radius:8px;overflow:hidden"><div id="statusUploadBar" style="height:100%;width:0;background:linear-gradient(90deg,#b8912a,#f0cd5f);border-radius:8px"></div></div>
</div>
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
<b>2) إذن تطبيق الهاتف:</b> من إعدادات الهاتف ← التطبيقات ← Chrome (أو BushiChat إذا مثبت عندك) ← الأذونات ← فعّل الميكروفون والكاميرا.<br>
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
<div class="setsec goldsec"><h3>👑 مزايا BushiChat الذهبي</h3>
<div class="hint">مزايا النسخة الذهبية داخل تطبيقنا نفسه: إخفاء الظهور والكتابة، تجميد آخر ظهور، منع حذف الرسائل عندك، تنزيل الحالة، ثيمات ملونة، حدود ملفات أكبر، وجدولة الرسائل.</div>
<div class="setrow"><div class="lab">🙈 إخفاء «متصل الآن»<div class="sub2">لا أحد يشوف إنك متصل الآن</div></div><input type="checkbox" id="goldHideOnline" onchange="saveGold()"></div>
<div class="setrow"><div class="lab">🙈 إخفاء آخر ظهور<div class="sub2">لا أحد يشوف آخر وقت كنت فيه بالتطبيق</div></div><input type="checkbox" id="goldHideLast" onchange="saveGold()"></div>
<div class="setrow"><div class="lab">❄️ تجميد آخر ظهور<div class="sub2">يبقى آخر ظهورك ثابتًا عند لحظة التفعيل، وتظهر غير متصل</div></div><input type="checkbox" id="goldFreeze" onchange="saveGold()"></div>
<div class="setrow"><div class="lab">⌨️ إخفاء «يكتب الآن»<div class="sub2">الآخرون ما بيشوفوا إنك عم تكتب</div></div><input type="checkbox" id="goldHideTyping" onchange="saveGold()"></div>
<div class="setrow"><div class="lab">🛡️ منع حذف الرسائل عندي<div class="sub2">إذا حذف شخص رسالته، تبقى ظاهرة عندك مع علامة إنها انحذفت عنده</div></div><input type="checkbox" id="goldAntiDelete" onchange="saveGold()"></div>
<div class="setrow"><div class="lab">✓✓ إخفاء علامات القراءة<div class="sub2">لن يرى الآخرون أنك قرأت رسائلهم</div></div><input type="checkbox" id="goldHideRead" onchange="saveGold()"></div>
<label>🎨 ثيم الألوان الذهبي</label>
<div class="themepick">
<button type="button" class="tp-gold" id="tp-gold" onclick="pickColorTheme('gold')">👑 ذهبي</button>
<button type="button" class="tp-black" id="tp-black" onclick="pickColorTheme('black')">⚫ أسود</button>
<button type="button" class="tp-green" id="tp-green" onclick="pickColorTheme('green')">🟢 أخضر</button>
<button type="button" class="tp-violet" id="tp-violet" onclick="pickColorTheme('violet')">🟣 بنفسجي</button>
</div>
<div class="hint" style="margin-top:10px">⬇️ تنزيل الحالة: افتح أي حالة واضغط زر «تنزيل الحالة» لحفظ صورتها أو فيديوها أو نصها على هاتفك.<br>⏰ جدولة الرسائل: من داخل المحادثة اضغط زر الساعة، اكتب رسالتك واختر الوقت، وبتوصل لوحدها.<br>📎 حدود أكبر: صور حتى حوالي 4.5 ميغابايت وفيديو حالة حتى حوالي 30 ميغابايت.</div>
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
<div class="setrow"><div class="lab">ثيم الألوان</div><select id="colorThemeSel" onchange="pickColorTheme(this.value)"><option value="gold">👑 ذهبي</option><option value="black">⚫ أسود</option><option value="green">🟢 أخضر</option><option value="violet">🟣 بنفسجي</option></select></div>
</div>
<div class="setsec"><h3>🌐 اللغة</h3>
<div class="setrow"><div class="lab">لغة التطبيق</div><select id="langSel" onchange="saveLang()"><option value="ar">العربية</option></select></div>
<div class="hint">العربية هي اللغة المتوفرة حاليًا في النسخة التجريبية، ولغات أخرى جاية لاحقًا.</div>
</div>
<div class="setsec"><h3>❓ المساعدة</h3>
<div class="hint" style="font-size:15px;color:inherit">
• <b>الرسالة الصوتية:</b> اضغط مطولًا على 🎤 وتكلم ثم اتركه للإرسال، أو انقر مرة للتسجيل وانقر ⏹ للإرسال — حتى <b>10 دقائق</b> للرسالة الواحدة.<br>• <b>فيديو الحالة:</b> حتى <b>4 دقائق</b>، من هاتفك أو تصوير مباشر.<br>
• <b>إذا ما اشتغل الميكروفون أو الكاميرا:</b> روح على «الإعدادات ← إعدادات الكاميرا والميكروفون» تحت، وجرّب أزرار السماح والمعاينة هناك. وتذكّر إنو في طبقتين للإذن: إذن الموقع لهذا الرابط من المتصفح، وإذن تطبيق الهاتف (Chrome أو BushiChat) من إعدادات الهاتف ← التطبيقات ← الأذونات.<br>
• <b>المكالمات</b> تحتاج إنترنت ورابطًا آمنًا HTTPS، والطرف الثاني لازم يكون مسجّلًا بنفس الرابط.<br>
• <b>جهات الاتصال:</b> من تطبيق أندرويد المثبّت اضغط «مزامنة جهات اتصال الهاتف» لتشوف مين من أسماء هاتفك مسجّل ومين تدعوه. رابط الويب ما بيقدر يقرأ جهات اتصال الهاتف، فاستخدم «إضافة برقم» من هون.<br>• <b>الحظر:</b> افتح محادثة الشخص واضغط ⋮ فوق ← حظر.<br>• <b>👑 مزايا الذهبي:</b> من الإعدادات ← مزايا BushiChat الذهبي: إخفاء متصل الآن وآخر ظهور ويكتب الآن، تجميد آخر ظهور، منع حذف الرسائل عندك، ثيمات ذهبي/أسود/أخضر/بنفسجي. تنزيل الحالة من زر ⬇️، وجدولة الرسائل من زر ⏰ داخل المحادثة، وحذف رسائلك من زر 🗑️.<br>
• النسخة تجريبية: الحسابات ممكن تنمسح عند تحديث الخادم المجاني، سجّل من جديد بنفس رقمك.
</div>
</div>
<div class="setsec"><h3>ℹ️ حول التطبيق</h3>
<div class="hint" style="font-size:15px;color:inherit;text-align:center">
<img src="/icon-192.png" alt="" style="width:72px;height:72px;border-radius:18px;display:block;margin:6px auto"><b>BushiChat الذهبي</b> — الإصدار 13 (تجريبي) 👑<br>
محادثات ومجموعات وحالة ومكالمات صوت وفيديو<br>
التسجيل برقم الهاتف فقط، مع مزامنة جهات اتصال الهاتف وإعدادات كاميرا وميكروفون داخل التطبيق<br>رسائل صوتية حتى 10 دقائق وفيديو حالة حتى 4 دقائق<br>
صُمّم هذا التطبيق على يد <b>أحمد برجاوي</b>
</div>
<button type="button" class="bigbtn red" style="padding:14px" onclick="logout()">تسجيل الخروج ⎋</button>
</div>
</div>
<div class="credit">BushiChat — الإصدار 13<br>صُمّم هذا التطبيق على يد <b>أحمد برجاوي</b></div>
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
<div id="schedbar"><span style="font-weight:900">⏰ إرسال مجدول:</span><input type="datetime-local" id="schedAt"><button type="button" class="invitebtn" onclick="scheduleMsg()">جدولة ✓</button><button type="button" onclick="toggleSched()" style="font-weight:800">إلغاء ✕</button><div id="schedList"></div></div>
<div id="emojirrow"></div>
<div class="composer">
<button type="button" class="compbtn" onclick="toggleEmoji()" title="إيموجي">😊</button>
<button type="button" class="compbtn" onclick="pickImage()" title="صورة">📷</button>
<button type="button" class="compbtn" onclick="toggleSched()" title="جدولة رسالة">⏰</button>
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
<div class="overlay" id="statusOverlay" onclick="closeStatusView()"><div id="statusProgressWrap"><div id="statusProgress"></div></div><button type="button" class="closeov">✕</button><div id="statusViewName" style="opacity:.9;margin-bottom:16px;font-weight:800;z-index:4"></div><img id="statusViewImg" alt="" style="display:none" onclick="event.stopPropagation()"><video id="statusViewMedia" playsinline preload="auto" onclick="event.stopPropagation();toggleStatusPlay()"></video><div id="statusLoading"><div class="spin"></div><div id="statusLoadingText">جارٍ تحميل الفيديو… 🎥</div></div><button type="button" id="statusPrevBtn" class="statusnav" style="inset-inline-start:10px" onclick="event.stopPropagation();stepStatus(-1)">›</button><button type="button" id="statusNextBtn" class="statusnav" style="inset-inline-end:10px" onclick="event.stopPropagation();stepStatus(1)">‹</button><div id="statusCounter" style="position:absolute;top:30px;inset-inline-end:16px;z-index:6;font-weight:900;opacity:.9"></div><button type="button" id="statusPlayBtn" onclick="event.stopPropagation();playStatusWithSound()">▶</button><div id="statusErr" onclick="event.stopPropagation()"><div>تعذّر تشغيل فيديو الحالة على هذا الهاتف 😕<br>جرّب من جديد، أو نزّل الحالة وشاهدها من هاتفك.</div><button type="button" onclick="retryStatusVideo()">↻ حاول من جديد</button><button type="button" onclick="downloadStatus()">⬇️ تنزيل الحالة</button></div><div id="statusViewText"></div><div id="statusViewTime" style="opacity:.8;margin-top:18px;font-size:14px;z-index:4"></div><button type="button" id="statusMuteBtn" onclick="event.stopPropagation();toggleStatusMute()">🔇 تشغيل الصوت</button><button type="button" id="statusDlBtn" onclick="event.stopPropagation();downloadStatus()">⬇️ تنزيل الحالة</button></div>
<div id="statusRec"><video id="statusRecVideo" autoplay playsinline muted></video><div id="statusRecBar"><span id="statusRecTimer" style="font-weight:800">0:00 / 4:00</span><button type="button" style="background:#e53935;color:#fff" onclick="stopStatusRecord(true)">⏹ إنهاء ونشر</button><button type="button" style="background:rgba(255,255,255,.2);color:#fff" onclick="stopStatusRecord(false)">إلغاء</button></div></div>
<div id="callui">
<video id="remoteVideo" autoplay playsinline></video>
<div id="gcTiles"></div>
<video id="localVideo" autoplay playsinline muted></video>
<div class="callinfo"><div class="avatar" id="callAvatar">؟</div><h2 id="callName"></h2><div id="callState"></div><div id="callTimer"></div></div>
<div class="callbtns" id="callBtns"></div>
</div>
<script>
try{var _ct=localStorage.getItem('bushichatColorTheme')||'gold';document.addEventListener('DOMContentLoaded',function(){applyColorTheme(_ct);});}catch(e){}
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

function applyColorTheme(ct){
  if(['gold','black','green','violet'].indexOf(ct)<0)ct='gold';
  document.body.setAttribute('data-ctheme',ct);
  try{localStorage.setItem('bushichatColorTheme',ct);}catch(e){}
  ['gold','black','green','violet'].forEach(function(k){var b=$('tp-'+k);if(b)b.className='tp-'+k+(k===ct?' on':'');});
  var sel=$('colorThemeSel');if(sel)sel.value=ct;
}
function applyTheme(theme){
  var dark=theme==='dark'||(theme==='system'&&window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.body.className=dark?'dark':'';
  try{localStorage.setItem('berjawiTheme',theme||'light');}catch(e){}
  applyColorTheme((mySettings&&mySettings.appearance&&mySettings.appearance.colorTheme)||document.body.getAttribute('data-ctheme')||'gold');
}
function pickColorTheme(ct){
  applyColorTheme(ct);
  if(mySettings){if(!mySettings.appearance)mySettings.appearance={};mySettings.appearance.colorTheme=ct;}
  saveSettings({appearance:{colorTheme:ct}},'تم حفظ الثيم 🎨');
}
function saveGold(){
  var pr={
    online:$('goldHideOnline').checked?'nobody':'everyone',
    lastSeen:$('goldHideLast').checked?'nobody':'everyone',
    avatar:($('privAvatar')?$('privAvatar').value:'everyone'),
    status:($('privStatus')?$('privStatus').value:'everyone'),
    readReceipts:!$('goldHideRead').checked,
    hideTyping:$('goldHideTyping').checked,
    freezeLastSeen:$('goldFreeze').checked,
    antiDelete:$('goldAntiDelete').checked
  };
  saveSettings({privacy:pr},'تم حفظ مزايا الذهبي 👑');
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
  if($('goldHideOnline'))$('goldHideOnline').checked=pr.online==='nobody';
  if($('goldHideLast'))$('goldHideLast').checked=pr.lastSeen==='nobody';
  if($('goldFreeze'))$('goldFreeze').checked=!!pr.freezeLastSeen;
  if($('goldHideTyping'))$('goldHideTyping').checked=!!pr.hideTyping;
  if($('goldAntiDelete'))$('goldAntiDelete').checked=pr.antiDelete!==false;
  if($('goldHideRead'))$('goldHideRead').checked=pr.readReceipts===false;
  applyColorTheme((mySettings.appearance&&mySettings.appearance.colorTheme)||'gold');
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
  saveSettings({privacy:{lastSeen:$('privLastSeen').value,online:$('privOnline').value,avatar:$('privAvatar').value,status:$('privStatus').value,readReceipts:$('privRead').checked,hideTyping:$('goldHideTyping')?$('goldHideTyping').checked:false,freezeLastSeen:$('goldFreeze')?$('goldFreeze').checked:false,antiDelete:$('goldAntiDelete')?$('goldAntiDelete').checked:true}},'تم حفظ الخصوصية 🔒');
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
  toast('ما قدرنا نقرأ جهات اتصال هاتفك'+(m?': '+m:'')+'. تأكد إنك سمحت بإذن جهات الاتصال من إعدادات الهاتف ← التطبيقات ← BushiChat ← الأذونات، ثم حاول من جديد. أو أضف برقم يدويًا.',10000);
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
  return 'مرحبًا'+(name?' '+name:'')+' 👋 أنا أستخدم BushiChat للمحادثات والمكالمات الصوت والفيديو. سجّل برقم هاتفك من هذا الرابط وخلّينا نتواصل هناك: '+link;
}
function inviteContact(btn){inviteByPhone(btn.getAttribute('data-phone'),btn.getAttribute('data-name')||'');}
function inviteByPhone(phone,name){
  if(!phone)return;
  var text=inviteTextFor(name);
  if(navigator.share){
    navigator.share({title:'BushiChat',text:text,url:window.location.origin+'/'}).catch(function(e){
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
  }else if(m.deleted&&!m.antiDeleteKept){
    h+='<div style="color:#667781;font-style:italic">🚫 تم حذف هذه الرسالة</div>';
  }else{
    h+='<div>'+esc(m.text)+'</div>';
  }
  if(m.deleted&&m.antiDeleteKept)h+='<div class="deletednote">🛡️ حذفها المرسل — محفوظة عندك بميزة منع الحذف الذهبية</div>';
  if(m.reactions&&m.reactions.length){
    h+='<div class="reactions">';
    m.reactions.forEach(function(r){h+='<span class="'+(r.mine?'mine':'')+'">'+r.emoji+(r.count>1?' '+r.count:'')+'</span>';});
    h+='</div>';
  }
  h+='<div class="bmeta"><button type="button" class="reactbtn" title="تفاعل" onclick="openReact(\\''+m.id+'\\')">☺</button>'+(m.mine&&!m.deleted?'<button type="button" class="reactbtn" title="حذف عند الجميع" onclick="deleteMsg(\\''+m.id+'\\')">🗑️</button>':'')+'<span>'+fmtTime(m.at)+'</span>'+(m.mine?ticks(m.status):'')+'</div>';
  h+='</div>';
  return h;
}
function deleteMsg(id){
  if(!confirm('حذف هذه الرسالة عند الجميع؟'))return;
  api('/api/messages/delete','POST',{id:id}).then(function(){toast('تم حذف الرسالة 🗑️');loadMsgs(false);loadHomeData();}).catch(function(e){toast(e.message);});
}
function toggleSched(){
  var bar=$('schedbar');
  if(bar.className==='open'){bar.className='';return;}
  bar.className='open';
  var d=new Date(Date.now()+3600000);
  var pad=function(n){return (n<10?'0':'')+n;};
  $('schedAt').value=d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate())+'T'+pad(d.getHours())+':'+pad(d.getMinutes());
  loadScheduled();
}
function loadScheduled(){
  api('/api/messages/scheduled').then(function(j){
    var h='';
    (j.scheduled||[]).forEach(function(x){
      h+='<div>⏰ إلى '+esc(x.toName)+': '+esc(x.text)+' — '+esc(fmtWhen(x.at))+' <button type="button" style="color:#b71c1c;font-weight:900" onclick="cancelScheduled(\\''+x.id+'\\')">إلغاء</button></div>';
    });
    $('schedList').innerHTML=h||'لا توجد رسائل مجدولة بعد.';
  }).catch(function(){});
}
function scheduleMsg(){
  var text=$('msgIn').value.trim();
  if(!text){toast('اكتب الرسالة أولًا ثم جدوِلها ⏰');return;}
  var at=new Date($('schedAt').value).getTime();
  if(!at||at<Date.now()+5000){toast('اختر وقتًا في المستقبل ⏰');return;}
  var payload={text:text,at:at};
  if(chatGroup)payload.group=chatGroup;else payload.to=chatWith;
  api('/api/messages/schedule','POST',payload).then(function(){
    $('msgIn').value='';toast('تمت جدولة الرسالة ⏰ بتوصل بوقتها لوحدها');loadScheduled();
  }).catch(function(e){toast(e.message);});
}
function cancelScheduled(id){
  api('/api/messages/schedule/cancel','POST',{id:id}).then(function(){toast('تم إلغاء الرسالة المجدولة');loadScheduled();}).catch(function(e){toast(e.message);});
}
var currentStatusView=null;
function downloadStatus(){
  var s=currentStatusView;if(!s){toast('افتح حالة أولًا');return;}
  try{
    var a=document.createElement('a');
    if(s.mediaUrl||s.data){
      a.href=s.mediaUrl?(s.mediaUrl+'&dl=1'):s.data;
      var ext=s.type==='video'?((s.mime&&s.mime.indexOf('webm')>=0)?'webm':(s.mime&&s.mime.indexOf('quicktime')>=0)?'mov':(s.mime&&s.mime.indexOf('msvideo')>=0)?'avi':'mp4'):'jpg';
      a.download='bushichat-status-'+s.id+'.'+ext;
    }else{
      a.href='data:text/plain;charset=utf-8,'+encodeURIComponent(s.text||'');
      a.download='bushichat-status-'+s.id+'.txt';
    }
    document.body.appendChild(a);a.click();a.remove();
    toast('تم تنزيل الحالة ⬇️');
  }catch(e){toast('تعذّر تنزيل الحالة على هذا الهاتف');}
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
      var scale=Math.min(1,1600/Math.max(img.width,img.height));
      var data='';
      for(var attempt=0;attempt<4;attempt++){
        var w=Math.max(1,Math.round(img.width*scale));
        var hgt=Math.max(1,Math.round(img.height*scale));
        var canvas=document.createElement('canvas');canvas.width=w;canvas.height=hgt;
        canvas.getContext('2d').drawImage(img,0,0,w,hgt);
        data=canvas.toDataURL('image/jpeg',attempt===0?0.82:0.62);
        if(data.length<5200000)break;
        scale=scale*0.7;
      }
      URL.revokeObjectURL(url);
      if(data.length>6000000){toast('الصورة كبيرة جدًا، جرّب صورة أصغر');return;}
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
    el.textContent='⛔ في إذن محظور حاليًا. المتصفح ما رح يطلبه من جديد لوحده: فعّل إذن الموقع لهذا الرابط من أيقونة القفل 🔒 جنب الرابط، وفعّل إذن تطبيق الهاتف (Chrome أو BushiChat) من إعدادات الهاتف ← التطبيقات ← الأذونات، وبعدين ارجع واضغط «حاول من جديد» ثم زر السماح.';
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
  if(name==='NotAllowedError'||name==='SecurityError')return 'تم رفض إذن '+what+detail+'. في طبقتين للإذن: (1) إذن الموقع لهذا الرابط من المتصفح (أيقونة القفل 🔒 جنب الرابط)، و(2) إذن تطبيق الهاتف (Chrome أو BushiChat) من إعدادات الهاتف ← التطبيقات ← الأذونات. فعّل الاثنين، ثم جرّب من الإعدادات ← إعدادات الكاميرا والميكروفون ← حاول من جديد.';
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
var recorder=null,recChunks=[],recStream=null,recStart=0,recTimerInt=null,recSend=false,recStarting=false,recStopQueued=false,recMime='',recTimeout=null;
function toggleRecord(){
  if(recorder&&recorder.state==='recording'){stopRecord(true);return;}
  if(recStarting){recStopQueued=true;return;}
  startRecord();
}
function resetRecUI(){
  $('recbar').className='';var b=$('micBtn');if(b){b.className='compbtn';b.textContent='🎤';}
  if(recTimerInt)clearInterval(recTimerInt);recTimerInt=null;if(recTimeout)clearTimeout(recTimeout);recTimeout=null;
}
function startRecord(){
  if(!chatWith&&!chatGroup){toast('افتح محادثة أولًا');return;}
  if(recStarting||(recorder&&recorder.state==='recording'))return;
  if(typeof MediaRecorder==='undefined'){
    toast('التسجيل الصوتي غير مدعوم في هذا التطبيق/المتصفح (MediaRecorder). حدّث BushiChat أو جرّب Chrome 🎤',9000);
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
      var dur=Math.min(600,Math.max(1,Math.round((Date.now()-recStart)/1000)));
      if(recStream){recStream.getTracks().forEach(function(t){t.stop();});recStream=null;}
      resetRecUI();
      var send=recSend;var mime=recMime;recorder=null;recMime='';
      if(!send){recChunks=[];return;}
      if(!recChunks.length){toast('لم يتم تسجيل أي صوت، اضغط مطولًا على الميكروفون وتكلم ثم اتركه 🎤',8000);return;}
      var blobType=mime||(recChunks[0]&&recChunks[0].type)||'audio/webm';
      var blob=new Blob(recChunks,{type:blobType});
      recChunks=[];
      if(!blob.size){toast('التسجيل فارغ، حاول من جديد 🎤');return;}
      if(blob.size>8000000){toast('الرسالة الصوتية طويلة جدًا (الحد 10 دقائق)، سجّل رسالة أقصر 🎤');return;}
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
    $('recTimer').textContent='0:00 / 10:00';
    recTimerInt=setInterval(function(){$('recTimer').textContent=fmtDur(Math.min(600,(Date.now()-recStart)/1000))+' / 10:00';},400);
    recTimeout=setTimeout(function(){if(recorder&&recorder.state==='recording'){toast('وصلت الرسالة الصوتية للحد الأقصى (10 دقائق)، جارٍ إرسالها 🎤');stopRecord(true);}},600000);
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
  api('/api/status').then(function(j){statusData=j;setBadges(j.badges);renderStatus();preloadStatusVideos();}).catch(function(){});
}
function statusRow(s,mine){
  var h='<div class="contact" onclick="viewStatus(this)" data-id="'+esc(s.id)+'" data-mine="'+(mine?'1':'0')+'">';
  h+=avatarHtml(dispName(s.name,s.from),s.avatar,'ring',null);
  var prev=s.type==='photo'?('📷 صورة'+(s.text?' — '+s.text:'')):(s.type==='video'?('🎥 فيديو'+(s.duration?' '+fmtDur(s.duration):'')+(s.text?' — '+s.text:'')):s.text);
  h+='<div class="main"><div class="nm">'+esc(mine?'حالتي':dispName(s.name,s.from))+'</div><div class="last">'+esc(prev)+'</div></div>';
  h+='<div class="meta"><div class="tm">'+timeAgo(s.at)+'</div></div>';
  h+='<button type="button" class="delbtn" style="color:#8a6d1f" title="تنزيل الحالة" onclick="event.stopPropagation();downloadStatusById(\\''+s.id+'\\','+(mine?'1':'0')+')">⬇️</button>';
  if(mine)h+='<button type="button" class="delbtn" onclick="event.stopPropagation();deleteStatus(\\''+s.id+'\\')">حذف</button>';
  h+='</div>';
  return h;
}
function statusPreview(s){
  return s.type==='photo'?('📷 صورة'+(s.text?' — '+s.text:'')):(s.type==='video'?('🎥 فيديو'+(s.duration?' '+fmtDur(s.duration):'')+(s.text?' — '+s.text:'')):s.text);
}
function renderStatus(){
  var mine=(statusData.mine||[]).slice().sort(function(a,b){return b.at-a.at;});
  var mh=mine.length?'<div style="margin:12px 2px 4px;font-weight:900">حالاتي ('+mine.length+') — تقدر تنشر أكثر من حالة ⭕</div>':'';
  mine.forEach(function(s){mh+=statusRow(s,true);});
  $('myStatus').innerHTML=mh;
  // group friends' statuses by person, newest person first, count badge like WhatsApp
  var groups={},order=[];
  (statusData.others||[]).forEach(function(s){
    if(!groups[s.from]){groups[s.from]=[];order.push(s.from);}
    groups[s.from].push(s);
  });
  order.sort(function(a,b){
    var la=Math.max.apply(null,groups[a].map(function(x){return x.at;}));
    var lb=Math.max.apply(null,groups[b].map(function(x){return x.at;}));
    return lb-la;
  });
  var h='';
  order.forEach(function(from){
    var list=groups[from].slice().sort(function(a,b){return b.at-a.at;});
    var s=list[0];
    h+='<div class="contact" onclick="viewPersonStatus(this)" data-from="'+esc(from)+'">';
    h+=avatarHtml(dispName(s.name,s.from),s.avatar,'ring',null);
    h+='<div class="main"><div class="nm">'+esc(dispName(s.name,s.from))+(list.length>1?' <span style="background:#d4af37;color:#141005;border-radius:12px;padding:1px 9px;font-size:12px;font-weight:900">'+list.length+' حالات</span>':'')+'</div><div class="last">'+esc(statusPreview(s))+'</div></div>';
    h+='<div class="meta"><div class="tm">'+timeAgo(s.at)+'</div></div>';
    h+='</div>';
  });
  $('statusList').innerHTML=h||'<div class="empty">لا توجد حالات بعد من الأصدقاء.<br>انشر حالتك وخليهم يشوفوها ⭕</div>';
}
function viewPersonStatus(el){
  var from=el.getAttribute('data-from');
  var queue=(statusData.others||[]).filter(function(x){return x.from===from;}).sort(function(a,b){return a.at-b.at;});
  if(queue.length)openStatusQueue(queue,0,false);
}
function postStatus(){
  var text=$('statusIn').value.trim();
  if(!text){toast('اكتب حالتك أولًا');return;}
  api('/api/status','POST',{text:text}).then(function(){
    $('statusIn').value='';toast('تم نشر حالتك ⭕');loadStatus();
  }).catch(function(e){toast(e.message);});
}
function downloadStatusById(id,mine){
  var list=mine?(statusData.mine||[]):(statusData.others||[]);
  var s=null;list.forEach(function(x){if(x.id===id)s=x;});
  if(!s)return;currentStatusView=s;downloadStatus();
}
function deleteStatus(id){
  api('/api/status/delete','POST',{id:id}).then(function(){toast('تم حذف الحالة');loadStatus();}).catch(function(e){toast(e.message);});
}
var statusTimer=null,statusDurMs=5000,statusStart=0,statusIsVideo=false,statusErrShown=false,statusQueue=[],statusQueueIdx=0,statusQueueMine=false;
// v13: once Ali turns sound on, remember it for the rest of the session so the
// next status (and next open) does not silently reset to muted again.
var statusSoundOn=false;
function statusMediaSrc(s){return s.mediaUrl||s.data||'';}
function setStatusLoading(on){var el=$('statusLoading');if(el)el.style.display=on?'flex':'none';}
function showStatusPlayBtn(on){var el=$('statusPlayBtn');if(el)el.style.display=on?'block':'none';}
function showStatusErr(on){statusErrShown=!!on;var el=$('statusErr');if(el)el.style.display=on?'block':'none';if(on){setStatusLoading(false);showStatusPlayBtn(false);}}
function closeStatusView(){
  if(statusTimer)clearInterval(statusTimer);statusTimer=null;
  var v=$('statusViewMedia');try{v.pause();v.removeAttribute('src');v.load();}catch(e){}
  setStatusLoading(false);showStatusPlayBtn(false);showStatusErr(false);
  $('statusOverlay').className='overlay';
}
function syncStatusMuteBtn(){
  var v=$('statusViewMedia'),b=$('statusMuteBtn');if(!b)return;
  var on=!!(v&&!v.muted&&v.volume>0);
  b.textContent=on?'🔊 كتم الصوت':'🔇 تشغيل الصوت';
  b.setAttribute('aria-pressed',on?'true':'false');
}
function playStatusWithSound(){
  var v=$('statusViewMedia');
  statusSoundOn=true;
  try{v.removeAttribute('muted');}catch(e){}
  v.defaultMuted=false;v.muted=false;v.volume=1;
  syncStatusMuteBtn();showStatusPlayBtn(false);
  // v13: only show the spinner when actually waiting for data. Unmuting a video
  // that is already playing fires no new 'playing' event, so the old code left
  // the «جارٍ التحميل» spinner up forever and the tap looked like it did nothing.
  if(v.paused||v.readyState<3)setStatusLoading(true);else setStatusLoading(false);
  var pr=null;
  try{pr=v.play();}catch(e){}
  if(pr&&pr.then){
    pr.then(function(){setStatusLoading(false);syncStatusMuteBtn();}).catch(function(err){
      setStatusLoading(false);
      if(err&&err.name==='NotAllowedError'){
        // Browser refused sound playback: fall back to muted and keep the button honest.
        v.muted=true;statusSoundOn=false;syncStatusMuteBtn();showStatusPlayBtn(true);
      }else{
        syncStatusMuteBtn();
        if(v.paused)showStatusPlayBtn(true);
      }
    });
  }else setStatusLoading(false);
}
function toggleStatusPlay(){
  var v=$('statusViewMedia');if(!statusIsVideo||statusErrShown)return;
  if(v.paused)playStatusWithSound();
  else if(v.muted||v.volume===0)playStatusWithSound();
  else{v.pause();showStatusPlayBtn(true);}
}
var statusRetryCount=0;
function retryStatusVideo(){
  var s=currentStatusView;if(!s)return;
  var v=$('statusViewMedia');showStatusErr(false);setStatusLoading(true);
  statusRetryCount++;
  // v12: first retry reuses the phone cache (fast); only bust cache if that failed too.
  v.src=statusMediaSrc(s)+(statusRetryCount>1?('&r='+Date.now()):'');v.load();
  playStatusWithSound();
}
function toggleStatusMute(){
  var v=$('statusViewMedia');
  if(v.muted||v.volume===0||v.paused){playStatusWithSound();return;}
  statusSoundOn=false;v.muted=true;syncStatusMuteBtn();
}
function stepStatus(dir){
  var next=statusQueueIdx+dir;
  if(next<0)return;
  if(next>=statusQueue.length){closeStatusView();return;}
  openStatusQueue(statusQueue,next,statusQueueMine);
}
function openStatusQueue(queue,idx,mine){
  statusQueue=queue;statusQueueIdx=idx;statusQueueMine=!!mine;
  var s=queue[idx];if(!s)return;
  showStatusAt(s,mine);
}
function viewStatus(el){
  var id=el.getAttribute('data-id');var mine=el.getAttribute('data-mine')==='1';
  var list=mine?(statusData.mine||[]):(statusData.others||[]);
  var s=null;list.forEach(function(x){if(x.id===id)s=x;});
  if(!s)return;
  var queue=list.filter(function(x){return x.from===s.from;}).sort(function(a,b){return a.at-b.at;});
  openStatusQueue(queue,queue.indexOf(s),mine);
}
function showStatusAt(s,mine){
  currentStatusView=s;statusRetryCount=0;
  if(statusTimer)clearInterval(statusTimer);
  $('statusViewName').textContent=mine?'حالتي':dispName(s.name,s.from);
  $('statusViewTime').textContent=fmtWhen(s.at)+' • '+timeAgo(s.at);
  $('statusCounter').textContent=statusQueue.length>1?((statusQueueIdx+1)+' / '+statusQueue.length):'';
  $('statusPrevBtn').style.display=statusQueueIdx>0?'block':'none';
  $('statusNextBtn').style.display=statusQueueIdx<statusQueue.length-1?'block':'none';
  var img=$('statusViewImg'),vid=$('statusViewMedia'),txt=$('statusViewText'),mute=$('statusMuteBtn');
  img.style.display='none';vid.style.display='none';mute.style.display='none';txt.textContent='';
  setStatusLoading(false);showStatusPlayBtn(false);showStatusErr(false);
  var dl=$('statusDlBtn');if(dl)dl.style.display='block';
  try{vid.pause();vid.removeAttribute('src');vid.load();}catch(e){}
  statusDurMs=5000;statusIsVideo=false;
  if(s.type==='photo'&&statusMediaSrc(s)){img.src=statusMediaSrc(s);img.style.display='block';txt.textContent=s.text||'';txt.style.fontSize='19px';}
  else if(s.type==='video'&&statusMediaSrc(s)){
    statusIsVideo=true;
    vid.style.display='block';vid.playsInline=true;vid.preload='auto';vid.volume=1;
    try{vid.removeAttribute('muted');}catch(e){}
    vid.defaultMuted=false;vid.muted=!statusSoundOn;
    txt.textContent=s.text||'';txt.style.fontSize='19px';
    mute.style.display='block';syncStatusMuteBtn();
    statusDurMs=Math.max(3000,Math.min(240000,(s.duration||30)*1000));
    setStatusLoading(true);
    vid.onloadedmetadata=function(){if(vid.duration&&isFinite(vid.duration))statusDurMs=Math.min(240000,vid.duration*1000);};
    vid.oncanplay=function(){setStatusLoading(false);if(vid.paused&&!statusErrShown){var p2=vid.play();if(p2&&p2.catch)p2.catch(function(){if(vid.paused&&!statusErrShown)showStatusPlayBtn(true);});}};
    vid.onplaying=function(){setStatusLoading(false);showStatusPlayBtn(false);syncStatusMuteBtn();};
    vid.onvolumechange=function(){syncStatusMuteBtn();};
    vid.onwaiting=function(){if(!vid.paused)setStatusLoading(true);};
    vid.onprogress=function(){try{if(vid.buffered&&vid.buffered.length&&vid.duration&&isFinite(vid.duration)){var pct=Math.min(100,Math.round(vid.buffered.end(vid.buffered.length-1)*100/vid.duration));var lt=$('statusLoadingText');if(lt)lt.textContent='جارٍ تحميل الفيديو… '+pct+'% 🎥';}}catch(e){}};
    preloadNextStatus();
    vid.onpause=function(){setStatusLoading(false);};
    vid.onended=function(){stepStatus(1);};
    vid.onerror=function(){showStatusErr(true);};
    if(s.mime&&vid.canPlayType&&!vid.canPlayType(s.mime)){vid.src=statusMediaSrc(s);showStatusErr(true);toast('صيغة هذا الفيديو ('+s.mime+') ما بتشتغل على هذا الهاتف، نزّل الحالة وشاهدها من المعرض ⬇️',9000);}
    else{vid.src=statusMediaSrc(s);vid.load();}
    var pr=vid.play();
    if(pr&&pr.catch)pr.catch(function(){
      if(statusSoundOn&&!vid.muted){
        // Sound autoplay refused on this open: play muted instead of freezing,
        // and reset the remembered preference so the button tells the truth.
        vid.muted=true;statusSoundOn=false;syncStatusMuteBtn();
        var p3=vid.play();
        if(p3&&p3.catch)p3.catch(function(){setStatusLoading(false);showStatusPlayBtn(true);});
        else setStatusLoading(false);
        return;
      }
      setStatusLoading(false);showStatusPlayBtn(true);toast('اضغط ▶ لتشغيل الفيديو بالصوت');
    });
  }else{txt.textContent=s.text||'';txt.style.fontSize='29px';}
  $('statusOverlay').className='overlay open';
  statusStart=Date.now();$('statusProgress').style.width='0%';
  statusTimer=setInterval(function(){
    var pct;
    if(statusIsVideo){
      if(statusErrShown)return;
      var d=vid.duration&&isFinite(vid.duration)?vid.duration*1000:statusDurMs;
      pct=d>0?Math.min(100,vid.currentTime*1000/d*100):0;
      $('statusProgress').style.width=pct+'%';
      return;
    }
    pct=Math.min(100,(Date.now()-statusStart)/statusDurMs*100);
    $('statusProgress').style.width=pct+'%';
    if(pct>=100)stepStatus(1);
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
  compressImageFile(file,1600,function(data){
    if(data.length>4000000){toast('صورة الحالة كبيرة جدًا، جرّب صورة أصغر');return;}
    toast('جارٍ نشر حالة الصورة… 📷');
    api('/api/status','POST',{type:'photo',data:data,mime:'image/jpeg',text:$('statusIn').value.trim()}).then(function(){
      $('statusIn').value='';toast('تم نشر حالة الصورة ⭕');loadStatus();
    }).catch(function(e){toast(e.message);});
  });
}
function showStatusUpload(pct,text){
  var box=$('statusUploadBox');if(!box)return;
  box.className='';$('statusUploadBar').style.width=Math.max(0,Math.min(100,pct))+'%';
  $('statusUploadText').textContent=text||('جارٍ رفع الفيديو… '+Math.round(pct)+'% 🎥');
}
function hideStatusUpload(){var box=$('statusUploadBox');if(box)box.className='hidden';}
function uploadStatusChunk(uploadId,index,chunk,onProgress,cb){
  var xhr=new XMLHttpRequest();
  xhr.open('POST','/api/status-upload/chunk?id='+encodeURIComponent(uploadId)+'&index='+index,true);
  xhr.setRequestHeader('Authorization','Bearer '+token);
  xhr.setRequestHeader('Content-Type','application/octet-stream');
  xhr.upload.onprogress=function(ev){if(ev.lengthComputable)onProgress(ev.loaded);};
  xhr.onload=function(){
    var j={};try{j=JSON.parse(xhr.responseText||'{}');}catch(e){}
    if(xhr.status>=200&&xhr.status<300)cb(null,j);else cb(new Error(j.error||'تعذّر رفع جزء من الفيديو'));
  };
  xhr.onerror=function(){cb(new Error('انقطع الاتصال أثناء الرفع'));};
  xhr.send(chunk);
}
function publishStatusVideo(blob,duration,mimeOverride){
  if(duration>240){toast('فيديو الحالة أطول من 4 دقائق، اختر فيديو أقصر');return;}
  if(blob.size>30000000){toast('فيديو الحالة كبير جدًا (الحد الذهبي حوالي 30 ميغابايت)، صوّر بجودة أقل أو فيديو أقصر');return;}
  var mime=(mimeOverride||blob.type||'video/mp4').split(';')[0];
  var caption=$('statusIn').value.trim();
  showStatusUpload(0,'جارٍ بدء رفع الفيديو… 0% 🎥');
  api('/api/status-upload/init','POST',{size:blob.size,mime:mime,duration:Math.round(duration),text:caption}).then(function(init){
    var chunkSize=init.chunkSize||524288,total=init.chunks,index=0,sentBefore=0;
    function next(){
      if(index>=total){
        showStatusUpload(100,'اكتمل الرفع، جارٍ النشر… 🎥');
        api('/api/status-upload/complete','POST',{uploadId:init.uploadId}).then(function(){
          hideStatusUpload();$('statusIn').value='';toast('تم نشر حالة الفيديو ⭕');loadStatus();
        }).catch(function(e){hideStatusUpload();toast(e.message,9000);});
        return;
      }
      var chunk=blob.slice(index*chunkSize,Math.min(blob.size,(index+1)*chunkSize));
      var attempt=0;
      (function send(){
        attempt++;
        uploadStatusChunk(init.uploadId,index,chunk,function(loaded){
          var pct=(sentBefore+loaded)*100/blob.size;
          showStatusUpload(pct,'جارٍ رفع الفيديو… '+Math.round(pct)+'% 🎥 لا تسكّر التطبيق');
        },function(err){
          if(err){
            if(attempt<4){showStatusUpload(sentBefore*100/blob.size,'انقطع الاتصال، جارٍ إكمال الرفع من حيث وقف… ↻');setTimeout(send,1200*attempt);return;}
            hideStatusUpload();toast('تعذّر رفع الفيديو بعد عدة محاولات 😕 تحقق من الإنترنت وحاول من جديد',10000);return;
          }
          sentBefore+=chunk.size;index++;
          showStatusUpload(sentBefore*100/blob.size,'جارٍ رفع الفيديو… '+Math.round(sentBefore*100/blob.size)+'% 🎥 لا تسكّر التطبيق');
          next();
        });
      })();
    }
    next();
  }).catch(function(e){
    // Old server without chunked upload: fall back to the v11 base64 path.
    if(e.message&&e.message.indexOf('غير موجود')>=0){hideStatusUpload();publishStatusVideoLegacy(blob,duration,mime,caption);return;}
    hideStatusUpload();toast(e.message,9000);
  });
}
function publishStatusVideoLegacy(blob,duration,mime,caption){
  var reader=new FileReader();
  reader.onload=function(){
    toast('جارٍ نشر حالة الفيديو… 🎥');
    api('/api/status','POST',{type:'video',data:String(reader.result||''),mime:mime,duration:Math.round(duration),text:caption}).then(function(){
      $('statusIn').value='';toast('تم نشر حالة الفيديو ⭕');loadStatus();
    }).catch(function(e){toast(e.message);});
  };
  reader.onerror=function(){toast('تعذّر نشر الفيديو، حاول مرة أخرى');};
  reader.readAsDataURL(blob);
}
var statusPreloadEls={};
function preloadOneStatus(s,full){
  if(!s||s.type!=='video'||!statusMediaSrc(s)||statusPreloadEls[s.id])return;
  var v=document.createElement('video');
  v.muted=true;v.playsInline=true;v.preload=full?'auto':'metadata';v.src=statusMediaSrc(s);
  statusPreloadEls[s.id]=v;
  var keys=Object.keys(statusPreloadEls);
  if(keys.length>6){var old=statusPreloadEls[keys[0]];try{old.removeAttribute('src');old.load();}catch(e){}delete statusPreloadEls[keys[0]];}
}
function preloadStatusVideos(){
  // v12: warm the phone cache for the newest video statuses so tapping one starts
  // playing immediately instead of waiting on the free server.
  var all=(statusData.mine||[]).concat(statusData.others||[]).filter(function(s){return s.type==='video';}).sort(function(a,b){return b.at-a.at;}).slice(0,3);
  all.forEach(function(s,i){setTimeout(function(){preloadOneStatus(s,i===0);},i*700);});
}
function preloadNextStatus(){
  var n=statusQueue[statusQueueIdx+1];
  if(n&&n.type==='video')setTimeout(function(){preloadOneStatus(n,true);},600);
}
function statusVideoMimeCandidates(){
  // H.264 MP4 first (plays in Android WebView/Chrome/iPhone), VP8 WebM fallback.
  return ['video/mp4;codecs="avc1.42E01E,mp4a.40.2"','video/mp4;codecs=avc1','video/mp4','video/webm;codecs=vp8,opus','video/webm'];
}
function verifyPlayableVideo(blob,cb){
  var url=URL.createObjectURL(blob);var v=document.createElement('video');
  v.muted=true;v.playsInline=true;v.preload='metadata';
  var done=false;
  function fin(ok){if(done)return;done=true;try{URL.revokeObjectURL(url);}catch(e){}cb(ok);}
  v.onloadedmetadata=function(){fin(!!(v.videoWidth>0&&v.duration>0&&isFinite(v.duration)));};
  v.onerror=function(){fin(false);};
  setTimeout(function(){fin(false);},8000);
  v.src=url;
}
function compressStatusVideo(file,duration,cb,sourceHasAudio){
  // v12: re-encode ONLY incompatible videos. handleStatusVideo first probes the
  // file; already-playable H.264 MP4 uploads directly with no real-time transcode
  // (that transcode was the 3-4 minute wait). Canvas+MediaRecorder yields H.264
  // MP4 (or VP8 WebM) for HEVC/MOV/oversized files, 480p fast by default.
  var failDone=false;
  function fail(msg){
    if(failDone)return;failDone=true;
    try{closeAudioCtx();}catch(e){}
    try{if(url)URL.revokeObjectURL(url);}catch(e2){}
    toast(msg||'تعذّر تحويل هذا الفيديو لصيغة تشتغل على كل الهواتف 😕 جرّب فيديو MP4، أو غيّر إعداد كاميرا هاتفك من «كفاءة عالية/HEVC» إلى «توافق أفضل/H.264» وصوّر من جديد.',12000);cb(null);
  }
  if(typeof MediaRecorder==='undefined'){fail('هذا التطبيق/المتصفح لا يدعم تحويل الفيديو (MediaRecorder). حدّث BushiChat أو جرّب Chrome 🎥');return;}
  var url=URL.createObjectURL(file);var v=document.createElement('video');
  // v13 ROOT CAUSE of silent statuses: this element used to be muted=true before
  // its audio was captured through WebAudio, which silences the captured track
  // in Chrome/WebView — the published video had a silent (or no) audio track, so
  // the viewer's speaker button could never produce sound. The element's audio
  // is routed only into the recorder graph below (never to the speakers), so it
  // must stay unmuted at full volume while converting.
  v.muted=false;v.volume=1;v.playsInline=true;v.preload='auto';
  var done=false;var audioCtx=null;var audioPeak=0;var capturedAudioTracks=0;
  function closeAudioCtx(){if(audioCtx){try{audioCtx.close();}catch(e){}audioCtx=null;}}
  function finish(blob){
    if(done)return;done=true;closeAudioCtx();try{URL.revokeObjectURL(url);}catch(e){}
    if(!blob||!blob.size){fail();return;}
    verifyPlayableVideo(blob,function(ok){
      if(ok)cb(blob);
      else fail('حوّلنا الفيديو بس ما تأكدنا إنه بيشتغل، فما نشرناه. جرّب فيديو MP4 آخر 🎥');
    });
  }
  v.onloadedmetadata=function(){
    try{
      if(!v.videoWidth||!v.videoHeight){fail('هذا الهاتف ما قدر يقرأ صيغة الفيديو (غالبًا HEVC). غيّر إعداد الكاميرا إلى «توافق أفضل/H.264» أو اختر فيديو MP4 🎥');return;}
      var fastQ=!( $('statusQuality')&&$('statusQuality').value==='high');
      var scale=Math.min(1,(fastQ?640:960)/Math.max(v.videoWidth,v.videoHeight));
      var canvas=document.createElement('canvas');
      canvas.width=Math.max(2,Math.round(v.videoWidth*scale/2)*2);
      canvas.height=Math.max(2,Math.round(v.videoHeight*scale/2)*2);
      if(!canvas.captureStream){fail();return;}
      var stream=canvas.captureStream(fastQ?24:30);
      var analyser=null;var analyserData=null;
      try{
        var AC=window.AudioContext||window.webkitAudioContext;
        if(AC){
          audioCtx=new AC();
          var src=audioCtx.createMediaElementSource(v);
          var dest=audioCtx.createMediaStreamDestination();
          src.connect(dest);
          // Analyser lets us prove real sound flowed into the recording; if the
          // source has audio but the peak stays at silence, we refuse to publish
          // a silent status instead of shipping the bug again.
          try{analyser=audioCtx.createAnalyser();analyser.fftSize=2048;analyserData=new Uint8Array(analyser.fftSize);src.connect(analyser);}catch(e2){analyser=null;}
          dest.stream.getAudioTracks().forEach(function(t){t.enabled=true;stream.addTrack(t);});
        }
      }catch(e){audioCtx=null;}
      if(!audioCtx){
        // Fallback: capture the element's own stream (audio track included).
        // Keep volume low but non-zero and unmuted so the track is not silenced.
        try{
          var cap=v.captureStream?v.captureStream():(v.mozCaptureStream?v.mozCaptureStream():null);
          if(cap)cap.getAudioTracks().forEach(function(t){t.enabled=true;stream.addTrack(t);});
          if(cap&&cap.getAudioTracks().length)v.volume=0.01;
        }catch(e3){}
      }
      capturedAudioTracks=stream.getAudioTracks().length;
      if(sourceHasAudio===true&&!capturedAudioTracks){
        fail('ما قدرنا ننقل صوت هذا الفيديو أثناء التحويل، فما نشرناه بدون صوت 😕 جرّب فيديو MP4 بصيغة H.264، أو حدّث التطبيق وحاول من جديد 🎥');
        return;
      }
      var rec=makeRecorder(stream,statusVideoMimeCandidates(),{videoBitsPerSecond:fastQ?500000:900000,audioBitsPerSecond:fastQ?48000:64000});
      var chunks=[];var ctx=canvas.getContext('2d');var raf=null;var lastToast=0;
      toast('جارٍ تحويل الفيديو لصيغة تشتغل على كل الهواتف… بياخد وقت الفيديو نفسه 🎥 0%',9000);
      function draw(){
        if(done)return;
        try{ctx.drawImage(v,0,0,canvas.width,canvas.height);}catch(e){}
        if(analyser&&analyserData){
          try{
            analyser.getByteTimeDomainData(analyserData);
            for(var ai=0;ai<analyserData.length;ai++){var dev=Math.abs(analyserData[ai]-128);if(dev>audioPeak)audioPeak=dev;}
          }catch(e4){}
        }
        if(Date.now()-lastToast>5000&&duration>10){lastToast=Date.now();var pct=Math.min(99,Math.round(v.currentTime*100/Math.max(1,duration)));toast('جارٍ تحويل الفيديو… '+pct+'% ('+fmtDur(v.currentTime)+' / '+fmtDur(duration)+') 🎥 لا تسكّر التطبيق',9000);}
        if(v.requestVideoFrameCallback)v.requestVideoFrameCallback(draw);else raf=requestAnimationFrame(draw);
      }
      rec.ondataavailable=function(ev){if(ev.data&&ev.data.size)chunks.push(ev.data);};
      rec.onstop=function(){
        if(raf)cancelAnimationFrame(raf);
        if(sourceHasAudio===true&&capturedAudioTracks&&analyser&&audioPeak<=1){
          // Source had a soundtrack but nothing audible reached the recorder:
          // publishing would recreate Ali's silent-status bug, so stop here.
          if(!done){done=true;closeAudioCtx();try{URL.revokeObjectURL(url);}catch(e){}}
          fail('حوّلنا الفيديو بس الصوت ما انتقل معه، فما نشرناه بدون صوت 😕 جرّب نفس الفيديو من جديد، أو اختر نسخة MP4 بصيغة H.264 🎥');
          return;
        }
        var mime=(rec.mimeType||'video/webm').split(';')[0];
        finish(new Blob(chunks,{type:mime}));
      };
      rec.onerror=function(){if(!done){done=true;closeAudioCtx();try{URL.revokeObjectURL(url);}catch(e){}fail();}};
      v.onended=function(){try{if(rec.state==='recording')rec.stop();}catch(e){fail();}};
      v.onerror=function(){if(!done){done=true;closeAudioCtx();fail('هذا الهاتف ما قدر يقرأ صيغة الفيديو (غالبًا HEVC/MOV). اختر فيديو MP4 أو غيّر إعداد الكاميرا إلى H.264 🎥');}};
      setTimeout(function(){try{if(rec.state==='recording')rec.stop();}catch(e){}},(duration+25)*1000);
      function beginConvert(){
        if(done)return;
        rec.start(1000);draw();
        var pr=v.play();if(pr&&pr.catch)pr.catch(function(){try{if(rec.state==='recording')rec.stop();}catch(e){}if(!done){done=true;closeAudioCtx();fail();}});
      }
      if(audioCtx&&audioCtx.resume&&audioCtx.state!=='running'){
        // A suspended AudioContext records silence. Wait for it to run; if the
        // browser keeps it suspended and the source has sound, fail loudly
        // instead of publishing a silent status.
        var resumed=false;
        var resumeTimer=setTimeout(function(){
          if(resumed||done)return;resumed=true;
          if(audioCtx&&audioCtx.state!=='running'&&sourceHasAudio===true){
            done=true;closeAudioCtx();try{URL.revokeObjectURL(url);}catch(e){}
            fail('المتصفح ما سمح بتشغيل صوت الفيديو أثناء التحويل، فما نشرناه بدون صوت 😕 اضغط نشر الحالة من جديد 🎥');
            return;
          }
          beginConvert();
        },2000);
        try{
          var rp=audioCtx.resume();
          if(rp&&rp.then)rp.then(function(){if(!resumed){resumed=true;clearTimeout(resumeTimer);beginConvert();}}).catch(function(){});
        }catch(e5){}
      }else beginConvert();
    }catch(e){fail();}
  };
  v.onerror=function(){fail('تعذّرت قراءة الفيديو على هذا الهاتف (غالبًا صيغة HEVC/MOV). اختر فيديو MP4 🎥');};
  if(sourceHasAudio===null||typeof sourceHasAudio==='undefined'){
    // Browser would not say whether a soundtrack exists: check the file bytes
    // for an audio codec tag so the silent-result guard can still protect us.
    try{sniffMp4Codec(file,function(codec){if(codec&&codec.audio)sourceHasAudio=true;});}catch(e){}
  }
  v.src=url;
}
function sniffMp4Codec(file,cb){
  // Read head+tail (moov can sit at either end) and look for codec boxes:
  // avc1 = H.264 (plays everywhere), hvc1/hev1 = HEVC (WebView usually cannot).
  function readSlice(slice,done){
    if(slice.arrayBuffer){slice.arrayBuffer().then(function(ab){done(new Uint8Array(ab));}).catch(function(){done(null);});return;}
    var r=new FileReader();
    r.onload=function(){done(new Uint8Array(r.result));};
    r.onerror=function(){done(null);};
    r.readAsArrayBuffer(slice);
  }
  function has(bytes,tag){
    if(!bytes)return false;
    for(var i=0;i+tag.length<=bytes.length;i++){
      var ok=true;
      for(var j=0;j<tag.length;j++){if(bytes[i+j]!==tag.charCodeAt(j)){ok=false;break;}}
      if(ok)return true;
    }
    return false;
  }
  var head=file.slice(0,Math.min(file.size,2097152));
  var tail=file.size>2097152?file.slice(file.size-2097152):null;
  readSlice(head,function(hb){
    var finish=function(tb){
      // v13: also detect an audio track (mp4a=AAC in MP4, Opus/Vorbis/AAC in
      // WebM/MKV) so a conversion that loses sound can be caught, and a truly
      // silent original can be told apart from a conversion bug.
      var audioTags=['mp4a','Opus','opus','A_AAC','A_OPUS','A_VORBIS','A_MPEG'];
      var hasAudio=false;
      for(var ti=0;ti<audioTags.length;ti++){if(has(hb,audioTags[ti])||has(tb,audioTags[ti])){hasAudio=true;break;}}
      cb({h264:has(hb,'avc1')||has(tb,'avc1'),hevc:has(hb,'hvc1')||has(hb,'hev1')||has(tb,'hvc1')||has(tb,'hev1'),audio:hasAudio});
    };
    if(tail)readSlice(tail,finish);else finish(null);
  });
}
function handleStatusVideo(input){
  var file=input.files&&input.files[0];input.value='';
  if(!file)return;
  var nameOk=/\\.(mp4|mov|m4v|webm|mkv|avi|3gp|mpg|mpeg|ogv)$/i.test(file.name||'');
  if(file.type.indexOf('video/')!==0&&!nameOk){toast('اختر ملف فيديو من فضلك');return;}
  if(file.size>120000000){toast('فيديو الحالة كبير جدًا، اختر فيديو أصغر');return;}
  var isMp4=(file.type==='video/mp4'||/\\.(mp4|m4v)$/i.test(file.name||''));
  var url=URL.createObjectURL(file);var v=document.createElement('video');
  v.muted=true;v.playsInline=true;v.preload='auto';
  var settled=false;
  function cleanup(){try{URL.revokeObjectURL(url);}catch(e){}}
  v.onloadedmetadata=function(){
    if(settled)return;
    var dur=v.duration||0;
    // v13: does the original actually carry a soundtrack? (null = browser won't say)
    var probeHasAudio=null;
    try{if(v.audioTracks)probeHasAudio=v.audioTracks.length>0;}catch(e){}
    if(dur>240){settled=true;cleanup();toast('فيديو الحالة أطول من 4 دقائق، اختر فيديو أقصر');return;}
    if(!v.videoWidth||!dur||!isFinite(dur)){settled=true;cleanup();compressStatusVideo(file,dur,function(blob){if(blob)publishStatusVideo(blob,dur);},probeHasAudio);return;}
    // v12 fast path: already-playable H.264 MP4 of sane size/bitrate uploads
    // directly — no real-time transcode wait. Anything else is converted.
    var probe=document.createElement('video');
    var canH264=!!(probe.canPlayType&&probe.canPlayType('video/mp4; codecs="avc1.42E01E, mp4a.40.2"'));
    var bitrate=dur>0?(file.size*8/dur):0;
    var sizeOk=file.size<=16000000&&(bitrate<=1800000||file.size<=6000000);
    if(!isMp4||!canH264||!sizeOk){
      settled=true;cleanup();
      compressStatusVideo(file,dur,function(blob){if(blob)publishStatusVideo(blob,dur);},probeHasAudio);
      return;
    }
    sniffMp4Codec(file,function(codec){
      if(settled)return;
      if(codec.hevc&&!codec.h264){
        settled=true;cleanup();
        compressStatusVideo(file,dur,function(blob){if(blob)publishStatusVideo(blob,dur);},probeHasAudio===null?codec.audio:probeHasAudio);
        return;
      }
      // Final proof this phone can actually decode+seek it before direct upload.
      var seekDone=false;
      function direct(){
        if(seekDone||settled)return;seekDone=true;settled=true;cleanup();
        // Direct upload sends the original bytes untouched, so its audio track
        // is preserved exactly. Warn only if the original has no sound at all.
        if(probeHasAudio===false&&!codec.audio)toast('ملاحظة: هذا الفيديو أصلًا بدون صوت 🔇 جارٍ رفعه كما هو…',9000);
        else toast('فيديو جاهز بصيغة سريعة ⚡ جارٍ الرفع مباشرة بدون تحويل…');
        publishStatusVideo(file,dur,'video/mp4');
      }
      function convert(){
        if(seekDone||settled)return;seekDone=true;settled=true;cleanup();
        compressStatusVideo(file,dur,function(blob){if(blob)publishStatusVideo(blob,dur);},probeHasAudio===null?codec.audio:probeHasAudio);
      }
      v.onseeked=direct;
      v.oncanplay=function(){if(v.currentTime>0)direct();};
      setTimeout(function(){if(!seekDone){if(v.readyState>=3)direct();else convert();}},3500);
      try{v.currentTime=Math.min(0.1,Math.max(0,dur/2));}catch(e){convert();}
    });
  };
  v.onerror=function(){if(settled)return;settled=true;cleanup();toast('هذا الهاتف ما قدر يقرأ صيغة الفيديو (غالبًا HEVC/MOV) 😕 اختر فيديو MP4، أو غيّر إعداد كاميرا هاتفك إلى «توافق أفضل/H.264»',12000);};
  v.src=url;
}
var stRecorder=null,stChunks=[],stStream=null,stStart=0,stTimerInt=null,stSend=false,stTimeout=null;
function recordStatusVideo(){
  if(!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia||typeof MediaRecorder==='undefined'){
    toast('تصوير الفيديو غير مدعوم في هذا المتصفح، اختر فيديو من هاتفك 🎥');return;
  }
  stopMediaTests();
  gumFallback(videoConstraintsList()).then(function(stream){
    stStream=stream;stChunks=[];stSend=false;
    $('statusRecVideo').srcObject=stream;$('statusRec').className='open';
    try{stRecorder=makeRecorder(stream,statusVideoMimeCandidates(),{videoBitsPerSecond:600000,audioBitsPerSecond:64000});}catch(e){toast('تصوير الفيديو غير مدعوم في هذا التطبيق/المتصفح ('+((e&&e.name)||'MediaRecorder')+') 🎥',9000);stopStatusRecord(false);return;}
    stRecorder.ondataavailable=function(ev){if(ev.data&&ev.data.size)stChunks.push(ev.data);};
    stRecorder.onstop=function(){
      var dur=Math.max(1,(Date.now()-stStart)/1000);
      if(stStream){stStream.getTracks().forEach(function(t){t.stop();});stStream=null;}
      $('statusRecVideo').srcObject=null;$('statusRec').className='';
      if(stTimerInt)clearInterval(stTimerInt);stTimerInt=null;if(stTimeout)clearTimeout(stTimeout);stTimeout=null;
      var send=stSend;var stMime=stRecorder?stRecorder.mimeType:'';stRecorder=null;
      if(!send||!stChunks.length)return;
      var blob=new Blob(stChunks,{type:stMime||(stChunks[0]&&stChunks[0].type)||'video/webm'});stChunks=[];
      publishStatusVideo(blob,Math.min(240,dur));
    };
    stRecorder.start(1000);stStart=Date.now();
    $('statusRecTimer').textContent='0:00 / 4:00';
    stTimerInt=setInterval(function(){$('statusRecTimer').textContent=fmtDur((Date.now()-stStart)/1000)+' / 4:00';},400);
    stTimeout=setTimeout(function(){if(stRecorder&&stRecorder.state==='recording'){toast('وصل فيديو الحالة للحد الأقصى (4 دقائق)، جارٍ نشره 🎥');stopStatusRecord(true);}},240000);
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
