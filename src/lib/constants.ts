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
export const DIVISIONS = [
  "Cancer Research",
  "Pathogen Biology",
  "Neurobiology",
  "Plant Biotechnology & Disease Biology",
  "Cardiovascular & Diabetes Biology",
  "Reproductive Biology",
  "Chemical Biology",
  "Molecular Diagnostics",
  "Transdisciplinary Biology",
  "Other",
];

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
