export type Program = "phd" | "msc" | "postdoc" | "project_fellow" | "faculty" | "staff" | "other"
  | "trainee" | "visiting" | "technical" | "admin_staff" | "support";
export type MemberStatus = "unclaimed" | "pending" | "verified" | "suspended";
export type OpportunityType = "phd" | "postdoc" | "industry" | "grant" | "collaboration" | "internship" | "other";

export interface Profile {
  id: string;
  user_id: string | null;
  status: MemberStatus;
  is_seeded: boolean;
  full_name: string;
  program: Program;
  batch_year: number | null;
  end_year: number | null;
  pi_name: string | null;
  scientist_id?: string | null;
  division: string | null;
  thesis_title: string | null;
  current_position: string | null;
  current_org: string | null;
  city: string | null;
  country: string | null;
  bio: string | null;
  keywords: string[];
  orcid: string | null;
  linkedin_url: string | null;
  website_url: string | null;
  mentor_applications: boolean;
  mentor_relocation: string[];
  can_refer: boolean;
  avatar: string | null;
  /** Department / facility / section (see units). */
  unit_id?: string | null;
  /** A typed unit name not yet linked by a moderator. */
  unit_text?: string | null;
  /** How they like to be introduced: Dr., Prof., … */
  title?: string | null;
  /** Old mixed category: asked once to pick the role that fits. */
  role_review?: boolean;
  help_with?: string[];
}

export interface JoinRequest {
  id: string;
  user_id: string;
  profile_id: string | null;
  full_name: string;
  program: Program;
  batch_year: number | null;
  end_year: number | null;
  pi_name: string | null;
  division: string | null;
  evidence: string | null;
  email: string | null;
  status: "pending" | "approved" | "rejected";
  reviewer_note: string | null;
  photo: string | null;
  vouchers: string | null;
  supervisor_id: string | null;
  scientist_id?: string | null;
  unit_id?: string | null;
  unit_text?: string | null;
  phone?: string | null;
  whatsapp?: string | null;
  created_at: string;
}

export interface PendingApplication {
  id: string;
  full_name: string;
  program: Program;
  batch_year: number | null;
  end_year: number | null;
  pi_name: string | null;
  scientist_id?: string | null;
  division: string | null;
  evidence: string | null;
  vouchers: string | null;
  photo: string | null;
  created_at: string;
  email: string | null; // admins only
  endorsement_count: number;
  endorsed_by_me: boolean;
  endorsers: string[];
  supervisor_id: string | null;
  supervisor_name: string | null;
  names_me_as_supervisor: boolean;
  unit_name?: string | null;
  i_am_colleague?: boolean;
}

export interface FacultyEntry {
  id: string;
  full_name: string;
  division: string | null;
}

export interface Opportunity {
  id: string;
  author_id: string;
  type: OpportunityType;
  title: string;
  organization: string;
  location: string | null;
  country: string | null;
  description: string;
  apply_url: string | null;
  deadline: string | null;
  can_refer: boolean;
  is_open: boolean;
  created_at: string;
}

export type PostKind = "update" | "memory" | "wish" | "general";

export interface MediaItem {
  id: string;
  mime: string;
  name: string | null;
  thumb: string | null;
  width: number | null;
  height: number | null;
}

export interface PersonLite {
  id: string;
  user_id: string | null;
  full_name: string;
  avatar: string | null;
  program: Program;
  batch_year: number | null;
}

export interface FeedComment {
  id: string;
  body: string;
  created_at: string;
  author_id: string;
  author: PersonLite | null;
}

export interface FeedPost {
  id: string;
  author_id: string;
  kind: PostKind;
  tag: string | null;
  body: string;
  about_profile: string | null;
  created_at: string;
  author: PersonLite | null;
  about: PersonLite | null;
  media: MediaItem[];
  reactions: { emoji: string; count: number; mine: boolean }[];
  comments: FeedComment[];
}

/** An RGCB scientist (current or former) shown in the PI / Lab picker. */
export interface Scientist {
  id: string;
  full_name: string;
  designation: string | null;
  division: string | null;
  is_current: boolean;
  on_reconnect: boolean;
}
