import type { OpportunityType, Program } from "./types";

export const PROGRAMS: Record<Program, string> = {
  phd: "PhD",
  msc: "MSc Biotechnology",
  postdoc: "Postdoc",
  project_fellow: "Project Fellow / Staff",
  faculty: "Faculty / Scientist (current or former)",
  staff: "Technical / Admin Staff",
  other: "Other",
};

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
