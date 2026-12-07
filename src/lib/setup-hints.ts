import "server-only";

/** Turns an Apps Script / Drive failure into a plain-language fix. Only ever shown to admins. */
export function mediaHint(raw: string): string {
  const m = raw.toLowerCase();
  if (m.includes("looks wrong"))
    return "MEDIA_SCRIPT_URL in Vercel must look like https://script.google.com/macros/s/…/exec (the Web app URL from Deploy → Manage deployments, not the editor URL, and no extra spaces or slash at the end).";
  if (m.includes("bad response") || m.includes("unexpected token") || m.includes("json"))
    return "Google returned a web page instead of the script's answer. In Apps Script → Deploy → Manage deployments → Edit, set 'Who has access' to 'Anyone' (not 'Anyone with Google account'), and use the URL ending in /exec, not /dev.";
  if (m.includes("not configured"))
    return "In Apps Script → Project Settings → Script properties, SHARED_SECRET is missing or shorter than 32 characters.";
  if (m.includes("unauthorized"))
    return "MEDIA_SCRIPT_SECRET in Vercel doesn't match SHARED_SECRET in the script's properties. Paste the same value in both (watch for spaces), then redeploy in Vercel.";
  if (m.includes("permission") || m.includes("authoriz"))
    return "The script isn't allowed to use Drive or Gmail yet. In the Apps Script editor, pick any function and click Run, approve the permissions, then Deploy → Manage deployments → Edit → New version.";
  if (m.includes("no item with the given id") || m.includes("getfolderbyid") || m.includes("not found") || m.includes("folder"))
    return "FOLDER_ID in the script's properties is wrong. Open the Drive folder and copy the part of the URL after /folders/ (it must be in the same Google account that owns the script).";
  if (m.includes("unknown action"))
    return "The deployed script is an old version. Paste the latest apps-script/Code.gs, then Deploy → Manage deployments → Edit → Version: New version → Deploy.";
  if (m.includes("timeout") || m.includes("aborted") || m.includes("fetch failed"))
    return "The script took too long or couldn't be reached. Try again; if it keeps happening, check the script's Executions page in Apps Script for errors.";
  if (m.includes("media_files") || m.includes("violates") || m.includes("jwt") || m.includes("invalid api key"))
    return "The file reached Drive, but saving its record failed. Check that SUPABASE_SERVICE_ROLE_KEY in Vercel is this project's service_role / secret key.";
  return "See Vercel → Logs for \"[media upload]\", and the script's Executions page in Apps Script.";
}
