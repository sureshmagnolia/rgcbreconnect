/**
 * RGCB ReConnect — private media store on Google Drive.
 *
 * Only the ReConnect server talks to this script. Browsers never call it directly.
 * Every request must carry an HMAC-SHA256 signature made with SHARED_SECRET.
 * Requests expire after 5 minutes, and each signature works only once.
 * Files stay PRIVATE in your Drive (never shared by link). The script only ever touches
 * files inside the one folder named by FOLDER_ID.
 *
 * Setup (Project Settings → Script properties):
 *   SHARED_SECRET = a long random string (the same value as MEDIA_SCRIPT_SECRET in Vercel)
 *   FOLDER_ID     = ID of a new, empty Drive folder (from its URL)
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
      case 'upload': return json_(upload_(req));
      case 'get':    return json_(get_(req));
      case 'delete': return json_(remove_(req));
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
