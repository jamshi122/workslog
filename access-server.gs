// Works Log - access server (email code + Google Authenticator)
// Paste this whole file into Extensions > Apps Script of a NEW Google Sheet.
// Then run setup() once, and deploy as a Web app (see ACCESS-SETUP.md).
var SHEET_NAME = 'Devices';
var CODE_MINUTES = 15;

function sh_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var s = ss.getSheetByName(SHEET_NAME);
  if (!s) {
    s = ss.insertSheet(SHEET_NAME);
    s.appendRow(['Time', 'Name', 'Device', 'Status', 'Last seen']);
    s.setFrozenRows(1);
  }
  return s;
}
function out_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
function row_(s, dev) {
  var n = s.getLastRow();
  if (n < 2) return 0;
  var v = s.getRange(2, 3, n - 1, 1).getValues();
  for (var i = 0; i < v.length; i++) if (String(v[i][0]) === dev) return i + 2;
  return 0;
}
function b32_(s) {
  var A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567', bits = 0, val = 0, out = [];
  s = String(s).replace(/=+$/, '').toUpperCase();
  for (var i = 0; i < s.length; i++) {
    val = (val << 5) | A.indexOf(s.charAt(i));
    bits += 5;
    if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; }
  }
  return out;
}
function signed_(a) { return a.map(function (b) { return b > 127 ? b - 256 : b; }); }
function totp_(secret, step) {
  var key = signed_(b32_(secret));
  var msg = signed_([0, 0, 0, 0, (step >>> 24) & 255, (step >>> 16) & 255, (step >>> 8) & 255, step & 255]);
  var h = Utilities.computeHmacSha1Signature(msg, key);
  var o = h[19] & 15;
  var bin = ((h[o] & 127) << 24) | ((h[o + 1] & 255) << 16) | ((h[o + 2] & 255) << 8) | (h[o + 3] & 255);
  var code = String(bin % 1000000);
  while (code.length < 6) code = '0' + code;
  return code;
}
function totpOk_(secret, code) {
  var t = Math.floor(new Date().getTime() / 30000);
  for (var d = -1; d <= 1; d++) if (totp_(secret, t + d) === code) return true;
  return false;
}
function owner_() { return Session.getEffectiveUser().getEmail(); }

// Run this ONCE from the editor. It creates the sheet and emails you the Google Authenticator key.
function setup() {
  sh_();
  var A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567', sec = '';
  for (var i = 0; i < 16; i++) sec += A.charAt(Math.floor(Math.random() * 32));
  PropertiesService.getScriptProperties().setProperty('TOTP_SECRET', sec);
  MailApp.sendEmail(owner_(), 'Works Log: Google Authenticator key',
    'Open Google Authenticator, tap +, choose "Enter a setup key".\n' +
    'Account name: Works Log\nYour key: ' + sec + '\nType of key: Time based\n\n' +
    'Keep this email private. Anyone with this key can create access codes.');
}

function doGet(e) {
  var p = (e && e.parameter) || {}, a = p.action, dev = String(p.device || '').slice(0, 64);
  if (!dev) return out_({ ok: false, error: 'No device' });
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var s = sh_(), r = row_(s, dev), cache = CacheService.getScriptCache(), now = new Date();
    var name = String(p.name || '').slice(0, 60);

    if (a === 'request') {
      var cnt = Number(cache.get('cnt') || 0);
      if (cnt >= 20) return out_({ ok: false, error: 'Too many requests. Try again later.' });
      cache.put('cnt', String(cnt + 1), 3600);
      var code = ('000000' + Math.floor(Math.random() * 1000000)).slice(-6);
      cache.put('p_' + dev, code, CODE_MINUTES * 60);
      cache.put('t_' + dev, '0', CODE_MINUTES * 60);
      if (!r) s.appendRow([now, name || 'Unknown', dev, 'pending', now]);
      else if (name) s.getRange(r, 2).setValue(name);
      MailApp.sendEmail(owner_(), 'Works Log access code for ' + (name || 'a new phone'),
        'Code: ' + code + '\n\n' + (name || 'Someone') + ' asked to use Works Log. ' +
        'If you approve, tell them this code. It works for ' + CODE_MINUTES + ' minutes.\n' +
        'If you do not know this person, ignore this email.');
      return out_({ ok: true });
    }

    if (a === 'verify') {
      var vk = 'v_' + dev, vn = Number(cache.get(vk) || 0);
      if (vn >= 10) return out_({ ok: false, error: 'Too many tries. Wait an hour.' });
      cache.put(vk, String(vn + 1), 3600);
      var given = String(p.code || ''), want = cache.get('p_' + dev), tries = Number(cache.get('t_' + dev) || 0), ok = false;
      if (want && tries < 5) {
        if (given === want) { ok = true; cache.remove('p_' + dev); }
        else cache.put('t_' + dev, String(tries + 1), CODE_MINUTES * 60);
      }
      if (!ok) {
        var sec = PropertiesService.getScriptProperties().getProperty('TOTP_SECRET');
        if (sec && /^\d{6}$/.test(given) && totpOk_(sec, given)) ok = true;
      }
      if (!ok) return out_({ ok: false, error: 'Wrong or expired code' });
      if (!r) s.appendRow([now, name || 'Unknown', dev, 'approved', now]);
      else { s.getRange(r, 4).setValue('approved'); s.getRange(r, 5).setValue(now); if (name) s.getRange(r, 2).setValue(name); }
      var nm = r ? String(s.getRange(r, 2).getValue()) : (name || 'Unknown');
      return out_({ ok: true, name: nm });
    }

    if (a === 'status') {
      if (!r) return out_({ ok: true, status: 'unknown' });
      s.getRange(r, 5).setValue(now);
      return out_({ ok: true, status: String(s.getRange(r, 4).getValue()).toLowerCase() });
    }
    return out_({ ok: false, error: 'Unknown action' });
  } finally {
    lock.releaseLock();
  }
}
