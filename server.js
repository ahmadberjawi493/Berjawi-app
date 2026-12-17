// تطبيق محادثة تجريبي — الإصدار 8 — صُمّم هذا التطبيق على يد أحمد برجاوي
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
  req.on('data', c => { b += c; if (b.length > 30e6) req.destroy(); });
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
const ICONS = {"192": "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", "512": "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", "maskable": "iVBORw0KGgoAAAANSUhEUgAAAgAAAAIACAIAAAB7GkOtAAEAAElEQVR42ux9daAk1ZX3Obeq2p7NwCAJSXAdGEEHC+5OiBD3TQIRQrIkhCS73250o0Q3SnwhIQluwWXQ8WGQwQaZAYaRJ61V93x/tNTVku5+b97MdG0vmdddcuvWrSO/c87v4Oy3ngPxGxr/Kf3bsjtgkp1SHouYbgxJ7iXR+SPGTABAJH1Nrd1JPGe4ExEBNv+m1vlJ2Kl+SpQOkXaof1M/PxEB1X9p/syFP6jxf62xNv6XEIBaJwIA4vUrIDa+IyCsn1w4DTXuvX5RkocjXRLCMUn/IOEuxGmon1SaEiJhGsRpJjKsGdJ3FJ4pKY+xeSONfUh7uKZ1SG2sGRT+wCRrEqXhmc6D6rGt/8fwQBJ2FndHBGVE9aMQm3eDwpXlL5vHonj/iI3/bZ6suQ9Kl0dsjiM8Z3NnVHaVL1w/v3BQOHyG8o2Fo2udEdAyD0ybf2n86lSYZRRiJ3IMIN0+XZKBDHpbb+ttE7XR5jRA6tqhHZwJjWeniD83q62nADabl54kr8FsAnf75iQTf2OSg5vicsA0w0k/SsLxuj2yDoranmiKWZC0mSzVngLYlAULdV/60GS5t3YPosn5qCZI4tOGHBml28u+O1HCs1PyO6KN2G3rYHPTGgyJ7ERMDUqlOxY7eBVSxwYSzoNq/4TYPWqLKcX5MWr5SXNF5sG0/iliwdiC2gFQ84BRuCga3wGUzCjhagQmOxCVF7eFG5PwveVerHNFcWsGky29Fhxt+V78ibq4Zto/Fm0vCbaeixU5ToApK5OM9n1avwqxBGw9WTTfAKLpftGusdBw/nABme5HOT8JkYhwYevHEhhiK2j4FTGFzDGuK9qgMjCZAkgr9LvunE6+McBGMg9tDYNEjYORthhS/KkwfGWoDcsKk90gGfakLj4L3KBrMvk8JNwHJ8EYrGsBOxwDJRkIphgBqSHyjgcJ4/wg0u/Tg4A2BainyycOk4zI6G9TskGR5WeaDFNIG/0ioAlfcNS90+nnJBqnIZN95el/U7IlTR09qsm0/HoKYOMS0t0Zkik2QAluIW1uRkdyfxzDcDghxvsmvRapa4+SJuquqCs7U7emdXLICNe65Hv5/smvpd8LRR8rX5cUqYSqRYSqV2owlxBJ81BJA/exkZqPGoaOodVvDGc0sUuCRtigmfUh3osZ+jfvI+H+JN+jchYyYMTxa4bicX8l1KGsB7Sen2zPFJM+d0LLAkVpyoUTY8p3x7aPEcu2xUuEmAGa55kaWfcmeATFGxB2aNy8NmMkZuprcDy2dkEzLIOmh6fKMYyeK0rwIMkcAbQDRJhSFlmfI8WOP5k879UBbM7eieTmEsnfbl4JmtixXYbyJ5WH0V1/ZRNyOyiB60Dja0tP2tehy/hRTwFMVtGEuglPXXqbVE1AYt1u+ktRNDRE4/NqdlECYbsDGD+5jBM0TbYjqZsnbGOIKRKYaXxBlWb9ewKNQxMH93TthD0FsGlZ93HJ77psxnFelJRqoBvK8E9idFNKqxy7lBK28YSs2ysqk1lPOpKiNGG1H+3ogMn4FF0r/Lc54/6m3F/1ByPuj7HjbAKMIciLZvibBPEsxRUk7F6y2NEU6sVWsr8Me4vzQOb0fUudAdnmWULGSQFqIUzHluewTogUJowSGGIkKkZP6deMmRNATUu31QSAIeU9UcyM0qw3dXo6wP2tUDbG4cgYleduCwlI50HzaWVcnvT7QLFWgEzCCCW03b6PEE0w1S6oByWc5zBAQOqhWoTAvB7kmvsEMYlktSNJ1hX2PIDNzRvogg9JQmyAZHku6imKNezaN8Yml91EuLE8/LZRHEqEtyR7ZhYop6OEHGr30gb3k8blDduIAmk9BdB10Tqx56K4KisCM3wZifZT+utN3inuHkpD7V1isq7R5HFUijANxFhSzBliKwIp4iuyGxPUPulJ+wQqFKluKMWDojbtom68JGwyLNbeltCyiQYeaVzYb3DDzkG0UBkXPYH2oeHGvIIm9qTJjOy2xTSlPSrVYqGk54wJZNN4z3PHasBNAFtvZri/+nsyTM1MlmPLkUcL5i58GTFXIcUCNUZIegI+krjs1XOSDtGIfQXCeAKahB8KZxYxej3f34L7258FKSnv2p+m7xPj/iR+r3CgKn8iplwPSdZV/LEIMXn3ke+FcCxFHKsnu2M9nmRIykcFuyfDEwmnBQkVUobwWDPXQnOtooLd22oFxB/DIAASkvBSMXk3MP0pNJdAUsl/NHSeDL0cUJ5NMsoZlWk3tQzsgFcqwZrpeQCbiJ9AyZAaMq3J7hrNZBxPt+3KcTX2N0rzv6MRtmlJpsfSCTpI3Ex4IKWsUe98bdEEr9vubb0YwKRws6G998cyJCKzNCBqQw6TEWqlyTp143UN3DSXcXJyjzYhndSB0pb9QGSwWiBd9QApykD5N7UVjN6kWgX0FMAklf4J6HpiA3dtFo6lOgw3mVdh81iOnYm8cXUSaFzWqawDqFuDTa+NmtHeyfWuuL18/xTnj8qPNiEFcRxBBPbcbY3HBzBygaGAUyo8QiF+aXyjUeUboRaCL0M7rXhDLHYfNQ+gJ1FHzTPpvP+RrLyIkbw08hh0nN3UA4AmDPeH9PhvzPuFnR5r5OgnBNbkDUfbmDHBu6kEPPRjydQ/oBWLoGboggCZHNmQ/iKgVhNjCnsCN//ETubZ/oaKJFqGbzcY7t/zACa/aZcEmok5AtWU/ckIaXXVG+n4TjvoY7TZuasJEmUM/OJ2KIosMI1ydJq0oSSMngQW6hJKWUjRBtntZCgO7imAiXmh0pW/mCjE5fwzIttvQukWTYR8IO1/J+SyE/RsaaNdqthF9MZ+HtQXNiWYU6JEyIty8nQVYJTGsrAI+65QIlHkUInqH9owS62nACad9J+AgbVhT5Hwvo+TkJzoNwAny6iosxFuSGeFkuURpJ5MSrpT4gBxbHyaEvufND7PnBqbwNE7/ptrXUA93F/6d+LegLZjtZa9TQ4cgRiIhHWn897oAH6YrUxa3rdA/oMmoyasJyDNqKPIHq1gzuu39PttfGesFRCPQFOiOOpEVSZtmna9GXPk0Z5T3wnuD2Z+raQ8P2jK2k1yv5T0WFLxaCt2T9gKwoSwOYVgI2Lsu4n6uhJz+QX8XkyyJ+kxNVc2JuA1AmNFgvzuhHNAYbuHxmhJy/Y3z79OBpbkGUUJPiLDmmEp5W3PA9jYnAVI1q6rrdPaskM7ug3a1KZ/I8N/KP1rP/49Re2E/hQbOqD2vFUig0uQBo6kWLwmmnqibWcn5Svc+oD+Se6U2T2A3jbRQiNdrp2JEaUtpDKKvAQ7ppJLFoSbkKlGjGzxFOcB0GaW45qotXrMXqSm4lh/i6hJJGOnLl0mIkAEf69hMDbfSPQDDN+QVM1sH7jKmYjtzG+bIFLUr5hAAfQqgTe0qkht/rcRXyB1pSbg26Hu32rHSgFRam3oMIZScxtAxmq+Xwt88xXQhAyIbjUBAmYyHmoQECfinIuuN3VMLIldPBbDnHPseJXGiucWmQJZ2ihg3ImpCe20mCTU88sX0Zuf2gRtlC6KXPVoVA4RNwAWhUXjpwPafadQVAAJeVdiv94Ecf/IcVI0hkuRcwVEpj2xnmUfUQ2g3LIlRx5BNVVEuYBoshUacQMCY5o8SnpACBM02gs37DBSCgya6sPS11c8kY7LNyGrlqB3GGu9nLUgqAWBOJ98bFTmGkKgAPoHhgp99WgLiULf7BCo33Ki0bWvAXAZSibIZCGTBfDrfyFi1sugcFRLPZAUsulWX99uHWvXf5b3y9wLAo0E/QqPEIVcOYTyg9DWBoKpr29zURpDDRjyTpHo1qnnj44ZkBZXaOXyC/eGZDLxSUHUhV/brxFppyYpzfl7HsAkcgNStkId98yiOBehzTL/KNOkGSp0GAMiRKwGfs33EZET+XURDwBBwAYGBwt9dXXHiee8zHlvfbfnea1TOYzVyuWjZx9w8G57dTIX373+ynK1yhirJ+pxIsbYPY8vvWvxPDeX48TrX46tWQPEG6HsTAYy2fr4sxkPm1qBOAEi2dtW4YZbhUp7IEsX+RRjjNg13iqnuDbrqu8BluFH+w0GS7+NOYueH5rcwrUXA5gIlyuxgKQ0UA/Z3zZqa8ikSnyJKBQTsaHE54lKV8QWekPAASq1CgBwwOrYKBABD5yBgaFCf8B5PpP5+FvfnfE8BlirlI/e98Akkn3uE49+7fLfeblcwLkE+8TKFkTOeS6TufCUtyTSEzf8vVytEgBDds/jS+5aMs/NFnwejK19DYgDIGQyLJujgFzH8RwXkFqOAk3EqsS2lE1K3kCDVDQiIBABLGlBAhSFenMPVUvJVzX/CnrMgJKkuoVfksWJIDv756QUSIKbPPsdb03gVvQgoHgIiBqZnfHsOGSM/CrFkK1UUUH2k+kAashnFGS12K0jzIgQskDD84p7Uuu8Apc0UQtMJpI5puuAEbVOgtIOYRmncLf1YTLGELHm+z4PiKBcHIOAA8MttpgGQNlM9uMnnp7PZMql0rH7HTjHJOjnPvHobfMeqkt2RKjW/J/ceFWpVmWMtbJBEGF9cQxGR4A5cg6UKSyMoCXFESDr23JLxsJdGTp+pfzmffY9bPfpnLiDjBPPZbIXnnS2TTGMVcqe4979+JK7Fs/3crl1Y6MwNgoOAy/DslkiymWy2HARuOQiJKQHj9dlaO5yKXwvnx7ldEZE+ZjmDyLQgvo/EZUvhWMRJZ8v/LnZJRUFMujw2CYgKJ9NPtYwZuV+FSxOooJAC0oop8kagTNEG9cHgjmffLwhoHhZjbPPfVtP6CceZ9ScCAWOJGHuyphDod7EHCWpKqgBAgCugKBEam/ehuDGUHSL/FeiIiC5XDc8G9Z/aw5MSalrnj/UJYLqIAyPkJUOCvA/McYYsqrvBxRwglJxDHw/0z8wkMtnM95Hjz8tl8lkPe8zp52jTO39Tzz6r3kPZnP5crXyk5uuLler9ddsuDjG65K9iduyvj6ddMh1HM91iQgBCSUkWVXkppxyAij7NdKXX7UC1WoooZH1bbElQ2TI/Er5zfvMPnz3vWuB35fN6Yph7pPLbln4UDafv+3RRfcuW+RkMsNrVgPnkMmyTBaQcl4GAXzOWw8mFvdHcb1pkkZSd6pgNIkmRFnEKY2AVdksn7d5LIrSXZa8qOgJUaPIArtxkCS1myfB8HQyJ1Frd01/CDcrC300YPUYIWdM+f5WHQr6lOsmSFo5Fq/3E8nqngLongLQpW4qBdAkWRMUACkepVEB8NC2tSmAOngt2v8NT1pVAHUPOb0CAKl8sX4riIwx1jDzy9WKXyoVBof6crmMlznvpDO4Hxwze/85u0vW/Q+u+Vu5Wqtx/2c3Xl2qVBhj64ujQUPQg9Pfj9jQiZ7jOA3J3ijYCThXeNskB6ctBVC3+bUm9XV9huJzqdRqTU8JoVZXDwTI+qdOcx2nVikdsfe+R+y5T7lUPG7WgQfvsod4hf+5/spq4N/35LI7l8zP5HJrX3sFiLDQzxjLeh4C+AGX7sX03mFKBaDoAlCLmMxWf3sKQHQXQm/ArgAkix5Rs8qbP0oZvsIlTJ6AeheSHY/aZEhuilEOWJrOm1wq87HYWfN3M6LTUwATogDIcCyPLgIRIRoJAsLw224pAFKGQkQiINOidSBN1AuOCCkehiD/SRwz1V2femYTYwwZ1mo+51Sslmvlcv/AoMvYMbP2m73jLofuNePIfWaJ1v0tjzyYz+fvWLLgniULvUx29WuvAufA0Cv0ISIRtUx4APCJg6KW5PWgKwARzQFdARBYK34lBRG/3oTSWGJOXT0AAVRrPhEhIq9WwK8C59A30J/PZ73Mx485Jed5OdcTvYRKrfbjW68ZLhV/dtv1xVp1bN0aIMJ8P0NsKAMFJtIVgGYexikA/YBoBaBa14phLtrlsnDXjkUFBULUIR0EQKbAMiYnQFAGygiMBjhKSks+rc0TMslxxPjvrWvGDkiCWa2kM1J7CmDCFIBMcGVVACSBRELJiK4AWta8WQGE32sKgMiM/6gKgIcgvw4TCbhSQxEZFAPUYXMChzm1oBZwXqpWK+XiQP+gy5y60D965r5z9pjelG7Vn994zXBp7Bc3XVuqVkZKperoCDAGmUwukyWgnJept/cLgoBUE76ZTapPcRsKIBSX3VEAtjXD6sKr7jQwBMBa4PucEwAUx4A4MDa0xVZ+tXLUPvvO2X7nOXvsc8xeM1u38/2b/rm+VPzZrdcXq5WxdWuBeMszoHoMWZH5ZMYHsCMFABqHAyqJloLljZKLoAp3RSsohjzKUYUW7M90K14/VrPthRGgUQEIisQE8Fs8Ay2MYmyrK40hRv4gpGz5OW4KYPPk96e2Jl06lsQcGllAGxAJNPN3qlLbECeW4wUoq4RWTBhQl9XUzIBoQjfhga1zchAu0CzOaXoVqvxnyBCxXKsS0brR4cH+ARedY2btN2vHnY+euV8L25n7+NLbFs6b/8zyW+c/nM/lVq5+BYjyhX5EYE3rnjgFFNQNW1n/gVps1Zodc/9VSxMFUiiILEFg6ZGGOevx643S8fygVLkGZb+KgLxahUoJB4f6s7mcm/n40ScP5QsXnHgmNh/h92+6an1p7Ge331CqVkbXrQXXdbJZhzHPcX0ehJkvZIAfMWZociRUsu7RIBnVkKjNMxBOKwg5KTgs7SMKcUSTQa0eawCTUJbKcgRWwokQTQFb3epHFa4xxmDMMQNTHQBGyBmMi/d0IVCMPQXQHQUg2fyk1oCDITezKXwtOLWJbkT+3/YUQCMAIEZsUYX0bQqgifg3bpohA4SKXyuWytWgtu3ULfKZ7DuPPPaU/Q8+cLc9G9jO44/etvCR+c8sv3XBw7WAj44OO7lczssS8KyXAYAg4AB1QKd5cpT1naYASJkV1LOwTOXvNgWg5yhOoAJQR8mwGVdgNR5wzomIj40CYt/ULQqZ7MePPnko33fBCWfUzxwQ/+HNV9+ydP69jy4uQeCPDLO+gYzjuK7HifOAh44NaRFPRJsCsMDYBqtfRWNQ3SdaAajBYQ3yASULyORThLASSoY8gggZGbRGrALQ/QWTZ2BaaoliBjYTJMrF6CmASRj4lRUACVWyYE7dCyUummxaowIwZ95HKADiKqzUMv9BzCqRYrZiwIFkT6WRYooOOn7g13x/3dgYc3Co0HfkPrOP2GfWh447OZ/NAsDcxx69fdG8Bc88+a8FjwQBHx5d7+VyOS/LGPM8N+CcBxywCVjVL4kYToKYRy0CUyK8IzpDyRWA3twssQIgsLOEdk8BKPvUg48uMgKo+DVORMVRYE7f0NRCJvvxo08ayvddcNzpyBgA3PHY4tsWP/KLe259ef0aKJcgm3Mz2SxzCYgTJ9KN4OQKQG33paQ5oilYarXQUcHa9citgsszUOp3EW3Hqk6AKMRVcF9JSdV0AKLZ6pc1jCngmkoBRKD/GO0BYE8BTJ7Mn+QKQEqv7J4C4GL6KEk1AdEKgCvppiYFgAwdZLUgqAX+mtHRoULftIHB9xx9wpZDg/924mkOcwDgnqWLbln48J/uuGXl2jXFsWI2l60LfddzOG9Yo4Ty7YdCX1UApExWhwpAgESIycI9oQLAZOutqwpAxBGRIQC4jBFipSoog0Lfm6fPOmavWR8/+qRCJgsA9z657PYl8+Y+u/zuZQtHRkfBcdxcrq4JAiKwJfxPhALQoKFIBQBqzr7sBBhrEVD0OaS6BwMQJGeJatlBGGl9I0bwZyBaHn00S3SkGoinr7DKN0xQK4Czz337Zgn7aMhPCtxfPZzSdF5sCDuyCzUiTdAjaUqkvnFSO4WR7ACEX1KYyqkFdaU8TmyaoZVa9bWR0aFCYauhKeccdtQJsw84bPo+AOAHwS9uuua2hfPufHQhD/ia4fVD/QMuc1zXDSjgAQcAjpLYFqAnzeonQw0ExPXrIEPOPpnXDDXnlmRZr4RpEKQoPMrcQfH2QDd5fkLRJIy5zpTmMkYAlcAPKmXw/YEttixksh899JgTZx10yC57AECxUv75HTfetGTe3MeXjoyNguPkCgWHsTqyZJUQFuPWIvTl9BoFZYcoix91uS8qEr3CS4sNABiqCWTha8J8lLRO5crGOgmTZ6A+bnW9GWElm7TvpK8vmvVQkgIx7CmAjgK/qRWAar+3rQDkA0gPILdy9lsuhHAQIQkVxXKWTdMkZ8hqgT9WLlWq1R233e5thx913Kz963J/rFy+7NYbbl0w755li9aNjbjMzWczDB3XcX3uc04QhhjCbjTtKQALK6oQD0ijAAhBiryL3gBqfnVLAWCK9Ya2ZL52ydpQUwCSMmhWU1d8n4j42AjkC9sMTf3gwUcdN/OAo/bYp64JfnbHjTcvmXfzwofAr7mFfs9xGUPOJe8KUygAa+68DJAbhbu4Jxqiui0BraD/6jca8q+knyZXAJJPYCuQQ8szik73RExW5YsdKQDbsWh/jbTL9hRAhwpAis1ajm1RRES19lUVAEnWK2glBJL5TxIlg5CSKikAkGkhmudERBdZlQfVWq1YrQzmC4dPn3HEPrM+dtKZiDBWLl126423LZx372NL1o2MOI5TyGUzrss5BTygplZpBXLjFUDrj+4pgHBmlDUTDiaZAiAwxX4TKACL59GpAlDGqS2xeiTAZY4f+LUg4GOjWChsMzj1AwcfddzM/euaYO6Tj96w8KFf33fbqvVrea2WyRUyjg4NjYcCAEPlLao1AcI5mb43KBQRcpK/2TOQVI6eWWTC9NXiMDRCZJYHbyGGMFvo5kWA3VIAkIDdbrNXANQu7m9WABrBviabkisApaV7qABIp+bnJOP4YkKPogBUOdvY30Gsp3KuGRntz+e3HBj82Mln/NuJp+ez2Zrv//Lma29dMO++x5asGx1xHKeQzXqOW0/a5C3JTsLYUHBeUJPsFgVgSYKaQAWgsV6nUwAYCQF1EFfDBApAQWU85vhBUON+MDqGhb5thqZ84OAjTtvvkIN33gMA7nhs8beuueK+5cuGi6PAnHyhL4SGkikApXhKF5xWgWpXACYrXsnlFwUzsyT3oK6iNBgKDTFW+aYtOgDtWDxa/D+MMg7iZBR2ogDSrDdNAeCmKvRNYHL0+WMsuFDWko3/DfUiLxnzETnSZdudFLybSFcYXDhE4F+TzkEyH1xLczjMIeIjxVK5Vtlhm9edc9hRpx5w8P677g4A9z66+Lv/uOKBxx9dOybIfWglGEp6RWKUQ1kDCamccsmxwkoUCm5DlEObQzC1diH92SGEHQlQw04pymKiiHUoPGvri6305m3XqLKWlGCMG4KILZ8gKI5CvjCtf/Czx59xwXGn5zJZP/AvvfW6m5bMv3nRQxD4bqEv72YCatVgaHayGklVYGzU6Q0MGL1oETMxJqCws6GBSs5UIQwAiAy0Agej0AclHTXcx1jMKyo5Ux2gKQ6sBMxNuL+lO3ECqx+7IPQtu2xmCiBZ4NfI4aOICJH/x64AQkwEDc21VAVgKSY2KgACLYxrUgBc+psQkSFWfX+sUiHix88+4Ih9Zv3biWcwhg88/ujN8x+6/O7bX167plytDeRzrutyquM8IrzTqCfQFYCewtQKYpDUkH5iFQBGL06TAkBIkjmWKPA7sQpANyVd5vg8qPo1XqkMFvoO22vmMXvO/MyxpzHG5i5fdu2CB35z3+2rXl3l5vszrssQA07RCkC5TFcUAMTRPIAt8GuiU1ADy9K3OnaPaFoSem2XQiORVgGo7lH3cH8Em4GLPQXQXdxfVQBcd88VBSBQ+7anACThTjL+I8cGtE7YJJr/DmOAUK5WR8ulKX39++26x0XnnHvArntyTv9741W3L5p/4yMP1oLaUKHfZS5j6PMAxLizaMRTSCRHIu4PmksSsqgTWIqcJQUgOwrtKwBx0qMVAJoguy4qALDUBSbr8IWdKQBREzjIKoHvVytQq267zXYfPPjIU2cfdPAuewLAN67/2w/+dc1royNBtdpXGHAcDBopQwbYBwxVwTbrW5wlGRpCwYpXJxNlNtAGZqdTuKm0E2Dci6HRtkeMnrcwl9QQHUaDcpSlZyzujxBfFdyxLE0AM0oKoBf4TaQAGsKIG/FZsy6WMnN0BaDFbk0KQBahvBXPCPN91HPUxbTDGBGNlEvlauWNW239byed+aHjTylksw898dgND99/xT23P/3yS1kvM5DLM8b8gDdTRUky4xu6rFXK3OQXSqQAlJsyKwCDljPDaEaD3fQYCQE2VwWA5vXuOE496uMXi+C6x8864IS9Zn/62NMcxu54fMm3r73ixiULKKhlC/1Zz2uqgfYUgJa9I3oJqLGHgt5UwOQEGAO/GpubLT3USEhtIXVTCrtsmL41IJNcjmFE5DZRWmcHcabZ73x7tDu8eeH+IHQtsV5KIFMzvOSoGuIyKiLtY0L8lWMFun3RUibNM8Awr7MZb2aMcaDh4hgRHTd7/yP2nv3hE051GLtv2ZLv//Py2xbOr/jVoUJfxstyzoMGs5hwTpSp5QTpLHgGQqqPnLsqlajJgp/CQIrpTtX1IMU+SHu+hBSxEMWGxEIfYyEeACBV8WE3hH4KODHqWIREDWEkK1RvB63JJQR0HCfgVCqXoFbdatrWFx5/5qeOPiWfzc5d/ti1Cx747dw7Vr66KpPvy2WzAecKkIWE2jkNPPsILAKXV4q7VOgGDLQRGsWzrGzQlhGkkL6hzksn3AdanrWtwYuB58dAP6o7CeZvTM2O0663VDCjpAB6gd9EqXsESu6/1tC8JUA7VACSDS4oAC5wgpIg9ev/RIYMwfeD0UqZiI6aMftzZ597wG57AMCl11z5ixuufm10uFKtDvX1I0JQ59FXAaRmbwCNakhXACT7JybcX2adFiRTEgWgRs7TKADSGUCjFQB2yepPt65SBgDj3h1UJgttN8AcxhhisVoNquUpff0H77zHl884t54y9K0b/v69m6965bXVXqGQcVyHsYB4K7iCFqKcZEVhEVlAWsAgBGNQ/UNTANr55cFYqgNk5ab+DXZBD4YEKNVXgghoKO7ZWoJCPQUwHrBP8swfvfJLVgBi4DeFAmjBQQrcoST3i5SZwu/UfAsYsnKtWiyXhvr6991198+d9Y4DdtvjoSeW3Tjvwb/dc8czr6wcyPV5rsMQfc7DrmNKoYBWUSwXDoggj9Za0lIhYUJ4kikAI1uqENgnDfcPowUJKaA3UwWALanqMFYL/EqlDEQnzDzghOmzLzj2dED45g1/r4cHfL820NePBAHngIDEzFQ7qAQSbTUBJnZPa8tJcS85lmtIM9WpIAzXjXAD0JgnYOnwZY4h6NVk8RWCaVNFLQQRmE4m9xRAWwqAJEI35V6E5BcN0jEpgPCkHSgAQOYwVq5VhseKb9xq6w8ef/JHTjgtn80+9ORj3/n7/92+cF6lVh3q6/fcOrDLxYPJqgCEAEOTjL+lAOSuA6oCkCoUkEz4DxjCA43rWhUAGdZMYgUQ0QRGLLgbDwWQOs7UkQLQ0Eq0nxNFvIYxxomK5RLUalttufWFx59x0UlnA8Adjy/5xjVX3Pb4Yp9oINeHDAJOWgDUUBMQrwDU4+IUgEIeLV1e7ERmruY19jE2saVqJWMYS/KjQzkR5RTtGQRdCvxKCuBd79jcYZ+YF0w8IYKSyW4gfTNUmZHaQQZETF/NFJLThPTQMqmhVWKOU65VR0rFN2y51QeOO/m8U89yHefeRxdfevWVty+aDwgDuQJj6FNQ70SiID4SLxBK19VbhoFS5EXCT2Ehs9QqUhL8aGJ8M1YIK15Sy7sCXblanx3py56s/D9S8VdXyd1sUGHCYzHi2IjwgX6/JutUN2gdx2GIpWqtVhrbetrWFxx7+oXHn+457u3LFn/zhr/d9uhin2igr48BBiGlt0GCmyigVbks83iiQZvouD/aMoJsdWeanwKylDf2uDQI/SieH7TBO8o/w+Y2aQzTDo0Me1JDTwGkUwAUbdGbfA6Kbg4j1yTFKgCSLGl0HMf3/TWjI2/cauv3H3fiJ04523Oce5Yu+uHVf7t76UJONFjoB4AgCCDsASDXBLdsdqGzGDXNeDmTh8LCN1LaiSVVADYqbClVtEMFIAi+KAWg8f+MuwKA5HEmE5JMKRUAKF2CYxQAKA15EV10ykG1Wixus+XW5x998kUnnu05zu3LFn/z+itve2xRADClb8APgmYwCNVyYgu+D8aUTVOFsBiYRZ3ZM4oKAgzMQqaUTUMVcbgGmHlqErFvxnP14IQpgAhPcVNUAN2FfaS3lhQQQ4d0bCRlFgVAhj3Dc+sOADVjrg5jALhmdGQglz//9LfUrf57li6+9Oq/3fPoQs6pP19AhIBL1rwcVQYQeKGFbmVajxlFAYhQj9RlUtgVtUu1pQCkGTAoAC3Y0okCYOMA+3RDAcRCOmkVAFgo6lVwhZA56DBWrlSr5eK2W25z/tEn//uJZ3mOc/tji79x3V9vWfBwYXAo00wYRaV01kzDgGbcSNEB0TQPSmQYDPTR4U6oWvBqEpEeM4hqfgzRPD+op5Elp/3oKYDJrADC/EqLRaYrABtJnDH/R1EAnAxoEgdyGCNOw6UxADxi75kXvfVdM3fapSn6FxHRQKFABAEPGkqrKc5l6ggT/gNhExgN3mmIewo9IZJ2EBQACZXSYFQAOmeR+I/OFQAlgIBkBaB2/ho/BZDU4+xIAdirwow5imiGOgTufIexcq1WLRW3nbbNeUedWPcGvnnD33/4r+tXrXklVyjkvEzAOURSMhicgDgFoPYbUAMDqgIw6ABE44yYKS6U7jFgqC2ztMlMyAYa/dzR4v1Fr6WU57crAGNK0+YM+4BJQpHtnKrBjkAWQlbSFIae62LKJkLHcdaNjiDAm/eedcFZb91/1z0eeuKx7/z9L/c8upgTH8gXEMAPCX+VuK5KKkcy7t+SqaRZ/WEYAGSqB0HQExqCyc04hxQIULwBvWTMCJsb+vqGfWMMeDdFP3dFVeP4C/3OKCLMRWH29wspav1rdA+yYmjRAlGoOJGhw1ilWquUi9tO2+r8o07+0snnAMC3bvznD2+9buVrr/T1DWQcx68XKRIAa3Jqo52rxxYNlrNxjIpB6wYMcttI1GEdY2tJOYxhS+Q3x55Vd8XoDdj6yrcno/SysWRZQ+YlswkpAOrC5MYpADKWddqEuIV4lETzNpkCQACHOeVa7dXh9cfP3v/TZ5xz6F77PPLk49/9x+W3L56PAAOFAjR77copOkJev0EBNLB7Ec7npsAvqLQ/rYwgIb/TogCkAK+I/2ixk5QKQJb+9b2ZyM66WSsACNPWMO5VsCkAAGAoq1WG6DCnXKtWysWtt9jqs8eddtEJZ1X82nduvvrr119ZrJSH+gbq9SUoKQBQIJvm5ZimAISor57Rb6GPBnN3MzSxRGj3q8pyo8eABstcLTGOZfeUIblxYPdMjuLgpqUAUsI+kKTiF8yZP8kVAMSZ/2CgRG5CPeEFHccJeLBmZPSNW231/mNPOv+0s/0gOO8n3//n/Xc7jjNQqFv9QUuK2hUAKLi8iPsLDWRU2KcVAFe4pQlkBQCSmS/gP7K1nlgBiFxJUQpA9AB6CqAdBaBBKIIT0EiPVdQFq4NC1UqpNG1w6u8/9OmT9tn3oWeXf/Wqv/zr0cUB0pRCfxBwQgJSpbCxWMyA+2N8zMDcwhGNFci6UtDzgtSsIb1mwqoDTFTSqhthM90R2ksRTrOPjnrrCmBz6OubrlmHKfMnmQKIlv7RCoDCrumIiOvGRgbyhfNOPfvfTjo943k/uvrKy2654eV1a/vzOUAMOFeScWTiBAIwwPqqApDwHxChfl0BSAmgqCb4y2k/JgUQpntKVdMG818hy0O7f4BCsr/QHMC6HowMoBOpAKAdjiAEiMh6NXZDw8j3CyMUQGgkIZIu05qZQoyVq7UgCI7afe+vnv6OQ3bZ/fbHlnzj+r/dsujhvsEpGccNiAs6wFgrYLDuW/FbNGPuaGjsbqRxVpWNZrCr/8Ek1j6YeyyjmQQC7WI/rocwJOkh3BEE9O5z4+X7JmP1J3WpVLzfEGy0NP5qNZwhMsyDTs0vSX9hHwRkDpar1ZrvHzZ9xufPOXfmjrvctnDeJ3/+g9XD6/tzec91OXEpq7MpltU2MaH5L6V7coXeQZDgCuwTnlnA7tUSATBTQajnNzSEASMDKJBUE2Caf2MAAMNbVfL9STPmSEgCwgkR+orGSunCIxgKD6PWOUUZl8aewNJJmzoVyWTttmQgQwY4Ui5REJxz4GF//tBnPMf51o3//NHtN65cv3Ygn2PI6kxTqJZZWdg9QXMWMCrbRyoVQ70PvMm614W+UU2ojoQ65za+IEtPl6haARzX9WbZx3ndjH02Qqu/s5ZpCRUA6TSWST0koqQPhkz7OMwJKFg7OjLU1/+z8z934dnveGH1K5/91U9+dPWVRDRY6GsY9SaL2N6dOFGAmpIcjEn2V5PXxTmkLqyZDgL+er4/TpTV3zGGa+tNa4O5OlIAZnxDVQD1x5vPZDNeZsELz/7q3lsrfu0LJ5113lEnPL7qxQXPPV0LgkIux0MdoFrZci6/ivlo9WS2Kl/triJiA9IlZGsedU58PQkIDX+g+pxsrT4TyjccfwUgewA92MckxKMDv6J8U4qhlHmIMf+b1o3nsNdGhvtyufNOPfujJ53OED/58x9cdf+9juMM5HIEwImDZImL5r8tqwcUMh6ro4DSmETAnwTYR64lgBgqCOmu1eCtqSDO1gNAUgCkW9MYBgooYj1oPYFpgygAaksBGOIHkUFFishEtRWFoeo6NBhAlYN1LAMd5lSCWrlcmjYw9IcPfvrEvWff8fiSr19/5S2L5g1NmcoQOZFRaBrz/U06ANGM6lh6FEt7MzP0LnEEAVoxMTTB9Wm9hFj5hrGwD0Ky9OIEMnkj9QDaUgApvAdT76q4MZMh9zxmzAr0zxzHD/xV69YesffMH37sU2fMOeyuJQvf8rVLlj737EC+kPMyXKi8JzByvpPlXjTSHd2EJ0WwUkvS6/eSyFGIBbzR0gQ4fs2QeT2gycNATUrqHSJhQyiAdpsvWRuIW5gmE5UKoDwyg+ug9oc3UiwQgMOcvly+VKv+fu6dS1a+cMGxp77/kKO8TOae5Y+tLxXzmawGxETh9Wb8R98TLbUF0uEQ6T3oCUNok+cRDwajniliF2QURsrMdPIQZ7/n3E1f6KfsmSkbrUnGLKkKMll2emd2EIKc9XUxWi5tNTTl3Ucd9+kz3rrg6eXf/Ouf7l+21HPdjOe2mDtbAVuJallt/yua8cQViL6xp3qvRLLaU0aMSj8AzeonuRJYCRQbZlcOAKiLniIhIxKv1YgrGIApS7kminvYGEAnBPah5O+OLEUozfonwFivQtcwpFPIoOkYC/0yIiKMlCuvG5ry8cOPu+SUcx58dvmX//GXO5581HPdrJcJSIoKaIeDXqmr5pKipd+AJKoRLPEGc0MDe7aPHjBH6Ijmwd5YJuV6SyuToacA7OfXUmgSKQC5b5c6D0rmpKIAHMYqfq1crZ58wJwffewzruNcetXffnrdP0dKxSn9A0T1nrxyDRaA9IemAES4iTpTAGK3L6XHC8n1XlIlsNUr6rYC0AO80TGbiKbwGwr3p/QKAIwpoQIWpiSeUBoF0DKiCZLAPlrFcriPy5xq4BdHho/de7+vnf2uA3fY5YYl8z/wu5+uKY715XKhn6nrAD0jSIdALDn7sqxmYAxkIANze0aLS2jQBmjbB2zxAsOaRKNrEOvVdUsBOK+buU8P99dxf4is+NWEv6VZLZq0ivwmI+JYpdKfy//8/M+df9rZ9z/+6Od//dPf3HLdQKGvkM3xek8+VM9Amu9BqPJGC/+UgBbSM/aR1Ig3qRVdOsm8zohBsc+IwNa/Wqnoprj1QCbcP9F6i2gKP1kDv1FAgvl+MTLd0zg9aBwGxnHgmKCVUDhyIgdZf1//0pde+L+H7wOgdx50+AXHnbps5QsLVzzDkHmuK75oGqykN4oRRTma29EbMj41HWAN76JZ6BuD5OojsQRjbLTecfLN9lDaWjOwmXkAqV9I0PoOJlEAQtNzHS1XUz8lmceQVfxquVY75YCDv//RTwLAZ35x6TUP3OswNtTXX/PrhV0t1F+26MGQb29Mu9TxGFLM/qbD0PQyEHT8B0jkQVIYpXWeH4UATqCAlvL91fRQiwIwMRpQtAKg5AoAJ0fmD6VXAJTu/UJKrACMoYHwBx0xQi2JXf2Pw9yAByPF0a0Hp/zuA+efOH32jUvnv/+yn64plfqz2SawqdvVqPUWlmxwNAzKTvUsfaMyyxl0gBnSR7NS0LqJGfL6EawdvuJlIyYoIEgtbzUFgJud1W8w0EVlEDEGMoE/8nWVDP3WenMdd7g4NlAo/OCjnzxyxuzbF837zC9+NDxWLGSzWK/tasphud26kOjZSgOlFk2bclFBAchCv4nLSxCS2GdGpX8AWRtI96u0Ajbx/4TPxd4NBg26V4WPNGI+44OhiGfdQDYwdCMmj9XfUZUvGeEGSeTFKQxJMLUS/wnNoh0xAklSsJRWmMtznFKtWqn5Z+875/fvPw8A3nfZT66c/8BANu86jk+BcJ/MkJgD9upftUrM2DaSGdEgKf0UbX6WJWCOlnZfybJ9zPHc7nmKELf1FICBgoAg2RhIN8QtzWEEWeswxgFeem31Ww494kcf/wwAXPCLH1370H25TCbjePV6mdYJVPNfFueEgvlvYn/T/kQz/YOoGKSvRfprUjsEkATFdFEBKPOfiAF0M1QA+sRFKgDT73YFUJ+duoQlXdIjoIVbw6oAoEkthIA4VqlukS/87v3nnTh91rWL5731F9+rBcGWAwO1IKC42LI9cwgtHom5I5jZ4UCbGI9O90QLLI+R1nrkQUnXG0WuvRgdoMUAxlUBJBfiGwL2EeRPFzJ/DKzRAK7jrBsb9Vz3wrPf/t/v+8iDTyw78/9dvHTFs/25vIOMG4F+kpgU5AIrrRsLSPRFKu2EGYAnpTcvSNLIdGjkjIjSyJiWapD+CZ+1Jc89xVrC+shsKaGTGvcHs8kN8ZQyaCsKs7SKlGENM8MNWjAOy9hQztDNeZmSX/3D/XcufHHFl08++/i9Zjz96suLVzydz+VZnXjCIsRlmmgwBw80pk9D0xi0BjZQpfRHjLh5jObv1oU72Iv6zOsW070X6WSjrADGG/efTAqAogR68swfDUFCBCEtsnXaet/tNaMjh02f8b2PfvKMgw/74VV/+88//bZUKffl8px08n8i2SqU+0bqeLlR4JJmHZPpBwRjZQAYidik+i+5qa5hooV6BU2/maqv1YBzSnyTYhVA852iyaYAML0C0JL35alEsw5IqAAQpJqASNwfrPw5RoQGichhTjaTmf/c0/c99fjRe+z9xRPP8jxv7jNPlmvVrOdxstD3mzSA5gegrolQZTzFCHzdwEIE5qppbCvf34T9YNvrDdOa/5ICmLVP4zEZ3BEMF5Zxn3qzhcZH3MdygG0fBPMnybG28diORUsdE7ZkJ8aMQVcB8jw0mmEJEVHXcTjRaLl84v4HXfbZi1etfe0zv/jR72+9sS+Xdx2Xk6B3UKpNBWz47XUYhVror7AuQ8JobEECRBInT2tPEq6CTV2FYgeXltHXYJRH4RwkBlexVS4qWPFIrTNjc5yoZfug6aE3/4fi1wNKKenJ1hI2EtMR1X2SrBnbPl061vwCJnq/MLyKImNQurokzKPmCsXzo1ylK9+LAvZg9Niw9ScIZE/Ul8svXfn85Y/MDTi/5KSzD9phl6sXPTJSKRcyWU7CW4HiGML8TwnHR0Q961+YQAwHIxr5KNw7almgqOSJiYULuucgPyNxeaK8JHQXCQw76OEX21KRnFoEjJSNwnkiKoE3TdiHIuGI5GOQwB+JslilEKrDPpzoF5/63KfPOOdf8x9+z3e/tuLVl7cemlrv0U5K0ooBK0czt4KKdxu5SNGQr2lsUi8GN5r4Ppnmh+ImiKKiTtjheiD7sQSRXb1M/D+TC/bB1HMlySNZUBlAhIgsFGtNgNXaRZscNAJC5o5gwIH6sllEvGHe3EUvv/Tpo0++4JhTFr+04pEnl+XzfdikVtSTemx0DqpMRrSkfBrhIENrRq1RMKhNYTBikRmCGOaHbR1DgrWUHvpOAgFtirAPGQVfCtjHDP2jWasgImNszejwYXvt88OPfeqQPff5tx/9z/f/cUUhlytkc74fkJlpQo39GvAVIj3gaSgDMAM7JLJgklpbpt6jmkqqTZABViIFtpK8hPAQhOh8f7I9C9Kg6ri11Hg3xbTUSagA2lKWxuaBmgIgDR9P1gITouAOE4WSkV1PH2X4NycAgP6+gSUrn//ZXTfP2XHXi44/w8tk5z79eLlWy3peyAqLNkoeRETLrKFa5mXIDgJLKpOtWNjcW9hkbZjajll5Isw4g+WO0yoA3KwVgNBdCy22f5cDv67jBJyPloon7nfQZRdevGrt2gt+8aN/LXhkSl8/IPCAG/KPTPEJMgn+0BJvSX20tCIg63xqdQ+RXPPqw9B62KiYPqVfM5RiPTAASqMA0MYGOskUgG1sUdk7uhMggwAiCmRL8o+oCTC0UQSwOhVG3nw0FouJw+HEc152rFr+24IHfc4vOfGsg3bY5eqFDw9XyvlsrlEPgzZaNkRzMBbDQgKy0BeBiQE6BNGM2H0S0iVzRzKrZ5BITsbIKEy/3nD2e8/dxK3+KFGeeAyaLU6m9NOWAnCZs25s1HGcn3/ywmNn7f+vBY987MffqQX+lL5+Pwh05k5xUFzJSW0VT2nE+RxIVUut3H+Nm7PJO9RqEU9C5y8krVew0v2xFUIgpQGYuRE8SO1fUPdFjLn8aotHOaJt4v+J9BhQYQAVFDbhZBL6+j6pi7zqU8XkaROL5VA0gDBeqbSeneA5RSX/W2EfMPeSAaE8IPyTIQLAurVrzj7o8D994JMA8K7f/vjvD92zxdQtEYALHnyLCsIgIBEtVbwm70SteY6qFYhGyxTvB8zuA0TsY3osbVj9mBDJ0DyAzcPqF2RQuhJqWT5a2+xlXPe14eFD9tq7Cft85wf/vCKfzRayOT8IVN1jLght5nIaKJGN/6bo7w1cOpHfq9n4pHL1mOkf7HNI8Q9Ydcbiqnkt1b9GBaBn+0xyBZDSI0fJwEfB4hZDnba+vHbLFA0vqrlVQCKOIDM0pBBdI0B/X//ilS/8/K5bDt5h14uOP93LZO97+skaD7Kuy4lLhKBoar5lIGszNKIxQvpG1ga97gEsaaCQLN2zrXz/GFrv9mIGk0EBUOoGLwluUhJgiJafuoT7Y0tIIiC+uHr1SQfM+f3nLlm1du1nf/njWxc+MlToA4R6Qwz1RBJPDom5n7rJLP2v6D2QQgAqfU+yOa5rBkItFCCyv4mpqBQt+EyKDOzx5hRrhgDMvP+JoAy1/e+mpgDAxGuvI0o23DsSmsBYOFpp62gUgvpjMVfzAhAAJ8p5mdFq+e8LHvR58KUTz9rvjTv+4cG7i7VqX7aVHWTuAaPCQVoxl4XmwZhcah21xXCPDfzaLXVM8FtiBRDBRTcZFAAlfmFSKwAyxXQNGH3buL/9ug5jVT9wkF1w1tu+/v6P3r1k0Tu/9Z/Pv/ry1L6BRsd2MHUZE4QmN4H0KpGbiN9o/YSN+5AF+iIj5m6aJ9KFu9h2kYSgLpkcERPxpab9bF6RqSYAIWng1yzEJr0CwPQKQEkviYb5janw0RgHxioAm2Wtl5dZqB2EvQgg47iAcP38B+a/9PyXTjzz+D1nPLP65aUrXxjI5bgBzrIw9qN53k294gUhrvUUsAZ+Tf0j9cnGeBTEmuaVVB6m+FWKAbxznIV+2pekTatfFVoGyCJxtg+aZZ25yIgAABjDcrUaBMFvPnvx4XvPuPTqv/3yxmt9HmRdrxb4oEhr1EOoUide3U8I0XgU4gQqb5ss9EOSOJAURTgGRbepvX8t9M6kNnlXyUOb9M4h1TOY9R8K4L+cEWTl/zGGqSXYPB4yssJWG0ro2/oWULJjUUfadPEjrBgAQ1vdiJaEZLQqjdYuWrBsvZG6DbqRRHgdUH11ZPjY3ff+79PeceD2O5/xi+9dveihaQNDnEjij1P4fPRyXr1TgMlylxUDRkRsERNa/Wh5XKqCtGmMBNBT+15mskrguMbT7WD6E2X1qxBKcgVACXD/pvQfq5T7srnff/6SOXtO/9APvvmLG64ZyBcYY0HL9pekvo6kUHyHXp1bHy3of1TPXmMlsMoLFApKlcg/URooGdcMRc5z8r4OGLVmDApAl2aTVgFA+kw8cwqLXC+Een2A2QA24hpaajuadjJ7B+Y8SnPjFLWMq74FnPflcsteXvm7++88cIddLjnhzKWrXlz44nMZx2UiTZFSIIy6r4d2fn9I0APANMeRStRshMfso+9PtrBPgvVGcSqoDQWQZOF2RQFQlLtklpfa+Qko8cuWHvcnQADPc19dt+6EfQ/8+5e/tnp4/ed+9dPbF81/3RbTAh6YTXoT/xAnw3WFdBs00EEbAgJkBayM/YgNlBVG/EePQSBEV3tZBK4F/qI4wSe4EiaaA9n0NSkAiky73NgVgCDz7VADavAX2uidIY7V2ESNYIpDRME+JtfMAt1wokI2S4T/WPigz/mP3vr+A960818euQ8QPdeph4XNuD9aYSkZ0UKz92OD0o1aEc12h3l16N4DJGhNmhplGQ8PYLwVQOT5KfHu1AmvkUK1ZhkzQwSEF1a/cuqBh/zy0//+wBPLzv3mfzz36stT+weqfk3JcJEKedFu5puFsnlnlZDfZu3bGwI358rgaZCxCYyo/QyjSDnPtpacEQIRE+P+YMmpx0mJ+2O7CkApSkVbda/UPF30ErBVIxahANCoCtDCEWTSGma4HjUhahTQwIlchyHidQseWPzyyi+dcOYBO+zcCAtnspy4VuCmlA6nonpGi4VuK6Ow0EJYHqKdxMdMYWd5FboFAdm4gGwcJp1w+FjPGXV+Aop5CeXzU5u8RpohHAojA2cLY6wa+Iyxz575tq+9/6N3L130ge99PeNl+vK5mgj7tG6g9U9UryX1HsCWSYtqmLjOMoQqzy4AcgH6bLHxkEH9YJgAo3EWhaY1otpdHWQWGgz1K2lzSAIXEAlHUXgX8iNonC3iGTVvG40PHWTCF3k9iBmQIgGcyNkyMTw/sTxaEMlrFHtsE+EReGnQQEHT2JuFdnyjaIxFvJsaz49yrM4RBDLHjsxNpHgGLRqfFoeQqvURm+t5qH/o4WefXPjiiouPP/P4PWc+89orS1e9OJDLc+DheMy4v8b1LKbGtjiCVB4e1B6LpvxQUIgCLxOCCZATblObh1hZivHfo/qUoo91Xjdrn0ll9ZMSXU1shTVxZ2rT6keDyUxkxrIZY7XA94PgF5/6/FsPP+rSq//2X3/5HQF6rtvK9LdBGfLXpFi7YQom6dELpe6LDABN45RREE2Tx5+M6D+Z4B0NukmQ1q/8QAn2iT4Ppe98ZIFhN+p0z5hjUawJAC0jSKsNDkVR5P2i0RxFsFSfGmCRSKvf4CTICqD1i8+DwXxhwQvP3vv040fvNv0Lx52+8MXnHlnxzGC+wBtpdKiVJlu5gAyspmhMnERbcAkxBuixxRVMsQGME72dwYymn7qlAKi9F5Kie3skeyHN6YPpGm2HzU9AFsE67u8wVgv8ml/79QVfPHz6jA/94Ju/uOHqgXzBYYwrmZwyeJ4Q+gdF+jcFHxdTP02NxkBsxqKj/3IswRryQASjckFD8Ze5+btGUxSZzUJkjxmoT7MzBUCbgwIAPRPHAkfI/hRaewk0w11ouy6iVQHY4BQ9HmBSGRboJSDen80ve/ml3z1410E77Hrx8WcsfOn5R1Y8LesAMIQBVN9Ek44YjcVjBC5jLBaDeFgpxZqJFMmYQn5iRwogScDBQuyV5DzWzCJLNZGZUz7V5JJcZSTj6fJ1HcZK1WotqP3mgi8evvfMD//gWzc+/MB207bmQUBg4NKxS38T9K9+T0Yll4TDR7suhUVh5tTPUESSbZ5FVIzi14MxrbON2Ay1td4MawbbFeITowCwAwWA0iJQIwGIxqiIiRohKn8czbEKtHMExSgA1TMwZlrKSqIZFuZ92RwC+9PD9x64wy4XH3/6/BdXzFvxVH+uEGW3qyVeWnDYUHVliElE8ylhTItHy4NMniwQzQVtu7KVDXTWPlasPBJzJ0yoGOKwe+N17RirAcZFsPLOR+OwJuelAfuYMFaHsbFKuZDL/uHzl8zZY/qHf/itGx55YOupW9QCP8T3hZ4DTQSc9N4jJFjNQjYntqB/Qi2OgFrwtfUUsGn1S+g/CQFGJLTXE2KT3F+dZ415H7UekIgtBn9CLVoQYtlkeQpyvAe1BAkUUGuF398ci5pM/P5p+2d0eiyFALS5f4B8L0x6vmo5lBT1QZlkQQq7mDFxCU9HAyainBM1zwB19yJs69AICzP88yP3HvCmnS85/oxmeqjHGApSQulDgFoPA1S+NshT1BSGdHLbmkHUV040po+6HrH3PtHXP6RcM4DOtnUFQBRlJY1HwVeiuIKFX96ozSid1W8Q/TbYBwAAPNd9Zf3a4/c94O+X1NM9f3L7ovnTBof8IDB5MCT2ZjFZtRQxzwqsz21UPyhwPAhzRYoy09kdlEgDys4QGax4awWDeZ6l2IZ0xSTWPaiwmz6BmLKDEiViAJ0csA+2e6wkRTCCm14SQDEmrCkjyMxdEJHnbmNDRhukEsbzyUDR32JfdB3GOf1j0UM+5z86530HvGmnvzwylwA8xxHgZVSsCZ1LOjaGIfR/J/17MDZbIylbCiOEFyaVrhaPIUGtgGVNOtvO3Nv8Wm1oBUDxLyQlBcwsoQfJJKeoMXuu+/K6NSftf9AvPv3vDzy+7Nxv/cdzr74ytX+gGfIluQELGZAfwXjnlt3JFu7VER8CMqNGEdVmpgCD6Xpg7JFgDmwYm8NQJJSXGAbUbwLbVwCwESmA9o9FG/iR7F6MQd0E3PSWqxrTKDU0yIZ8CZW2JNH+iGcnJT30+DMO2H7nP827FwFc5pC0PBGt/P5mSYwYbRGjWRHGkHDEzH1bazLmnYrgfXK2leoAOhD0aV9I7USU9FiSs32Sv5Bm/n2imElvSf9ffvqiu5fU0z29vlzeQO0J0QVfsoC2QP9yca/Qw0YIzZK5xk08OSlcckRK5bAh5GDq/EXRkQxjFzCSvicLW6c5A0rVlt1QAISbeuBXVXJoLVGNuReMUgAIAh9+gl641mpbNAha0prRG4sHUNUw9YUy2D/48HNPLXzp+YuPO/3AN+38p0fuRQDHcUh9441FYVE8P8bosKbwMMqDQIi10K18buO83pxtZ82Iz81HCx5qrQmIz/endMdS6p7A6i4kVfOiJv0tuL/rOq+sW9uQ/ksXffAH3/Q813XdgLiI3Ye9hnXcX/YzCJTWxBhC/6hD/837JRMDhJrvL3sWAqoeYi8kCmjTA2r19W32BNbZ6JqJ/C30n7REQzVyID07kvcxrCWSQgIy7t/K96dNA/eH7h2LYnSTSRnpEfeinUGtLVZRbDSUikmwuDpXEvwupsmjYp1jGNwhMS4rHqJ4D43fAuID+fy8Fc8sXPn8xcedfuD2O/9p3r3Q8APA1PtX6fgr3zSGcyjlVqHhRkBpHY9mfB913D9BXj/aYgZJagVMPYqVjcF4bmT/pDxBR0MgS+IMxTWLaUj//Rq2/we//w3PdV3HrRM7axCL0ErFAr2QLcOeyAT9RwzNsHEw3aSCHIEhFCEWH5ClWjiirsDqRpClW2Sam9pMN0zYmi3G7kucZJ3mWWDqw3Vu2TBjuAHyGHLfVJPIPLDwyFoQTBsc/OeCB8/6zQ+O223vqz702Vrg1wKfIWqU6nrbVPsrC8ofZMRNKXzBzVLLJADjhSIl+6STv1IMwJYGannkKUi72oSMIsdAyd0issA7ZtYE7Zzkum5D+n+mKf09UfrLzXxD6k1zl0kSDXSJxhnJDMrrPEJUzywSqSkUik8JWiFFGxGoHb5kDUHKPJMpCBw6E0Tac0kkMgRYybwetD4HJtiHEvNKERhs1o0D9knLEWSho8H0kKy1zSHar6YC5xgBDql+QBgy1SB01HmH0Nh9BgA4p4FCYd6KpxaufP7iY+t+wH0A6DAHFMYLEw2eEf6yNXgxFovZ4x8StNWW+NToOihOuiaA7p1txCBwagE9gQoAkr+QZJNIlNRuIk+X/q7rukbpH8pPilDjSuBXHhKZDAqj3JYyf4yuBEkV0WQD+GV8nxThrkLxCjuG1qbRNMOUOIZEJhSVOsP9VTG4CeP++r9VmYaJ7tfIdmY81kRaY8L90aQY7DoAjFXBMjClF3PJ2oBzPpAvzFvx1MKXVlx83Bl1HYCA9XgARmZcmhWMBtfbGU8hQRewdOsqEf+P7QIJ1oyzrcQFlITnx4Zd2nB5SHl++8sQg8PaqxOs3xvrDMhz3VfWrj1p/4N++ZkW7u+59XZ0Cu4vYuICtG6w/YV7JIVRQTuWWr4xSfWrJKRgi6KWE4VML03pT6iBP41euNho8Esi/UP4QhE0oxIKA2gYHhAiGbYccyH3n8TiEUO+v2k9CFE2neeHNh/cH9p+N0WousW0g1ahb8orR1S5a1Tw2MQFJBnB2jygclEmEvFIljKCMg+I8nqTfAMB3+dEA/m+eSueXrDy+S81/QAEdJhLLd4pTUnpDd9l0L/FWRSB16O50sUUd8EkLcASGythxUHK2IACAW2sVj9F4mCJz0kE4DluI+pbt/1/8A3P9VzH4ZzLVbgKdYEt39/a15csljIXsBXSAD0TCBoWMquZP2rwFi2YbDS9sy0lVMWJyALdRK+ZaGroNq3+FkSG6V6kSWf1YwfvZquAFq1pm6qHpGe7xGUEQQStPSLaEpHErAG9h7FG6qbflbw4lAxP5MQH8oX5og54+D5EdByHSOYeJFTXm7m1WqxF3xTqRu5KFH1qjDLvMS2NDaavkLfGAFIusrQvVdqWkHHnjygQUzH66HM2FoUm/SNwfxvPD8ohHhvu3zxIhHQAxUAuKjmdJLTBE6H/eBJoY1hOihAYmudo5QRojg+T9kxVsjkRVyIt3dO83qhLCgA2dgXQFeMMLXNhRI0joXtLVmjUXNnKpNSkVZQ5Bq3N68GctqmNs6EDnn96wUstP+BeBHBYmBuqcUw0h0Ngb/6oMkaYIy/N5L2IkgxrbMD2AMZhzUywAoh72UgJ9hr2oTrcEQpNQ3P2pIOQhWkd9z9x/4N+ZcT95SbsEenzrV2IwIL7o8r4adAppv8BUMAfQzJDw8slpas7ybJfoVpVvtArAuwK2NL4JYnij2dLNbw8lHi9UU8ByHLO2jsc7WFDW2crSQfEEJwlYgxFtLBmorE/DRr6uKgxkID4QL5v/oqmDnhTHQuSdADYC75ssRNDCMDQecYYyrCT7CRW5NHoP6aSt406ACOMawNHMSWWmiQeYHRLBdyNIB5jJSRIMgjhQPEAh7FX1689af85v1Jw/5btj6Dz+1vz/VuNXwy4v4zRCzUBJIQWxNolLo4c5CBwU8ZRk3KfUC1rVpEQCt+3+uUJxVot0mIn9TOQ1pNH4/kJvybQf1DiAWouv+hC2fn902L3uBHi/kYenrQxOcONaPMp/sGi3muNlqaB3eu9KWz3IsPtQg8A6RkxoYxA7fdgvEeFR0jPtQ+ABvKF+c8/s2DliroO+PO8+ziQ6zhyHEvL5ZcaHhh8ATR7mWLdmik2ZooNYARHUCf5/miX5yiFcibXFmasNrfInetp/pQY+G8iJwKmXmd5O/GAOVLOj+NwztWTy20ercnD5l/kDsOkpP2QegkypDMJvR2VCC/pZb62jGyyWPlKAlVUuALkrpUp5j7B42/zR21PbPfgTWkTUrZiygLSFgxgitmNycqz1erHBMCI4tBPAKgG/paDg1cteuis3/7guN32/scHL3AZEyJi+iXImOOvJNJbEutJrD2imNBaa+dOiqUSPyyTPtDqAGL9kw54XSzEZ5QK92/CIBpcQOljBgAE5DBWrlXzmewN//Wd+x5d8oHvfc3zPNdxgzrTA8aB/irsgwqUEYv7k0hOJPcEoBbkpaoGItv8kwz+IKrNY+RYBen0ziaOCcPbbqUL0hsCiEdYcvmlHzvD/aMx7s0L9omGdFIci8ngCIycKzTh3cbET2tbYrRw8Ztxw8a1OFF/vjB/xdPzV6645NgzAODa+fcP9g8GPLCtEAvjs4YGJSGSszFCdIPnJynsY9nshWDYZQVArfxxAxFnIgVAaW7McCyp4XkCYoz5gV/zg99+9ovrx8be+vWvZL2M6zalPyg8PIKIxQQGiZRJacX9yRCuJcmTkGMVIOfpK16FlvkDWht4W6hBif22soNIG1t8HQAlWrnaL6Q1qFUw/eQKwO72bqwKANtVAAb6BMuxkbQBhvwbE5VIdNASkwpNC4MmGqnbUIfgFb3CiffnCwuee+qx1at+cMa7F69e+fBzT/XnCwFxBOtc2bq2W5QgJp8HsZ4AJ3i9CT8wq6cQmXdMzSAnCRAMyf5P83sNokE56kt2PFQ8Z7u1AiGEpOX7M8b8IKj5wWWf/eKcPab/9//9noAynhfwQOoxQGKqohn0B7FjV3u4v5BR2vRywjGL0p8r0L9WzyUxtssCvR4XJUtTh7CjAIKlzgOk8gU0piqisecSyWtJfqCEYkPVjvn9SVkPsGnw/LTLwVWn/ketTW3KeSa1B4C4mIXQWuT9kppyXP/SHIMk0zyQ3Gu6dSAhNVdZ45wUVoYSANS4P3VoyhUL77/lyaVXvvdTZ8zYf/Xwes/xyF6TFKIxjZCWdglRhslFMNT4yEJOncOmvEQQPo1jk/ZpFw9OAgOJdQDbzNq7axhTQqvEnqSTgAI6qdUvMSyjgWefIdb7+v7mgi8cvvfMD//wW3csmj+lb8APfEu2TyTNgwL7gIF9mWQYlsR+j6DmznM0UyKTiqgQ2DKHDMa7dC0L7Y+ZodNG+2ykaqGE3mGafH9KZbljpJW08cI+nUBkiFbEJc1cmSgQDDTyGOmRq0UHaM4UNdjhFnrnpC0qCTKO98d59xz4pp2/dMzpC1aumL/i6b5sPmy5Yct6Mqec6k1arNSfCmTUltWfQPqmhAqdbaxcQOOI+0dBOmhp7JusVsBMACR+j+EaQcRffeaiemfH6x++f8t6dxcFH1cbvBhQH0O6ZyrcP7TwKbTxTdASERHKPPukQ/+C9JeRHUJUQhLaLhJXUpjLT/YAQfx6ICkeoFNDa9BcR7i/1EwNrVjT5oX72/B0+7GR7TMxIj5gva3YNFANvo+Bfay7m+sCmu41YwwA/zz/vroOWLjq+WUvv5j1PCIeKaAhjgvIXh+Q+H1BiDXhu7xmWGL2ujZD0+kJQSN3ifyaFN7P0MVSv/dc98XXVn/i1LMOmz7jQ9//5vUPzd16ytQWv7/WbsWah6RfUFQITWDMlPMj0vXr0p8MHM9yKoIg1kHNTQJTOoWS+UOpHqHlnwaioATEn7FXSfnjZrbhRB2MKV90bC8viBQ+QTJ3IbKnXdgK5M1cnsCJuw5zmXPmb7//ryeX/v29nypkc6ValSEzZuaYpA+BVUiRMRGIkk5iHQ4iwhaIrqchtbeZD2SJcvZD/A5JxuXDj4CQyYNOwBGECeoPtFBYK0WUItWIfhqHOS+vXXPWIW/+xKln/fTaf/xj7t3bbLFlrYn8kAyYkITSS+fnRMr5xda+cht0iQ5H6RFMAu7fQH6UtJ/mtIffI6iB37BgAg1wkOykk2L+N5j9UaRgE1iDtBrROlNQq5IeTMzyJMQMLM/a2N+3Q35/2tT4/TvA/eN6Drc9V6TMM4LcFkLwvCPnueHOIjWI95uriszzoHA4yDVAptIHgtZPjfPX/+BEnusAw7f/6SeAcPm7PwFE1SBAxiQTp7nOZe4pWcAgUDPeYIpT6mmjoVgHsIQTSe53JYqOVoRAksNk/qiy2vA9Iylk2xbr9ARujXHaiwNih+owZ6xSqhd83bN00U+u/cd2W06r+X7T5hcemP0iZKJgUBun6Ik1eomAbL1wsLWFpEjoX0f8yWiVK1EJbYCk1yskNOgsjgXFmyLUrukyLgZyh7Y5ap9xcwKws0EmnNs2WglguscXuqsI5m6lRjA0KTRg8B7qe/rEc65XrJTO/t2lx+4y/Z/v/4zHGDRpIMztQ6KaWbTSYjTXwwJWNHaWM2YmXsYqQeBO2zqmwfQt+2hESNGFYGLTc2mRmDBWxli5Wslnsjf893fue3TJ+773NURwGCMiE/++8R0gg88p9vUVegOoVbVpcH817UeMJUidVqzQv4y/k9J6hmJedDEIQHK8QUj9JNDxfQNUZOkngWKiame4f/ePTYXdo43nXeGA3PC4f2JMP9FcmY833S/GzaHMV4RaKqd+f2gbZwT3jsjbwIEyrrfg+afnrVxxyTFnEMB1C+YO9g0GxLW9DfNpAPsj2zpim+vNOPqYfZLr8glQAJDohaQ4e8HWn1wgdIvgCCIihlj1a37AL7vw4vVjY+d87cvZjOe5XsC5CJyYg5x1QxlFFgZDIRvZjRiy9XhJKP2Ntn+k9Cel4ILMzXBa0p3EfTRzTmGGFtGlcDhoiRlgujhW20KcdNZiUhkuu60AUMmuMR9rhFk6VADYgQJAjBTQysij5sGYx64zRIAt+owaqZxWi5CsKAxtgl4/FkPDkfrzhYXPP7XstZd/ePq7Fq9e+ciK5YVszlCOEkWKZxpgXN0GgjV4nmxNdoe52QVb8hXYrPLuCH3SAzbJXkI1VVTxD+SkgpaRXX+YLnN+deEX5uwx/dxv/gcBZVyvBf1HWv1ASLIniUqVr4DXq+mewv0JWS8YeirmqC8iEEnSXxGvzYwg0nN0GtW/2DDQm+RFUt5nY/wNEFaT/iiyRJPdzzewfupQgKSDJGI4ihPKlEpwoyHINV5WP4BUCJrwWKJJYvV3y0Miu5EtdH1sxLEwYpwI8g6ijWXWVGRjPxP6dEilTjIle1381ngwZXDqXxc+8OEDjrjyPZ86G354w2OL8plsQLxpmEoYAxrmVmr2JHb5iKg8104sKodxoIAe/57AUrDAXBQWEW1IfmoZirfuL0P4nue++Nrq80476/C9Z3zoB9+8Z+niwUJfLfB1BWRB/KM6nZKJ7UcU6GTrRhqJ+3MDnqLVfEUEIYzGuw2vN8cTqBNEnjqG9jtNIxrXeABiMs/YeFSXRoadjT/5VEcO2bpKtBKO2KuQpcMoRUUFovF2irkWEOdBfzZ3+mXf+9eTS698z6cK2Wy5VmPIRMwzvuevLJXaC5qaIq/GCEHCWK1tsOH3jMQN5H8bP9ZN2ilBXDnFLFgmWf9aGIqwuY6zev36sw558ydOPfsn1/7jynvv2nJosJH0acwkEnQXJ6HdryAeW1chkEI6IEl7IVNIDB80jzXY/kQq8qPk8svYD4kpp6Slh2rEclqGKqghZk2NEYGBDEImF5IzVWNjvxQZ6NsQ0nCCN9yAp6I2dUDCk6KR0Z3AXHVoff2N8isyzBuhBuyCpP6SNosD3vbnnwDB5e88D4AHXKSIkAVyfGTYbP3G6LI2NUSEzrAqkjALKKnV3ZVMIJNQ7zzXiCJXgOs468fGDp2+968v+MLdSxb9+Jort9tyWrXmU0SaT3OauNlWJokTzgr6k8IcqohZW74/GFsEEIFS3qzw9pgiERHJOTqrnTGb35z4Dybpn9R4p4SSK535jxMrv7Hj6yF2cTiTzg9QdADaFpX1KjYfIDIVjaKackfyTgbEc55XrJTO/sOlx+4y/cr3fnq0UkKGYVGAOtUWwCNmSZMuji0W+jjgMqZLOVvP2jtlX1/L94jRXD0hs02q/OsW75qx2xeJBe6G/GtEDDivBf7PP/n5V9avO+drX2aMOQylvr5aHTo3L3yJglRrhUjy8iWS17LYN5hCtnpDvr8kizEsIRYKC1AO1TZYP1t1AK3eAIq93cxTDvOsSX2zlX6/4o+tDr8ROexk4Plp7iPlRWL0ekjf11cPuI1fvj92L98fupTvD8mPFZKupDEI9PTR9wJR96t1b9TrD2R5Yat7wGZbYMu9oH3NYNQ8KOo7XJAcKONlFj7/9NLVqy4+8rSlr7w07/mn+rK5Bltcc/YQk/XdVQLOidab2tQ5it/f1gMgImZj+rBObO8oNyRSwcWbfRLqpfHLJTMyCQARR4rFyz578d7b7/hff76MiGc9jxPZjiEgbsb2NQs9BIZIY/a3KHQBSyJ7vr/GuW9K+yGTMa/4DMqNgWbzm8BZspv/1nhDCqslBQ7QEfo/mW1/5WzYnTOl3JsighmdFAeQUTmReQ2kgYNSPHSSIc54lKl5R0EQDPVP+duiB294YtEV7zzvqF2mj5TGPOa0Yewb2wZQt6Sr0ayndl4MZseJ4sO3UeNtU5WE+LhwOSIl+BINvDVFpcvYmuH1px10yJEzZn/8x9+9e8nCob7+kO9Bg3V448Kki36Jj4EkkF3BtqXgc/iHEEmQQxQW3J8ipb8FyBcbAcgokbmZBikgqXw1I/hD6nUtu2w4SJ02tnjAhgkIY0cPKrkOiNulAziIqFtqgELWAg58IJc/47Lvz3vpue+cci4iBhQI3gbF0UXEyHCjOO3Ke9OiHU316SwLqNMqYbEqrhm+VemjKfkoxIl1HGfd2Ohhe8/86fkX3r5o/jUP3LvFwKAm/RvN1huiX8vRIQJN9MvIvyr9wQJUmQx/OQYRHfXVpX8Ecq/g+6YeZobAbwQOSe29vZbTjLv5j+MmqcersndDJQV1EBBOFQ/ASPEbO0Arz3FyNRC5A7asOiLijsMI6HPX/2Xf129/1fsvGC6VUMJmzZEJiiQNi76+aOlqusFi+SbKrYnfQ4kBRD/ttnoCi7gzgDkGqONirb61lr6+MjW56mEiIufcD4L//eS/v7Ju3du+/uX+fF5qbBqmxoOUwi7i3WS2QUhD5ahlAOt9g41REFDz39V8fzPuj5p+Efr9otQLXppoFBB/bGb9K42gIWRhCfcM71fA7iWOoNb3Kvpv4PdPsWaS4f7GxTNeuD9rrMZx4vlBgQyzPZ4fNa4QeyxKzW9B6c/exNmj7xdi5hkTxTbs2D0IcsAQn0gSV0Dxa4OqROleECAgynvZx1Y9v/TVlRcfedrSV1bOf+HpQi4fACFqlVu22GfyObSumUjc39gTmIFa3RcXM2DpFZYOB0WnijbSKQHqn0SkGsn8DZITG0M/gAGOFIuXXfilvXfY8b/+chnVe0ATiYY3RZCOSIyeoR42OpWk2CAq7NPIJiIFfFGaO6owisH2V/JQFbCfjLY5WYmD1PiwGqqwPv0OTfaN1vyfACho4odu6OdlrdZsy+egeI+BYp4mJokKxOcIqdA/yiEKEs0g8HkwVBj42+IHr39i0V/f+YmjdtlrtDRaJwtKA3+YMZ+uIS7GvP+0EFCitH5jADa8uyRuSNIQQLKwgpRzr+A/ruOsGVl/2pxDjxKg/1oQ1FUTl7LYtWbyLSBKOa2Cfoc6wQ77CPtEpHsKV4mR/nrSp5T7L+SCksBsJ4NWlCjr3wr9x4gGsj51Mja4Hxf0f6PeNkxAGCJq/SlWtHchnVeI3BkFQVKCOYIEQtbQ4R1VcUMIAVB/Ln/m774/76XnvnPyuYgQ8AAtAi0NFm6Tq6SVllIUFtOljbWphVJoq0S7xIJVJMnoluhWNavjOGtHRw7fe+bPzr/wjkXzr7n/3i0GBmt+IJeHmYh5mhA+mZj3ySjSFOFPCuyvGv5gjQFIBWUgxLFNboLF9pekvyEwoMh3SvAgyWKi2XVEp1Z9p7n/OD5SeeJs8y5dq51zpI8HUKJ4QDI/AOS0GWrXFQiXOUFi2UNCr0do9qYmcpjDgS6sBwPe+9mRcsnE86zljLQVG9XJokVwRf5CiUDblEeij7PVzL1T4v4p+gfobXnCFqKxvUNVzjHUEXh1xIwBAGPsZ5/83Cvr1p7z9a/05XPc9hhMJP5K5hppwagwx1/ivtcEPRqoIsV4chPWF2WZ/CuIqf2RuD+K/BDCvai5/NRspYpipj9ByOQutz5AMS7S+kk6swz9owK4hjTxGIZt7GuGkuP+Rhx8nPj9cUPw+wOkw/076qNgStVHE+eNkelarI2InAeUoOr4e0GEqHiPUF8SEVcApWuYEndpnh+leEDj4XKgXCb7+MsvLHl15ZeOPO3RV1cuWfl81ssIJSwmAE0fibwPtr1m9KOSxQzQfv7YOoCkhbrm9CgzfqTDBcKhFGZSmkqGozaXsedXr/70mW+dvv2O//nnywLiTgP6J7CZ8KRbtQR6ubcec5AMf8k6N2b668gPGBEY2VGQj4q1/c1QjBXYJ1vWv6oALWQvCej+xw2XmSDzHzdQSKELlcadTAjp80nR6BGl8QOSDS/KFcAUcsFaIUxSlpGWlkQA5PNgsDBw5eIHb3py8eVv/3h/Lj9WLSMySoduUbRITUGM03HsQE8DTcQrRKn2s/ESWeLEEBMiiSdhIiLG2HBx7JzDjjj/tLN/fM3fb1nw8Bb9A77vG3DFEOc3hBCk7GApFCznbQodIEDsJqOREYmsQRLsQzKYH8nzkwL3NxSokZxvHB34VZsck/HVSCjjCRLS/kzWyq/NZ0NtjhMUiGE7wb7k8QPQmXzIXOqRWg2guVN0s7+h+PryXCZz7uU/A4Arzv1En+sBEQJSOvSfEhbOqh8pBZbi2s2k3pxpM6db1kAUnSwRabvI/PvGVZOUepdCmwLElFD5UQnSmSFWfT+fy93039+599HFF//uFwP5fIPoX7BVSFrdKvWgMfGdwHy/pB2pGyzW0jxUD9YNfjKZ6XrYVsH9QT+/tJqRTGHdZEQkaBb78howUmpT1xu8oE7LHHfsBFA9x787Sd8vMwSU/NgoMRcxz/r9KgiMmfw/9TyIuYiI0Q3o5RPo6ZumS8WsNwSx9wBYroOtcAB4zClVyw+/9NyXjjyNA9yw5IG+Qn9AgZ6eHrsk21wz0XQ7tt4DCRr+uFaJhZbEAErZ5y9h1xsynh+lKWhKSNLPj1isVn59wRcA4N9+9D/VWi2fzRHndZGHouhHC8Qh6QhUnVAUxyloA4F3nOROZDrmI749YkuAUPo34xykWOuAjVgFCbULKicGgsLOj+o9S62A0XDzYFaKqPr7aH7AhAnEt2mBUkIABIXxIsq33iWhH4tRTGRXL4YJ+gek7A0Qcy/YsDFDKn4m9VkKV7I2V5RiHuphV0m6UfxzxxbSVDeaLY1xSJX2hvsVCnWiAu/1U/nE87nC1Qvu/dobd/7SEafevHzJXU8vG8z3+fWeAZLMNLXbtHZPSzBXdeotSvBM0fqoyW6ss44QpnYONdKXxu5NnIibW8CTw3CsUjpjzmFH7DPrEz/53kipWMjlgiBowi+2dgIyREGkN+/Vy26VBP5EiL9EHC1CMBbb38Tfb8P9jdB/FAepOQwQj7S07XR2F/wZL6x/8qD/4zEMTHlF3SBLkheU7ioasIhJZYdQm5iQ8CcmzCChKpY8S5/zgSnTvnnHVfNXPvf9k8/ty2S4uTw5hno6NaSv9BdDexpOWxtL+hK33yTemMNkLOsKka+6uOdSSNh8cgZYrdUGcoWfnvfZOxfP/+fcuwrZrO/7IoiuhWBIzQqVAUZuuqbc10VB583cPq0xqBKf5BR9Kd1T5vcnTYWodNSktLMncy95Ev8TRfhD9qx/I/m/WSiMFy8QYZr3e2Ik5saI8CfZuw0d0PZFUhJGkpSw1qkaADHMSBKTr5AsRwg4Vq1ecP1fZr9u+y8cdcbI8FrXcSm10LRB/yZyN4o7a5djALpLQondTEPTNrIdq8odtABLBhdVzwrA0XLptxdcvP022578lc8zRIaMzHi0JXNFh3HUeIbAHi1BQFKsIorFE1KA/kZ8B0w0n6S5eHqHSgWvSQP9k6FnHZhjP2R4Rolwf0pl9qJpmWFXcX/QgOkNCAGhhs63BwG10Q5TD0WgIR4ACrMARmD6UVAbtgVnIRrBOutcYeI4k9rwHQEAOVBfNv/4i0972dyX3nzqHSuWP/HKi/lsLmQX7hruj2YQMo7eGZM9a5Q9gMjEfmtOMRny5knslaUSRXDhI/yKpFDtqLnVzRoNid2v8RVjbLRcPGPOYUfMmPWJH393uFTMuBle30HMQ1eJ92TPA8UKQjlPVu3m2xqzYPajSZDVDX8l0x/JIP2Nyf4kf9/M9ydV+mN4pzKPf5jy35gqYQzY7GcghLpIXh7UCjzYc9ibbC9m9n/Qy3+0PHQCy3M3rLf6IMeH5we6x++fNt8/Ic8PdiPfX/8++n4ZMzTf1o6lbswDMaT0dQ+kcoK14hZkW28k1hUZ56F5U6Qy0BEA1AK/f3Dqt+64et7K5/7nxHf0Z7MNrlDhHWx8lLGlWzO2eYjZXyUENd+IdBamZmbGt34kIuIEnKAF1HAQuX7I6OSk9MrUglw5m79+d1jz/S0Hh372yc89svzxK++7sy+X98PMHwHrsfiEDZYeS8dfMgH5pLbfiub4FPM7lT6IRBoOT5bse1KchcS4vxXQN9byRnj3FPeL0c3pOviD2lW7jtXgpEH/wSSUJ2UEIgmHT6KoQFv3R6IDiikPSTAkoUSACIghjlTLn7/pigO22+Gio84olsZcxpLDQN17HzrtoVj/MCv7T2SHAIiNfkQ0KE54T4rRL16dgAhcx3l1/foPHn+KHwTfuPyPnutiq4hbycWXuZhaUWUylx4oMlwgj9PunpRaAYVmjiSd1QLplZYBUoI/qfz+BACKLkqG+4Mh5V/LoTK0+6VY6D9WElB7UiP58h1HpH7Tg/87u7+2dUC7ap46kIdaYCBRjWsys6BhgtR40Jfvv+vpZTcuX3zhwccP9Q+W/SpLb9h2qhW6FApm9sWRgGe7o+VAuszUWomF7giItNkAjuO8NjJ87Oz9P33GW39+/VU3z39wqNDv1xnf7OOsN4C2RJVJLfWSgzOG82o9wlTVALqRT4ZYlgb6kxyOFX0FvbF0Yulvur5dcCcp9hq/1KBxki8bv/juUlIQtnNRbG4uczzx4zguc1o/d+QHdOAKGNQAJpJXyaVwM9hGzHPe8def51zvL+f8W6VaoSiOoDa1Qrz6gi64Fc6WM/eS+TFicSgrR38EllqnoVGp8E2Kh6Jd4DrFNkNO3GHsZ+df+Or6dZ/82Q8GC/0B50J8wjRRZLsXnaxKSx+SuYDE8RiLwqmRXCz0CRCFs9SMVwwyt5BQVEh+wMLzY8T9AYFa9D4isklyD4DwTVO5RGQuIxK52lv/JIU3RtFBbRd5gSlQrLN+su7l+5v3n/Bgb6LAIEZZgqliJPb3S/keER3mOA6rBj4nCjj3SyO1SqVWbX3Kfq0cMKce6su4LiKG7BDYLmdRFL+//VgQjkW9f0lsURWGdD2WwRGCx9xipbz41RcvPvzUJa+tXLJqRcbN8EYbY4zq2Zukr684PPFbhfofjaEdG4UbGv/txrqH1OgmLu9DWuYLAsRQyVv9+HQ0AEQOstUjw1995wdm7rTL27/x1WKlPDUzEARcgszD8ZCViZxIu3dZ9JNW2aF11FVaiJHUPc6S7WNp10ta2W8k1q9gUSidE9SWZMYsH4iMKyR4fARy17FxAX827o6PXd3IxO3UnluQ4MVzGENklcDnlSIE/tSp04Ao63ofPvrMjOO1CuoBoRr4v3rozopfA4S161aD4zqZbNZxCCC0zCj1CNt52iI/IwFahVsUkmj4TZamAfFsNvu3RffPPfiEv731E1s/8+nhatlhjg6Pd+DMKCcg+6uB5kZbNstaqgSmNt9ZivybzIvNxipmsXpMJPKIWK5Wthqa8pGTTrtj0fy7ly6a0t/fLPsyS2q76EdQZa95nPoskR6UJU34onpsmOFjCCaTQAqqJPsLwhbV82ujM4acLT1+NXFiAvwjVwjSuEL/NGFIEG5UWsVaPJ/m7uxC2WGME5VLRSA+1Ddw8PT9jtxpzw/uf0TW9RhifyanH3LREadxoopf+80jd9759LK5Ty9bNzYKjGVzeYYYEG+7DzG1IUZRnRuk2I40qJsYVi2B4CC6rvPFW//6r/d+/pMHHfuVG/88OGVaLfBjF/z4rrOUk4W7vOst0e4nmlYSWVcYRd5iNBRAMRBQc2mOlIt//vevHjlj9h4feWe5VnMdl4iTmPpPBk1I5mehZ+KbZI6wKjShKEtySdeRsTgAEMlkn5PGWaRKf4jN99eofoxs1ZY/NXYJs9lgg2jJDuNY9omHRIih+T3FrkJAiB3DRxMCAelaOxXUJmS1a05VCPQDQLVcAoCTpu9/xM57fWDfw7YemCKez+eBbuG5zBG/eWVk3W/n33PnM4/dsPRhQMjm8mCss0kzD0jt1j2QcG/J1wyYIcHWPz3HHV63+munvOfiw0454rJv3vfcE/ls3iceNTj7msFurzcJ9iEzBIS7vOucdia0AQMleAklFwbjhYV5Thqy0XWc14aHj5t9wJ8v+upHL/2fax68tz9fCFqt3k2TQjZvRGuhrioMMwGchvm0xkkilw4ZePwN6kIGXlBL6QGbcNcgAUH5yWiQWBAnlPuGyobCCjf5+ZqKvIAUZa9QClHUmiFI9wKTAv7Yiow6Edxg4V+bnEIflNbZ1E6Rl4L7Cw/RYazq1yDgJ+y2z6fffMoJu88Uhb6DTGXYVxc5AEFAXFQGNz2x6Id3X3fz8iXgOBnPa1A0UlvzQBGwTLo4E0LKY9GICSFDRO7f9aFLfM4P/PmXC4UBapAUodkeT7Qmo9YbJj7WKvSF99zZYsZekQvUbtETxJIoJfUGMGoXkVMp4IHruD/+xAUr17x20W9/NlTo45xbIC80W0lNUUdgrS4mEEqTMVL06+NEjUNCgn1iUm6MxjghGtI1G1FfkOV5mKjQ/FPyzEjxflReO1lWa9XUYRGNXXnaXioyfG8BsltzhZqViqZVDGmDt3IEqhWxTHdshLVom4dOjo18ibBdBSAICJe55UppWr7v/9796f888e27TNuWiAKqhzaRIUMUa67IpEwae9bfj/qxu0zb9l37Hr7vdjve/MTC9eViNpMl4lJlU/J5kJMY2ql2RtNFUitRFLGy0UrpqeE1Xzj0pCWvvbxk5YqsmyExdthtBZDC6rf+O9xYTMUXQUR34Igd1TT+pJlNSiUacOGMDsM1I8MXnv32WTvt8vXL/5BxXMUSMQxH+5GTmEgvMUHpLEESNZDE46/lW1qY90nuXSkFS6X2AyQH+JSmxWK/SFAIh0w8P2T0fcS2B9Dg1ouA/kHqkKkU+AmpqpSM8yRB00/hI5Z/pz02RVodyf+llCl5bV+3jWMjz0kdEXbV015Ka14+fe8DHv/CD0/daz8CCojXMz5RdMQpAPJladrKQvOBAkHRN44NiBPQqXvu+/jnv3/6XvsX17yCgHY25qQQf9sVA6IX1TkLpk9BId932/JFc1946m/nfHzL/sEK9xExTFmfLCnMlpaQW+yzVwKXvIO4mWUfQvMArU4Coh/4W0+Z+r+f/Pe7ly763t+vGCjkOSeVq0c9mJL07hFhENHMo/joNzUt9JCuOQLnUax7Ei1rEjJQSfWiRBiHzOaoDfdHiUvU6H8oVM8UgfuTdtlUsGHi1E9j0W9a3D9F/CmBK5rQGB+nY9E+z2gAMAEtp9WeEUPm+77DnK+e/I4fnfn+vkzW59xBxiS5zwEZAAIyqBv4tVEgH3gNeA2CCjqZ5k/1BR20KIwYIgL6nPd5mbfufaCXzd+94knf913HJbXDa3oYLbzXNviODCmYmN6LchD9wH9i7cvvmXFwjfitTyzIZXNcJFuRc0/NT2VcPADT9/KUu2DqJdLOixSD8xqiiqlO7zruqjVrP/eWd3qO+9FLv53xHC7WWqEu9CmB3DdB/3WBG0JAqKXUCNIaEFAZhpC6hBqoL3H3y4NEOY1Iz+BCCfYBgd9f3V/FzknD/WVMX7g3FDORDHCHGlOW+weY084kmheKX9CUBEOklEIfI0HwSY77R1nCJkgWwawVtEEwZEHgO0D/eO8FJ+0+q+7sStwGFAA6gA4AUGWt/9x1wH2+dlmweh46+bpioKDkTNuXTd0TmOtufwpmp9b3bxxbf38ZIyKG7MtHn7X/G3Y68w/fCbjvOC6vI+aUfh6EuiUV6E0YmzRJKUJMsKyk8/vAC4W+u55c8J37b7740FO+fd8NZb/mOS43iFaSkXlVnqABZoyHIm34PtrSQMXYwE7vPNuqAEgaXASmqcK1GJ/tkyo2wBgbKRYP3WufKy7+fz++5u//+affTBua4tdjv3qQ1pZoIGXyGDKCzO0LNYnXxNkNmUVqbo+huQoJi8yU7aONX4ATiaTABcm4v1jr24p/CFR7YXBAxv1Jxf0BKCrwS6ZGOvY3hpIawSEmQBimmHct24fpKwGjvAqaZAogSeGbMSqgmr1Mkv7cR86v+vAXTtptZsX3s65QGNSw+oGq6/1nr+WrFwSr51N1GLiPThacrOSdBRUKKsBczAw602azabPcHU7FzJB4nvpWCfys49745KLTf/8/gMxxPN5Km4lLIgDxnUJLQDTVmqFEHdMwbr0hYEB8Sraw4lPfvv25x0/98/cz2RwZ0oG6gPtjtNVPcel3JO3vTNl7j/ZhpbRueJKeD7qbRsAQytXq/37q82+YtvWHvv9NwEZCl5g5I2sVAs0yNTeYFgFtdZwEko+qpnuKzZoiLH2bYpBSOUHLqUEB65EcCfVeSLhfjfI0ou0lyDmzFMf3gLoTJHpNxudLMfCLYc1o4E+XMn+sBmAH8Au0cd1U71daOEsqWbfu3KgpRiAOAb/qw184afeZtSDISNK/brxT7bHLqo98w3/+Jhp7EdBBt4BeHzAPAACdBuyDCE4WvT50ssADGn46WHVP8MKtEJSdabMAGVDQ0gEuYzUe7D7tdfu/cZfLF97bgIhAG3YMRbZpHyHJNWm6Z0RLyCjHw/DcPcddO7w2m8t/cOZhtz//5NOrX8q6GQ56a4Fx8DitvPxxcBCAM3WfPdMtYkyavRN9rLVuTHvwDmPrx4rHzD7gU2ec85EffvuR5U8UcllOPAV9hxWqCu1qxYoQYRwTBGRK11EuRy2aaPVwQpGMWm/5q9QwUkRnLhH3J7Wde1T6v6SR9Iwa0mMPkpKgBGuGUuL+ZndhnFozGvv9dq13cUoDqA0ICE3etlEgkmw0NvdhyKrl4tUf+eLJe8yqBYHnOLLt7wSvzqvO+4a//HJARG8AHC+MBxg7ldS/rysDtw/8YvDiHXzto1jYlvVtB0L3RAcbOmC/N+zy+0du97yM2ngVExsN5t7upl4FSY1U+/rRlBPKnrrnZe579rHjdt7n2B33/NW8Oxw3Y0A70MYCjfHU0F3K/LErgBZxB0TzjKt8O60bo5gHFrGcTQQWgASIiKVq9Zef/vdVa1/7/K9/OtTfHxClkPukUmaHaLu44kQWIEQzgIayEEcNQAGhzymiRMfWfMAhew8SoSyMm0s/ZPtBqTuRxPzTnB4ZzLHy/BjhpuZyQCR5/iW2H7lgTmYGCRcMpfcC9SZTGAnddGL1S4kxFq0i8qlHuKix+9jyl+KFkbwHS8jBpb1Gao2O2vDdcdzK6PBZ+735y8ecJUv/+jhZsPLeyn2f46MrMDcNABpE70k3AuCADDODfPip4Plb2JTd2cD2ALw1groO2GPa6xatfmnJC8uz2Tyvj1nhtDHLHzQEb8IvDVxkKIZ8knAlgREasvL71xOmXeaMVopPj6z94iEn3/PS00+tfjHr1Z0AG09agt4Alr4FKP8gEKW1OPlQaovQ6k4gddVApqZ3GtM6DXvoiaEir6clDY1sL6T6RZ2pnxM5jL02PHzs7P1n7bTLNy7/o+sqqZ8qhabA22w4ORe4RXXxoPxApIyKSMmyVPvZaYyeUsNjyUAnvcQX5JOKzomm0gSHgRoji6TiEG9Fy2IyNkwg+WYEfnAbR3gyxytGY4djFFrvdJ1NfbxJH5JkfsYf2ei50fhEvy2GM5HeBql+oMuc8uj6I/eYdcW7P+XzQAj51vuuU+X+L5bvuxCYh94g8Bq0zdDMa+gNAvPK911Yuf+LzXAWtbAgnwdXvO38I3ebWSyOuMwx3AumeaZ2euTUCwjTdd+tn7lGQT7ff9vyRQ+99OzXjzw7CPygbe6LzmmjMdFHjgGka/2YGq80pX5SxN0hMs4Dz3V/dv6FK9e89tU//WZKX1/AuXwGtAgclGRkxGxT1BeSsEU0VY3J8I2lSFaCdNR9SL4XfVBooOlXlQRKuL9RjaCN1B8tpDtCYIGMgUaslwfV87plQkZMsPzQQEQbYd1YjrU1LpPHQOGXyCQy01iP3HYvafcRx5zoWHlrTAJJp0KUXUgyBmxEb4+IFxzvN+88f4epW3ECp6EA6qn/1eqDX/WfvwkzU5qGf+fKENHJ8TWLaWSF87rDmkSbiIAcwGVs1y23/euS+2tEYqxYNf/bhm5M+2B7x2I85FhPCX1qeO0XDzlp8ZqXGyyh4guGVhzHAnui6hFGBn6TwD52NlCroMR4bN0kIOwslIn0vMPw1XXD//W+j8zaade3fO0SBpjkdGTAuJPIfUFaWnP5ScbHDcmh+nc2dUKgI0g20J/Mf2oegirfSScjEufEVM4rYjkUEhq1ou5uo9ITiKhSqxE33UB6CIiMWWTYHpwY8aISIAMMOjB6JjDzJwLfF753Hcdz3HpyGSeqJ9WQhYDRcVhpeN2Xz/7goTvsLoE/FAC6/pN/9p+9GvveCLxquRwDzYmN1wEUYG5r/9mr2ZQ9vT3eC+QDugDgIqvx4NA37frvR5395ev+kB+Y4vMg7OaCpnhGKiePzIR37bcUwpjB+MQz2cLtTy2694XlV5z5b9s+9/i6Ssllrt2AS7RYkntFFJ9rL/3ucqsQt3D3UQKNYGX3jNW6QsQKsVyrvmHrbT5y4mkPPrHs9sXzh/oKvmj+hwwLsiSjCAuCiEyN5sNsHyQlHRSRtMRQVfRjyPevWf2oB3sVTaJy9URl+9SdgdZuUtaTVFPQgqzEMAOpNkPDX0Cjp9LQg67jEEHZrwIQJ+DFsdZdbzltazRSOEQtPzTi6tIiYRiaswjtC1bjdRHTH5s2kNihwsBUymltqVgbWQvMASLIZJiXJSLXdT3X5ZzXuVJababLtepW07Y975DjuJjvX4/6vnx/7YnfYX5b4DXzzXJOfqmpCBxgnsymGLnxGua3rT3xOzZ1N2ebg1q5oS5jnOi8A46+9P6bVhdHPdaoDjN3dseUlnvL1SLzszNZ5YnjTEqooLlWHQRCuOSuq25/54WfOvDYr/zrimz/kM+DeKvfmDVnCfYqgTizdCfT/lohWHwY1a5DE+Ymxwdrdf3oMDZcHLvw7HcUsrlv/fVPTalXv4/wNjnF6CUwJvEY0RsNLrJa/aDRgSZMuYnajWwE/SCzS4Ap2Uew7sniRsgQI6HuObSeJGMMAcrVKhGViusAccuttiGinJf50JnvzHge50HOy37oqBMzrkvjAaqPF0yPVnd1I9wCIgfx/ueeuO/JJczLAsD9zz1x7xNLMrnca8Wx2vBayOaYm3GQea7jc+4iBpXyp054+9R8v2D+EyBSUK0++FUIKsByGvKDAES1MssOeNvuCciAOXz0VX/t84CIjgdJKeUZBOXqg1/NnXw1OpkWvZ9PwdR836cOOv4/bvqLU/B8HqYv43gsp7iO2diGABOsTB94Nle46+mlc1986sIDj7/0oVvXVkqeqVXAxG7mW8Q3veOMdqwbSui6krVRTKT2RsRa4A/19T1y6W8eXfHM8V/67EBfX9OWifBF5FTOSE9PgHpss0WqJY4mIggZu5ckKtry7oU5QQMTp1pdFtaNmcublX6PZIB0hLwnItt6YMiQYcX3a+US+P7ULabls9kPHHnCYL7woaNO9Opc8Lk89LZJvK0bG3Vc576nH7//6UcffmnFPU8uHg18f3SYFQaQsZzrrfjqT7coDBBRw3sjDsgqD3w5ePFWcPuAAs1458Acb9u93K12wexA80s/GF5VW7k4GF6JbjapH4AO+GPOdsdkD/qvsNAMCAHXFMe2+96nqwF3kSkUEQhdwP0TQ4WSFEqHzjS/dpEVy6Ujdp5++zsv/K97r/3KrVf09bWcgHGmd5aIYkzfkxIDsIXdRa4xjHDXTZohhaozV+Q6yIbHiheefW4hm/365X/gas9d20OlaP4HJZEGDYJe8wgQTGVUpFUdqxC8NWHf1oxFUkgktaY0JuBHS3/dg6Gm9Dd1SXMYq/h+rVKEgE8ZGDxk/0OO2GvG+484oZDNKhLfD4LWTTuM9QTuBt84EadG4N9znCl9/QBwwp6zTthzFgCsL449+PxTty+b/8cFc59f9fx+e+8/kM0HnDeeHQWATrB6UfD8TeANGqQ/ADhudsdDnGk7Qa0MtXIztx2dodc7A9tUnrozWPcSMCfRa08BOIXg+ZuCnd/qTJtRv3q9jHYgmztqhz1veGweyxaUPG/V658oFzORW2AKVPgkOwEP37q2PK5OALV9w/jGt58ORh2DCTi7U2tj25AlK5shq/q1ob7++T/6zdIVzxz3pQuGCoWAW4dg1gthpTfJ/DkG90GV+2hrICOIfqvVj5bSMLHLpLkBjrXtIqixAaXfpGTbk0Z3QcYwBAAAY4wTr/g+r5Sn9A8eMn3GEXvOfP+bj916yhaixAdB1iNiT+ZO5q1uJ3Egzkks7xqrlG99fOGUvoE377yXoAA4AK/c+zn/5fvRG1AVADKqFjPbzfB2OBjKw8BkxJg4OC7VKqUlVwGnpNAJOlQbcbeZkz30OwANarkaDzzmXPrALZ+96tfZvsEaD+w8/h1Y/dEyiqL3sXAEWfZxGStWikfsOP32cy/8r3uvC52AcbH6yWL1hzgaSjEAaxYQRCPQSTQnRTEKYBINhghj5fLn3/LOQjb7jcv/oKgjLYPGwDuPcpY9WWxxssh/S2aRJm9NhrcJ7icT2E7JunSRzash9TRE+jCkH6nVyJmQHMYIYGx02Mlkt5ky9RPHn/6xY06ZNjSldfIgCOoywnWcnlTdiLa6hnYAHadhONRpE/uyudNnHNRy+JrCgFFlPV+zFN086Nw1ROhm2cA24FdatG6iegAegJNxBrYJ1r4AjS7BsQqKo5vna5ZSdQSzU+vvaz0c/Y7pB130r8tLge8xZi3g725sQJfAGG9VJ6lV8Ilns4W7nlk696WnPnvgcT+df/vq4pjLHNKJ3tr0Csg06NRzw6Lo/s3M7sQjP7YTKmz/YOkZgIB+EEzp6//4KWc88uTjty2cN1goBJzLBWpGLD7cgSiscAoREAo5+eXvtT9k4vvWl3LBk0Dnr7D3S3JbENSkQVWmQQjtBozSn0IUX2keFl5KrFQLa/cbZ0ZAwLGx0UqxeNLsA6//4tcf+/5vLzn7XXXp7wdBvVDBdZxmfn9v22iVAQAiOozVW3QFnAeilKcAAIIXbuPVtYAm8U0cvSzr36ZJ72xwN9DLsv6tifzEPKYE6PHq2uCF21pjqKNAU/N9R+84nWoVloBymOytSbs3d0mRImPBlgNABBff+c8+L/Ou6XOCctEzQqbRRWfSl/pFkvaKsAl21wpLUUr3Ki0OZcnJYcjGSqWjZu5XyOa+8dc/cuLNhEbUzHzJ4q7vQsZIrZS+Ew/wS24EWVB7svAaaSlHZGogYIbpQSnxJRmuF9JGieQpIInqWQxQCE1k6j06ypUKBf5JMw/49OlvO2HWAc03nZAhJ2KMcUic29fbNqqtntwlLD1GvBa8fD+ga31/iYNfgUzeugMPwK+kNDwJ0A1evt/Z8XTEevAAOZHnOMfstNf1i+eyHAbJVuC4hAciwHNKETyoEc/mCnc+veThVc+dueus7953fS1pqNz2pdnSJxMWlBC4cRPdkIXjK1VP4MgAiNi8hAecf+Xc9y98evlNjzw4tX8g4LwFeTVln1DF1EoZR6mAi1qcywLPj+g0aXJfrNQVGUbV1SaLbwrnoX4YWkQ/CnQ9EkYvkBOhxL6gQVyo5vOIgQGxhoBIickTgMOcil8tjRS3njrtN5+86JT9Dq6bhGVeq3DuIFAAo36lJ/g3VVegxmlqJjfFywu1NgyCMl+9EJ0cGLmLmcMrY8G6Fe7rZkBtzIgCkV/11z6Hjmc+gw0FcnJ89ULgNXAlz+OV0WEAQsQENUPyi4mWIpROMoX0mqHEBG2NZjiAAOyiO/9x69s/c/QuM25/anE+XxC6xmMoG9ByUisWZsT9EWKJ4bQYACUX4vbxkNUfw8hggpzK6SBbVxw9Yd8DZ++861u+dgkiUlibqyb866WzJHMmmDP20fClGg8wmu0Gq18H/o1wfwTEb/Mh7J3IzBXDpFELETUzQ+o4ztjY6LZbbnX+Oe8778QzpvT1r6+Vin61ShwA6r1bAaCH+GzSsQHIMi3mx31wMsArVsuMOcHwSnfrPYB5wP2wEri+4LwcX/MsVUsSi0NCJ8DJAPdDXYMIAMfsuNelhYFqnTo0pRsqciG2j63HxgDSlL34xDO5wm1PLXpo5XPfOuKsA55aFFgcImUIZBDi42KbsaiuvwaKOHvEIAKH0r4jC7EVJwp48OVz33//Y0tvnvfgYL4QNJIO1SNIPJcQViADNCcPU0b5Sc6UlJnNwqiFHkyQgX/1WqCECjSQX0b8xYAAycxuJOT/U1j2JvcoDgccov28fmmXOcCD0ujoOQcftfj7v/7SW97lZ9gzo6+tqRbLzZQPF5mD6PSk/ya9uYg55gnyMQAA/9lreWklsKylPorQ8fy1L1SeupN4Ddxcg/0fEBwP3Ezw2jOVp+5OPxYCluWllf6z17ZGUlcAR+24Z6EwUOMcdc7ONJogaRuiaE2AKSIBts0BYIgX3Xnl/ttuf8zOMyrlMTdeWRovPC5vp9tJDqlunyIZUDMjKY+aK0ngMLa+OHbKAYfM3GmXr/zx1xXfR8YoCMAIz0MkKUWr65Yh2xNB5gihVkc53XxXiwWSsu1LBrpSkGX+uWnGG0t8ZUBK6eWuhX5DDeYwZ3RkOO9lrvvyt46Yvd+6anH5yKuMMSV/vwf7bA5bs/5bfmGCaoyhTYRuNlj3QnnJNe5Wu7lb7QKAwBw+/Ept1dJgeBUyx0y4Ez8ggkBlHBqrVogCAa/FTu5XIpjvcJW3OxCfCL3c3JeeGqtV/vvwM+5Z8WhAeqSSknkf3dcBbjQuRkmLvBUBqfauVFqzo6nzFzIsVSsn7H9QtVb7v7tuHerrb9bOqUFXCVwSG3YRqi4UipVaKApzgaC9xTRCJsYGJDThQajiWCZ8ruWREkn4PkoN3Bu4KMnhflTaPDYJfvRVTsCbzQMEch9EHBtef9ysAz57zrsP22fmqtG1DjLPcXuisLcpr3kCg90jv1p9cX7tlcfr1KXkl4kHTUYH6tbVmRC5k1AQYy50snx/OUxm3scsZJPn7EdR41CWsUpp9Ifzbrv4oJMG+6asHhvJOK7so2CSvr72Kt80/5ZjACwa9hEBBzJQ/quAhylt1GBhaLYzIWKxUtlhm23PffOxP7nun8+sWpV1vSbkZHXyZJhGOT0p9JfQyhbV1qyW4Snei47mmMYh7SLdJEH0IVLEFyT9pBj8apqpGKoOHw4BIhLn5bHiqQcfcfmXv7H/9D1XjaxxWQ/j6W0d2NOI6GYhqJFfJb8MyLDV8WoCXJdWa5ROToSNT+fATgxeJH8CIspkv/fQLcVa9YL9jqZKKa6EPgmXf9yhCT0A6sTdoBgYoUUjYWkkL+njYrl8ydvfU8hmf379VQP5gsD7T2BDjqzoi/QtIZlJGJAi70VngBMRF0XbGy5BEX8oCI6JxSfsVoxiYJik1Nem9G+lCDmMVapVl+iPX/iPE/afs748FnDesDh6W2+zOasJd0bR86WuX50TRcqahnPb4aVlGt/xn2OkvJd5bf2rly2d+9n9j/3Bw/96rVx0o5ghOoDlU9LasehCAiKtf1ZUcZchNGw5SJH+WAuCKf39Hz35jIeffOyVdWuyrtOoKlMCzwY/QC7hlQvFSCvXMpr2Ikiq9BKTq6ooyuonvUGZ0eo3YP8mw18KDGv+RHgFonA/xthYqTSYzf7i85ecctBh60ojAOA6Tk/69zYwsqo5GdhQfiEiOBnlu75MFtGJK8Klzr0BAY4V3IJx2zgRuNmrnlqYddx3T5/DK0WPMbtl36WhJOgmxqxd/ZRsGKH6LvyoOaQm90N0uqRbbTT8q+M/Y+XyAbvt2ZfNfe3yP5RqVWzILLGtJ6mfpiXe+DSiAM1PCLGjKNwJ1a7TamKPfDFZJgtdNpGgcS1Z9Iu9pszaHFV90DgVkNS9qvUlqX19UaxN5q1huo5XXLf+uP0OuP/Hvz1+9gGrR9c5PdintzW3gKjMa8IqcgDA3eFUln8d8MrE0mIj8ArLv87d4dTWSOq2/+3PLCsWRz3HI7FlmqI20ND119Y713Ssua8vARIiMbkVc2z/3iR9fQEDomy2cPMTCx55ecXZu80mx6kBSd3uqPlpNIJjjY80aBb3QetHOL84ONaRVonTMILFr4cYQoueOPlB8P/e/aEHHn/0pnkPTu3rD4LAApirNc1gCkVoBoNmgpNR7it+hmDyq/qRdH5O3auwNYXVv1CdBWr24TWQPYit5sP8VddxRtetOW7OIb+78Mt9udxYPM7Y2zYr2x94UwHIFqALQXVDNEVACKoiu1xdAdz67LJSaSzDGCi91BMC5t2ym7H7AQMHgDH2+buuPPT1Ox+dNB80rVBOvTFKu6UpG5BCtBaFUW/8ctpBh8zaaZdrH7yvUqsyhi1KHwtJkQYL6XoGwstLdj5pct/gAsnkP2pWPpEC0VgUCWjYkeROEBfgG+EnLfQtpPpT2J++VfVL5Dju6Lq1xx106O8+/xWfB+Va1WE9Brfepvv7ssQhDsxj02ZSUAacQHMBGQVlNm0mMLV+eOu+QUAjs0MyATwOSI4IfnRyfjEf9GuHnp513SB1JCNdt/gke7Nxma0Ee4WzilCsVk7a76BipfyXO24dKvT7AQcplUcnqQNV6EsZkgJ/svkwo70viHgy8UBY0X+KRM50O5+k8i7ToBSwX86yola5V/3uHOaMrV3Tkv5+4Pds/96mv3EIUOG+jNlyZJ6zzRwgf6IhIPKdbeYg86CRwgwMsRYEtz67DFyPc2N8FDegGpBeXd05SHQ5yjrMLxd/MO+2Oa/bcahvqBr4mG6gqLW6TZkjZLAJRKTIiJepmL6RxFMclWwwNxB5VYg34XNWqtZ2ft125x557J/v/NdTq17MZTK8FbUVsH5ZQrdA/+Y+SHK+LJLCGN1C1w2inFo9dZUTNdaqFiNSHYY6yFY/VhpPC91HIbIAYUNflIIGjclBMQ6h3bpYPUDgMrdWLp1w8OEt6c960r+3GV91xDKvceLCi+IAgPOGo1lmKlBtonQAAtVYZqrzhqNbYyAgB9na8thtzz6KmSzXcwQlcdR8G6Nx//q/JWw8NXYfjfsTYAgWscYn4tiAiLu5H82/AwA+PftoVqu6yELoP8TrxVhnCN/LV8LIDwNiKH7EUIFwTtYJ5qPB/SrRswy4S9/Xv3YYWzsy8o43H13I5q5/+P669BcNXiI7w6loOuvpOwlwfNESNxUrGIsDiCxhCdWSN6D7mo8k3Q83uwRcwIHE3CQixrBSKRfyhR998nMEUOtJ/94WaT36nMaCKogVmcQxM8C2mE5+aYJQIGTkl9gW0zEzANQw/33OAeD/Hn2oVhzNO66hdVEU9p/GdB5/HadLY8H6JM9114+tf2DVsxfsd7SbzVeCINoJoK7lqZoBIZYKPDIWecV8THxAra9rgd9fyJ920KH3P/botQ/cN5AvBAEnczDWgPiIvP/Knor60pIricCYlmq7uFHnmQICoBebKfmjpKgwUu6BFF3TRP3FrH8iROBB4BD86JMXDuYK5Vq5h/z0tlgxWApqqoWErrvHB5H4BHGAEyFxd48PihzUDLHGgxuXLwoch0f3juoE8RlvHUCRSHGdlBex7PtfvPufeTdz9PZ7BH4VGUaY8i2uAepM0Fv9wkT7Ws9pPMhcCyz+qyk3sVLztx6aetDue13/8FzfDxhjZNITAIaGBoaVZclo1Y19sqYXgS0SHLkrqKIfjKIfFENfiUxIjog4ZKEYQ8hvxWq5/OvPX3LmQW8eq5Z7Ud/eFisYGGKF+1wsYkQHiDvTZjhvPAGCooHwucsqyIGg6LzxBGfaDCAu4j8j5fLtzy1jboaTgVCmO2qATPj5xCqDgHMnk7/vxadKfu20nWdwv8piE7WxbcDfsLeSHsrkzB2d5kH7WL2bsKmXXZ0IIQIExrBcK3/8lDMB4PK7bx+od/4yIEVgqwlo5fsTmBi1MUTwzV3V5R0EkYwApjiPqA3QcAl1IerxgwYhnlAKgOGeksaX96JGTUAjzuAypzQyfOKcQ08+4OBXR9f1bP/ellBGBpxG/LL0HiACUGb/S9AbgKDU/cQQwdyEoITeQGb/S5rUXNDCf376yG214liWOUQ8JHLTJVxMvn8dc6+3Gja11woll0VIdpLvbxmb9C1hnrl+sXjZkrnv2eugbadsU/Z9BsyG+yf62GoFhE0VTK06AOoMZlKBFEN0Vcd/Gs+36tf684XzTj3r4Scfe2n1atd1eZQTql0nUf0BGMFEc+mAyhKt3aYNoYux+oU7MJcLmGITcsaoOAEuY8WRkSNnHfinC7+6rjTWw/17WyonYMSvBAqTCRE6mcyB/wlONh3hfTrtQ+BkMwf+JzqZVs+iRvi3NHbpg7fwTDboIgwlBY03hLK1mOociDvOVU8t6vMy797rIL805o1/9CUMjZM0IiaB5ebekXHp/jH4PxlxIwZYKleOnDE7n8n+x58vq9SqDjI5XqsR05nVjGGUJhfMFL4mEWA3w0tRIYSEoj+iXEACdzR1Wg8NNyg+W+k/6Pt+1nMvevt7fMZJTOrobb0tgSCoca45AQwocLaZ4+32PiqtAuaNg/XvUWmVt9v7nG3mAAWtgLPPOUP8ySO3v7rm1ZyTIZkbCywGXHpBvIHUgGkwAfFsLn/T8oX3vvT0WbvNzGbzteTN1LrvlFlxfmP79iT0EnHxg4Z6xkq1cvL+c0rVyn3LlhTy+YC4EYUHSn5WfcVYggKSH0BRno08DrtjYbP6W2eLLBJWdQeFreilr4EAyqXiFRd//fC9Z64rjro96L+3pXQCHMT1tXI58CUmNHSAfHfXt7k7nE7lVwCd7klMBHSo/Iq7w+nurm8D8luRBp+4x5x7n1/+7Tv/kSn0C/yP0H2SNgmi2cBPwUOGAb96+aJDXr/TlL6B9AUB7Zj/Rh2o1QEk5NDQxLA9ciCW0jUz+BmUqtXtX/f6dx153B9vv2X96EjGNfKSCkw+KPD8iIOUlEAjxkAI0p4WQEq/R4lmCGUUvl60JjqVIaORQBOkVAyEFQvh5IZ5//UvOUrSPwwbNMaPTQpvh7FKcextRxx34n4HvjSypsfx2dvaEwecaF2tRJqYRieXPei/3TeeQLURAOpCTBgdAKLaiPvGE7IH/Tc6uZZqqSdY+JxfcttfR6olx2FUR6qNNUnQEc+Pht23uHO6wPNj3MfMw9PE631OLJv/86MPAcCnZx+FYkFAhx8p3tBiXAsLFpT95X4AhuaP0cUBeuPHREaIy9jI6Mi7jjgun8le88B9ruNyCeZRVYjV/leAHIs5DzHpQ3qVgN3kNzVrjAR8JHOGlD7CZiogkvKBeNjQolqrbrPltN+c9++ry2Musp70721tOwGloPZqZRRVPkcCxOycb+QO+S7wGtWGgXntugIIzKPaMPBa7pDvZud8o0m+HMZ+Xea87cqf3vHkolxuwOfBBoDrddq0CXoElHHc1aPr7n5h+Wf2PzqToCCgI9w/ygOw4igdxIZtvNJNcumaH/QX+k46YM5IqXj30oW5bIY3ULCowK7WAzgyL9SW3CTuYq0SsAQaoiPQZCkWIxM6xEOwR8R8VNSncSwRkctYMFb85ClnF3LZsV7Wf2/rWAeMBdViUNN0AAPizusOzR72Q2frA6m4CigAdFOUiSEDdIECKq5ytj4we9gPndcdCsSbNJsAADUeeMy57slF/1g8N1sYCHhggn26FwlIqxLGf3MZK1dKVy9flHe9N79x11otQT7oOGws4XIxl4CZ+8YbA8KSYqr6ta2nbnHYXvv8+Y5/jYyOZDyPyFDAK+kOUxDVPE5J6Gv7RNUK2ALMSRWjuU5Y35+rvyg8RVJkuP6cEMuV8tAWW3zihDPW1Eq9zJ/e1rkOYICvVEZLqg5oxoS32jd3+KWZmZ/BzBBVXoPaGBABOsBaykCEQxkwF9ABIqiNUeU1zAxlZn4md/ilzlb7ilHflvS/Yfnis/783YyXM/edDdkWNghMhmZMqXubz7mbK/zlsYcB4PSdZ2AQdFcBKFa/7dSupc05yWpQtGcxxt9Q/tC+d5gzNrbubae/BQCufWguc1wOxma8IHXNRdBZiQiUpj7mGkLrIkLhMMvtWveREvbD3mcyZRBaXr1wJqkJh4pNRBv/5gBCO1QK/D9ecMmU/oFnRl9zWA//6W3dERMvV0a3yfbnHU9ag+gAcUDm7fEBd6ez/Wev5asXBKvnU3U9cB+dbDNhtHkav0RBBZiLmUFn68PYtFnuDqdiZggAWgVf9a0S+FnHvWH54jP++D/EHOYw3mo0RmITb4zvjtLdvr5R36P0dpNtd0s/XnNfX8qit2Zk+O4Xlr9n+kGfv+0fFT9wkRGQ9Vjbv9EsdOQZRDQd646TZ0WWrxAb+M8pBxwyWi7dvXRhNpvlnMtVepEnpPhLJfAXySygDan7Ua3XyKq1JPxH01rGY0n6XQCIXIbF0ZFj9ptzyn5z1tfKhBPTya63bXY6QEVyAIACzAx5u70LdnsXVdb6z10H3OdrlwWr56GTrysJCkrONgexqXsCc93tT8Hs1OaKDgCdlu1f9+OzjnvDkwvP+ON3iDmO4/D4xH+CydbUyKZ4CFNhVR5j64qla5YvOvwNu7z5jbve/NSSTDYfxLZQT2D4g2b4J/MAuibsI37Dml/basqUw/ba539vuHp0dHjK0FS/gQBGy/qY3sUUdU1KrC4o5p5IE+TR6sOkayzgk3BaGYcKCBjAV976XiIaq1UQeqn/va3LOuDVyuiglxvy8uraQqfRuwIdzE71dnt3Y1HWRkNUhzh6/fKSDgCZaPj7nLuMBTz42h1Xfe3uawNAz3E55w2MRXICEgyXJus8qrKXIuROjQdervCXZY98+8izT99lnxufWMAQA2pf+rexJYOSrXFiS5Nfe8aNw1ixOPa+Y06q4z/YyP+x5I0mHpQpSyd++LL8tWT1mKx+a0mw+Vud7N/kEFAI/Tf+QQTAXWTlkeGj9ptz+F4ziMhHzrBn/ve27rvsa6rFVyujJpMcm6KcgAIgHwDQ60e30PjUpT/5QEHT0w/LCOr1PS5ja0tjb/nLpV+55jIgch2Xy2ZfOhtzAsh8uqYTxBxWideaADOO+9rY8F0vLH/33gdO7R8q+7Uo8y5OKibE/SUPwN5F3vaDYCNjnB+igWQE4DC21dBQuVq9Y8mCbDanLjiRAx/RvAQQo610Utw08+CEvPsIF8+2BsUhKPfbQm8kz0NzDzGU/RL9VaNMvxEpDjjPZ3Nffdv7iKgU1Kgn+3vb+GwusmJQfaHkT8sWClq7dlkT6C8EArrK3j7nDqKDDACuXTbvg3/92aulsfyUresqIazOrVv9RNBKbWhUyaBBjIllXCg6BF3H/RPtkxL3V/fx0FlXHr3x6Uff/IZdCl6uWPNRNsrl4YRCBy3Bxtb56wFG/Xsg6Vim9ulNzAXdnjas1Gr5QuEjJ5z2h9tvKo2N5DyX5DLoRJeLoYJIYkkk9TTkQrcEytjWDix+UEKH44ZnQPXc/6lbbHngrnsiYpW4zOLS23pbN50ABCSgV8qjq8ojpaCW2Ag3L0mXMUS86fEFJ//ya2dc9u3XyqVcJusHvlDu2CWYAzcin0DVkZls4U9LHwKA90w/sFwqeukT/LAjD6DDJZPmW4exSqV0ykGHZj3vmofuQ8cJiNJFEGw2e+JjKdl9kXCtlDdN1mvJjX6lHjIh9ymJ4QCGiJXKx44/3WGMc4492d/bJgC2QCwHtVJQK7hejnn9btZBW1KgxVwGKPu1n99/y02PL7rx0UcAIJPPA7KgDvpTU9fU1QAKToB6HYQWa5yYkIcJJOLG4CsTQMZxXxlZf/fzy0/bde/vP3BLTUXGxvedZ2Z7V+33aCrostLAWU14RAxqtZP2nwMAdy5d6On4j2pg68Rwaf0PMtR7xe5t9zqSxpApSvpbWgm0YJ/wx4rvZ/oHzjvxDIcx1kv97G0TqAMYYimorakWXyite7kysr5WDog4EWks6S2udN7coRYEWced/+KzN97/r0KhL5svEFGT55ninOhkL2pCt2Cyb9xjrFwu3vfC0wdvt+OW/YPVwE/bJhg66HiWPguoXUwNEcu12pbTpr3riGPvfnQR+Nyt038SNDv4CgegYUkaTq+sIUTB9KaYYxXJjOZ1Q4DJlbEMrynzQMK1SDk7kQFDchjjpeKRBx42kC/U8yXG/IqDuHGpgcRu1wRItV76VOoJq786paBW9Gvra+U6At/vZvWdR/0KAQREU738oJtFxA/sf8TfHr675tfqFDUITQS/4QFoDwZRst9Rf3+VAEBK7B4SyK5xwf0j/o2ck+tl73vhGQD44D4H/9cd1/T15VqJkbbzp8P97TEAdwK8jVZpAyeez2T784UbH3lgeP26qVtOqwVBu0LF+AV1SzBRuqFgapOl8TevN4IRMKEQQWKIrOafOPsAz3X9IGAbm+ivbw5DxA2ZtxSm4hI028ZRmHOFEAqnnn6wawKGYVvqtdUS6dY2IgMI6i4CIgAcvuMeU4emvLh+jed51JACHDgD1pAKTTGGdhBHRIG6cBttv+fdu7D6b07kedlbn32i7Ne2LvQ7DCnNGRPm+1s9gC5NBUUfX88DK68bfveZbwOAP955S7Z/wOc87Xvc+CdS4idsE/pG5tGEoYUwNmBBhEyQEJp2E3iiSTw/AQKWq7XM4NA7DjsaANxEJTOTcSuWq0Ew3k0LMMLkR0BkgIiMMYehw5jjOq7ruIwhYAA8CHgQ8IBzzolzTgTIWiZrb1PfPwRg9jS51g+1IGCIb5tx8PdvutybsmW13v+dhNp2sfqXMIwBtMQ96S5bmkhABwtngic257jrR0f+sOTBj8w+9KLbr64GjZJgWReOy+amNoLJEg3CGEixFgT9A4OnHXDI3UsXvfLa6oyXpQjet+Y5KYWRHXcblCaoG6fkElSKRZyn1e29YQYpWgAIGENeKR154GFT+wcCzjdS6jdE/MqPrnhwyVOFfJZzgmSl7SC5vRC/v7iPcCxDZIiMMddhnudmMm4+m8nnvP5CbqAvN9BfmDpU2GJK31ZbDGw9bXDKYF8u6/YV8gyw6vs1PwgCzjkxhj1V0MYrg4gOYyfvMfund15bCwKoexB1kuL6M2olelJsY9sJNNA3xMaJmONe8+SSj8w69MSd9rzmsUVaSbBk6GtWv4hPYULPo+UBWHh+MO3ERWJqCH7AXdc7eI/p3/77X8pjo4Wt+qq+31wAaIFm0HC72kKzrE5RcxpEv1orYMUNJSVHsfdLwu2gYP4LpD5IKAl7FAsKGrxADBFqtRNnH+g5bi3wHdhY2d+K5erIaJlzilYA6YW+DYdVjZUm+oP1xAVOABw455wTMsy6bibjZj1nylDfdttMfdN2W77pDdN23WGbN223xcBAPuu65VqtVgsCzhn2NEGKre4lHLXLXltM2XJlHQVqvU1MYNxstSjUe/+G7768CmLlW7fy/W3rMG2+f9y/iSDjZO567ikAmPP6Hf++8GE316+/L1bcH+Jw/6QxgHHzGRExqFZO3O9APwjmPrbUzRb8QIA0OgC3rWk5SEl3jjo7ASY9MA4DEzghqPUNAQp9x8KHiqVqdWja1ucefgwAbNRtvxyGruu4DuM44QpACOhjS8Y0m3WEmStE5Yr/4qq1z72w5q4HnnAc1lfITJs6uOeur9t7jzfM3mf77V+/ZX8hW67WqtWgoZt7WwIPoI4CvX+/N3/j+j+72ak1zgGxucopRHjILnjJFBOesDRP7ER2pIRiGONBcPeKp+Zst8Ngob+q9GtTTX7Dn+0NcjxbSgmJ7g5irVg8ePfpruP8a8EjjldvAEBt+GCWaCrZnl66G6SYk8ahTAkgIZLKDJoTRbLrQ0C8kMkWcrlNAC4Ie053CCu0c6yhb6dUxE0AAI6DjuNmM4iIRBQEtOqVdc+9sPqmOxYPDuT33Pn1hx6466EH7vrG128ZBEGpXOuFCBKrfzYl36eG18TUfhLe1FZYmBTn3hgKRpudN9EwEXX+jlDG8V4bXXP/i89+/uBjkDk+D1JUhHUwANbeG23t/2gqyEXEqu/3Dw0dvMf0u5cuAt93HZbmMtG9f801uqkrBqTKA0haNBDfv0YlBCW5UMxYLuAyh4+Nvv+YkwqZbC3wW7KmJ3LGz1YhIs6pjvsjgue5g/35/r58rRY8vOjZ7/3vTR+/6Pff+sl1jz+1qr8vm8m4QcB78xYtKl3GAOCDBx45MLRlqVZFgDD6Jca87K38kl1tQxcBd+P6AQ8ymez9Lz7j8+DYHXer+TXFwugw3z+hArBIXatATdoz0w8IXPfw6TPmPr50dHhdxvM4CP0ppb7BQm9L7R1VuR4Q9GNT9A6VxTi1WvvG9f+ksK+v0he02SUYTSAEYL2tMMhHqE2IiIAIEacU+luLgAAYYp+b3eioIEw8WK2epeFHnmnL/mJTV6kPKiidmpUW4Oqn2SsVybo/EHBOxIkh68tnB/vzIyPlv1/7yKcu/tM3L73upVXrBgfyrQ53va21Sj3G+t2cKKHyXjbvZUIrHpDCmByZYA69B4siZ8j+brIJ6+urryX1J+vyM3yAg+dkbn3mSZc5c96wY7VaddEFe19fsI4nRdNghFYpFnXUAjLaYEfEoFY5Zub+fhDc99hSt1DwkxIBUkSTLurQ9yKCFNyjsSa/5oug7gMIZo/SLVhg/68HAKZutc0Hjz1JCQD0PIANstUj2K7LBgfyAad/XDfv/Iv+cPlVD2Yyrus6nPd0gAWqRqwFQcHLfPigo6FUqjsEoblFYGuK0SWDfBJPkD5GBJcx4sE9zTBAjftMKoGzewAdCESWnP2tPW64OgWQXywevMd013H+tfARlsmG8V87giT0iO+SxG+5+sLJU2mhmF00qCfqKLEwWDo2VAU5L6NjhT35sgFhonpBw+Bgfni0/N2f3vif375qdLScy3mc9+Ag6xJFxIzjAucy+kkC/gP669MNbbAxcEE0NQEBZFx3uDh6/4vPHvamnRzX8YlbXZbu4V7MrLu7eIMIVd/vH5py8B7T71q6EP2ai0iyFO6+oFeAI6mxcGqfph1PiPRlTECWta2xwhFR1nX1yq8c85yNsx54U9qCgLuuM9ifv+XORz/31SteXLk2n8/0/ID64s0xT5ciGcdFMaJLcXF7Ik3+W/qkxM/6RsMRGnCeyWTvf/FZn/Ojd9it5tfq+WbxuH8HyoCpB8diZ4oZ2/xQ6wMySxxALQi467x5+oy5jz86un59MyNY1hKpsXvbsTJpXUuIm8+v3qMASqeahzAaIapSEdFuHkXCsMHoMTgOo+LYh487rT+fb0WAsakANrrkk40I97fHKkJzQIwQTBksPLF81Rf+35UvvLQ2l/M2cx2AAAFRhjko2Ch12Ocjc44ZmjqtEQcGAf8h8SHoliiGRP+6gIp6N43fy8uqi7h/Vz6ARJBxM7c++6TL2JztdqhUKg4ysOH+6c9vvC8ZAsJonCeS7NNiMDNEXqscN3O/gPO5jy918oVgfPzlFmzUvtmebnfhD6GZVyrnRHJS5N9ynoeGBj2UZQ7vtQSYNK5Af39uxQur/+NbV60fLnqes5nHhB3ELHN1WzXneowxxa4X3lVKlndNXYCFDDbzJHqZ6tUA9z7/zJztdhgq9PuBz8Yh80eBgBIg/C1jPj1k4zAWFIuH7DHdYeymeQ+xbLYrnDZyrKAp+NsS+tTW7lIPyXgMjaz1Cypm1FCyxjg5IuYdr4c1TCodMNCXW/bEyh/+/F8bKV1HF/EfF1mOeYZZIgoa65lMEa+EYE6UXuiGPtjgE0gec4ZLo3c8++Rhb9rJcZxg/GNLzCrluoLHI1Z9v29oyv677jFWLg/k8kCpC7OMRQftrZO27sncfixceQnLBXUiClIhowZNLgAC6hHg+i59TsZlvTDAJNr8gA8N5v9157JrblrQ15cLNksgqI7/FBzPSPzKAHKuJ614kv/dgT/e1ZvYwG4BASBzACggOvxNO1d83+k65EsRCiAdphaPxyFCjfNsX9/RM/b95S3Xrn715Xwm06ThFfEokEIIrQ9q1P/U6v8Zi8uLYFcCTD8a369/QIwPgDF8IkUqpNStxozU6x5A7xYMDf71UrU6ZettP3zcKaCRQBAAQ5Zh7kaFAiFuErh/xIc4ZDPuH6+4/6WVa7Oeu3kCQYiQdzzdZ60FQV8u/+GDjoFysZEJ2ngIsv2P4qsNQr4/Gd4jvZim+/n+DBukReOI+4vrDQl4EPRl8r98ZK6DeOwOu5erVQdYl3F/+V7Y+KmyFsbhOQ4nWl8ca0ZlyYQrxRrf42rmx5xNrmvQrH5KOSe6Oib1tdE9gNYyn+LmezwEkwv9IMpm3ZdWrf/HdfMymc1OAdTN/z4nU8cnjez+OdeDWN8IBW+AYHKg8xPkFrRO7QCUa7Vq4HPi49IEUPEAulUHYJS8DmN+cfT8U84Cop/dcJXb3++HUGAXoKdugFWGC5Oxp7sYiKE4GFKIdwndKKn5E8l1MK128OELYIyU1C+eZa7bSwadZFvAKZ/3brlj2QsvrclkvM1NBxBAjkUxS3KSOQWEPj1CQ2zrSzSZlB2O6zRmXe/VseGfP3TPxw44bLuBKWXfH9dGdqzdcZIpM1f9ICIEgR8EjLGq71spe9oQ0l0rW7Z8pdj72I5TEmXy699RoksQACL0b4ScEF1bsoy5DnMc5po+juXDxpvNmSDjuq+8OnzX3CdzGZdvTgqgzgDR52YijXaTmDfyWNoygibRjHa5IktJcOWcu4xlHLdYq4039azSEtKS0YIJGr9ozEX1ErB8/8CxM/a759HF5bGxjOeFu9oas9huGBP0Kki0jyD0dXJBUS2KDGx6vFeaHi1fU2Fv0yjhgAFwsR8eyUufotfKoJsb8Ssbh5Rp8jo1V3mH9M4wOlau1gLxxbBxtbdwX8bQYY7rMs91HIchYCtnH9VeFKZzJhozAJHH2H33Lz/rlFmbT0YQAvhEQ17OQRbXpKsFujcbgyFSo5M3hpygTOwEQGoOpJoRaXrlx6Wvb3J+f4raJ47fn3PIudk7nnnqEwe++egdd7/2sSWD2TwnnnQMtvsi8aLj0Q/AoDuwFviDff2H7bXPJX/6dWlkeGCrravtNQEeLwTM9FVrhVGXzq/BnE1L3qQYkvlDDHHAza6pljYrLAgBAk4nHzVrpzdtVasGRoNejs4gEdX8oFisrFk79sLKtateXT88UnKQ5fMZAOguUMM5ZTLeU0+/suKFNTvvuFWl4m/yoZpG8o/rDbq5+BaNYfKcva0jAnStBfAGnBWI6DhjU1jNTEDKe5lbn36cEx25465/XTxvSq4wfpllyfoBpOpSrFyAOZzzbYamwkQnL4qeJNrxFNPgKd11KMlAEE0lXyL6H9eoXtYhg26uzP2SX9uMyCEQAs5PPmrmyfvPGIEyCwHMqAngQAHxajWoVGurXl0/f/Fzd9z32IKlzzOG2YxLXc20dhw2MlZeuuylPXd9fankO85m8VCmuHkWuwhVvpN6T2BSu/4prnbLTkL5pd2IdUS8acmJb5HvY4i1IHDGIw5shYDa7LVuE/2sPDb6sXPexRi77pEHWDY3/pBFMglqU9XU0f3GPHG5+EVoZIDmPOi4jSFOcfOVwIfNbBsdK632R8fGKowlfU6IiIiu6+zwxmm777Tt6SfMvvuBJ3/5xztWvLhmoJDtYuY+InBOy596JeDBJp+ohQAcoN/J5Bw3qUAmk/kV9nVBw6+b5sxF9fX1mLO2VLz7uac+sv/B37vntpFqxRs3NeBaJX3afpvG9U68L5cDgDuWLsBsjsvdf2OOhUSYPiUcp57B2RC+wj6J+46S9MBIuy4JZybBqKHGiOvpbvW7axR/8XBhoH1C5GvkHHfIy71WLXrIaBIv9mbKv7rQk+P+rZcEAVtB4OQKoIlAULXql8s15rATjpi+z57b/dd3r5636Lm+QpqG9TaMuP6AOWQ8d8Xza4ulquPgph0J5gAMcctMXyKTCUFrf92k0BJDbkx594UeACojsowXJXh/x7WvL3SA+yPUQ2WNLYPO6uL6e597+vDtd+YckVh9z/Zxf3tP4HEMVREAMua5btWvFTJZ6PhtEDvCpC4JNmbytGXyd42MhCJI0FMAQQNulvdaBSR2BRyHIcD6kdK0Lfr/30Vn7bbTNqVyLa0uiTKpHGfVK+vLZR+RbcIKoP4+bZXpS5qmIibctfxfAhC1JKb24TdK419GH3QQmgAYcxx0CCDnuiTqS72GsrNXn43fm1auVoe2mHb+yWf++Pp/rlv9algDHLdOEtA/pF8ituxRhJRDUq3KNFoDVepzVYVRqgxXBGCI9ZewVxaQanMcVizVtpza/8mPHOd5XWvqQkCMQblcXbduzHFwU5VlCFAjPuTl0jFTkbDgdeNHLA7AJNkam+wWcD6Yzf3vQ/ciwIcPOHi4Uo5KKrPWtifqJTC+yWocION6Vd8n4pCAbU6uCene8yaTzhV/oqT6oqv+EeqXa+s0uFWmr6cA0pvqbHSsvN+M7Q8/aLdiseI4rCuPFRF9n69dX9xUIaB65s+Am02U+RNlBGuv36a+iJP39UWAiu8DQMZx2g2d2qQ+E/90Icy/NbkokZhaFHaPSADZTBbqd+IwUoo+rMeCmvNrPD/EjROMGWZy0EA+lsz3CGYszzgPVveiCfeHuH/jT0KlYwy1saTyjrdNtv/lyihOykXf5FTRJiUZ7i/+G7tbikmAiEccsvsd9zxGvE3cX/93EPCxYnW8rasNKP373MxW2X5s8wRcesFRefGbZTdMFJMoCBYwHGuXURsL7q8cWyftqQZBlrkusRaNT/x9xd6LEgMYJzvXZciLo+edfDoA/OSGf7B8vQ/wBLL8YSIPclws/WSXFjzezqMjDR3Q8wPSPSjGqlV/z11fNzRYCIKgK4oFEXlA1aqPm5z8b0n/rduU/pHvSGqPXvuTJu+8pfIAiCDnuitHhn/50H0fPvDg1w0Mjh8hRIeLNJINiKiQzXHOy9UKTHxOnF20jzO8Y4xVaEinzZCldpYy9nRAm8IaAs4HBwpbTRvwfd6tVcoBgmBTew6i9O/gzQgLILUKGqMHLJfObE6LmxMVa7WM4zgOGz8KooQ9gVPLTEQE4sPFMcaY604IP6KdS4cmANNHk7TXJxGBUDH/BYCoZQCkH6aoAxCQoNc1LNmqIXBdNnVKgRN1y0pBQIfhJiOt6rPSQn66YJZpphG1l9ax8cxeG129iGgwmwWAsWp1/ErKGUik6RKBunQT8bz5UgC6GvjZgYHjZx1w97LFxdERr64Dkvb1TdMTmGSOfuELYi2B236fA2lkqLHKt8BtMs5V41dCJBSYf8L8LRS9Aunwdpda3vHekB8qOBmf+OR4AbrI749I3beEGEPPdYEiehIIb0l8ygU4DDMZlzYV6c+JCGCbXH+nyI8uPbBlBWFIB4QtJwHVrP9kfcs3YF9fhd+/KVNT9vUFJIKCl7n9qeUAcNROu5arNQbWvr6d3EtCDyA1DFrz/UL/wOF77nPzgocqoyOZbhXFR1j3ajP3jhgs4hdxAjOExGVs25naNICiJBriVtn+LTKF+tvbcwVifG1Ofq1rhbtE4LpOf3+WON8EJscnnnO8bbP9BSfTnVdX6gWm2QlgIl7caN2mtj2AOiPQ7U8vB4Cjd9qlVB0vWlB3vO4f0fd9zvlgoQ+6UcdMZMtQsniFGAeXtCf6WxeK473VdkBJfZHaAgaoy3HoKV4+y9z1tXIxqDq4WberjXhSDMEPgnXriwy7k7VJnLyMO3VKXxDwjZQNorlSyUE25BWmePku47RkeUt5HSQggRw04kSbuGFDRP3ZLAAMVyrjBwG54zf8XCbLGCtWyglja5QQS2tjSWAHGGJinjhqFbtHn5y0V23cpFve8fKOt65WGvErPufYaySmzRFz2Mj64iuvjbiu03mkChF9zgcHclOnFnxOsHHOd0AEAH1uZlryQt/OFyuHTSZvFk1OQDvuF+fVICh4XuqnoOeSWCKUbqf5/qb9XcYqpbHz3v5eAPjJjVdjod8nLcSWlt9fk7UGXwsjz9+yzI0MEErusI3A1djGoIVaKjsQSVK+3jAbm+3AGqXwzT3r5IiNAjHs1ioEgCleftDNDfvlUb/iExERm1DBFCKVkDjfP/y36tV1c+SceDaTefzJl4eHy9mMS1IONcSOTR8/Q/R9vv0btijkvcCnjUX+h3k5RB5jA24u77j1Br9dtrSx9SIowTySomKAKtyPWo8NtSxnI8z3Fxwdffx5x1s5PPKrB+d++MCDv33nbaVaTaT8QqF3pr0OwPRvOYo2LqEqqnsAXgYASrUqdE5UYFuGmIR2O87KjtDU1AYJXaq3gad3SdrZGOIULz/o5SqBv75WrnI/IGrGtRNGNDZVRxvunvtErebnc27nvSoQMfD5Ljtvlc9mhmtlNlk1AEpmIgVEDjIXsd/LDbo5udlO12UDCRWRsRqmOVLCyQ/5YFoPwIwutPgQiDgv+36mngdKlCTVcNJAQHULi/N23gEywSOY8nBIcKxRiFOCc2O7C4SSOG7jla3KAOugUEA05ldKvFYOfADwiTc0weaEEQUB7+/LLlr6/N1znygUskHQBWOXc57Pe/vs/QY/mIwR4GYSPnFqQPwAUHA8j7k55uYcFyeuIQvV2UQjr0Tpkyc3ApPDLKkoxoAbp9GMiwJAROB8tFxmjGGSCLAt7o/tz20ilZvsWOoczJtkm4M46OUGIceJKtwvc58BEMCoX+mu5hkPs61BCo3Y9ltBBAHn+WxmdLTyk1/dVqn4+bzXOR8cQ6xU/R2233KP3betVQOHTUYHgBPlHS/HXA6QY26Wufoox3fUlCoLY+Ow/RNb/el0KxH1ZTIwnqUArhWV7YCjvxoE2YHB42ftf/eyxeXREc/1GuG1hLh/LB9RrIBXzxB/XZ3npwnuYwLvweI+SCUCtr7KKLwVE4fBUJNMtO4T1L8c8nLUbQ2QYx4RoYngKRHuL+3DEPiW2cKWmB/KZdvou0tEnKjeIn7N8NiX/+e6pY+vHOjLBZyDjFQmx/1bY2YMK5XaaUfO2HFgCz/gjsMmJ6amS/wJMflFMrJWvQfYa3QUmWqgDxIlxeTA/YUlYvpeHWfk+eulAHcuX/5vBx1y1E67XPfYo0NCT61ujb/7HgAiVoNgqH/g8D33+fL/XVYZHenbcqsutAKOhoM69x6EQzaHzHk0TS3CRoABEacgIOIpukFg3V1AAMR6QcqdDz3x3d/e/NjTq/ob0r8by77qv36bKWceOxMBXeZ0O2LdfRhiA3i2lHw/3HjeI4KwwrNrU0pEhUzmjqeWA8CRO+/yt0ULp2bzvNs2hTtOk0Kcc8778/mOigAogQDrBCZCE84zjqt/krJWbVz6brA/7zoM0rM31/xg1er1cxc8fcPdS+5f8DQADPTlutUPkjEslqsff8+R07bo55wzNqlTGjfAE48NbFEzBW5SC/8JfXWJqC8zvmwQ7vitC8YY79C2wi6tXzGqjBvE8tmQy2jT2Qgcxv5688OPLH2OiIyvBMqanABqvj8yVn5t7dizL65+4eW1a4eLDFlfPosAdeSn83E5DMdKlRm7v+HdZxxoG1hvs2gFuTv8RiX0u5XvH7HVMZ/xDAIreHRsz97YnH1EadwigU8n/P7JexRT06RXJD42GEfMd5uo7iF2H7FVsA76o6SLwqbErUZI2PjvJiRBlIat6XF/lEUt+9vNj9QUdtwo7B4RgDF0Hcd1Hc9xBvvyAMh5MyrVGe4PzdTPrOd96fyT8jmPc+pig8lNZ2vQ4rRq+uW+vmKjB6ZIVxQbA1hwf+we7g/avxE6z/eP/bdWB4AAreoZTtTi+enW+cfTA2gWAZRr1QmVZaYEUJqMGEdTE4T0ED2fIOk21J9HhMQKoKlbCYmIgLrV/bEpeBAAiqXaf194+sw939CT/u269pNh0pKSEKXO9+8MBaoGQc51x8kJ6D5S6TJGpbHzTzoDAH58w1WY7/MnjBULBSpQnMjuMz2IaOK2gHM/SPcJAh5wzqnLrOSMIRGNjpUv/MhxZ584uyf9N56FbWlhMsmmKuu6L42M/PqBuR86qNUWpusQ0LiMfSI8gJ6Q7G0bcHMdVi7XiODi805695kH9aT/ZqKFJsDqVzyAejFw1wJLGhdQ+/n+Ecc2YgDM3ssmGe5PCfaJ/358cX9LHUBEeY2B3wYB+KZZ+Si3cUiL+1tx+QTYfSd9fSNwf4chJ1i3vrj967f80vknv/nAXXrSP5nkFFo/gN57QyQCQpkWKPxDwv1RjAcIV0qC6U8Az0+a8xvHjASM0AEGEBL9d+P841kH0DPhe9smK8MQgWhkrOJ5zltO3PeT7ztq260Ge9J/clv63Xk0E4n7T6TYdbt3KunL1n8nKcDW23pbekem5gcu4uEH7PLetxx8yL47AUBP+m9K8M5muI1X4zrGGCfem9/etilJ/x22m3bRR48/uCn6ichxep12Nn25v2Gt/i6VAoT4F9o9AIy/yzgcvN4OfrRcYshQeT26m++f+Nhxxv3tx4LYAJ7kYxEYAJdByk3RfEEAKQawceL+QOCis/q1kR/+9rZ7HnrqhDfvOWPPNwBgPa+oV/mVfCnI/1C6/qIQJgh3xTqVFIGW7x+SmEwWfv8057fHKgSgn0OdD65YqTJg8TEAW4ytNWZZyHTbfkGs8iDTP3DCzP3ufmxxeXTEdZyeV9bbNg0noFSuLVu+6jdX3Puhi/54/lf/74EFzyAiIna3tqC3JTBmJ2LCO+zr24X7JMh7mTuXPwUAR+6yS7mDzsBK3yyZma+rU+YHQa5/4PA99rlp4SPVejt46r0evW1T2BjDXNabMlRAhDvmPvGxi//y79/4+4qX1jCGnFNvmY+zxN/s4omcKJfx7ly+HACO2GXnUq37jEDMDl908Lg458T7c/mutIPvbb1tEokioiDgADDQl81k3OtuW/LeC373z5sXMoaI1FMC4yP9N4TDt4Gsfn29dd4SQLkXcdPqAGJz9m3fy/PEsBkEFpltNn3cH82dxRDCvhYEDfQflB5h2CKX2bS4gBAJ6h/7ZE1K3D9y/4ADAgwNFEbHKpd855rHnnz58x871nEYEfQiAtbXBDVxJIlYNHPoC12yLc8FNxncX74uMsK6HK0HAFqlAEnOb+5VQNL+4+IB9LaO35Pek9g4tiDgrusM9GV/f+UDF339n6VyFRF6fkBnUM8GfvkmlQcwHvciewC9bXK5utiT/hsdKEQEWwz1XX/bUiL65hfPdBwG0COFTrXyUf5Hb5ugrZfFPBk0dbObEGJ84/jebNVBAesGwkf+cjxH5QfBFlMKN9zx6Ld/fkudJK73GJNZPDQR10nmWmyUVj+ZP9j8Lwp/6h+37Xx/6wyFCIbM6aEcsCnl+1u5gCy9gqW5YkAktMkmK3vSRvuaY5J+AIlxf86JiKfD/REYICIwhoyxRj+Aegp/GtwfIvBWAD/gU4cKf7nq4d132uacU2ZzTtgrEra9M9joAYAC4z8SA6ij7XX3qUkSFGoKWw8ASwyA7Pj7BsP9yfJ9uOzF3sLIoXX7yBsfVfwQWO4FDPdC49wTuLelsPp7VmL6rZDLOA5LowCIE3EOfi2o1PxSuYyI2YyX8RyHMeqqrc45FXKZH/zqttl7v3Hn7af1iCI2CqeiOzw/qpNhKfBM8u9u6NiE99JTABtC9Pc6wPz/9t47XpKqTB9/31NVnW6aGZIBwSGnIQlDzoLkqGJYQF1dd/e3K+a4IgrmvGv4urqKggEjeZCch2ECMIGBYRhmEASVYWZu6lR13t8flc45dU51dd++d26osj/Y07e6uuIbnvd5n7fDM4eNpvuVD59/7CF7eJxb2ebuck6u61Xrzc2D1X9sHPrLS5vWrP/78tXPr39h4/BIvadcdGzL69LICiJyHGtouP6dH9/13S+8Ja8CGMwzjte2k9gNjcfPmIy+CSKYvEvuACYm8WXxzZJb/jFnAD3lYrvfmg3wmu1nwW6v9v9Zb7rLn3zhlntW3Hb/6lc2j/T1lqhL3byex/t6SvctWnvPwqdPPGoPzyPLyv3AuHmTLoXM+khZitCngGRLBxmMrcElTHhF+laVSma8sjL/U7udKY37y2ug4WuUdAlc3fKkHF/ZjdvSMA+gfb4/AnociCB7BhBtnQj8/yFi0bEPnbfzofN2/qezD/vhL++79d6V5VKBoYTQ6veBEDJceItZv/jdw8cetluuFifcBSLZHwVdfn9Ut4D7IwZYNoaYNWJcA6DoCTTNBO4Y9ycgiTLfepvd4PuDuQ8gJv7HmlpqH4BcqxBuX20NI60PIF+6ZesQYQKoJ/k5zvpCRGQMLcYsizGGBMA5cU677rzdNz59wUf/5ZRG0yWirlwuzqlcdpav/uvDy55FBM/Lk75uxPtdVYKIK6IEQIRESJL1n2IQg5wBZGcxscn/sEPr7GOS7CzmLOYp9Mwwhr6Gj8fpXRcc8al/O7Vac7tF3meInkc33r4SAFgeZY0R56FWWUW75VoKXzN0WEnsTtlWfQYxIRGLqVd18l0qMc7Mlym4MIYWQ8/jbzvr0AtOO2hwpNYV0IZ7vFxyljz+3D82DqOELOVLm8E+dXGDvt2fDl2+MIaoX1y6NxNY+n0W/sNqWwtIWoUMq29t3D96QyR/l4zUfx/EVDW5Ua4N0PTrhURAZqgBdKTzMy5nBxkS0X9ecsIDi5/ZtGXUti0w4LbKoaW8d2z2yqaRh5euP+uU/TjnM7wYgHGOjBiC/kCRzg+qc31DqA/kAcEG7n+yD4CUx1H551bX+YGMNYD4kFEaC9wW7i/uT6IGgOPw6sDXT+J0LAkq58s0ywMQOdE2s3vOPvmA0VqDdeMSI6Ln0fLVL0Cu7ZTdEowx5I8jfc12ZoLOD2ZFXEAM1bfWNZ/k5zg39zMqREUieOPRe/X2lDxf6nOM9zenYtFe9eRLnsdZXgdIN9lZDF5abDnDMf0xhD6T7DpvPVufjPTzZUY5AIaIsPvrt3/dq2c3XI+N2QMQkG2zF/+25eVXRgByiVBd+JfxlGCKUQlg/YzbmEa4PyH4lNgxUdfGNhPYqAXkI+MEshK8+aJuJb6/KS5rt2ZgOg/B/Za42Sm6CUm6K6epiZA86tj0/cePpedfDMdme8zdfs0zf8NCwXDbZtEyQgAgAguxXnefe2HTDtv1zfQ5AYTgQ9gcMBbyEHV+ABGBIzCpNoDRTOBgfQSg6LmRP9dei8mD+1NiHcN72ZTGWkCRrJuK+wO23KbhuRvHTmA+SUKePJzPl4x3rMcti716uwHX4wyRj9khI2K93nzp74NhBjCz78OxoAAUpVUdBMtSBgATlAF0zfr5htRCVI6iK8did+/A4t0gorrbLDuFrSaJnndg5Uund3Z/X6lboQsiNlx385bR/Nx2aLYj1SycKLvdNbOO3fq9km0DQM11x8OadnkiGBGVncLIKxu/9+cb/uNNZ/fM2aba6PYg4yydoPmSL52aHce2LdY9qIlgy1AtP7ftPN1ixkBjv6Bdwv23QhXTYjhYrV185HwAuHrhI/3FMue8uzUM20iUVQJqvZNAba5FQNVmo2g7yFDqj+0Y91emJG4dnZ8svREoKPvLSSsKlH80CEuJcxSmzxONIslvTHN9cXwzO/+nuMeJK3uTFfdPwg4WY82GB6HSzcx2rhg8Bn45JL4fYrgfCIGHZzbQB0rWAJJpPnYJ96csuHnX+f6m7SMhEZQsGwBqTQ/FdKjdGoZh/+1xyFoAAAQmdTzwYUxD4fMlXyZkGanWu8rYwWbTy89qtpCf0sKv9sGXTFg5tYvtjC1zaDkDANV/RTUAHIcaRkINlNL3TgmEtRmAgMNETXw5BS5fJv3i19n+sXHYsqxu3rB5GNPSRhJ0xfS3kenROP8CTY0bIyEFoR/fiPndnC/TPxhlSATP/mWjY7NujQcAINu28nNrtIA+OQq7uUl91E+gDmJqNbDVmC6MZapXO8NqxoW5RKoDaBnmtwndIAAgJw4ADC2zUzFtclLp+7eriaRoAQnpD1IwAkDKh+SaAVFH6oaTPbzDLPMAMszmjZVkxmHhRAzx7xuHnn1uY8GxSJBMaQv3F9dhgMShUipATgMFgckOAByQAXAIgA0KawDovweM9cTMNQCUCo+Z9P1RuKakrp/5PWRaH3X3cCtcnkCc34tIgU4Jkv9PlNdP9BbwliZWWn98+gCIeotlABiuV3NOTr5MDetEBIgPLVm3cVM3B4QhQl9PMT+9441+SJ1QFFt3pHZ+VJzMPsadNcWTpqZYEmLGcB1GxD0+Um8wRAZh23NnmYdh5e5LQXAiKBZvW7EMAE7Z72Co11nuA/Jlslt/QEBOdOMdK7o4xp0TOY49Z04lP8Oqfe2+8adAEUj5lWwalYFkgfANMKvVQ2KTKA0/DBQaojkz4ksUvkRBzgECfVSpltrkfFaldOweuy5+9rkto1WbMTKdgE71OcfNAaxcBgCnzDsYGrkDyJfJvngeZwxvuWvVksc39FQKvEsz4jmnYsHeYds+mPE00PH0KfEwryRojinmXidVk+UiJQTKQwvuW/noJzrLYMIXA/A4n1UuHzp3p/vXPLOlWnO0iuJju60yagG1RdlEAOotVUIIiMUXYnri/ulFDt2EAAzVnJSEkDD1vp2iuT6aagDZcP9xnwfgety22XMvvPLdn9xdLDg+Atsx7h+994dBlkqFHV87K3cAEELYSIQQav5gKPtDou4/gsIcJ0ETP3qufNMfyQiJfH/x4ZT58tgS98/E91feY4ttZtg+6H6LERAHTtRTKFhoiYcfb4fa/C3ZM42XFlBYBM5VcPNl8i6cCAhsiz3/4uYPX/HHl18ZqZQd3jX+D7qu95pX9W8zuwfykQBddCQBVo5CuISCGZaGn5iE0rqEO3V/c0kYKioCo3Fgfcq5SryntAxgHB6wfMmXSWVACIiIiBhjDBEQFi599ov/veD5lzb3lote16w/MIb1hrv37jtYFuOculhamOGmH+L+YQkxF4NepPGx0/qtjmOjk29Cs6Po2OYa49UJvPX14PJlmi4e567HPd5GdBHwCtFfIOqpXL32pd9cv/TmO1cSUaVc6KL19z2NZbF5+7wGcg7oWLEjEdYJulVj+jQmFJJpijWeoiEJIAqV4JpuB+xnPdqd6API0ghmchKadQio7BRHXnnle7fd9B+nnHX5db8crtccyyaiaYr7g9RSkjIT2O8DiP7m37yxaQi/O71gM1TmAXSC+8efI2B/b9m2mN3piN1avbnh+Vcef+L5+xc/s3T5c0PD9d5KkSFyTmPH/cW1XJfPmV059MCdACCfCBZA8yRo+xACR2QRzV+c/csCNk3I9Y+riBQa/LBTQDMWpUs6OZm09eO6XSe4f8pcX4ux4Wr10pOPB4BfPrikv1zkHukhIMiwnyDyR8dfC4go1IPLM4B86V4waDH2pz8/+uiq54ib8mLVWHMC13WrNXfLUPXvLw89/+LmjZtGhodryLBcKgz0lj3Ou45VWhYbHa0dddjcHbbvI6L8Kch+iTERbok1eVFiJlyZxrPCQt03jpJRRpH7ocTSRFSyLQCoNZuoCSo7Oo6JKQJHS14HzpcuPouM4Z9ue6zheozER1OfMQhjHdECxhhaFnNsZllWf1+ZgDgnr0uMz2QAhAxPPXFvAOAcrFwMok3UAo2Rqajkg92+v7buQev/4Peoj9OvjZsDIOotliBvBs5yPUhI/2icoo3ps/T3lhGN8BGkwDgE5KPxNF52P3A8DKvV5t6773DU/F0AwLLyywnqHS5cKwJgAiZqsM2EoX4DYvcBi61k9THF4SGgRzTSaDAfJxuf3bDHJNFs+JwDQal426plHzz1nFP2O3jB0odYpceTMdZphPu3mgkcz/SMHgAE/0YmsWMExT50n0c7LR55qRmxA9w/fk8AANzjYNYPM+GhigATttyHjnD/8HeZ59Lbz39DoWDl/J/AJsR9ANG8XxZ0b/lUx5jL788BYAJSQlEbkcD3F4eEYDt6PpS4TyZI31/S+dHg/pJ8hevxWeXyMXvsumTdc4Oj9YJtgdjHAJ1qFpH0XTY+F1tuBs7VINLCIc34F2Ssp1jOT9BUXCzGRkbrhx70upNP2DNH/6Olp1AMM13fjgMSIYmFX1NUHrP+xzzhi7auML3UNiyoQYT/lNZ0PT6rUjpkl53uf2rd4GjNYWw89n3cAHqi3lIZAAZHR3MISBej6rnDBGRb1ujglrtWPQp5I8WUu7YInsdLRfs//+U422JEM/3eJyKGWHeb9zy9yioU/LwWTYVVVbt5jDc/JV7jeKCKwo8i9SO8z9rOjgBNj3Oi3lKxmxCQrBE0jhVaz/PqbrOnWJrpQVA0yS3brMeCZdeGBu9e9VjuAKbcwhgOjdTf/64j99lzhxz8iVKierN575pVtlMkTq0tmYy9mfTXMljk8Yvio1dk2TXycMkDStdqw8R4tJJjM8Rao4mpXx+LW7SN9fY2cX95JCeVC4WRTRu/d/tN/3HymZ+PWgEklb7piPtroOnQ9Eu1r8RMYAbgCb7CssuFaaMhjGIXe2e4fzvrt74w44P7o22xVzaPnnvavHe+5RDOOeb8N+Ee77WL9eYoWCGOj4HlDGcAQNCf5xtV5o8BEK9paANJwP1FymgWfZ4O5/oGmvs6SQnMiPsnfyt9rq9tsc3D1Q+cchwA/PKBJQPlMnlk7icQ959aHOOE0UCJaKReK9qONaNJcB21iXM+jRzAjFhsi23aPHrcUbt94tI3+tB/DnxGS0+hCEYQg4THBHWBKOpniqsbwY6fT/GN7N6pZayYMWPQ/gS2sJ9QKTicqN50scVPmAIXaBnsjmeQQtRfrgDAcC1ngraRsPol9LtXPVpvNhki5SjQZE9w0GL4ypbqCcfs/sX/OqNUsiHX/hRvZoB7nl41ODLkKJOWsRVQgy0p8h2C+zrdf9LgI1s1bOREQ7U6Q7QtRh1vBeM+Oi1kxCCDl+jwwkdEoP0OohlOBMpU9EHZATxWbdQtlsMIk3qxLOZ5fHC4/tZzDvzK587qqRRy5k/SAdz95MrhkeECs6EdwX2F7YNqxESZrZ8ecNdN+MVxevTbYi75FKCBcvHoPXdZuu65wZGqwzDUwmvnRfpCuHgqbHMhvtOZwD71nQCLpdtXPcqJn7r/IbcsvIexXo9PS9zfMBMY5OZtJJmKHusBBa3sJIi9Eu+t9Po0qmnh/jLMA5hquD9jiITDQ/WBvvIH33/8m88+APwG4Nz6J5bt+/oBrODKYnjJ/BkATJiAQmHZN+aqY8j3DzXgRPxdqgGo9wMa75PEduKaAbbdB9BC50f6LQTS9gEk7nlout7snsohu+z0nZvvHqzWXzWrz/V4Jr5/y3te7gMYLy0gACDO+3r7GLKXNr8CM6q5NSvsL3gBLsU2tmUPD26+Y+WyUw84lBNZuU2ZTIvP7anWmtylow+b++/vPWb3XbbjnDAH/hULQMQQq83GXU+utB2Hk9cy/QVdyN9SBgezjvAlQ1IxTjo/8c63+0uMsaFqnRNt29/bWgc0oZTRxs08ftfesezRocH716w6df9DipXehufNgMcjwwEiGi5UFP5TwXZqg5sfWfskAHh5DWCSXFpEy2KIMFptDA3X99x1+y999sxvf+l83/ozlht/HUTGmM3Y/WufsAtOwGk2iZ1Ec9TkhwKTM37Npj8zHqP1DeOB+3dC2vSpn0fvtStDvP/JZ8oFu0Uh0AQCZVjGkQVUsKyRwU23rlj6xQsuLlZ6BmujhZmOaKNBqhwBeRwoIHnkQbnyyNonq4160clh5a3pzxGRMcY5NZtetdYslwoH7rfjeafvf/Lxe9i25Y+Xyfn+2sVPXu95aqXXbNrMSuDhJtus0QRKBPjYpbidstwDYM4X0Lg+tsw1TO8ZYrXRPGqPuZzowSfXlQsOEWX1Hm1mA/ZY+P7p+v6EAMh26J/NiTuWhSkCf1Mb9zfPBlCuPAkzLKQ4iAtrIAByAigU7nriMZtZU50IpMwEnuS4v09FRwSGjDi5nLsNt97gxYL16lcNHHHI6088Zo83HLCjv57HyWI57GNcPCILYPGzzwwObtlmmx0a3McAgqk8AAgY4v4k2XYBxEehDAAQ30goX1PMxvdPcuRTdfyFWoKE3Zv5+Jj4rXS+v/49oMOspucxxP5SecvoKAYnKsM932bdYhwzAE6ExcLNjy/+wMln/duJZ1z525/aA7Obnjedw0XK9ueo6qt8R/iXY1ms0bh39fI3zjt4SpcBohJe8giyREPQpXVk94PRk83Cx4GIiIPnkce9ZpN7Li8W7J6ewm6v3/bA/V73hgN3PHjejj09QXOGxzlDZuWBf3p0yVjT85ZsWGsXy4H8KoVC/iGwj+GdgZHep0HfX0kRuhvpY6f3pLhxYWK7cZsZkEaoN91Xzep759GHLnp6/ZbRUSfqoyJq69nJ8n58HQAUinevXg6BFBSfGbc9yr0tGW/NKPz3BUKpwOyRoVdueWzRCfseyImmbiudx8l1uevycNj61swAyLf0HImIE3FOxMnfsYJjFYtOsWjPmVV5/evm7LLztrvO3W6fPV71mlf1W+H0MX9NxjCn57a+rYkY4ssjw3etXu4UC5wooZYQauKGMZHJY0c5c5uGPysTA7u3tS4az3LBWfzMhs3D1VfP7m9642U87fG+CyrFQsNtOradd8ZLXj6eAYCSbw+9RpN70Nv324X3fP0d/+JY1tQtA1TKhf6+ck+5qHMA0LkDgLYdAENkDG3HKjpOqWhXyoWeSnGgrzRroDx7Vs92c3p22K7vNa8amD2rUixIz4W/54iYY/3ZF5dzx7J+v+Sh4eGh/oFZLqek5g1ihMdhBMH5dzoqxplaNoVlNdZtKolmnQhmalnoJFshKDg2ADDGLNsS4H/suj+yu4v7i0aNAEqF4uCml797+42XnnzWFdf/erBRDYYDwzTF/dGcElA0zpriuafEg6TYJ0gLKR4BObbz8sZ/3P3E42+cdzAnbuGUTAO+/vELPI9nUO/vbk6v+yV/xCwiY8gYpk8V9jzuB/uQ2/2OFobY9Lw/r3oMLZu4r+fAICLHB71C4UBg3+ZTXCFAEvyE8AaF8cASji8FE0adn1ZYPBk1hTLo/Ej3ZBbcX9xmuLptsc3Do/952nGc6Jf3LekvlbgbHmeLucSZf4smpAYQmD7ObWYVbGekUZ/ZghAqNCQhRChZf39xbGt0y/BUR4FKRWeSIxVhagIhjx8RwbLyhHVMZ9VibOPglnufWlUoFLmiix1O9tLC+mrHry8b1zocwJbwThYcP0uYDxm6CTAD3BQYcSSxesyAuOd5nscQXc9lwqgAHIem5fG9yzkRFot3PPEYEZ067w3QmJmCEKi7O9CY1oZ1yqbnQU/vbxfewzmPM6cpZwsAiCbfS4i8LIv5L8byXq6u4T9E9LvFDw4PDxbtAgXZMxpTMyA0rREpqWty9DTGO7Z3k6Z9KaPUMxjFJ+LBAOniDIjQ9Pis3vIRe85duu654ZpRDEYrQN3BnTvuDgAKxdtWLkPEo3bbm6rV6VY9wzZvs7jiRQKfTXtbEQE4tvPyy397+OnVAFN1SKTIAppEr9xIjzP+g4h3PLEcmEWSzlp88uOrgcLAL+WB0sb+UUwBIkQTvkiSbs5+k2o21cqq6kTlMtQYUraOwDl3LOsNu+z08Jpnt4zUnAxKcJht5EB8foR/MnlXDPJx0sfCQyT9CQ10P+orl0fqtUN32aM8MCvoB1bWMX03y/aVx1p/Wk3rZJDLa/e7/q4yeR1/nxkKx8LkOXcQTzkNjpEBgMWsetO97HdXNV03HxWfL1Ni8Ti3GLvrieU3Pbqop9zrcXleCoUPjO8OgkHBQd8QEiKx4MPoYSBkwYeh/SLpsWQQrh98DtEICowGEae9gpUZARM/B2kfohdIbwLXhsLgL7+AEX8RDJtKfMiA1Rve/F135pyA0GEWULvHYto+CGcvfo1vPE5EZaeweePff3TPrSftc4BTqjS5N90qAZgtP0hJIFGgxEmroUscy5VFTz8xVB21GMulofNl8i++5MPtqx5zm65tMQSpABCHOeI44ODOxyC6l4DTkCYns+DFeLYzSowAzrSHn6A5AxgjFMUQRxvNo/bahTH8zQNLe0vFoH+iS6l42G4xURBQ5Aa2VEc48aJlzfQgVnUJmBCoki8ZQdG2G0Nbvn/b9QDgci+3L/kymRcicixr0+jIrxfdX+npcbkX6gIElj/KgeOHQdT2922SpGcQ+ARE2SmQDN23YVlERL47By1oFklwP8rT3rPso80YJ2q4Xq3pprLPqMOXjAGNuwNwOcdKzw/vvoUh+7cTTqeRYXu6NdFgBouvZzpIwZGGbwaA6HHuFcv/veCPm0aG7ClbCs6XGbK4nAPAD+9asOFvfy06DsUWGxGQUazqEN/tYXVAavryTRyXa6TR40E6u0/poW8c74/5aScEYvEr8FkswnRRj8tDKjrPEJpNd7v+nncec+i1Dy59eXC46NhAGWD9DC9jzqGu1hXcXwXE2WijUXebsyq9KE30nE64f2IdRLnmEia5yFQSWfxi8XdZdM9SqVR6+e8v/s+t1wGRy3luZfJl0ob/FmObRob/350LypUej/OA5IKIEfSPIYYO0RsWPmwR0B+s7/cEMEJGCFyAtv1FwfFBi5W3iaFrwHpQXoykcQKif+lo+/GLCCtO0bGtoZEacGq9z0l+g7jo2A9M3gKbgHui7BRGt7zyg7tu+fcTT68MzKk2m9OZaocZ/4pxfhBnCVGAFH1OAOhxDyu931vwx2qj7meIua3Jl8kZ/jPE/73ntr/848WSUwQCFlYgg9s6Rn6EWFwsEIf/EUOvALpI5seJhw3HFu+LEyKFlybGQ2y3o7j1YjE2NFp761EHA8BvH1zaXy55KQoQ7Qtha7OQCUJjiGjz6HDRdiozSBQoeY8qkwAiXIiMPeRhT3Wh4PzjlZff+b2vYD4lOF8m5eJxbjP20NOrv3rDtX29/R7xUNKBQMMNVKwYAoQNGigrKSftHerZ/yE21Imyv2AcDd9tT9K/tUVUXmEGAQOVYsP1ao0GQwW4l19dWsZrJrASF2Cl54f3LACAfzvhNBodsad/NwCmrawRwNWyeePKgcfJqfRcd9+f71u9nCHm1eB8mZTPAV55w283j444to0Reh9LOAv3NIv+FTB/QsxHmq8aKahjwnlgVE+OH51M4v7ZIHJMluzQ3PqbBeJHHe9IQLup0XS36+9561GH/PaBJRsHR4qODaDBoTsZMWM+A0wzLLkruL8qAo+j9Xrdbc7q6UPGpi3u76/DtMeCcfASwJ4Q8v3F78rdAL58CgIAWIjArMt//wvEvJMpXyYd+GMx9uDTq+9YvmxW74AbYRcYsvtB4M77NS5ECZ2PaqhcxLhZjGUrwDfJJrUDmny8QdDj/joePSNACsoS4ptW2wc97i8YCCKoFAoF2xoarROBqU5gqgSwqB8itdcBCZAoek1EBhCXAe5e8O8nnDY9ywDZkwC1DCB6ETFFEClvCAgucaen957HHrlp2UKG6OVJQL5MjoWIiGikXvvCn34jpq9i2zVKIY4/hiVa0x8Nn4iqBYk2KUjLoIrZZrCc6AHGtC1kmUWRkk9ov2AxNlStveWogwHgdw8u6yuXsncAtNcJvFVqACCWAYozrAyAyUxRGYMUTIJUFUkTilMIhLb9ju9cUWs2LGbl1eB8mSThv2NZ/3P7TbctWTjQ0+cSD1JeJpsplDR85BYwuZ9LDYlAriJEMD1ltrUtjFNM3kfoank3ScPXuKNQ/Qv7K6WG61UbDTYeY+pBSnX8F5uwWyQuAxw/HcsALUMCucVXd6uiBBwFnwiPDSIncgqFkZHht337CyO1qse9vCCcL1t38YUfbl2+7Os3/G5g9pwm91gw+DGK4REFcRQJeo4bgBF8FjTEhYEwRcCWIX9ngHg6U0iL6Wewr2YGUSqa3wwLAL97MCwAUNeI/8HcS1FzI3zZ2fX9Wxm4VI1+vxugXq82G7MqvRazJMWmyTvXN0XjNcu5IvVuihTGKSR9AgcE4P68eJQnR4ZUCeaPDSZg6BEVe3pvuPOmb+6212UXXNT0XMeyczOUL1tl4UQWY9Vm4+Lvf2O40aiUSpx8PCcU92cswHyiVmBARBZ4Bb8qEE2FpGBNoIjIHgI/RFJSEOTMAnRD2efiigPWERLzogUdfzlJiJ5jih9SRkkzEEqKK79Lyf0RvkDYUygWbGtwpA48MNdpx5IlzhT/REL2JSwTRwMtO4XRzRuvevDOfz/hNCxXaq47I7oB0PAH8VJS2CGPOuobCvAnACC43Ctu96pv/OEXNy9bZDMrLwbky1ZZiMjjfKReu+QH3xysjfSWS+HcOkV0NWRBiI2yqjhQPBhYyoGjJ0R9irDdqF8T7+u+n67zo+mRbRllZlgsi20ZqZ01f38A+ONDy/rKWSSAFIIJ6iAFTYak7ObE4TCciJzCDY8uKtrOyfsexOu1mTQbADXYYOSXMQENmRx5IHRIhDjUaLzt25fXmk2LWTxvD86XCV8anudY1v/8+cbf3Xtbb6XH5Tyq7oIY8YuIv4DwCNYf4xAbBcFoidGP8n/a8FMqvt+K+5li9BP2V8FsO7QNHuc9pcJx8/ZYuva5fwwOO7ZFpDXeSitAJx0PsLWKwJwIisW7nloJAGcecChzXTbDiUCo3NEo33TRHcYSPF3GiRfL5dHRkbd963KPc5YLhebLxC4e50Xbvm3Fo1+/8bezttne4zyKRUmQIYgjZSYbSvE+j+B+DXSt7QZrbTeydAKny/WwFPuoovkGan9mHk7T9bYb6D1w7o6Pr/vL0GjNsVjrioKh6gCJxCW9pM3UIRlj5PuDkPMlPi8w5pB771MrLzrihJ7Z21bdpq4nYOrw/dPPg/67EKvwBXcZAjJgiJCYe6qEGMiCLoEwanDKPTfcf/t5X/+vkVrNzQvC+TKB1h8R//z4svO+8fma6wEicQgEzZAxDGStWMDN97n8DEW5f7AQGQIiR0YQegxJTi1YGdCXrWeQUc8n0OoxquXI/HomC/2r/bkqlz/aDZ2+UKrOj4aPD4iANrNGq43zDj8QAB5b93xvscjFCQptbz8+Iib3LmhPyITSQB3LGhkavGXF0r5SuVIozhTwB2XHo+TCMeEnuTLEghBCL2XkEjzyerbd/sY7bv7mzb9zLLvhubltypdxT+U5txhruM2LfvA1QigVCkQh0Qdlzk5k1WMleozi6sB6MnlapEQAFbWjW+bVpAn5zfGYqXCqY/2rMwO6C1wQAGNsdm+l3nQXPfVsseAQQce6Eyk1DK0c0IRyMZucY0/vLx6+GwAuOfJEGh5y2IwcvY067CiqiSNq8tLYQ6DoDxquW9xuh6///hcLHnukaDvN3Afky3gDuYge5xd97+tDo6PlQsnjoXgbE3JjXctW1OiOgiBE+JdQzLPlA9NCt0GMkDRQTztmGQSV0TE/73pEgRDJdd2+cuHNR7/hpkXLh0arRZsB6WGfLLYkCz9U/MpEdAKLJ9W27Y2bXr5vzaqzD5zvlCvNacZgyVLVUCYExCNhUO0HBgWtQqloFujpEiGOeu7ZV35swWOPOJad+4B8Gb/Y33+ML/zul3//0L2VcsXjHCDAcvyuIgaQ4P5IyW4gDhobaJTYnYbu+HSjKuUOKKYbrU1aMiJmAEzYveS4YICuaPQTAliItUbz8D3nFmzr3pVrHNtKAXJTOpNR4gmmZyrKRDCNzmk3cX9lZwuW06yOPrD2iaN23Xv2rG2anovJcd1TF/dPnitpNoDhuyz6IqI4WkKx/nHNINIIQkDkQHahSLZ19pUfXfDYIseyvZwUlC/dXiKuwVu+88U/PHTvNrO39TwCjLu+GEF4gzJkPk7tD4dnkbJ/gFBHHiMgfYp6O8hI4DZqQH+WwNMljL5NXF6YlCux5pOQfWZFfpXvqpkogARhLYS5Lj923z0AYNma58qOQx5k276UZEUUIRn396ccBy9lBd1M4PFn5XjEsVS+f+1qAPinw46lkRFneiuDKmEMYuJzMSEQ/5v0MfI6gkwQJ27ZDln2uV/8+E2LH7QY48TzmnC+dNH6W4xtHh258Ltf/uPCe7edPcf1XF+PM1bwFCMVYoGiZGgGg3qmDM5IQ4FV2Ah18A/qo/7MkLkSgGNiOrEQ+ZOpbJBt9q9pd1BMVlzXm1Upn3bovEfXPudybiGDFJdiKGCgOnNKnwGg0IO6dWoAAYZYKNy5+vGhWvXsAw4rlnua06+PCVsIP2k6kIWmaCFlFi4cE8phDOScgAEC59yyHbDts6786Llf+TQnICDXy3vE8mWsS91tWozdtnzZXpe+5/olD88emNP0vPD2w9iCAiIySfwZxSmOERM0xIMxAdJjK/Bf82BRQCPNZvqlD5Jhfwy7U9uYfhryLfOKwpeP/xy82849xcJ9K9dsGRm1bdYSrdIiYNkaGzQ7P9EOgIjKtsNHhn6x8O7j9th31sDsAAWa5ovI8VdCeDl0AtR3oUBI2cJISQVF7Aj8qJ+xYl//9ffddv5XPw3IbCvvE86XMT2tnKhoO39+fOl5X//cllqtv1zhxKOBg4JcPAJjApSPMbgTQ6DCc+7n/REWZEiapZBfA7WSqU6QQRsnZtCz4L9pQTu0Df3ryfuSA2LY9Lzj9t8DAP689In+SrkD8DZrrwDqxYjYePD907/LiTzLvu7xRwDgnYcdR6OjjsWmD+7fQa8AKCq0DFHg/EDYK4AAVtgKwOQJwwHfjhGgx3lpzrY3Pnj3qZd94M4Vy/I+4XzpGPZBRE70pT/++sLvfgnQCjk/CMgwaOEJzHwoABRy+f1WAEIkK+b4kzC3NoxoJAl7qem1FdMfzIr5BtxfwkkCQXy/ozZqAtDN9U1H+SnDyzCbt9nksyqVMw6d9+ja5zZuHilYlm7/IVmxSAqMtvZPW70PQESBWLF435qVQ7Xq2QfMn54okCZ+MOW3ol66TPhhSuLMpNSBoTo5IKweu55bmjX79scWn3b5B29a/BBjjHOepwL5kn1xPc8H/d/2nS995qofAmHBcThxQN/yBwpWohnBKGRnICcHUcxNodkXawGYoMChEJyq0GrGqN/0IDIAMdhPwcrFx9GAsWCKVKRYtdBaZIthvdF8w247VYqF+1asGa7WbMZ0CqCICSlnBqitDUD7Zdyt4ACIqGQ73sjQz0MUqDH9hOEQjegdSLMeEzBRcvZ1aPeZAhmJ2FHUcePf5szlbqmvHx3nrCs/es5XPk2IFrOarptXhvOlZeDPObct68+PL93r0ndfv2ThnO1fBQjkt3tFxV0R+QmwHgYMIapi+ncsC2/goFglEBzULsjEs6I+Q7Jefxq+r/4t6vRtPUCmbWlpmWCfIG+bLQQ2Pe/YeXsAwG3LnuivGCbAGEL6bjWmbR0Gjo8C3bh8CQC8Y/6xMDoyDTvCUBsPKNG/2rQiFglQNPTB5RIsfvwEooAIxQpCLveIsUJv7w0P3HHa5y69c8VSx7YR0fW83Anki+ap5NyXdwbEK//wqwu/86VNo6N95Yrr8VCTKtJz9hF/y485UJAtCUvD4V1KGCBGYUDvC0CLCbAM96vknzjqbzPelz2Hkb/PDEawTdyfsnce+Ges6XoDlfLp8+et2vDCy1uGHdvSYueS8xMqySBrFnX8sqyD90rNf7qD+yvfJQC7UFjzl3Unzztk31e/7ppF9/DIAUwf3B9TNYJkrqfoHnwBRYUSGo0IIgzlFuUeekB5phhG0qGFSs+a9Wt/9fC9QLDfzrv0lsro07pnkBprvrRIyl3ObctCxNsfX/qBn3zvf2+9rliuOHaBc/Kje4z+jyEA82EIDOY5+gpAjAHz/4WMxXB/VCEI/hbELCymYCIiJLBpWRdInAwMuvc6jJ752HcUZJFgLklqsdFvk0y4vxCbiR2bJGPu5u1YjFXrzaP23u3Mw/e/4pqb1v9tYyVS1EC1FsLEaodoQyNHlaFdQFq2bg3AX2zG0POuf3zRkbvu1d8/u+E2pzkXqMVQGpnCGxJ+MNkHwGQyqESjYFE1OHwDfkmgODCLAD73s+/t9YGLP3/tzzwiv1cgbxnLTb/reYjoWNZdKx4744ufPvPL//XnFcvmbLuDHz2Ewb7I+vHBRhZb5tDch+Newts4tuEgDngRCgZK4K9035IijpIl6ld0QJMCn5pfSu2w9c+TJLyMHWUMQlzKEGuN5jH77V5vuo+ve76nWJDHuyKARgapxYzijiQrdBmAFsWGlp9nWUfg3BJ4trXu5b9/9ORzmp533/IldrHoK40YjOZkmPAFne8baJvCMNEHoP5u2D9PcbZBCefhZwyU7C8L7iLinAFzKpWh2ug9D93z8Nond5g1Z7dXv44h+mM9wsgjX2YW1m8xxhh7ZXjo2zf98T9++v1Vz6/v7e0rFQqux4Ogn4XBvk9OY8yne4af+KS1EPNhGKrC+TgQgyikZaJOEBP4oWKVGCHZ0YRygRhQh6hCNHUMMPm5Bi5HSf7YtE1xK5jcH0GgUbXA6voobanpejvM7v/MO868edGK25au6i0XuT/yT2OixEkK4vAcEexIZiRZ3090J3DsAIAKtv3Kpo2Lnl3zoZPOwnJP3ZvupWDFlYO2M0DsFhYrBExNAhjKMwNQSA6ESC1cgRA8zm3LKm3/qtseW/ymyz902uc++OdlDyOin/u7nufxvH94RoT8BGAxZlvWK8NDX/rjrw/46Ps/c81PCHFW/wAReUQx0x8hBhAi8fZYjIRF/cC+xUeQ7kCM+EKxjBUmZOLEh4ECdEOtDaQ9SRjJyaXWCRASOustN4uRUkU7XcGpKIDN2OBI9fRD55ULzoMr1zgWA+ImCr9YVYauFH7l59vWzCUft6hf2biFrOo2PnXd1Xd96IqT9jngz48tYpUej/jUjvqTZQ+iRDgh+kFxZQZI8bCwoPxDGAT9fqTPgCgYRcrDFX30Hy0gP1HlwIRBTEHZINhA03Od3l4CuvXRh299bNGphx597D4HvO/ks7btG/B/2McEWJ4TTC+773FuWZbv7wHg9seX3rvy8WsevGfDi8+Xenpnz5rtEXmchEku0ZAKhiHAGJekQp8AvgpcwARF9AnKFGyDiWoLBLEsBAhRf1AVRkZCVkAxSmSei4uR3cd4GkqwjjICNypX+x8mZvOi7ItQNS2ZZvNq1knMKwbu8b5S8fj991yx7vn7lj/dXylxTtoshIJagrifMe6fYd9af25vrQwAAFwiVq48uHZ1tdk4e/9Db33kPtbTO80ZKvFdEdp33+L7fgKFGm/kHoIZSyQ3fFBs1hkGPsC/jxkAMUACxZMGOSYiIyJOAIW+Pu7RrY/cf+sDd373pt//87EnH3fg/CP33Le3XIk8gW8s8mXqWXwAIOJEnLhj2ZHd/9vmTVffd+d9q5cvWPqw23TLPT2zZ8/xOLmcB0iOjNczCFNMFlanoqQgbkwJTTaLGPyiKHQUzDMBFJFQk3BoOkZkBzSbJIEOoZ/oq5mnahgklg4rgXH91rGlMV5l2Gh62/T3zZu74w9uuNvjnFnIPVICc9MPYauYU/4KaT6XMyV764YlJcuuD27+2UN3XnL4CZ+78dcbR4ZsyyaYCSgECsG+CATJSCAj4IFgNCJREBb5LCAKble/cBL4A5LFpUnzKBHz4yWPCIAKvX0I8Lctm770qx9/6frfvHrOtu86+qTjD5p/5F7zekvl3JJOlQDff8OJ/HKiY1mAaCFawAK7f/8d9z6x/KEnVr4yPAiW1Vfp8bvEXc4DvJ6EAD0SRI7RHghZBjGEL6A6Yg9j9JkU68tQfxTkEKKG+plqgglM2hHJlTGDkj5Kp1K7ZVPyn8lWiU09DOtN9y3HHQIAtwfoP8eMTgUzoTptLfbWvXEDWYjli//9uNMuOuz4b9/0G2fW7IY3/YYEUKonkG87FPKDCN4RQ34KZeCIgDB4g2FWyPw3PMgM/HkdFN0+FK7gP0joE4Fs27a33d513Rc3bfzyr3/y5et/s93ArP84482fOP+dRduZWufb45wTF31p1qdzCuaTBOBYVmRDLcQoZRscGX74macWrl7x2F/W37vi0U3DQ8Dscqk0q38WAXice/4Yd9/oE8SyzXFUH7ExRUPvs9TCBpSA2S+o/cQCoHLAj2pBV6kEJDBHbT2WdME9JTCc0GeRBOubrnq4EUMRWPkowQZKeaOkLJ7r9ZcLbzv+0Cc2vPCPzYMFx065SdHw38x3cOt72x5vtk86du8RFSo9tz/+8IPrnjz/4CO+devvmpxaRwKTHPdvEWMI95CYnQZ2Pob+Y/cQGHcfCaLQGUhfU40dWYAcCIHxkMMWfit4z5A4saCQQEBNzwUE23HsbbbzPO8fmzZ+7pc/vvTMtxRth8QwbXIvPmxlwcyaNDc4MkyIDHHR2ifvX/lYqVxe+NTqh1YvH3Xd6uAWKFVKxcJA/2wg4EHm5wP3gUlXBoHEnE4WTB0KDH3M/Al7ggkEBdCIg8PE6UUgNSgCCJh+6DJCWSsVpw5rXyRg/aLpJ8FSEKqGkgKrGxdONTg4CdtBSGUZRY9tEotHMctJmocwp7cYDtXrR+yza9FxfnTTvc0mLzvMI0IZ9zdtx4z7G8wPQdqxTIYMAAAcxpqe98dHF37zgneffODhty9fXCr3TH9+ehSwo+gM5AFh0h8oLAiHyJG4WlAmJhC3SAiMAFiQBEBA7BZ2goWoEkUxEAE1PY8Bou28Zs62bOp0aBMRAdiWdceKpQ+sWGqXylyfV2kzsHYunBqCt8r/qN2oLSpspkcT6BG3gC1a++SDTzxWKJY4waaR4ebwIDALnEKxULKYNbDt9sQ5J3A5D8Z2+ZghCydzhVY46Nby60hBTZfF0Xo42iWuBJDA/ZdIPmHGQAp1JRkyCVQX9VyK8AspYAzGiTAoG0IBIkJzII9E6deiA1gGW11hTuDY9r+ceXy92Vzx7POVYoETGesW+jSljdtTLmLr19n6DqDJOVZ6rn74ni+d80/n7n/o7YsfYJXeaahbFtGBjM5ANt9a24IIQEiMkAvzJMMygFDpDd5T9DQISRUHIWmInjsKyxIISBZazcFN73rzRb2lUtNzHcue5GeXEzFEj3tX/v7qK6+7prnpFbAttcSCukR+TH0eBgegrEOtnuCkocfk5wxMJsspFopFGhkGQMe2y9tsD6GSMwA0yUNBnzk4ZBaSNUlmlfuZQaQyGwMzFGQDkRItRVrOoE4qBaESIDHhMSD9iL9IqlB05DXRAPInPSq2eRnTAAqZo9d6oxlRRgLGsNH0tu3v2Xfn11x9x8Lham1WpcfjPHmtTXYfs9yfbdYGtv6DTURFp/CPl1/61p03XHrCmZ+94debRocd25mGhHTFB6QzgkAxzhhyRhHQ9wHCnwLsCNVif9QdxoUsARUrKPwMSQW6SqmMUwEidz2PMfQ4nf/1z954983OtjuUtt8hyG3EpgrNY4wJRK5luGV4+k2hF+k/R0OqbsINDTQ+QkDOiVPAoCQCl3tiJC5Y/xDlZgIYL8kxRLwdFvwMstCGM6EmHHVyRdJvcSaByhxgEfgXc02M+aCIaAK+9dmAIVTHxD/JHNFr+mexNcjeDguIpOuFYDEcrdf/9czja43mtXcvKhUKnHg67g/ZZsFnum0zOYAJwf2T63icoNzzrbtu+tSbLvjIG8+57A//ZxUKLqcpjvu3002tJAAoMz4xNv0hjk9IocK5D+5DSCSNNsIighAEbQHxOjxIBcKvIyJxCsmjhAwBaLA6Ovmtv8c927I4wbnf+NRND91Zec2OjWaz6fMIUIBNMWFM0gMMYgYLnSH8I8PQQBNui6nrBJhQKg8dQ+QDJaEFIYbHoP6PTOozDAZ7sYBvHvsCELugUNTjIUGxxlfFEZRL4u9TXNPFaBa80LUatqYIJYHIZZOkl4sCjpboA5ACHoi1ceLfja2qwK9DscSGLTj1qlE2XEdjTwAgIjSa3mu3mX3h8fNvevjxv/5j83az+jyXpCnEepem2IJWv5ulJ0DKKycHeluw7aEtmx9+ds2lJ5xhl3vr/sy5aQkEmeJQBKkvHUW5fyZhnOF8GBQyd2EsDMpj5UHoB4a4YTjo7xFmeLAA/kVkTc8r9Q+cuN9BEEg7TtKl6XkWs+5c9eipV3zopofvKc7Ztt5sCvJfLBZMjWVT5VfcNc0AxRcYdf3EE5vyCvmU0ifi78afs5BqibJMJQPGormL4RGFKzPhuKKm3FhsLfyQIQZkHgZRwTbQdcBQuC3S4A/F/WMxWobRzwU8IRbUhBkikhD7C/OBQZwTLLB9QqIRxhZc0fnRKtxQMuRX2nGZXu9BOw5RHqGryycwIRCdkhm0VNwEAIux4Wrt1EPnOba1cOXaYsEhkmfzovT4ps4q0HcmdyQFNGnIEhZadbfxmRt+3VMsHbHL3tSo2dO1DRUzULk0qQxTwU7RBzCMR8SIWiHiJzGbW3Ab4phWDBN9hq7n9fTPOmG/g8EXfpyUS91tOpa1YPniN135odtXLC4OzHY9T1LMjmy0pJzBQLGnjEmPXdKyY0evFkZfFGr094Whb/EDvR0meQKMB3ABA9mlsVD+T7DUfs3Wt/6RQIj4u/6vWCyCiYBZ4c4ELE9kgrBzvBHhNvbvjcjZgDRuUXoPwRjIFti1OvRdorehTvgMDfPY0TBAOJgh3HKoAOphIxVoUhV/9dxRInIs69j991jzl5fuW/5UX7nIObVvuVuvmlAubfGlyVLcc7lX6Om9a+XiB5958hvnX3zIFUs8mDGiNBE4G9H8lT+h8DhIBCEGQEhEGHYDsPCR8XF/YAAcMO4mE7ALv2Wfh/+igGnqo0UMXc8dqVVn9fROwhPmE36KtnPL44+c+9VPgu0Uyz2B9Y9TZ5KI5jE4JgadUeLNEuUzTKUjU5CWtbyykAEqJNTgvgRxGZXE7tkQJAx6RFhsGUjEDAQABoNEDgWrFRE3hYkuKFkRiAdQh+E9i5mbwZmM44uwyiVlpvGBMVRqXiJAJEXs8alPq42gfNlE68sS2JzEGsIMNhX16L9aPYDWPQEEYDEcHKkdud9u8+bu+MHv/4pZTCjJ6HF/LeyjiyMTaCO1Vyewtxbun8TWHcaanvvHxxZ984JLTj7g8NtXPFKq9MZ80OmE+yudX/rvkqYxBcOhSIQxr9+33kymAIWWAbgfoxHwEPcHQXmCo2r1wnkdxULRYpNRByIk/PAr/3T1F2/8tWsx23Fc7kkykhL/RDbEiAKAau7gYa1Ne1rSRhqWEZJg2rX3GMkYPoay70iCbQ2r9izE2UOvFpd6Y3fBCCmuDGA4Gtf/iJgo1hwcdojpx/9F4X8UEXpYKK8T1nNjgk8kBBRGLQzDGgOLdHgCvxQXaSK9oEgIOq4NiIPiY7E4MkT8sn6OQNIXuPwitk6SWmdUUWjBoycCfU+AoOnol+0Iio7z3tOPrTaaTzz7155CATgwEuSuwUhdxRbNZah4AczQKyAeyyTK7gM+6KK7627znHmHQqMxnSeWaOeQStq0qDJYMIzIQIYwowdQUNyVxwsLYZ0IiQAk4BEAANuyoDbyvpPO6C2XmpNMotX1PADwOD//25d97qrvEoDlFDhRCJtEuEfYtKTBYUDC+lkIATEwwz5KeSD83BJeKnrDwGJgsSxQEopzU6Lti6iwv00msGyYAOMgA0tQfg0gIH9nIK4K+ABfMLAFARljgAyjSkOIILHIH0RV3XgSbTS7BUCRgIiEOxExQFrCpgFU26RAkImQ7JwJ8U/D6A1RfDwVANPqB4o1baUSKgyPN80PQEnCFBFc19umr2efnV/7x/uWDI/WbGZF+pCGekN72FCWyV+m7U0iByDwQW9871Enzdl2h1qzMX0FKTHTH5PjGVCuB7D4PYr1XiaPjZRKysJYeWUkvSAVXimUsMPC0ngtPuEHAM/99mU3PnRX+VU7+trBQWkzMGfRRCkmQ96y82NJXD6wmMHLVPsV/UR6ASDpPMQfEp2HhMvHG0dAkCdrCfUAYYNqbUMU7o+Ga7F4ryyf4BlN8WVx+Tf6XQz3MJz0K7hPCEbDM5aYqSWQeEJ+UbKaiUniJ2IS8QfD2BblSdGpRYvSoJlAdSMQFNtNwnTRhoSF9f9lW2y01rjg2EOarvfbuxeVCwUirnALWmheZzqSFt7A5FImV33P45xVer5xx3U2sz76xnP56IjFpm9PP5rqUCi9T3IaBOXdqBoc+4AkL0gKJ6OoHwQKkMAL8mkgxAdrk4sDGhB+nnjs1C995KZF95bmbNvwmgF5KebwhEdkQSKCThhZxfgik+w1s2JbbEH8Mkb0pgmtihMCXXGYSRkMMmAMUXZgVsQXCjIbtHyBfhZVfYFhmHOw0K4wP8aPov5osKM8PC7W9mHx5EYhiPX9RTTXUWzfFWA3wY4xQViO5I5f1fqr2YBUPzAWYDEsSKOpcItCpmIaIGsOs3UZhr4ujGie1YVQb7o7zO5/+0mH/+6eR156ZbBYsJXG//S5vrqps1lfWXyEbY49JwL31yQBheIrm17+6u1/+shJZ3/jrus3V0dsyyai6YD7Z/EBGphOlgiVbh8K4WYWo/uRaGhUH+Dk47BxlxkXpghIU9gIwGp4vNQ3cOK+k4gDWnebRdtZsHzJWV//pOc1S7NmuwE2hQk0DGRarfAsko5bR3L+L01bw0QgqmjMGXB8ww2KcWWGUKi+oMiOIYwwfwkyoRjPRlIY50zosUKMy0Qh4E+CGhsLoH2FJOkTfuKzGdwtgIzJtjvkChNLttghEAMWDayOewvCfUYEJEQB4UdgSGpdBBOa+ACqVo6oiY8QDMhQcHypxhB9HtZGlPkBGsxdnBNAoGURpOvvW4xtGa2997TjPc6vvfuR3nKJc4q/QkIdg7Al1m/sVzD0iEgFYZrEfQBSEuBxKJW/fc/NRdv5yEnn8OrodE4CAIzj5gFVZEYdH6YMCop7BVAkfSqsQakhQAMQIYLLvZ7+WSfuc+BkcAC+pEHRdm5Zvvicb3wKHbvUN+ByLwhd4+MSMwBhaJomiJaRGT9qtkKcxErB7iHGTOLKQYLcmUYhjVEaGQJiYj0gSGsYqlUHlnzPkLGAvBti9OEQRwZWMK89mN/Cgk/EnQmF3fy4nsVJYRj4g8ABChmlQtVXmNmOAv8oFIwGmbqpMu/D25dSEH+WjJcxpV1WjfpN0bomKE7uXyLKyzJNTPxCo+nuMKf/LccfesvDy1/auKXk2EBxCYHJuULnZP4saBBqDxAmncaLPypyaHDzwmefuvS4M755Z5QEQL7Ed5Z4Olj4Tz8PCDBYolhiiAHyMLoU/wkh74RiSQkAQOZ67ki9OlDZyhzQmPBz3TVfvPla17Icu+ByDoxFjBnJC0IIbYGW+ROCE3q1FWyVEVJa1mj6gGTqrS46UwFy7cxnStgilFudgaEoui+0WIUeAgNmS+hjMA67hSAjgm2swHQwgrDUhFpgHsOhRRBrw5FaXE22omLMpZGuViRVbsZHdXUCSR7DVOBtmWzrViBUNUMyYfWWxQZHq+869WjHth5etbbo2ERS9iANC6YuWf4MelNmFtDkKPhZzKo3G5+84Vc9xeKlx585/ZOALPUAJYRCGfqIqzxMaG+PYn+hzCsi/mKsJzKIgEqFooVbmQMaEH6In//dyz939f8Agl1wOHChuohxHsBQqvpKEbpQCxUzIZbsC9OF8Bmbwpip8BvtCdMwhaTiMIIlUYKEnmSUNpjkIzELGKLFAC0Ih/f6gT0DRIaMBSM+/YwBmZRHxn2/UfGAsTjBZKIMJ8qUzLg0oFr/FrG/AvpnHM+rgc7lNQmNhV5D1J/2i6TAbWl7qBSD/PB/9sBbjp//xPq/PrBiTW+pSJzA0OXLVCrQOL7kDKDdmcDdxv2T33W5V+jtvX/1owufXfPRk87+7j03B0mAvrI/1XB/03fTh2HEYkEUN45FwwBQiXuCT5CIfDF3IogHCZCkPcRCqTifA8qs5lD1vWe/o6dcanqes5VGQvrz6wnonO9cftPDd1de9dqm6xJRgnCCico5SqLxEcbgJwGxdUqQPzI2bRnuGQnXVlQ8AUIJVhH3N3C0kUnteiBY2iSWTRi2aWMgEqhwugS7zYjCKr9QBBVonhAycSL9n1gnB4PtI6KvkiSLq4blJT9diCT+KXIfCu6PGCdUqKZglJh5a9D3l8oGOk1/1OLjKHxOifNv1PyR38e3m34di1mDo7VLTjmmVHB+evN9gW6GPNY1PBZSMgBpn7Pg/mC4l0zvjTWASUP5swAJ4JM3/qpSCJMAawaM+MBW7UXJwqYEFAgaOME6DBlIIX9sIFjM7Quh3nA1qhRLW1EHtOl5FmN3rn78TV/5+E2P3Feas03DbZIY14eQt0T1iXgyIhM0JuyH4a0lrKMK8pjyADGETzJH5Sie+fF48ArgdWYhs/TNBIIiBYL0eRitW6iVlIjTCyvE+sPuB4yKCSGtCCShiIjyL0H//klhLNyEWDqS2DooyjtLzSiqqipLNFQr5ltL8xdjfCaHrizhgbWBP2ZW+U/q+SSlhlBREGrFjw7R/4G3nHDoE+v/uvjJZ/vKBQpGPxIDYsHRxZXo5MbHrvOjz2smeQ0gSP85L1QqYRJw1nfvuWlzLaIDzSR8H7TN4Cg0Dso0HpK3EzcjgiImKg0hYNHwAEBE4LQVOaAB4WfFkrO+8WmPu6WBWWHJFxKdDRDJDOi652TMWnSuDA2gMupDI6TWAr1ZNOLFzyW2htB+LGZyMQuFyYF/hB+TuAJZ0oQs/xCC/ycFa0mAh9HJYiEjJe64RVWMJB7jRdHwAARJewMVBoHYkk3inS1E5cnB6Aa5hfDbhDpAH8kI+GivmHQXkCoOHUibZrfACBZjg/XRS049ulRwfnrLvSjk3ZkQkTbh/UwBpeGenLxhtQVIFCQBHzj+jBlRCTBdZ1TsGiQQVBAo2+IYPpCnNYFQKgCpVTh83+Beqa//xL0PgAmnatenNwAAW7ZJREFUAEWEnwUrFp/zrc+g45R6B1ziUtzK5MDZ5/CI//QTBUsI20WVNJZo2Y3DdoibA6w25d4YmqP7OLcIswGhd0Fo10IU/6lmJCgkH0FmEEh1hsyfqJmYMbE9AqP0Tmo1iJlGoSBoqCcYR+1RM4HatSxbfxSsv2httdxKjcJzEnhO8m2S/PqURgFt/UCJ7ZOonu5X/EZDwuQGDX28/r3QcN1XzR548/GHPrH+r0uefLa3XCJO5lRjTAG9seM324btrcL3z/Jdl1Ohp3L/6kcXrn/6kyef99/33ZyhJ2Cq4f7676JmmIUU1AufivU2EkOqcEgAUEwK8vk/QcMAA879pq+wbICI0HTd/v5ZE+8AOOeMMY/zK2/45Rdv+a3HLNuxXfI0HbkAQiObENiiGN2zkHMvdjtHk3ZAcpnSGSVdPM8Mtw8K+RjqL2lSgx7kIoQP+0vGEBW+eajhQ3I9IEzxIg6OaHVDmSAkECOAsK4L4M/gDWQEBSHnqC0hGMsl9YhHsTeLZgWTvz6L5/diOJ1Aj7mr1QmIqlqEUqgu8PTVinGgwyMq+Kh1BakGQOp2FA190+cKXt8Kf4+5/xefHKD/wFEe7oqGeyMDvm8aFgQZcH/D9id1TO2r0378up/bjH1whtCBtFF/0rRgstwFCVEHEeAUFYTkFmKQwy2GSDRSr01wyde3/uf/z+c/d833AdEqOBwIGAJaUh9vkt2vYPSi4IEC2Uuy68zA6rF8Ik0LLhBryfc3pQIif59hrGKhNAaDXGMQvy5McQn5+/E4gChf8LcfVQX8FAGCdCHQBWKBsn8c7EMI/UOg8xyQ/8X2EbmUi6gR+dE5SVBAKEC5nhURexRlbpUPoUoyKNmAGg6ndAKrnycQeZMuP6r6c2KJotF0Xz1n4G0nHbbkyWcffWp9b6XIOaFhmtgYXiZmf3vLpLanLuelnt4Hli/+2p3Xf/rk8+fM2a4+ndWBOs0FtQRpsY9fwsZRCT/lcdsIyEYa9YmsAHucW4xtGh059/tfuPHhuys7vIaCAI/JlWpDY5fKBxWRoqTugmJSdWNepHkAoG/4YiZBoc4chgJMtYKbWKixw0LWkIxEoTjkJ3J+EB1XNEYC4qk1oQJQXCMQTb+KW4hjAMSSrs76o05AWYeA6NW7Y2NJarEXDbB+YrgMJL6FanGGMOUrII9i0Q0GCMoeFhup1t5ywnyLsS/87E+2w5BIlpCLX9kwnfbgoEzbFF6TPaB2Pc/qH/jGndcDwEdPPIdqVXvmJAGgIyor9QClyKV0P0mrMQ13SB7fwRiDRv2EvQ8oOk4sxD2ei0/4WbByye4fveimZQsLs7dpuC4h01tYraybyApVjX4ysjZbZEtrnVlqGSAF90fzKDGNGmjrYgMmjpcx9Fn/IcNfJREpditu62VxyE/iYHcN0C/YfYzdQYAPosznQR3BRul1JRNezxImi0GiUC1b/mTUr/2n9HygshqhIdkGszVOQXmbrrvDnIG3njD/t3cv2jw0UnJsEnRDM1vuMcWDbWUGtiac3Hq4f9KoEVDBcV7Z9I+v3Xn9x08658o//6HWqDu2w2OAcHrg/in7qS0IiP+SiUDBmN/ohyjS/wl44pRsbfVhYM4Yg2bjxD33L9qOb5rHO/Z3LOuWlUvO+dZnXQalSsUlHjSgKkp2UsQKEmkVlHoAxLOrQKkT6MSAMP3mJ+V6qbiqqGavXScFz/UPiyeVDCghBBjbcwoQcAF5YTHagRTp/gvNWgJ7J+htYuF+hn3RDFHVzU/mjST0DJAUQWAk058N9w9GH0GsHCrej3EfgH/NFaw8GotACawfE/o8JDCc4utCSMIBG+YAp2P9yafRttgrW4bffdqxgPj7uxb1lIrkcbGKjGnbyaLpn5wXTWm1ATJoUtEUqQHEAHG555t33+hy7/f//BHyPJppIJBGLyiJrIpvMMF9lAk/UhUBZdYFDtbHnQPqE34sxm567OHzvn0ZWVaxWAoIP6J+pwY2AQn3j5k/IHP2tTKo5qbfSEEoDI7DV4CyxxXosY+KVEb2SfgPigMCZCFoFozuAhCk+QVF/qD3O6T6gKCJHQn6y7Y5HkYptPQK87wENywQP+XqEsqzxOJPxXvP1BMshvkGzF0ZCYmIeiK/DtgRyxZxSBlF/WkReWpULnP2w9oRY8MjtSP32/3Nx8//zR0L//HKYMmx/fo2A6lmgIb+gxRmUfgi9dWRAmiqGujkW4io6DgbX/7bV++84bI3XXDMnvPuf+rxUrnHnRCMYnK5ASLZB5CxS8DwrbApAKP5X7K0JSJjlUJpXI+Dcw6InOj8733h+iUPFEply7I84mFROoGfAOoVrZQMQFMQZOK5QoX8roDNWTM5FpumtAwy5A6lcv/DpmxMK+9IaiABjiKo+kDMB2Ms7h2IzmGUHQb+QZFHRaGtBHXZp5xrRpQWNMgGIMiFgLgVG0x4fdKaQ9RenDgfpDP9BnUnJZlDZY+0e5FlTodhHU7wz2cdb1nsT/cs6SmXOCdIjL00ChmbEIg2G59ajFwGVZJqknYCJ5OAQm/f1xb8dvGGtV8/+5/I9byZKQ6XUgDH5LOqGDtM8KiVEbJYdRsDc7Z/31GnAMA41Vp8wg/51n/hXcXeXrIYB5JCfkwoa2JIB2Kytr6ypsTHZrHOJUbFUkirwWLrl5wNCC/jcHAtcSOau5JaWmBikU6AESIufyTeH4l1MibM5RIqvCye8iWI9odjJwWEBqXiAcjan8IOaMazJ8uyqq01iPBpwn8mCwqF+0CgbdIFoxcRAn/QNQK3FzibjKRlsaHh6uH77rbP6197xVXXbR4aKTgWAGXU5Gmjx6ydGnGW9WyzBM1Ww/2T/yAC27JHqoOfvPlXd/77Zecedvx1yx4slStqoXL64P4p65DgyZkmQpC6f/2/RzzzsO+XIjhZAF99FrNtlRxn/By5T/i5+P++cdOiu8vbbNv0vJCKHhpxCKdT+dULFk23lfP8QLYsEs4nYQBIoh7gH53PVU95+BC1cZdJj0XSq8EMuL+M+ZqjwmjUsxj8k6BNzzC6qiTY4nAofGzO/WCdoQCvY9AvEsE0KODgpOD+qPDrA+YIyVg5JYYYQ2vcHwy4P/N/T+DdM7GWQMKse0RFt0eVdSVBIyieMBBOXGjvGonbFGpohIjguVQpFt91+jFPPffinYtXzO6pcI/U6wLqNZWSu3bn+pIm1st474m/ZU+JDAAAXO4Ve/vuXrXsofVP/endH9nm6ZWba6MzQhyiZToa2XpMigwrGJEvGAYUzgsJCsjRSshG6vVx4v/40nILVi296Idf2jg6Upi1TZN7ccjMRBl6jAcgSwx0QZc/7lYNiIlyExEm0F9BxkBV/0INRGPMpQ3yEpQpKTcssWBc5J8VnjmSGtYFAgyEwvcQSdBvIJBq1AQq5TcZN4tT60HwIYGotHHSTVJMW4VoSML9xS0wJSCX71fttAC1BGaYL4UqBBPjZZgBgJElIowhts1w09DIv537xj13evUnv//rgmUhZoN3ssR+XYeJaHIPhEl/ShDxE9df43repcefOeMooW0CgKrBwhaOhDGEZv2EPfcbDw5oRPg5+9uf3VivlsoVTpSQY5PLtsDi7i0mi6DFM23CSDCeWyuUcZWHn4lq2AKwEwfHMpE05RXGn0pBt9VLgJJAoZCCNMMn2A3tgGKmkgIYgBWaTkwURlkcuMsFf0zKj8U9I4oMOUO9UUOpYCzfUsnxCbJcgS4BE+XkUEb3UQsyaU0yCB0DKkRFUtKhm+KbZTa8cDWo6bk7zBm44IT5S55c9+ia9ZVS0ePUNhZjBBTiki+ILzMq1OKnplYfgJwE8FJP7wMrFn/t7hs+/cZzy70D9WaDzbi+MEybQ4LKNESMg19IdgCImySGMQeUE3Wr4S4m/Dy+6Lzvfo4sq1gsu0ACgg8a0N/X80EIZHkgMZYdfdZ72OsUQAXxPNrgSOOGAEjMdhdtKyQMbuqDlaBoiMydFl1mmDLjVZ4ZEO5QbKqjbl6FRyS+QfVNQFdFZdfVUjgm8PN4EBiALhLXA+PpfH80mESmkZojkEn0afo/6j6hrnuX0k2iKYhKaQiwLWvL4Oj5xx1qMfaln13nWBa2KNaZqwutHEa7jWIZawBdwu7HBe9Wt+lybg/M+tbdN376jef9/t0fOf17l7Meewbg/kKuZ4IdtOpWkXYQi6CeCO4I+wNExJzhYK3aRWcVE35+cEVI+LE94AKgj5ohl0yg9IBovsNA3kdeETVeDUHtTwJh3i8mwQvUXlkjliqJmCXXp8QPaN6jhrud5CdFn5JYh1DsS3zxiJDC1UjoM4h0ikjQF4r58iih8FKAG3LMwy0giZMEmIgvCxYfk7g/pOL+CFF9IL6WKK6W7C3wb2ppBkPMptJh32Ti4Gfh+ysZUQSsWoxtGaoevt/ub3vjEdfesXDz0Ojsvh7P43FpJf23kvWAxHNt1PNpWztIP9NsikEoRGRb9sbBTef97Jun7X3guYcc06xVZ5JAUGZgB9J8FYLCpIwiSFYpFrsI+wSEnx9ccf3Ddxd7+siygpFeUfNtREcRFR38wJ8JU3CFRMEfaxUqIgghPEvM3UVZ6IIlmTZKKA369l2TCovyofb7iAqvv4Xou26T0gRelBVumDAFV9GCFdeJCkIyzIFqa7mG149J+AMMU9RFzB3TdG9E+r8MaMRK1GhA+Q2NvmR6JFLGhKEZ/Uc1nFC5RQzR41QuOP9yzolrn3/pmgUP9PeUOefKEMq0MBxbJxwdAgQt+hjEx2CqLR7nhVLlusX3Prh+zZ/e/ZE5fQOu585sgaD02zhDbQkBAavN5sCc7d53xMnQDQ5oQPipjpz7gytvXHRvec62nj8QT2zggkSHF4CAWcvtvgHxUW4GBmHIiZQ0hC4B5LnBpoejrXl6xr9S+kMf2D7SyQ+36BqLLDyS0gkhjtBFndIwqvC2rxqBsiVHqcmKNAg+gor1K/3SqXVz1OH+KI0KQ+1ANUhpy1LzN43evibBMbgvTP1r8octxoZHaxedevQeO736JzfcXW00bMs8j749664PJrrnJaZsBuAvFiKz7U/ecI3LvQ8cd4Y7tMW2LJjhSwrUCpDUQNEkiAiWZZXsLnBAm55rMbZg1dLdP3HJTY8tLMye0/RcSaANUMP6t5j0T8CYuR8MqAKRwK4WNqNGXybA2qAo80BaU272mDxptSGT8k/E/ZcTA01SoAxrF/R5Yg0bkOANVDU3Kfw5kCb2yiFtUiNHRKNEKUHUpqAy3ElJGAvNuL/ME4Vk7G8a4GU04PoR8Oqs3RQriqnPVkRhYgiNZnNOf+X84w9d+uS6x9esH+gpcY9am/QxV/+6Kh2UVQtoa+L+mmow8VJP7wMrH/nKXTd87pQ33/7U8gfXLC/39Lvcm4a4v7hNSkWE4re64gDJXFEUJuX6QRhjI40ucEA9zh3LvmXVsnP++3MuQqnS4xIP1CtBkJ8EiAEfaSp9yIcJKoMMleY1jZgdasrgaj2cQMv81vL3UcZYhfOP2jnApK0HaN6jpmaAUV0h0UKmzFaUPxew45jgT/H+I4E0CCDG60Gx5ijh1BRqHGGqnn5s8VFiHUj6/iadnwTuL7UCoKT5I9dO5NnL6rEQABBL4uMkawQZ5gcovwUkbjnGphgQAtYbzS+8980Fx/7yVdfblk2eeWYAdqTzY6wzqetDFn0hg8mZqui567mlWdt8ecFvlj6/7lvnXFwplDzPQ5jJQFB68QRA27ofpgIMGTQaJ+wxbywc0Jjws/yR8/7nc6HCDyV4nEIBQAqfQVa7FKYKijI+UkjH1NBZCtVBGhbfBs8nI7muDU2XFuKSqI7REsEslpSEkfuR47FvoNJKFQRHS/VRbhRBTNQQfbeaXQ06/Em6JBIxP4aW0FANT2X7iFg/oabilSSb6h+FdKnnKDthDKu1+okH7/uGvXb58lXXjVTrBdvqrB0pofyTpvaTdSPtvKaqAyACZGy0Xv/Q9VfP32m3T5z61ubosG3lbQHmpAelIFZhbgc6oLvv2zEHlBMnAE507g+vOOu/LwPbtuyCx0mWSWASuG9FpHuWbPXCqNGTMQFgMZj+JAkSBKPftlx6W4k4juHCJCsTKCswm72G0VBpt98KR0hKLaVVjARCvZg2yV9kqMdkEEnuUlNx/yzXQPWdonQE6kYAg7mHAOWu5WSAhCDaYs/js/t6Pv2uc1evf+GuxasqxUIw8THbHYRJTCooIFEXIKA2caKpoQVkSAK8Qk/vA2tW3PLkYx87/syevlkzsi2gzQoBmmI1AIaDnQ4C8zhnyIjo/P/3xesX3VPs6Q0IP0xg40TMn3h0iaj1xuLBvD7sg0p7sFYeTqxwJOQWMTEiRILvTbSPdsu/pC//omYCbHrRWHZhZAQxo5NAkKgKhHEkppN3ZIOBqgImQkbDgCamQSrfXzH0BKbZW9BK6E2fDaiIv8kkIqT5O9R5ace2tgyNnnPsIR7nV914r2NbiO1F4t16oDvbYEIN1KgFNLlwf+13kYA51oU//9bQl39x7bs+dMYPv2Bpa5hTGveHDF+MAFFJ45BCGyET18mPzQi4ki6zilPszPr7hJ+Lf/6dm5bcV57jK/yEkTuAbkCK4cOIYh7P/kX5iQaZA5OwBExSzWlZ3xI+JbM+O4g4eBJfFvVhjNguGfFZoYSAAm8dJXxc3E7U0kQylo0C3o1CjYEw+gkUOm3jgDjSzAl1gdI0diiYIwNSyB3NlhYkOcT7Lq4HUArfXySkQlLbB4CRUP2I5giLZCJARecHDfh4/Fsy/o5KiUS4+pbFtgxVD9tnt7efctTv7li4aOXTO8yZ5boeps/1Jam6pMf62+X7o0GTikz6P9IQkOmQAQAAJ3Lswkh19Lyrvnn6Xgeee/DRzXrNyvUhUtBZ0gCiiFh1mwOzt33fESdBmxzQYKTXE8t2/8w/3/T4w4WBOYG+m6Tdj+pkR3V6V6jnw9Ag+4zqEBipJowytzyaddUWsp8at1FHf1JZPcZ+Yki06oJJo1rUNzbF9WiAbcT2YHPkjql3EMotwclQXZnry+T+Q2llhfPTSpcS1f9QggWK2OpYzPhQtFfa2wURkDiUC877z3/jM8//7ZoFD2wzq8/1PDC3LLSyq91JEjLWCbQ/OeVtpce5Uyxdt+yBW5587I8Xf6inXGm6zRwI0qUIqhwYynwhy7JLltP2ybesW55Ydvb3Lw8VfnjctAWJeD85zz2u/QqwDyQapsR2ZUjM/GZ6CeBMqPLYJnN3YQs4thKyWhwDAwaTfqNQ6/jPVPhFDfKj2am4LRg1QW8r0ElXBFa2huEtTsoNosJVqVoqgCaXAbZtbdwy9I43HbXrjjv875/uqDeblkwAQ23jBI75IW7fL0xPLaCUI7IKxQt//i0AuPbiD3mNOuQOAKS2e/3NjVIBYKRR8ygr/ycm/KxYfN4Pv0CWHYz0Etk+VjhoF8VB7bL4TyAAjFLUxXQTYJQRZho1GhPJBbsXbKVZ3M7W0kX9pA//SYnCNeh/QCpNiGiOxfhk8gaJjAZCvhUk2PrJq9fS+us9lo7OhC1HzWQ7RpQrHLbFhkZGD993twtPPvK3ty98ZNXagd6Kxwkz1EbQWOUfl4cejceiedmTme+f8bscwHEKI7Xq+b/49p8u+fDZBx11w9L7S/0DnudNB9wfFE1aTCLH6neJNAaGi5RsoTbgzzys107Y70CfA9oyf+LEAZATnf/jr1z/2IOFYtliludbf1CY+EmgRp5FE9H8GWpGVEocfzkbwEQTUoJjaO4LyjKXVcZkSV4/4KEzCF1mixoAKeIIJEWOJBwhAaqcfWk78f5Eej6hnre8viEsFTF9od6AYs+spPUfi0uLtVZGcSeDz7uPTTLFuH9UskECaaak/FuIRtwf5cG3KDD3o30TaESG3gXUX3fU12PUthsLgXvcQvyX80565vm//frWB7ft7/dcHhI1IxPbHt8f9Hx/NM31NfeX6E2FfOkJ4yLHlJoJ3BYQdOPqR69/10eO3vOA2sjQzG0PTk4HA+0AveCOZYyB2zhxt32LVmsOaEz4+clXrl9yT7Gnjxjj0TyWeCSv2OTFJBVPBfYBRcYHBHGI5CBa1AT4hilQiVirU7SFxgYAkeZb6iBmWbeoZf4FqK/padK+VlWhFqr6CMnJWdodVeJ9BpA+LQEzhGGYHj3Ffc2UgvinCH/o9ip2PAyAITEkRKrW6p9//4W77viqH//pjlqjyRDkkWVjQHdUvj91BQs0cdySV236LMVS5bwffXHp889+57x3VZwicZ63hukeQCVeDuLuLBzQWOHnp1+7cel95VnbeJyTIjEPCfllkMEcFkoSqKA/yIMqE51cAUEoZS4JmvM57BDGoZQtUfZHfcw1nAxYn4lgmn54rYnlaUYcW6EPQtEYk3R7xAyHn3ZhSZlfk53Bqj0/oW56qL8PYFlYrTePO3ifQ/be5Us/+9Oyp9b395RVxf/sOL4i69+K+9+W1e/gNps+DoCImGV5QJded9UbXjv3E296a23TyzNdIwjNb0IjGwItrKcVBzQg/Dz52O6ff/9NKxYFhB9pSC8Kyp2CuidDRQhIGoerjP1SGr7CVleABKlf2x7aRrQ3ZqtMbX/DjPurW8RUJ4RgoKmnRM7teL6Ek6X0IF3ZC6Zaf4RWZKWWyoVo4CMlQf/UAL+l7j8xIR5niLV6s6dU/MQl5y59ct39y1YP9JY9j6ef34ykge7i/pj1HpMWe4ri/tqvutyr9PY9+MSSL9zxx8veeP6i59bc+sSyQrEkaRtMOdzf+F00GomkZJc/BjaqDaCURte85qw52773sBMAwNRNHRB+nnzsnB9d4SKWyj2u5wkdvOJjTvJYxwjf990NC4cBgCztkBzkq4D+YJxEgppZhqAOqTLpsKv4ciu8FfUlmBR8FmXJGlKhBp2+v1wzELWJKOzyonCybxTNkcj9hwTWr9YVmDgMVK43RBC7uHsSnq5w5zHW25GRB3mQFyEIOv6Y1PmRKEIoa/5IF83XLEJdppGi76/d/0jnR0HV/G0WLOfT7z4fAL521Q2lQkEpEhi3b6gnSbdNu/r+rbSDyPC56R6bbhAQALieVxyY8/U7/njb0ytufPfHy8VyrVFnOBM6AzLQ8TQDVYP/syy7aNABjQk/q5ac9+Mvkm0XiyWXc2GUo8z/YEzq9Y1xf38OotjzChokXDQdiKr1x/ShCBmSZMyCfHcdeZMk+QzRWYaEQizvU4ugBVvhwoYaufZ2ST2XqDuvaFTzN9YeDLLOOjIngeFGaIGJmwJ/1BRqLMb+vmnwwpOPOHCP11/5kz9U6w3HsRSCBSalHTKng8YelW5kpxkzgOlmGYkIAIfd5vlXfRMA/viuj/TaDgJhTgxN3iEC6jLSqGk14GKFn5997awffxFs27Jsj7iExUfl34jkw+KBvdGUEYwGMSZ1PVNgH5bCOWwHkNE/WpTZgrf/XQ38Rt28hqgt+Wb/Ccq8GkEKjmPcSTKe+hbjShRUj1pXCDq4/cMrEuuSyovF2Git8cZD57315CN/e/tDdyxeUS4VOKcxhA3YchBkFxGhLOHQNHQAvs0qFUrVevWsn33tlN3nfeyN59c2vWyz6VsMwKw3uzaqY8jIbZywy75l21H6AGLCz8+/cf2y+4uVXmIWB5Imqsc6naJmJ4tHj7CQma4SQ2Uh+iTbB0wQfzIVgNbTlcYttod2TGLLiCzNuJD5r5haQtCsnor+6+bqYitLhimhKBrVflp1AGhF4qhFEpjxfBojZWSM1RrNnmLhs+9982Nr1l97+8LtZw9wznFMpr/1QzzGW7WDLhd7quP+2nU84qVS+ZbF935h5z0uO+m8RRuevnX1skKh5BGf4ri/+F1KfDdqTFTKiiRBf4EgBAEhIDGG0GyeuNs+Bdtpcs8K4TKPuMXYptroxb/5/k2PPlCeNSdQ+PGl6VEXs4mcfYYxgVCkOMZ8/8T8XpHgH/8Ek72XCfbRnTZMx1hJCf60/H1QsWmDto9++wJMjBK/HlSOf8hpJ4N2TbgOktKLIOrdk4SnJ7aDIv8dNZ+DPAQREzhy7MNIwHlI5Gz5R0GRPg/6I5xJHOuQou8f6/xEBWRJSU9cR5r3pcHl0YyhM6FdAWXNIgYAHAqW/an3nA8AX/7pda7rlRyL+FgxekjV9ydd8T7LNk0GJYum0LQFx12Pl2ZvGxYDPlYulmvNOpuuMkFZIhxINEkJYzwUDqjvCRaseXz3L//HTasWF/pnNzmPMRkmM3b8jwTN54DfzxJVQKYL/2OhCMX666g+rYmH49xqKYEirZMERd3ekAHQ+F1/LXSU+bukhZ1SYv/0AD+t6Vat65MOECIt4aetkNuswR3qjFvs75u2XHjyEQfusbMP/ZcLDnEa73sMMx+CcilMVyfLMm0dAAGRWAy45MO9toNE06gzoGW9CTVwudpLFUTKog6oR9xh1oI1j5/9069srFdLpQonLgj6C0NVYsMdPUOIEv8HpFHv6vQuwTqq0X2bZorG5R7qBjqLXbLypNmqJOFDme8VysATRe0vZshRSVIBNUs+oDbrNU2b11n/DuBzhJTJEAAAjOForfHG+fPeevKRv7t94Z2LV1RKhZj1P96xhcn0yz0EGP43OTSmtQQQTDstoAzFgK+fsvu8j510Xm3Ty45lw0xbjBLfiIhVz501e9v3HnIcADBETmQhu/nJZedd9TWwrGKh6JInqblHGQAT5BMZIjIMBH8gnvoCumG3EiiUZPtAC65nOtaLHdnTrhcASI3IFNpot3+cunanGLpvFRPDBNvBhJAjTYnTDJq20h+VcX/Q3B1twO0q4I7CQWGj6VZKAfT/2xD6Hys834ruk6KspJkWrcvnTF2+LWVpxzYTeDLh/tr41yNeKlduWXrvF16/+2Unnbdww5pbVy4u9fR5/vTgqYf7Z/supX4xagsIv2VZdskuEBECcqILfvmd61Y8XCgWLWZxzpExJeSMMVS/4csn/lN4x1FCxkc7ba+FrFsCOoFWuD+mYrIpOj+m92T4LmH69oFiOD4MRkDU90/Bc5kRt5XMgqBNBHrt/qTGfVKKJznj16/WinOD/dm8BJCsByi+DVHsbEWlxgDJPgPNvgkaQZLOj3RDKLg/KYCm/h5AofglglvRjzIE4AQEn37XeUDwlZ9e12x6pYLDKa2WgK2ul/A5KddL6cdR1yfjvUqKQ5T6DBD1IICxFjLNF5fz0uxtv3bnnxasWb7gPZ84evf96tWR6UIKMgRPaHBpyqj04HFhI2697jURkYgu+NW3r3vsgVK5F5BxImkIl9S+G8X4AtrjbzruA4gsAaqyEGLgDwbNn7aEnduLzqjzVSjTVRGfuizMHxjPFcbY84Bm9D9hasyaPwbUHlMdOyrbxBa4f3pmQ+qxoBifMIaj9fpn3/fmA/d8/Rf/7w/VeqNcdDjRGB/OcFIxYYZu5w4yCn0vQocjIadlMYCIAGqcn/njK5e+8Ox3zr4EERozemZAbBAYQ3LrR75u9znl3perI+f9+rs3LF9YGZjtkUcALYYmAsSE/bgVANX+AFDUOk0jWzGDg+ueBsrEw2+de6MxlThkL0qpQDPpIZWWR5Ww/ij/qmbsYuvBj6goY6dXhVpa/xQACREsCzcNjhxz0N6H7L3LV3523X3LVpeLTnuCP0F4H+Hy1NaFwwmqL6Q7gGlqEjlRwXGI4IM3/PwNr517w3s/U2IMk8XQ6WHVVSOPOjgobMNHZG7j3+eftPD5tXt8/dIbVy8p9c1qck+K2RlqerWU0S6oaPEno36QEH9ljiqkkH/Md+fEPy4Zw39FYI26d4Upq8x9u3uvVftRRkdhYohuSq9vFqui6/XIel9nhFF1xyILKSFZDKu15jEH7f2pd523dPW6+x9dPbu/R7T+mXqhsZ3Lka1nGA2uIYVR1tqRyHeBZR2+n/qgJosVRmUj0zryw6/fuzF817gOakaIYOADnEJx3UvPL3rh2c+ffIGLcMejD5R7BuLWJ+N3J/95SBr3RAFW81gjILpElXLftpW+Dy745WCjWi6VvYjwA2iYIYGyerOo0KnIP8SiusE/LZ9HFG6cKYcQ2hk0HGbyXEFIPYpeZNhpUR+TDOsr7zHxORm3LzV5hdmTj4NLX1d/C9L2AUzrKMcCqdsP10Hj+WHyz7FoHYyPK+T7h1eLxAsJabeL8LsMtEcna5giICAjzTZ1X9d9SMpMUbEuEt9GAZUBWbPplQqF7338PY+v2fD5H/2+VHQ0A6yT5xYN+5+8xzK8ILH90D0Zzr/sRMXt6CyI8R6zrMP2nXoFz44GvBBRsVR+8rmnH3/5pR+e8+6l/3hx5YY1xVIP933AlCj8JvVWTFgv6Lj/UugdWCiX+ENrV5Jl2bYdgP5azAdkCgia3ZWi8wOCJ1B6eiXRf6aHeBH1eIZJ6K2doRmQJvRmGORt/K6Eo0SHzjLtm6FxSX6PrTB9TBGVQ92glUT0rcTI0vVJbEccKiHQxNTtR8NelIKzfJMSJDaoNpe1OCfqeVPayUVjzQTaj8u55/LPv/+tw9Xax797TcGxbcaIUq9RSHVu+77K9h5a3W+JDEA9J6gprugF7GbW/HTXc0v9s6977MFbn15+4yUfPW3/w6ojg9Y0VInANNcog6MIWO7tZ0yQj1Qyj3jUd+KWEXMFSAI7IIxrTxZ1s9TDxl7v7SJ4304DWPv7iRN6LGm4AJm+hQmqGbbQB0Ij1k8a9AkT5YQUne+WvysPjBeiJopyNI/I8/jl//rWebvv9JM/3UlEjm1xIq1W3UQijhNWD5hZDgAAOKdisXLm/33lljWP3/LukBQ0tccGtJ6opAHKhBVczkm01MokdyXLBw0+oUMf5ZHuIFYDzWyf9C5f7ESOf8IuAKYN8h3PsoPZPMncL3MKigaIURT3V1x/y6wYUmr2lAgFNAB357i/dEMF7YviL4UEZqzW6pe9980H7zX3C//7++VPb+jrKXkeTytsZLLK2K3Wwaz32Fh+y7n0rdMY9tF+lyHj3POa9Ucu/QogzP/upyynyCyLx1Jok/48UMJMaL5LaQZE4reldqsS6Yy4HBaS5snTAxJoeJ5Ym7APdcz3p5bze0HLmyYCzfxYdTtIFInPIgDylN8i9bua343W0c4QJq2eD8RcftJCJVKvgP9/pCA58TYN8A6ov5vU9wftd0nR/UcdpCNCZ4w0cJyJmx9NJvD7UoA0s3MAwLGsjZuHTzx0v0+++9yv/uz6uxav3Gag1/W4NJiTTDx60L1HkUWV7f5sPStYeopkzSJstX3I0KMw4zIAAODEbcsmgg/eePUbXjP3xn/+NHdd7nlTeWwAZgpHlBoAJokGKIvyC+l0EheSUH5hU0zeCKJ5lks7Lb4Ts1AnJ90YnbWjJo3mdTo9AWQ6nUlUR2X2JqkDrfKahAJoi+EUicgfUzaVMUZORIOYhDABwLbYK1tGjj5o70+++9ylq9fd9+jqOf09UezfZtSP5jt5rPgPZrnHcgiog8XlXrHS88Daladf9fXT99j/xvd8gnuuO92aA7LlTFqWEUMZDkJDF5Bo9wUR/xaQVMqM1/E+/zTO36PODqKj/iwa655gy79r948g1URi2pZJ/zfs/v0u8caQKIyfGcNNgyNHHbjXZe+74NGnnr3iJ3/oKRWJU0twzGj3p4ox0O3vDHUAAOB5Xrmnf8Hyh0+/6mun7bH/De/+RIlZU6Y5IH3oudZAKziS0jGOaJwgpaGlylxMBhL1AEAl+yd1frI/bdhNM971K6BGZF3cMRqTw8B2fiTZ69tqywgdNbViKkrbCfqfCGNUIpP8FYthvd48OrD+6z//o9/ZFrMQqb2TOZHF4M6jfvMFjf9iWYfvp8lipizfX7+O4XMOvFTqWf2XtYte3PD5k853EYPmAOBT4Dxg8jygPnVHMJ4HAM1AdtASu0HqAotI2AollIFmIyzRqJ7cpvZcyZ93g+8PLbj/rfj4Mt9f2PtQ8l7dyTa2H+1/+HPmY4HUY2Hy58x43uK2iwiLD3oXom8RIsbvGYRir5Rg+hv4+CzoAwAGhEFvRLJ7INgmE3ovmG7LTNufoRhKUmijwbmykNWbXqlQ+J+Pv2f50xsu/+HvHNt2LIsT6Dn+ZOoDMHQEZbq+rdeRHkUV929j+5IFkZpR4j/4DsCMa0Jq1DZ1Cr+m73LipXLPar854OxLlv7jpZXPrSmVe7gw/WHyngfAFnERgEoLVjBdbexvYvdrGrISK4Mu6pf2QScHDQbxSRgj3x+79550zweauNjCicy0nzrlbtBOV4eUoq4CyWDL7yZif4xcgkCfR/m7CV6/CJyyZBFY6vLG1H02/pYQ82g473K9Qan6YkT59zzyXO/z73/rSLX2ie/+suDYtsU4J/UaYVv3WPfvNzCopY6tnyAvAhuWpt8c8PhDtz694saLP3za/oeNDm6asqrR7Qu5qI9zu0mmOcts7aVwazL9t2aBgVpdwTEPD2gprYTZzreK/lOWIKRlUJOc9WiuGKWfRkpazkTkQIyhx7nregHl/7o7uU/555Tl3sMulm62BuyfspszQguo5cI5LxYrZ/70q7c8vfyWSz522rwp4gOwVTFAUw9AY0XImI+K6s3JNv6UWhOmjm7qVNmtc9vYncFbGTFZ7KIEUOqxYEcb1erLY7bIAROTzlrmvdmn8oKZmpBejTDoERFD9Dzuut7l73/LwXvNveLHv398zYa+SsnzOJjljLTNXxlU/LtZW9JrMaUk55iYQRG+UHoJazkfvLC9wG3qwz7aH2aMcc/jnnvjuz9x2u7zTv/F1xesXFTpnd30JwdM5vNA2nVIYy5QM0dK/XpnkhhJ0AJTtmmeOQKpsI+Rpw/qOpr3WdYx8akphmKNc31jpbYAgybT9il5XDFnX9KON84PULX15e2LUAlqvhtM8mUkhoEoYugJU4hitBjDSpjoA9B8V4k0w3oDSr+lzg/AxPlR+fXE1J4Mkb8cnFILmRta/4P2mnvF//7hocefmtPf43mUdo+Z7h/MfC+lb1Oau+BPKdDcqyg/PNn4/u3tW54BhEkAcWZZzLLPuuqrC55eccvFHzttv8NGhzc5bLpgQSnTVDrQokVd6y+gJurPSPVpi7aylU5l9o7fTsN/zHLk2Okm9K1eKac/A5c/5XdRA/hglqw1Q+xPicBcY/0Zotb6ux5v60pgN24hiRhg1k8dJ75/NghoZi/T3AdAO7ZY24iSZi1aZuw4o+OLiYWqWqM/sjsh7e0iVkMN6D9muvnEQSykiGVjZpOfTHMp8WfBaBJj6HLB+v/491rrn65onZxT14Yat0JympRL7gAMPuDnsg+YzPWA1m2KOvvewt5nMd1ZQv5Wz8kEPRtjHajSIiKjzqO1aOZtqyuKbYT/qA8tI8IMMzSadpxhpIQEKVvOoG9q3LpMNFY2FcT+Xmz9//CgYP3RvAMpB5jsn8S0SL/tW3sc+P4Zvut86EL9sc8A3N902Rla3PM4d2+85OOn7T7v9F98Y8GqRZU+uR4w2c5Di77fRF8odedcmcu80qDe1sebjvtr3kOGdSQ8vfX6Rp0f4fxpcXlSZ8AmawbC9pP7E4EkqGgEJXRgJG44aOb6hhUS3XxgjOc1B/o/TPpueP9ThPBTUucHE+sjCfRNEiTAKZwnoOHmi1G1LPtsXh8gwLsD7VoSAB8KBgkYcf+BHtclzHyPqfesQAPW3HuYPjdYf6/CGHB/k3ZQ63ubchpoxjyA2Wf9/GsLnl5xy8UfPW3fw0aHJjcWhJ2mAp0FD61GxKZtdCp00bepwUJd/c3ubAb1gEQMoGenhLaoBGCmezCL5HcWNrJ+rm/Yim3E/V2efWCySYzQSJ0b21M7Xrh/hqc7dwCtsKBfhD5gatcDMpiYlrdLJm+RY/1jdNxjaRGg1E/JhBcZ5PioQ79kijYBWqD/2e6mlHS1A9w/Pb9NwabG60af2KcndwCZfcBFHz1t30nvA7olVo4dpAiY1cFMET8pj3hs5+vtiICarhxmI960pA2FZ51EsU+AsaoJZVFJT/k4Xc8nbR0IWDSJVACi2P9zOtw/Y1rT6ZSisTp+3EpPBzofepvhrMws3N+0DmNhPeDij52227zTr/5mWA9wJ+95gOzfpbGdK8z63VZwgxE/FaPJdrn8Os19yIr7Y2zNdZ+DqcZAKi6vdQzie5bUlFf5+2bd/wD3x2A7wjeYfFyhhk+ihwClbQq4vDBLAKX1wa8TJKJIlJuzJNapNANALylhei/r8gvWX9j/JO7/4ONPzRno8UTcX94HELYjvBeOgcTZAJAyflJ3b+jvVfFYpOeA2sX9EXQShK33ZyaPhOw8D2D2Wb/4+oK1K2656CNv2nf+6OAmCy2ctNrRbYQSmPoaa1IwtTAhA+5POCE/2t2VFeyCmbQ22wnzMnJmdLymTBlHBhyGZFWpYLEY1ptus+l+TrD+2/T3eArun+VAsDVGNB5PKo7fI55DQN30AU8vv/Wij551wBG12jBymtTzA7pwj+CYgJutb/ppq2wBJ+ooUOixwgw/3E5zE3V6iYVu5Ay7kiIpkUhZSfu02QxH682S43zl0n/yhzs+mLnby+Qv5fNAyRnFE+/7x2mxrCP26xy+mAEQUMgxI8YsDnDtE494nP/o7HfP33HXXz/+EAewmEVtH+PWOg/jfK7AoM6d4bvjo/TZxvoJJkaHao7YpoqkUhbNrgCqfDfRtIcqvQSTejs6OiYmRjMqqqIiJRSlUyd+F83nJH2bye8GR4eac+XYbNPQ6JHz9vjWhy/ZPDTy7V/etGT1M7P7erzQ+mMisteMic+u9Iljuvfk+drG/KcD9dDOnwXnw28zpmEz2+hrfoohEtQHN55x4DE3vfPDt6xdcfbV32DMtmzLi+WjJ6vRp3Ez+tp8sl2j33KuL2XH/RPfbRf3hwiTpQy/m6gB6HncpN0fNOwnpugCgf67DDR6QQpmItUYQPmtAFNXRL31Bp3imy7g7COFOj9BG4Jp1jET/sUgcbxhq3JssimojShYecG2XtkSzPZavmbDf/3gWk68r1LmHoEy19c8pzfB9xcyGBKEoalruL++tjGGucHt7k+uBdRpKk5EQD2zd7h55cOnX/PN03ebd+NFH+Ves+42bDbpwTQcK6IzQduc8LNiyAC6hCFN2IGY5Z2wU0SrRTQo/WLWAWZGMUDDj2LYHScxfxAshhu3jASzvZ5cf9kPf1tw7L5K2TMwPlMuegsUCMdyW6VteTI8MXkNoG04tuE1K72zF6xafPo13zxtt3kL3vXJAadYrdesqTVTvvPm8ali8Wkrntqt8IvU4QFHmQvq9j2l8TzrGEgc4xlTD4shEtFIrX7sQXt/9n0XLHvy2ct/9FvbtmyLJQe7tx8HkBJdT8hDlTuAKbU0uVvpnbVg1SNn/urbR++0+18//r0z9jqoNrJlSo6RwTZf08iYj0cHJk7kAYCE1GCLMbATcBu14Ptje7ckoj8FUfiu5bd6efyy9775v957/iMr137hf3/vW3/OKUsfcirDh7p+zrRzBSbR0+985O3tJDEzDvdP+a6FrNaozSqWf/u2S0/eZZ/TfvnNW1ctLvXO4sCJaKueh3E+V2P4bnu4vzIDoI0aAEHnuL/4u5T1t8DQB0Cg3x8t1pxSA9DVFQKtnpi3LpgbSWcf1G0K3H+5hBtsX9MfEG5H1gIiYbp0WKtAYR/k8YrBZqVtSli80LuAEfgTXReLsXrD5Zx//l/fevBec7/4kz89vHxNueggY0k9nFY1AGG3/PqHcn2xbVxeagAcD9wfoK19yLL9PAPofPGIl4ulLc36aVd/7Za1Kxa88yNn7R/RQ/MTO6lznvHLACYMREJzFgedYnvtr6PMFcJ04df0tgM0J6V+7D9ar5cc56sh3fP+Zat7ykVkGMRb7R8URn50PO+xyYb7i4tlHTkvzwA6ywAAgBM5ts0Brn1isce9H535rvmv3fVXyx90iRdsm0thSZ4BJCKRjJQ1auu7bWxfVV5U1h/D76LpWCAREbf4nHTbjDt1fS5ncrJjzNgR+l8T9E3UTmFEYXa7QvfUTgrDhERomHwkOnsFmg9i8nhBGeoS4FqIjOGmoZEj99/z2x+5ZPPQyLd+edOSJ56Z1dcTDfVN0kbjzxND3mX9OMM1ws7vq+Rvdeu+lce6Zt2HlPd5oDrmPIBzy7IYwOcXXH3mr79z+h4H3HzRx4OyMLPy8zM5w/9skXL3x3p1NydA8/TajveqHbQau3K8RuvvWyhEIhip1o87eJ/L3vvmJ9Y9/7HvXP34U+v7eyqexwGzHiMad5rG+x6bXItS5pBqAHnU3+l3EcCxnJGhV86Yd/jv3vz/AcBb/vCDm1c8XOod4EQqQSPH/TWfg34dEiLxdmsAneH+0f60/F0waQElf0tfA0Dj54nTTKo2jtgDjPKxCFh/go9PUhOWQAFCPfdf5vsLWkDxrmlmBYeNZnqdH4ozgLhtAknoXUBf399mrNZsIsdP//N5h+2326KVa7/8f9dZFnNsi3tciu5NdRTR5pMedDLek5MA95fHjnYH98/nAYyLW214zVLvwM1PPfqab/znA395+qYLLz1r3uG12igS2XkqMDkCf+g+7k8Ts/NjzwCyR8rtnBPMOCAMs60ggk62ZY3WGyXH+cK/vfWw/Xa78id//MKPf+/YzGbMyzjU11R2wHFJ1KYK7g+5Axg/OMgvC59+zddueGrZDRdeev3bP9R0G9XqSO4Dpp5Ln/pOL9t4RWrXxsuJVUc6OWgGZ8LU4aWNm+fvs+svr/zAPrvseOVP/njv0id6ykVE5EQplhUl6w8TZv2n6CIXgXMIaMzf5UC2ZTNg1zz+wLKX/nL58eeevOu89Zv+/vTf/uIUSmr5CfLCr3aT2N33nej8UPv7o7OE6d/V7o9hUq5eTwZ1Zg3DEibqfitdfjnxW/FKTNLtie81Rc8n+jJLKZJj4ljCv9uM1ZtNm7GLTz/uPy48deXav3zoGz9f/+Lf+3vLnJMogyzK8aKi84PmewyTEXo3CQWY6ojHUliG8dDIcj769tzod935ISAi1keHTtx1vytOeuuRO+569rX/feOTS4uFErMsl7yZZfQ7wP3F923VAMSxWW3j/sJ7Dhn2X5w3INUMRF58yj6joV8BdedHLFsyCA+DBNE3sT8ANPMDVMcQ6vaI20ed45F9A+n7CRRWD0r7zOS5viw6NorYPoSEtsVGa/VKqfhf/3z+Abvv/OtbH/zDnYuaTa9cdDxOYOgnAA3ur712kDwnMNNwf5L+lUNA44QfECde7um/69nVx/z0ihueevSGCz9w/ds/mMNBEwuBgCEDmGCcCLt7LArjU7cfyUxzTHNr2/pT6wKAzDeN2D6I8NLGLfP33f2XV35g77k7XvHjP/zoD3cgQqkQWP/O9wk6gak6uy7Q5XtsIiGgPAPo6nngRMVCkSG75vEHlv3tL5cfd+7Ju+2/ftPfn/67AAflsM/4wD6Qne+ffE8Z9810ejBMWxBV7EEPvxigIUiDs1D9PCETjRoIyMzNN2UAySgetVx+VLfJzBLZyo7ZFtYbTcuyLj7juP+88E0r1/7lQ9/8+YYX/zGnP2b6S+fHIMuMmH5fAXb1vgJRzlp9DiYv7JNnABO3uNwjhsVS5cYnHjnpF18BgDsv/uRZ+8yv10Y9z7NYfv7HN/zvNOqnrb7npmMxTWvLHNF0uBvY0T63vC4MgSGO1hrlUuHy9735nace9atbH/z8T/5QqzcrxaJ2qMu4jurt5B7DKRn7B3vrfPQdhpQmj/q7eR5sy6pWRxhj1731A2ftcdAtax+/6E8/eqVeLZcqnq9fPs2i/jHi/uL7rHx8MXiXsPWsuH/E2aeMuC3p9zOYItSiBhDvp3p+MDmHlonMFwFD12oHoa7ILL8XcP+A4w+m+cDifqIuM1DmBoOubwBJiot97R6bWR7n1Xrj2AP3+vjFZwPAV3523Z2PrNxudh8Sg1BQy5g5kSG6V+4xZRZxeqQ8Btw/y/25tfj+IM+ryB3ARDsAQLCZxT2v3qies8/8X5/7fgC44A8/WLDiwWL/NsjQ4zx3AGN3AJH4WptGX3hPlPkBJtN+Ysth9O04AM0wd7MDQCBIdQBJ4baMDoABQgYHYBgiL96yxAAc2xocqdrMuuy9Fxy+326Ln3jm67+4abRW6ykVPY/H1w4Tw2QS5zNR+NU7ANalwq8yuEZ0zFPOASS0gHIHMG4OgBMBQ2Y5T/z9L99ffMfhr9vts0efhU7hnr+sadaqpWKZE89x/62G+7f9nlKOJcvvCq28yv6jSRwt/i5qawaZ3hu2A6r+D2hHPGILB5DQEVL+gwA2YwD0j80jb9hr7qfedc6Be+z8hZ/84ec33YcQ13uT2kEp51NkPSm3pHyA3cP99bPjpwbub3YAeeF3Qs5D0XGGG/VrVy/xuHf5seecssu+6zb9/em/PmsXyhZjoZR07gDaft+Fub7UnWPJ5gAgxQGoWLn8W6qwWktDb3ofc/zjTaQ7AOP2zQ4g0vdnAAXbGhwZtS3rkjOO/eg7z9y4ZfjrV9+4aNXavkqJRTe/wQFg1jnMmicEuxhYIKJ+nMDUcwDofOwdhs3mRn8cz4MvcdUY3nzC7gd86aS3Hv6aXS6///orFy7w6rViuYeAjPOdZgjs0xICaqHz0ykERFpYRnssZNxPwAgdSoGttDBRNAsX/VKEAO+gHu9OQECYgICSuHzIBkcFkkLNzACMkCmxVwAzOBhC/yAZEBD6s1wGh0YO23e39519wp6vf801tz7w+zsWVauN/t6y52v7KA5M1vFHHfc/OF7tPYbaGkmirjDtcf/EzGohAzhqXh71T7wD8C9rqdz79N9fuGrVIs755ceec8rcfdZv+cczr/yNAzi2rVc5z6P+DLAPjv9vpT/kHWcAkGj0xST2raMzYsvMQCsBncgG0EDrzCr0ptBGERDIQkTAar0+q7fyjlOO/Og7z3x589BXf3HDDfct7SkVy4WCXwBLySrAQP1E0Eg7aCWdsROpZ802Rc7PFKJ7mtafgiMMp9HS9NxSpYdz+vwdv7lvw+ovnfTWO9758VvWLr/4hh9vrI8WCkUG6BHPT9RkX6jFv7N8J/xwzDPIx2cF6Gi3EMC2WKPh1hvucQft/Zl3nW1Z1q/+/OBvbltYrTd2mD3gujzLHW4eTUxtfwfHdETje8YmfMkzgK2TAcRPPFGcCjzxCBG9c94RHzn81BUvv/jES+tdzysVStmKwznuP35Rf7vHkqXhKCWKRx+Uz97QhCYsvsXnssZDtgzA2FAm7w8C2Mwi4ltGqn2V0uXvveAdbzpy+dq/fOtXN19/z5KecrFUKLicp2UPibqC5jykDHUx1Q+w7WstDqiZ6ri/qiXlfPydudGfDM7PYszjvFkbmdM7cM3Z7ztt1/3v2rD6iw/ceNfTjxX6ZrOIJzpDcH8Dtp6K+4t8f+rkt0CoAbTAYZMzAGLbwDLpCGl1YyjUx9fUMOIRYIZjj4T1QZkrINUAIMnrB4XiGdcACP2p7Cj3AaAKcyWdjWNZW4ZHeoqFd5xy5FtOOowBfvnnN9z36GoLsa9ccT0vpIeqRllXZBZIRCQ+OZRdb0d1AOr1xemM+4vHIne5W9ZR++cOYDI4ACJChGKxPOI2r1n+4GMv//Wj89/07gOOYXbhnufXNGujjlNkiHJxOMf9tyrur32PGZVETRkACBlAcn1UxTjNGYChBgCYWoeQMwAU9eNkHNwUuYPFLI/zjVuG5u+9y6cvOfvEN+y7dPWzH/zO1Wtf+FtPqVhwbO6Rkm0Ys5akAxCuSVvSDqkZAGjVshPSGtMB91fKS7kDmFzwFydijDHLeeJvz33/8fuqzcbnjj77lLn7Pj/4ypqNL7quWyqWKEaEcgcwAXz/CXUAsu1OrI/YCgKiDhxAUm46zIZQXwQ2OACfxLxluDqnv+eS047+2DvOeHnL0FeuvvHXtz9EHEoFh4iINHDTpHYAU1bnJ8UB5BnAJHUA0VKwCyNu456nlt7/wjMn7LTXp44885jX7fH84CtrXnyWnGLB8jlCOe4/eXD/Dh2AkMFESEQ0ZDGTA8iA9Sv9UKSBffSzBFBfA0AVPmIMEXBotOrY1nvOOPZz7zn3wN13/tVtD33zVzc/99LLveWS7xvi6zUmB4Dt1Fo6dABJ3B+mbMNXsrkkXketAWBu9Lei85PWQQDbskerI0De2fvM//3Z73eY9aWFt3xr6Z0bt2x0yj2WxWIBiWmG+6u4fBbc34zRZ8dt4xpA+rEYagA+rs1bnzf/WGTd/xj3Rx0urEosiFG/f8eQUKUkBN20yKCWIOLvWgcgSEokpR1QlnkoWNbQSA0QD9nr9e8987i9dn71olXPfPnnN2weGu2vFH1ECHUwXRKXj+UfjLMNDA5Ax/2HlGYxw/UFUoOMZD1g6uH+wvZR1QLKHcBkdQBBjoaMIzXqtTm9A5cefOJlR55Zc5tffeTPVyy8xWtUi+VeBPCIzwQHgLLuCmY30BPoAJDMGQBpisAYOzaK9GS2ugOQCsWKmFroABgiY9j0vM1bRo+et/tFpx118B47r1r3/FU33//o0xscyyo5djS8tzMHEJ6WiXMASPrRmVOx8CsHSSAUgXMHMHUcgL+OhazuudSozq4MXHPW+07fdd6iF5/93H1/+vP6VQBQKJYZih0DuQOYbg4gEFNLdwAJg6hzACAItCWjfhF+kRyAyA5iiBayZtMdrtVeNWfgLcfNf+cpR7gev/Kq6+5eutpmrFIuAgAKUv5MNwJTcQAsYcRFByBkS2YHgMbrmzuADA4gx/0nqwPwMSEbWc1tguedtPNenzv6nKN23O2hF9Ze8eCNt0ZuwM8GpqMDQAMENBUdAAoQkKAomSZfkeoAwGQQUxwA6iiSqDoV1QGgH/U33dFq49XbDLzlhEPf8cYjAOCXf37oj/cv3bRluKdYYMj8zpX4PGBg3PVCdUm1zjQHoB9m0hUHgAkIaOo6ADRAQAkH8Il3GkoOudHf+kZfU9hhCACNehUATt1lv8uOOvuI1+x614Ynv/LwLbc/txqIsmYDk9zoi1g5ZcT9MzuAFJ0fyug8Eg5AniaGZtwfAEO+f+QAZIlmkwNAndEnUwYAMqQjwERJB4CylLSuycuPPxpNd7hWf/U2Axcc84a3v/Fwx7Z+dfvDv7/rkb+/MthTKRZti3uR5Uat08JQojNZwGcUPwKhQSfUZn46R9jC6aL+XiVd1I/TDPcHpafB5ADyqH/SOwD/rYWMAzUaNeDeOXvP/91Z/+Iw667nnvzKwltuf241ABWK5VBGYmo7gGjYettDXSafA8BYE191ADA+DiAR0cdGWS/65lM/JbmbAOtvNNxqtfGqbQfOP/YN73zjEbbFFj3xzBVX3bBpaKS3WCg6DicCIoyNfnsOIDD0mR2ACpd16gAAplXDlx72UY43dwBT3QH4i8UYh7A+fNCJnzrs1MANiNkAsDgbyB3ARDgAMk6tCvHrqeIA0Mf6XXe4Wn/1NgNvPuaQd55yhM3Y0qc2XHPbQ4+t2WBbVrFgkcdjYn5LB4CaHoXsDkCBesaeAeQOIHcAU9UBRNlA3XOpXp0zsO2lB50QuYEvP3zzHRtWA6CfDXDiNNUcABogoKnoAFBajSIDPTkdAENkiI2mO1Ktv3qbgbccd6gf9S99asPVtz346FMbOEFfuQgARBwpDurH5gCk8Y0T5gBMRnb64P5pDuCT/5Qb/Sln9JV/IKLFWM1tUr06Z2CbSw868ZPz31Rg1kN/feaKh4ISseUUC7bl8WjSwOTG/cV12soAoN2xjvKxjMUBYOgAxIhS0PmRMwBExailOACUHYBWI0imrsdFVJTWYSQ0YYkOIGT++B1bruuN1OqvmjPwjhMPf+fJhwPA0qc2XP3nh5Y+tYGAAtPPSZ5Xo45JkQy6rCMk1ieE9+p9hai/jpgw7gAm+qxw1lIMMba6x6YT7i/uQ+4ApoEDCJ8wtDBwA9vP2v69+8w/Y9cDjnztbr4beOjFdYP1EXCKFbvAiTyiSQ37iDcxtb+dSeMAxIYmOQPQDHMfkwNASIrEaRyAXvQNGKLNGOd8qForOs6snvKFJ8y/6OQjAODaux9ZvPrZh1Y+wxB7S0VAJM5RFROdSg5AZfsk+iemOeyTO4Bp6QBAwG1rrkv1UbDsU+fu+9kjzzryNbvWmo1vP3b315fesWnwZbCcGBfKHcCUcACyceyiA0CGFmLT9YZHawWbHb7Pru869eiDd9sJAK65feG1dz3y4sYtRcfuKRURMbpfMjkA3QCcsTuAJPdfUQrKHUDuAGauA4ieMosxj3ijUQWAU1+/78cPP/2EHffwuPftx+7+8/rVd6xbDoiWUyxYlgckzmKdFLh/AgKaig4ADRDQJHEANlqceNPjI7XajtvOOf3Q/Y7df4/9d9mx1mj+/t4lv75r0UuvbOkrl4uOTUTESRaPk0CnaIxlyvzeresAEElkDamwyZR1AG3j/qRoAUkOALWjjnOjPyWMvvZtwBSqjYJd2Kbc+6GDT/zMoacCwEN/XXfFwzc+9OK6wdooOsUCsxhjnHOYJLh/ZxlAZFyI2jD6HTsA0BeBZXwfhAwAU2b5ir+rUhsxbARTjHvQ2EViAxSqBhQVB4CIDNHzvNF6s+jYs3rLbzt+/iWnHAEAK9Y9/5Nb7l+57q/Do9VSoVAs2MRBEHGTJtRHkkHpqqKS00rMAGBCXUQa5k7xg9KisQvTDWK8B0asHGYY7m8uAucOYLo5gIApxBjn1OAe1KvbztruX/Y+7IxdDzjyNbvW3Ma3Hr3724/e9XJ1BNymXSgWmU3ktxNvVdinswxg0jgApslmyJS2GzOArjoARLAYI05N16s1mv2V8v5zX/ueU48+ePedOKdr71n8yOpnH1i5hjFWcQqOZXEiIjXqV0L+qeUAjFAJzDDYJ3cAM80BhD/LLMSgPGDbp75+34/PP+2EHfcAgHuef/qrj9zy4F/XDVWrwKxSsWQh4zFlKHcAW9UB6GQPsjsACxlDaDTdLSPV/nJpdm/l7SfMf9vxh5YKTq3R/O29S3511yMvvbyl6Ni9pQIwJI8MMwM6dwCy0Rfpp7kDmDwOIMf9p7UDiDBhHxeq10bBdrYp9374oBM/fNAJJbvgce+7j9375/VP3LZuBXDPLvY4jNnMcjkHgTU0Ebj/lHUAGEJAss6P3gGgrq5gmhTWrgNgDBmC6/Fa3W00mzttN/v0Q+edeOBe8+a+FgCWrX3upwseWPnsX7dUq5VCoew4nIg4B5S7dhO4/xR1AGiAgKaiA+iE7290AJ+6yGxbc6M/TYy+7i1ajHHOG9yjRrOvWD76dXuetNOeHzroBIa48K/rFqxb8dMnHnlpZNCrV51STwEtm1ku92hicP+2HABkKAJnzGBaOgDQF4HF2Z5Kkxe25QCSypco1RJAafIS5J397TCGDNB1ea3Z9Dyvv1Kav8frD9tz7ttOOJQhPr7u+QdWrL1l8YpXtow0Gl5PqWDbjIiACzepn8FIM4Rjpr9vTHU6QtKgGNRkMCjDQZLD0zg5lM+Paci7dH3RZOzEIGNG4/6U4gDyqH8mOYBwv9AGVvc8t9kAr/mqWdu/Z+9Dz9ztwCNePRcA7nl+7W3rVvz8ySV/Hx5269VCqeIw5qDtck4dD17PAvtMNQcgZwCQaPIadwfAGDJirudVG03P47PK5YN33+mIveeef9RBlWLB9fi19y5e+MSzD6x82vN4X6XkMGah5XEedtuKg+NF3X/QRPdTzQFgDvvkDiB3ACl8fwRgyBCx7rpubQQK5e0qvR8++IQPHnR8yS4AwD1/efq2dat+8eSSv40MubVqsRSgQ8SJhxzS3AFMsANABBstIHK5N9pocpf6K6U37L7TUXvtcv5RB1eKDgAseXrD/y14cPm654dGa5bF+soli6HHuSBhnc0BoASn5A4gdwC5A5g+DkB4UJnNmMt5g7teo9FfLB+x425v2nnvf9n/qB6n6HuCu9av/tmqxS8OD3r1Kjqlsu0ULIsI/C4h6gruP6UcAOogoHFyAP42LYtxz2t6fGS0zhj2V4qH7Tn3iD3nnn/kQZViAQCWrNlw/6q1ty5ZuXFwpNH0eosF27II/Jns8r7JDiAeSxmzdBQHQLIzmLwOQIR6MMf99Q7g0xflRn+GG319VB5CQ/VmA7g3UOw5csfdTn79Xu8/8KiKXQCAh15Yd9f6pxa/9Jd71q8ZrFeBWT120UJ0LMvjHDjQWHD/thwAJj4ngs6YS1oHAPoisGHmqlbnB9JYQFqnEguroS9kZjMkgobrIcHmkWp/uTint+eCIw+a3Vt++3GHWgwBYOnTz9234ukFS1a9Mjg6VKvNqpQsxmxmcS6NZowNMYJUfEZhWI08+zcu2AoOQxwWHzkDswOIy7EgN3kJDWtq5A7GYi+Z5y2LMwOEHdDNHIYZwven3AHkDqD9Lt8QGoKmy6vNBnjunN6BHrv47n3nn7rbvke8Zi4AuNz7wbIH7lj/1P0b1jY5H6mOWIVi2SpYiA6zOHEfIaK2YJ+p4AAMI/e0Xb5tOwAWFOqRABuuB5wPV2uIsF1/X6VQOGf+/ifsv/sBc3cEANfj1963ZOGTzy5+agMn2jw8Oqun7DDLshjnHpEyNUzjABIZAKABDhovB2BQ9+zMAUgdwlo4Dmce3TN3ALkDGIvMAyP0PUHdc4FjrTZiF8o79PS9Z97h25Z7/+MNxzBkALDwhWfvWr/m0Zeev/PZNS7nw9UR2ymWnYKfGRAR5z4OkTsAvQOwkDFEImi6HnAaqtaQse36e8uOdeFRb+grFy86/jD/cB9d9/xDq9etfu6lhU+tG6nWbMsqOwWGaFtxRzdGc30n3gGgaXxj7gByB5A7gKnmAIQbEZHQZszlXpPzWq0GiP3F8hvn7n3w9q89ce6eR7x2rr/mwheevevZNY/+7YW7nl3T5Hy4OgKM9RbKFkDRthGQOPBgZhnBVHMA5pmrWR0Aoi9DhjYyRGx6Lieq191a02WI2/f3lh3nwqMO7qsULz4uMPpEcPU9i4ar9d8+sOyVoZGh0XpPsVAs2AXLIiDwYqXvSKchuwOQDf1UdQBogICmogPoJt8/kwPIjX5u9Nuhdfp1AgBoeN6o2+D1Zm+5x2bspLl7HrzDjifO3ePw177eX3PRCxvuXPcUIfx46cKa2/zb8CAQFa1Cj1PgRDZjBWaTL1JNhCSMEzc5AEg9FuqIoio6gHR8WR4cLz2oZgfAAImA+ZkUYcN1/S0NV+uex2f3lhmyw3ff+ZBddyrY9rtPPCzcHvzinkXD1cbvHlhaa7j/GBwCjn3lkmOhHSVVoBvyjqED0OPsBIAszvBAnBMgzg3G6AjFz0EaJqO8T2L6TJhC4YuvoVDsVfcfU4q9GiaSipWD5rpghqExCcMqbWcK4/65A8gdwHg4ANG4MEQLrCb3PKJas+k2G73lHoexE+fuefD2rz1x7h6H7/j6yPD8z6J7m5636C8b7np2TU+hOFivbR4ZZcwaKBX9DKNo20FmwIFz0mQJW8kByBmALiUX1UBDB+kH+J5HDLHaaNaaTRutV83q40Qlx77o6ENdjx+zz64Hvv61gtF/ZLhav/bBJbWG94/BYeDUXy4hYsG2GKDHCYhL3UztOwCUGTKY6NqdQg5AGeyOaVDbZHcA3Yd9cgeQO4BxdQBi0Rh8Z4CxM2g26v3lHhvZMTvvetTrdilZ9n8edpy46/dveOb+9etsi/3v4odqrssIXxwa9GlEZcvxJ9ggQMlyhIcHuCxhTRPrABiGDycB+IY+/MR1ueezbgiGqnUg8IjPKpcGyuXRRvPoPecePPd1NrMuPvbQgm1FW3702RceePIZBPz1A0vrDffloWHg1FcuIrKCbTGAuHwS4/u5A8gdQO4AcgcwaRwAJDBchmgBc0NnUG82Edlr+waqbvOk1+8xf8fXO4y9/9CjipYtHsz3Fz0w2mw4zHr4ufX3PLO24hQ8zl8aHOJEiEAEFSeQr4ke7KJtJx0AkU9Cwo4cAAGihahgsswP5zmPzhsRDFfrfmnb87zZpUpfuciJSo5z0ZGHFB17tN48bu9dD3r9juIxLnp6w6K1623LuubeJQ3XHanXt4xUHWb3loqIWHIsBPA7tgi0Wv/tOwBJ24fEES7ixLEp5wDQAAFNRQcwLrh/mgP4zMW50c+NfheNvnCfxTe6jzVbiAwsAKq7LiJWG82q27SQvbZvgHMo2fb7DjnCtljRcv6/w49OnuYfLnyw5roAxJAtem7DPeue6fF9AAEHeGlwkBOxiKVDgIQlx/H9BMu4/3IRmAC2VGtyoy9wzmdVSn2lInBkCJyoaDsXH3mIY1sMcbTeOH7v3Q7aeUdl5x9b/8I9TzzdWyo+8sxzDz65rqdQHKrVN42MOMzqL5YRwWJoWxYSeZyUGgPoBsWgnKnohqug6ABAbPKKyhjRi+JSupIZhEX2MGMwGH3pfTiEPaEfZyjwKgYagSWMJgoFZKWQm0XnRxkbqQyHadOYTjXcP6FblTuA3AGMrwNI5/v78bUFFkMk3x8QEtCWWo2ILLBe3ddvMRxpNk+Yu/sRO+3c9HjFKfz7EUeBefl/Cx+qNZss/CnOyUK2aMOGe595psdxiGc7P4ID8C37JUccUgizEz+hGW00jt9zt4MTJj4Gc9Y/f8/qZ3pKTq3h/vKBpY2myxCHqrXBap0hFh27XHCAg8WYYzEg4ByAAuXtCMzyDWgXHYAk9BZ/XdAUmsQOIB54qulMziTzMMkdwPjCPrkDyB3ApHIAmvSc0Mdb/Ie87roEEJZMXSBgiK/pG0AEhjjabB6/y26H77SzR8QQiahkO/96xJEwUcuyDc/f+9TaSqHgcUKAhudd88CSuusyQAIaHm1sqVYtiwHBQLHMgpk86Fg2AHEizgNGUGBVJSmI3AHkDiB3ALkDmMoOoA2dH2MxOTBXFljBo0vUcD3/BmaItaZbbTbDBxgY4qv7+kWjwABGG+5xu+562M47cyJmuHhazDeAsBAarveLhUvqTdeKLjEHBBiq17aMVi20AoAeYaBYDi0s2Wg5PjGfgHNAIkB/sKKWTTRxDkCEgCJ27UxxAKITmGQOYNxx/8wOwDQRLDf6udHvnr5/Z9snYBT3zFqIkcXy1w+ShqiHgMgCVm02a81m5qwlhoDCfcaBckmURPY/txg6lhWrHZHPVQ1+F3i8n0LjFaUMlxdAeYzKpfoh74oDQE3PgTKcHZJNXokisLZZDIWYWS4Iq70C0W6hOuwl2EckgwNI7r+0fSObS3SQEe6vGfgObT4L0xL3F/dBHgpvQ77kS5cWJXhoOV203SXWGgXwW8bEG91mTIl0kKC/WBwolTpwANE6nAg4KYaYgJqeZ2ZZTLorkvwQp+wNhuN5j02n5yXLkjuAfJkmC+k+jPxExw4A8zM7ha53vozJAeQ3e750Izqb6rfSlDgWyrZjSryMW2tfxzO5wfwe69wBKDi4FsXKcf8W6+S4P8B44P5maCXbNiF1+wrXHn3USDNUpK1jIc3+Y4t9E2esI4TKF0gtOloxrYlJX1SMdw/1DWIAkRQoinPtY4E5Cn4rOWhFHfJuKhSD5pzEx0XqedNg5Zj4HEz3J2rt7MzC/c3byTOAfOlOIDb1MwC5cNriWNAc1uJkuChoiDfHtHO0lQ8ux/27vrDchOXLFHt0ssMNOH6/ApNq01Mczhn33aA8wjVCQPmSLzM4Ipssx4Ldt6wTfiwoZwqY32OT/1jsnO/fxndz3D98wCcI9087FhCGjJuPl1K2H0hM6+b6phxL/CDrcVWfn67MMEAfEwftPmBUfoiamwIcXNPclGi2Uq4LJgehQDh8BgQMHQmlGgAqunK63w17FCIFoaiZLGzFogjHR0NNwrT/qNzmFEqw6fj+we+KfQmtpoNB3GBInTw70wj3z/sA8qWboWWOyXYnyMeu5QVtMf11wD5udaQnv8cmZslrAPkydRfq3rM5/k+/9tGPW3onqe2iLOeaNEdLXbqWRN28U/LmgQQElC/5MoboMsdkOw6zu+vOUNXbGX/ni+0faTYe0aToXZgZz4ut7lJ7WkA57p95nRz3b7H/2Y+F2tg+Srzy8FjEfSbNsVC23820/4HVQwprEpjYPghce3n7unMe1hJ8qTcRR9Yei78dUvct2U+gHxwP+lm7aj2AQOkbUB6kWEeIBOyeEm0TyjnMwPfHFvdAdNoEbaKZjfuL380zgHxpD8nIMdlJe1A45XmOKIpV5vfYeKVuwpLXAPJlxviucf1KvkwKgza2tWbewvL7Pl8y2kOcykKS5mPBcfuRiYv6J8kVoS6cMmw7ZKb8eel8sfU948pu57i/Zj8zrJPj/i32fxyOxaAjlAWTHdv+px4LheeTNPumYuvCd3X7hv6wmmib4rGEe4hKDwFqzVOCjy8MCdDQ8xOYMmrMHCbqB5F2ECo6P8HcBb09ENZvyffHZN0l2gNqjeNnub7St6Y07i8XXfIMIF9ax7GTLKLBbh8LToWLYDwWGJfr0vbGaAyxefKi4Fh/O39eOoCA8iVfpphvmlSQzATCRWM2edT+Pm1FM0ud/ZW6fP6mXyUhdwD5kjUoy49lKxl747F0hP5jqoHDCT4W1IGjE2FnqcvrT9Hnxc75/u0cS4Z1cty/xf5361hanzeZPx5z7TMdC6TrCLU8FtT2Kwi7IWj+iAaR1FkF4ZribGFBrIGEub7C1hI6P2HvgAAByxi6OE9YtGiYXksQxq3H20HxeBPvo3nLIOgjxRUCcS6CfP5T5x+0GAqfvEZouP+Vq6O5H6Yg399UA8j7APIFDE+R5p/5sXRjp2jsBzWl0zI0H0tap3CLLuL2T6x5g9kHH0z15yWHgPJlqruqifq1GUGRoMz4CG61vevSLlE3EaKpuuQZwNR8Qsf+3vQAEZhGCY59+13dfwNcTKnHQpNn/9O370tVG45F3BTJAmyGOBgBg81J8FGrfUubeyaefzTKrZG6zyjTWFHcABmwjPTzjyJ0k9jfjs4/Zrvuac/LeD/LHW+TVAdg0gLKcf/M60wk7m+YfTqW99FNjPIJ6tpvmfjXY9o+QALLFi9wIiUf27FERH5IORaSP8fkdjD1+qI0rxhRS7QHZcitsk0Cw9zgJKYvXGuKJmIK3w0aAky6QAZoXtD9l3Y1qEMox6K9H1A+zATWj5p7QNhg6jXS3//tPS8Z7jHo0vMLmY4FOt5mDgHly7TCNnAcD3WSnifq0jrjv5Nq0oZduAokHhuNx7mb1s9L7gDyJV8mtSOjrptvmjLGjSbAmc1slaDcAeRLnr1Mrmg93+d8mbDl/wctaNP6sTISDgAAAABJRU5ErkJggg==", "apple": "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"};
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
    return res.end(JSON.stringify({ name: 'BushiChat', short_name: 'BushiChat', description: 'BushiChat — محادثات ومجموعات وحالة ومكالمات صوت وفيديو', lang: 'ar', dir: 'rtl', display: 'standalone', start_url: '/', background_color: '#f2f7f5', theme_color: '#063f3a', icons: [{src:'/icon-192.png',sizes:'192x192',type:'image/png',purpose:'any'},{src:'/icon-512.png',sizes:'512x512',type:'image/png',purpose:'any'},{src:'/icon-maskable-512.png',sizes:'512x512',type:'image/png',purpose:'maskable'}] }));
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
      if (data.length > 11000000) return sendJson(res, 400, { error: 'الرسالة الصوتية طويلة جدًا (الحد 10 دقائق)، سجّل رسالة أقصر' });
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
      if (duration > 240) return sendJson(res, 400, { error: 'فيديو الحالة أطول من 4 دقائق، اختر فيديو أقصر' });
      if (data.length > 23000000) return sendJson(res, 400, { error: 'فيديو الحالة كبير جدًا (الحد حوالي 17 ميغابايت)، صوّر بجودة أقل أو فيديو أقصر' });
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
<title>BushiChat — الإصدار 8 (نسخة تجريبية)</title>
<link rel="manifest" href="/manifest.json"><link rel="icon" href="/icon-192.png"><link rel="apple-touch-icon" href="/apple-touch-icon.png"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="BushiChat"><meta name="theme-color" content="#063f3a">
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
</style></head><body>
<div id="errbar"></div><div id="toast"></div>
<div class="wrap">
<div id="authview">
<div class="hdr"><img src="/icon-192.png" alt="" style="width:42px;height:42px;border-radius:11px"><h1>BushiChat</h1><span class="sub">الإصدار 8 — نسخة تجريبية</span></div>
<div class="login">
<img src="/icon-192.png" alt="BushiChat" style="width:96px;height:96px;border-radius:24px;display:block;margin:18px auto 8px"><h2>أهلًا بك في BushiChat</h2>
<p>محادثات ومجموعات وحالة ومكالمات صوت وفيديو — الإصدار 8<br>التسجيل برقم الهاتف فقط، والاسم اختياري وتقدر تضيفه لاحقًا من الإعدادات</p>
<div class="tabs"><button type="button" id="tabNew" class="on" onclick="setTab(1)">حساب جديد</button><button type="button" id="tabLogin" onclick="setTab(0)">تسجيل دخول</button></div>
<label>رقم الهاتف</label>
<div class="phonerow"><button type="button" class="ccbtn" id="ccBtn" onclick="openCc('auth')">🇱🇧 لبنان +961 ▾</button><input class="field" id="inPhone" inputmode="tel" placeholder="رقمك بدون الصفر"></div>
<label>رمز سري من 4 أرقام</label><input class="field" id="inPin" inputmode="numeric" maxlength="4" type="password" placeholder="••••">
<button type="button" class="bigbtn" id="authBtn" onclick="doAuth()">إنشاء الحساب</button>
<div class="credit">BushiChat — الإصدار 8<br>صُمّم هذا التطبيق على يد <b>أحمد برجاوي</b><br>المكالمات تحتاج رابطًا آمنًا HTTPS وإذن الكاميرا والميكروفون</div>
</div></div>
<div id="homeview" class="hidden">
<div class="hdr"><img src="/icon-192.png" alt="" style="width:40px;height:40px;border-radius:10px"><div style="flex:1;min-width:0"><h1 style="font-size:19px">BushiChat</h1><div class="sub" id="myInfo"></div></div><div class="avatar" id="myAvatar" style="width:40px;height:40px;font-size:17px">؟</div></div>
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
<div style="color:#667781;font-size:13px;margin-top:9px">فيديو الحالة حتى 4 دقائق، وكل الحالات تختفي بعد 24 ساعة.</div>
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
• <b>الرسالة الصوتية:</b> اضغط مطولًا على 🎤 وتكلم ثم اتركه للإرسال، أو انقر مرة للتسجيل وانقر ⏹ للإرسال — حتى <b>10 دقائق</b> للرسالة الواحدة.<br>• <b>فيديو الحالة:</b> حتى <b>4 دقائق</b>، من هاتفك أو تصوير مباشر.<br>
• <b>إذا ما اشتغل الميكروفون أو الكاميرا:</b> روح على «الإعدادات ← إعدادات الكاميرا والميكروفون» تحت، وجرّب أزرار السماح والمعاينة هناك. وتذكّر إنو في طبقتين للإذن: إذن الموقع لهذا الرابط من المتصفح، وإذن تطبيق الهاتف (Chrome أو BushiChat) من إعدادات الهاتف ← التطبيقات ← الأذونات.<br>
• <b>المكالمات</b> تحتاج إنترنت ورابطًا آمنًا HTTPS، والطرف الثاني لازم يكون مسجّلًا بنفس الرابط.<br>
• <b>جهات الاتصال:</b> من تطبيق أندرويد المثبّت اضغط «مزامنة جهات اتصال الهاتف» لتشوف مين من أسماء هاتفك مسجّل ومين تدعوه. رابط الويب ما بيقدر يقرأ جهات اتصال الهاتف، فاستخدم «إضافة برقم» من هون.<br>• <b>الحظر:</b> افتح محادثة الشخص واضغط ⋮ فوق ← حظر.<br>
• النسخة تجريبية: الحسابات ممكن تنمسح عند تحديث الخادم المجاني، سجّل من جديد بنفس رقمك.
</div>
</div>
<div class="setsec"><h3>ℹ️ حول التطبيق</h3>
<div class="hint" style="font-size:15px;color:inherit;text-align:center">
<img src="/icon-192.png" alt="" style="width:72px;height:72px;border-radius:18px;display:block;margin:6px auto"><b>BushiChat</b> — الإصدار 8 (تجريبي)<br>
محادثات ومجموعات وحالة ومكالمات صوت وفيديو<br>
التسجيل برقم الهاتف فقط، مع مزامنة جهات اتصال الهاتف وإعدادات كاميرا وميكروفون داخل التطبيق<br>رسائل صوتية حتى 10 دقائق وفيديو حالة حتى 4 دقائق<br>
صُمّم هذا التطبيق على يد <b>أحمد برجاوي</b>
</div>
<button type="button" class="bigbtn red" style="padding:14px" onclick="logout()">تسجيل الخروج ⎋</button>
</div>
</div>
<div class="credit">BushiChat — الإصدار 8<br>صُمّم هذا التطبيق على يد <b>أحمد برجاوي</b></div>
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
<div id="statusRec"><video id="statusRecVideo" autoplay playsinline muted></video><div id="statusRecBar"><span id="statusRecTimer" style="font-weight:800">0:00 / 4:00</span><button type="button" style="background:#e53935;color:#fff" onclick="stopStatusRecord(true)">⏹ إنهاء ونشر</button><button type="button" style="background:rgba(255,255,255,.2);color:#fff" onclick="stopStatusRecord(false)">إلغاء</button></div></div>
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
    statusDurMs=Math.max(3000,Math.min(240000,(s.duration||30)*1000));
    vid.onloadedmetadata=function(){if(vid.duration&&isFinite(vid.duration))statusDurMs=Math.min(240000,vid.duration*1000);};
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
  if(duration>240){toast('فيديو الحالة أطول من 4 دقائق، اختر فيديو أقصر');return;}
  if(blob.size>17000000){toast('فيديو الحالة كبير جدًا (الحد حوالي 17 ميغابايت)، صوّر بجودة أقل أو فيديو أقصر');return;}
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
  if(file.size>17000000){toast('فيديو الحالة كبير جدًا (الحد حوالي 17 ميغابايت)، صوّر بجودة أقل أو فيديو أقصر');return;}
  var url=URL.createObjectURL(file);var v=document.createElement('video');
  v.preload='metadata';
  v.onloadedmetadata=function(){
    var dur=v.duration||0;URL.revokeObjectURL(url);
    if(dur>240){toast('فيديو الحالة أطول من 4 دقائق، اختر فيديو أقصر');return;}
    publishStatusVideo(file,dur);
  };
  v.onerror=function(){URL.revokeObjectURL(url);toast('تعذّرت قراءة الفيديو، جرّب فيديو آخر');};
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
    try{stRecorder=makeRecorder(stream,['video/mp4','video/webm;codecs=vp8,opus','video/webm'],{videoBitsPerSecond:600000,audioBitsPerSecond:64000});}catch(e){toast('تصوير الفيديو غير مدعوم في هذا التطبيق/المتصفح ('+((e&&e.name)||'MediaRecorder')+') 🎥',9000);stopStatusRecord(false);return;}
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
