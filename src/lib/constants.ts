import type { OpportunityType, Program } from "./types";

/** How each role is shown. Every group has its own name: nobody is "Other". */
export const PROGRAMS: Record<Program, string> = {
  msc: "MSc Biotechnology",
  phd: "PhD",
  trainee: "Trainee / intern",
  postdoc: "Postdoc",
  project_fellow: "Project fellow (JRF / SRF / RA)",
  visiting: "Visiting researcher",
  faculty: "Scientist",
  technical: "Technical staff",
  admin_staff: "Administration & accounts",
  support: "Support services",
  staff: "RGCB staff",
  other: "RGCB member",
};

/** Role groups, in the order shown everywhere. Same weight for every group. */
export const ROLE_GROUPS: { key: string; label: string; roles: Program[] }[] = [
  { key: "students", label: "Students", roles: ["msc", "phd", "trainee"] },
  { key: "research", label: "Research staff", roles: ["postdoc", "project_fellow", "visiting"] },
  { key: "scientists", label: "Scientists", roles: ["faculty"] },
  { key: "staff", label: "Staff", roles: ["technical", "admin_staff", "support", "staff"] },
];
export const roleGroup = (p: Program) => ROLE_GROUPS.find((g) => g.roles.includes(p))?.key ?? "other";

/** Roles someone can pick when joining or adding a role ("staff" is the old mixed category). */
export const PICKABLE_ROLES = ROLE_GROUPS.map((g) => ({ ...g, roles: g.roles.filter((r) => r !== "staff") }));

/** "Scientist" / "Former scientist", otherwise the role's name. */
export function roleLabel(p: Program, endYear?: number | null): string {
  if (p === "faculty") return endYear ? "Former scientist" : "Scientist";
  return PROGRAMS[p] ?? "RGCB member";
}

/**
 * Where someone belonged, by role: a lab, their class (MSc / trainees), a department, or either for technical staff.
 * Nobody is asked for a "supervisor" unless they had one.
 */
export type HomeKind = "self" | "lab" | "class" | "unit" | "lab_or_unit";
export function homeKind(p: Program | ""): HomeKind {
  if (p === "faculty") return "self";
  if (p === "msc" || p === "trainee") return "class";
  if (p === "phd" || p === "postdoc" || p === "project_fellow" || p === "visiting") return "lab";
  if (p === "technical" || p === "other") return "lab_or_unit";
  return "unit";
}

/** "Happy to help with": open to every member, whatever their role. */
export const HELP_WITH: Record<string, string> = {
  careers: "Careers & next steps",
  techniques: "Lab techniques",
  instruments: "Instruments & facilities",
  admin_grants: "Admin, purchase & grants",
  teaching: "Teaching & exams",
};

/** Adds the person's chosen title (Dr., Prof.) unless their name already starts with it. */
export function withTitle(name: string, title?: string | null): string {
  const t = title?.trim();
  if (!t) return name;
  const key = (w: string) => w.replace(/\.$/, "").toLowerCase();
  return key(name.trim().split(/\s+/)[0] ?? "") === key(t.split(/\s+/)[0]) ? name : `${t} ${name}`;
}

// Editable list. Free text is also accepted, so this only drives filter chips.
export const OPPORTUNITY_TYPES: Record<OpportunityType, string> = {
  phd: "PhD position",
  postdoc: "Postdoc / Fellowship",
  industry: "Industry R&D",
  grant: "Grant / Funding",
  collaboration: "Collaboration",
  internship: "Internship / Project",
  other: "Other",
};

export const DISCLAIMER =
  "RGCB ReConnect is an independent, volunteer-run alumni initiative. It is not operated, endorsed or funded by BRIC-Rajiv Gandhi Centre for Biotechnology.";

/** Must match endorsement_threshold() in the database. */
export const ENDORSEMENTS_NEEDED = 3;

export const POST_TAGS: Record<string, string> = {
  new_job: "💼 New position",
  paper: "📄 New paper",
  grant: "💰 Grant / fellowship",
  defense: "🎓 Thesis defended",
  award: "🏅 Award",
  throwback: "🕰️ Throwback",
  lab_fail: "😅 Lab fail",
  bioart: "🎨 Bio-art",
  other: "✨ Other",
};
export const REACTIONS = ["🎉", "❤️", "👏", "🧬", "😂", "🙏"] as const;

/** Today's date in India (RGCB's home time zone), as YYYY-MM-DD. */
export function todayIST(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
}

/** Badges are earned by helping others and taking part, never by posting a lot. */
export const BADGES: Record<string, { icon: string; label: string; how: string }> = {
  founding:     { icon: "🌱", label: "Founding member", how: "One of the first 100 members" },
  connector:    { icon: "🤝", label: "Connector", how: "Vouched for 5 people who joined" },
  referrer:     { icon: "🔑", label: "Referrer", how: "Offers internal referrals" },
  mentor:       { icon: "🧭", label: "Mentor", how: "Reviews applications or advises on moving abroad" },
  lab_head:     { icon: "🔬", label: "Lab head", how: "RGCB faculty / scientist" },
  globetrotter: { icon: "✈️", label: "Globetrotter", how: "Shared 3 trips in “I’m in town”" },
  regular:      { icon: "☕", label: "Regular", how: "Attended 3 community events" },
  quiz_whiz:    { icon: "🧠", label: "Quiz whiz", how: "10 correct quiz answers" },
  spotlight:    { icon: "🌟", label: "Alumnus of the month", how: "Featured in the spotlight" },
};

export const EVENT_KINDS: Record<string, string> = {
  science_chai: "☕ Science Chai", ama: "🎤 Ask me anything", reunion: "🎓 Reunion", meetup: "📍 Meetup", other: "📅 Event",
};

/** wa.me link for a phone number ("+91 98765 43210" → https://wa.me/919876543210). */
export const whatsappLink = (n: string) => `https://wa.me/${n.replace(/[^0-9]/g, "")}`;
