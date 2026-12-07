// Digital Asset Links: tells Android that the RGCB ReConnect app (android/) belongs to this website,
// so it opens full-screen with no address bar. Fingerprints are public certificate hashes, not secrets.
// After enabling Play App Signing, add Google's app-signing fingerprint (Play Console → Test and release → App integrity)
// to the Vercel variable ANDROID_CERT_SHA256 (comma-separated for more than one).
const UPLOAD_KEY = "80:0C:1B:A5:EE:4E:F2:CA:60:04:26:48:F1:E5:86:20:19:55:77:BD:F0:B8:05:31:E4:00:98:C8:4C:3B:79:C0";

export const dynamic = "force-dynamic";

export function GET() {
  const extra = (process.env.ANDROID_CERT_SHA256 ?? "").split(",").map((s) => s.trim().toUpperCase())
    .filter((s) => /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(s));
  return Response.json([{
    relation: ["delegate_permission/common.handle_all_urls"],
    target: { namespace: "android_app", package_name: "com.rgcbreconnect.app", sha256_cert_fingerprints: [...new Set([UPLOAD_KEY, ...extra])] },
  }], { headers: { "cache-control": "public, max-age=3600" } });
}
