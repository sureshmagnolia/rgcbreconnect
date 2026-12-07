/**
 * RGCB ReConnect — private media store on Google Drive, and essential email via Gmail.
 *
 * Only the ReConnect server talks to this script. Browsers never call it directly.
 * Every request must carry an HMAC-SHA256 signature made with SHARED_SECRET.
 * Requests expire after 5 minutes, and each signature works only once.
 * Files stay PRIVATE in your Drive (never shared by link). The script only ever touches
 * files inside the one folder named by FOLDER_ID.
 *
 * Email: the "mail" action sends plain-text emails from the Google account that owns this script
 * (use a dedicated account such as rgcb.reconnect@gmail.com, so your personal address stays private).
 * The message itself is covered by the signature, and a daily cap protects your Gmail quota.
 *
 * Setup (Project Settings → Script properties):
 *   SHARED_SECRET    = a long random string (the same value as MEDIA_SCRIPT_SECRET in Vercel)
 *   FOLDER_ID        = ID of a new, empty Drive folder (from its URL)
 *   MAIL_DAILY_LIMIT = optional, emails per day (default 80; free Gmail allows about 100)
 * Deploy → New deployment → Web app → Execute as: Me, Who has access: Anyone.
 * Put the /exec URL in Vercel as MEDIA_SCRIPT_URL. Never commit it or the secret.
 */

var MAX_BYTES = 4 * 1024 * 1024;
var ALLOWED_MIME = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf'];

function doGet() {
  // Reveal nothing to casual visitors.
  return ContentService.createTextOutput('ok');
}

function doPost(e) {
  try {
    var req = JSON.parse(e.postData.contents);
    verify_(req);
    switch (req.action) {
      case 'ping':   return json_({ ok: true });
      case 'check':  return json_(check_());
      case 'upload': return json_(upload_(req));
      case 'get':    return json_(get_(req));
      case 'delete': return json_(remove_(req));
      case 'mail':   return json_(mail_(req));
      default:       return json_({ error: 'unknown action' });
    }
  } catch (err) {
    return json_({ error: String((err && err.message) || err) });
  }
}

function verify_(req) {
  var props = PropertiesService.getScriptProperties();
  var secret = props.getProperty('SHARED_SECRET');
  if (!secret || secret.length < 32) throw new Error('not configured');
  var ts = Number(req.ts);
  if (!ts || Math.abs(Date.now() - ts) > 5 * 60 * 1000) throw new Error('expired');
  var msg = [req.action, req.id || '', req.sha256 || '', ts].join('|');
  var expected = hex_(Utilities.computeHmacSha256Signature(msg, secret));
  if (!safeEqual_(expected, String(req.sig || ''))) throw new Error('unauthorized');
  // Single use: block replays of a captured request.
  var cache = CacheService.getScriptCache();
  if (cache.get('sig:' + expected)) throw new Error('replayed');
  cache.put('sig:' + expected, '1', 600);
}

/** Setup check for the admin page: can we open the folder, and how much email quota is left today? */
function check_() {
  var out = { ok: true, version: 3 };
  try { out.folder = folder_().getName(); } catch (e) { out.ok = false; out.folderError = String(e.message || e); }
  try { out.mailQuota = MailApp.getRemainingDailyQuota(); } catch (e) { out.mailError = String(e.message || e); }
  var props = PropertiesService.getScriptProperties();
  out.mailLimit = Number(props.getProperty('MAIL_DAILY_LIMIT')) || 80;
  out.mailSentToday = Number(props.getProperty('mail:' + Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd'))) || 0;
  return out;
}

function folder_() {
  return DriveApp.getFolderById(PropertiesService.getScriptProperties().getProperty('FOLDER_ID'));
}

/** Only files inside our folder may be read or deleted, never anything else in your Drive. */
function ownFile_(id) {
  if (!/^[A-Za-z0-9_-]{10,100}$/.test(String(id))) throw new Error('bad id');
  var file = DriveApp.getFileById(id);
  var folderId = folder_().getId();
  var parents = file.getParents();
  while (parents.hasNext()) if (parents.next().getId() === folderId) return file;
  throw new Error('not found');
}

function upload_(req) {
  if (ALLOWED_MIME.indexOf(req.mime) < 0) throw new Error('type not allowed');
  var bytes = Utilities.base64Decode(req.data);
  if (bytes.length === 0 || bytes.length > MAX_BYTES) throw new Error('bad size');
  var sha = hex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, bytes));
  if (sha !== req.sha256) throw new Error('checksum mismatch');
  var name = String(req.name || 'file').replace(/[^\w.\- ]+/g, '_').slice(0, 120);
  var file = folder_().createFile(Utilities.newBlob(bytes, req.mime, name));
  return { id: file.getId(), size: bytes.length };
}

function get_(req) {
  var blob = ownFile_(req.id).getBlob();
  return { data: Utilities.base64Encode(blob.getBytes()), mime: blob.getContentType() };
}

function remove_(req) {
  ownFile_(req.id).setTrashed(true);
  return { ok: true };
}

var EMAIL_RE = /^[^\s@<>(),;:"\[\]]{1,64}@[A-Za-z0-9.-]{1,190}\.[A-Za-z]{2,24}$/;

/** Send one plain-text email. The signed sha256 covers to, reply-to, subject and body, so nothing can be swapped. */
function mail_(req) {
  var to = String(req.to || ''), replyTo = String(req.replyTo || '');
  var subject = String(req.subject || ''), body = String(req.body || '');
  var html = req.html == null ? null : String(req.html);   // optional branded HTML version
  if (!EMAIL_RE.test(to)) throw new Error('bad recipient');
  if (replyTo && !EMAIL_RE.test(replyTo)) throw new Error('bad reply-to');
  if (!subject || subject.length > 200 || /[\r\n]/.test(subject)) throw new Error('bad subject');
  if (!body || body.length > 10000) throw new Error('bad body');
  if (html !== null && (!html || html.length > 60000)) throw new Error('bad html');
  var parts = [to, replyTo, subject, body];
  if (html !== null) parts.push(html);
  var digest = hex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,
    parts.join('\n'), Utilities.Charset.UTF_8));
  if (digest !== req.sha256) throw new Error('checksum mismatch');

  // Daily cap, counted per calendar day in India, well inside Gmail's own limit.
  var props = PropertiesService.getScriptProperties();
  var limit = Number(props.getProperty('MAIL_DAILY_LIMIT')) || 80;
  var day = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd');
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var key = 'mail:' + day, sent = Number(props.getProperty(key)) || 0;
    if (sent >= limit || MailApp.getRemainingDailyQuota() < 1) throw new Error('daily email limit reached');
    var opts = { name: 'RGCB ReConnect' };
    if (replyTo) opts.replyTo = replyTo;
    if (html !== null) opts.htmlBody = html;   // text body stays as the plain-text alternative
    MailApp.sendEmail(to, subject, body, opts);
    props.setProperty(key, String(sent + 1));
    return { ok: true, left: limit - sent - 1 };
  } finally {
    lock.releaseLock();
  }
}

function hex_(bytes) {
  return bytes.map(function (b) { return ('0' + (b & 0xff).toString(16)).slice(-2); }).join('');
}

function safeEqual_(a, b) {
  if (a.length !== b.length) return false;
  var diff = 0;
  for (var i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
