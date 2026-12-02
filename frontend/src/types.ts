// TacticRoom DTO types.
// Mirrors contracts/openapi.yaml component schemas (v1.0.0). snake_case, opaque IDs.
// The frontend treats IDs as opaque strings — never parsed or ordered.

export type Role = "owner" | "player";
export type Phase = "attacking" | "defending" | "transition" | "set_piece";
export type Formation = "4-3-3" | "4-4-2";
export type TacticStatus = "draft" | "shared";
export type InvitationStatus = "pending" | "accepted" | "revoked" | "expired";

export interface User {
  id: string;
  name: string;
  email: string;
}

export interface PublicUser {
  id: string;
  name: string;
}

export interface Team {
  id: string;
  name: string;
  owner_id: string;
  created_at: string;
}

export interface Membership {
  id: string;
  team_id: string;
  user: PublicUser;
  role: Role;
  joined_at: string;
}

export interface TeamMembership {
  team: Team;
  membership: Membership;
}

export interface Session {
  user: User;
  csrf_token: string;
  session_expires_at: string;
}

export interface Csrf {
  csrf_token: string;
}

export interface Invitation {
  id: string;
  team_id: string;
  role: "player";
  status: InvitationStatus;
  created_at: string;
  expires_at: string;
  accepted_by: string | null;
  accepted_at: string | null;
  revoked_at: string | null;
}

export interface InvitationCreated {
  invitation: Invitation;
  token: string;
}

export interface InvitationPreview {
  team: { id: string; name: string };
  role: "player";
  expires_at: string;
}

export interface InvitationAccepted {
  invitation_id: string;
  team: Team;
  membership: Membership;
}

export interface PlayerMarker {
  marker_id: string;
  shirt_number: number;
  label: string;
  x: number;
  y: number;
}

export interface Arrow {
  arrow_id: string;
  start_x: number;
  start_y: number;
  end_x: number;
  end_y: number;
}

export interface Tactic {
  id: string;
  team_id: string;
  title: string;
  phase: Phase;
  formation: Formation;
  instructions: string;
  status: TacticStatus;
  version: number;
  players: PlayerMarker[];
  arrows: Arrow[];
  created_at: string;
  updated_at: string;
  updated_by: string;
  shared_at: string | null;
  last_mutation_id: string;
}

export interface TacticMutation {
  tactic: Tactic;
  client_mutation_id: string;
}

export interface Comment {
  id: string;
  tactic_id: string;
  author: PublicUser;
  body: string;
  client_request_id: string;
  created_at: string;
}

export interface CommentCreated {
  comment: Comment;
  replayed: boolean;
}

export interface Page {
  next_cursor: string | null;
  has_more: boolean;
}

// ---- Pagination envelopes ----
export interface TeamsPage {
  items: TeamMembership[];
  page: Page;
}
export interface MembersPage {
  items: Membership[];
  page: Page;
}
export interface InvitationsPage {
  items: Invitation[];
  page: Page;
}
export interface TacticsPage {
  items: Tactic[];
  page: Page;
}
export interface CommentsPage {
  items: Comment[];
  page: Page;
}

// ---- WebSocket presence + snapshot ----
export interface Presence {
  user: PublicUser;
  role: Role;
  connection_count: number;
  is_editing: boolean;
}

export interface Snapshot {
  tactic: Tactic;
  viewer_membership: Membership;
  comments: CommentsPage;
  presence: Presence[];
}

// ---- WebSocket server events (discriminated by `type`) ----
interface EventBase {
  event_id: string;
  sequence: number;
  tactic_id: string;
  version: number;
  server_timestamp: string;
}
export interface SnapshotEvent extends EventBase {
  type: "snapshot";
  payload: Snapshot;
}
export interface TacticUpdatedEvent extends EventBase {
  type: "tactic.updated";
  payload: TacticMutation;
}
export interface CommentCreatedEvent extends EventBase {
  type: "comment.created";
  payload: { comment: Comment };
}
export interface CommentDeletedEvent extends EventBase {
  type: "comment.deleted";
  payload: { comment_id: string; deleted_at: string };
}
export interface PresenceChangedEvent extends EventBase {
  type: "presence.changed";
  payload: { presence: Presence[] };
}
export interface AccessRevokedEvent extends EventBase {
  type: "access.revoked";
  payload: {
    reason: "membership_removed" | "session_expired" | "session_revoked";
  };
}

export type ServerEvent =
  | SnapshotEvent
  | TacticUpdatedEvent
  | CommentCreatedEvent
  | CommentDeletedEvent
  | PresenceChangedEvent
  | AccessRevokedEvent;

export interface PresenceSetMessage {
  type: "presence.set";
  payload: { is_editing: boolean };
}

export interface TacticCreateRequest {
  title: string;
  formation: Formation;
  phase: Phase;
  instructions?: string;
  client_mutation_id: string;
}

// ---- Envelopes ----
export interface SuccessEnvelope<T> {
  data: T;
  request_id: string;
}

export type ErrorCode =
  | "validation_failed"
  | "invalid_json"
  | "invalid_cursor"
  | "unauthenticated"
  | "invalid_credentials"
  | "forbidden"
  | "csrf_invalid"
  | "origin_not_allowed"
  | "not_found"
  | "version_conflict"
  | "email_in_use"
  | "team_full"
  | "already_member"
  | "idempotency_key_reused"
  | "comment_deleted"
  | "invitation_expired"
  | "invitation_revoked"
  | "invitation_used"
  | "payload_too_large"
  | "unsupported_media_type"
  | "rate_limited"
  | "internal_error"
  | "service_unavailable";

export interface ErrorField {
  path: string;
  code: string;
  message: string;
}

export interface ApiErrorBody {
  error: {
    code: ErrorCode;
    message: string;
    fields?: ErrorField[];
    details?: Record<string, unknown> & {
      base_version?: number;
      current_version?: number;
      current_tactic?: Tactic;
    };
  };
  request_id: string;
}

export interface VersionConflictBody {
  error: {
    code: "version_conflict";
    message: string;
    details: {
      base_version: number;
      current_version: number;
      current_tactic: Tactic;
    };
  };
  request_id: string;
}
