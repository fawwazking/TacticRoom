import { NetworkError, fromErrorBody } from "@/api/api-error";
import type {
  Comment,
  CommentCreated,
  Invitation,
  InvitationAccepted,
  InvitationCreated,
  InvitationPreview,
  Membership,
  Session,
  Tactic,
  TacticCreateRequest,
  TacticMutation,
  TeamMembership,
} from "@/types";

// Real HTTP transport for /api/v1.
// - Browser sends the HttpOnly tr_session cookie via credentials:"include".
// - Origin is set by the browser; mutations carry X-CSRF-Token from the client.
// - No mock fallback here: a failing API must surface as a real error.
// The mock transport (mock-api.ts) implements the same surface so the app
// never knows which one is wired in.

export interface TacticPatch {
  base_version: number;
  client_mutation_id: string;
  title?: string;
  phase?: Tactic["phase"];
  instructions?: string;
  formation?: Tactic["formation"];
  players?: Tactic["players"];
  arrows?: Tactic["arrows"];
}

export type Paged<T> = {
  items: T[];
  next_cursor: string | null;
  has_more: boolean;
};

export interface TacticApi {
  csrf(): Promise<{ csrf_token: string }>;
  register(i: { name: string; email: string; password: string }): Promise<Session>;
  login(i: { email: string; password: string }): Promise<Session>;
  me(): Promise<Session>;
  logout(): Promise<void>;

  listTeams(p?: { limit?: number; cursor?: string }): Promise<Paged<TeamMembership>>;
  createTeam(name: string): Promise<TeamMembership>;
  getTeam(id: string): Promise<TeamMembership>;
  listMembers(
    teamId: string,
    p?: { limit?: number; cursor?: string },
  ): Promise<Paged<Membership>>;
  removeMember(teamId: string, membershipId: string): Promise<void>;

  createInvitation(teamId: string): Promise<InvitationCreated>;
  listInvitations(
    teamId: string,
    p?: { limit?: number; cursor?: string },
  ): Promise<Paged<Invitation>>;
  revokeInvitation(teamId: string, invitationId: string): Promise<void>;
  previewInvitation(token: string): Promise<InvitationPreview>;
  acceptInvitation(token: string): Promise<InvitationAccepted>;

  listTactics(
    teamId: string,
    p?: { limit?: number; cursor?: string; q?: string; status?: "draft" | "shared" },
  ): Promise<Paged<Tactic>>;
  createTactic(teamId: string, body: TacticCreateRequest): Promise<TacticMutation>;
  getTactic(id: string): Promise<Tactic>;
  patchTactic(id: string, body: TacticPatch): Promise<TacticMutation>;
  shareTactic(
    id: string,
    body: { base_version: number; client_mutation_id: string },
  ): Promise<TacticMutation>;

  listComments(
    tacticId: string,
    p?: { limit?: number; cursor?: string },
  ): Promise<Paged<Comment>>;
  createComment(
    tacticId: string,
    body: { body: string; client_request_id: string },
  ): Promise<CommentCreated>;
  deleteComment(tacticId: string, commentId: string): Promise<void>;

  // Dashboard feed: the most recent team comments, newest first.
  listRecentComments(teamId: string, limit?: number): Promise<ActivityItem[]>;
}

export interface ActivityItem {
  comment: Comment;
  tactic: Pick<Tactic, "id" | "title">;
}

type Query = Record<string, string | number | undefined>;

function qs(query: Query): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v !== undefined && v !== "") sp.set(k, String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : "";
}

export class HttpApi implements TacticApi {
  private _csrf: string | null = null;

  constructor(private readonly baseUrl: string) {}

  private setCsrf(t: string | null) {
    this._csrf = t;
  }

  private async raw<T>(
    method: string,
    path: string,
    body?: unknown,
    isMutation = false,
  ): Promise<T> {
    const headers: Record<string, string> = {};
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (isMutation && this._csrf) headers["X-CSRF-Token"] = this._csrf;

    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}${path}`, {
        method,
        credentials: "include",
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
    } catch {
      throw new NetworkError();
    }

    const text = await res.text();
    const json = text ? safeJson(text) : undefined;
    const retryAfter = res.headers.get("Retry-After")
      ? Number(res.headers.get("Retry-After"))
      : undefined;

    if (res.status === 204) return undefined as T;
    if (!res.ok) throw fromErrorBody(res.status, json, retryAfter);

    // Rotate stored CSRF when a session response carries a fresh token.
    const envelope = json as { data?: Session } | undefined;
    if (envelope && envelope.data && "csrf_token" in envelope.data) {
      this.setCsrf(envelope.data.csrf_token);
    }
    return (envelope?.data ?? undefined) as T;
  }

  // ---- auth ----
  async csrf() {
    const r = await this.raw<{ csrf_token: string }>("GET", "/auth/csrf");
    this.setCsrf(r.csrf_token);
    return r;
  }
  async register(i: { name: string; email: string; password: string }) {
    if (this._csrf === null) await this.csrf();
    return this.raw<Session>("POST", "/auth/register", i, true);
  }
  async login(i: { email: string; password: string }) {
    if (this._csrf === null) await this.csrf();
    return this.raw<Session>("POST", "/auth/login", i, true);
  }
  me() {
    return this.raw<Session>("GET", "/auth/me");
  }
  async logout() {
    await this.raw<void>("POST", "/auth/logout", undefined, true);
    this.setCsrf(null);
  }

  // ---- teams ----
  listTeams(p?: { limit?: number; cursor?: string }) {
    return this.raw<Paged<TeamMembership>>("GET", `/teams${qs(p ?? {})}`);
  }
  createTeam(name: string) {
    return this.raw<TeamMembership>("POST", "/teams", { name }, true);
  }
  getTeam(id: string) {
    return this.raw<TeamMembership>("GET", `/teams/${enc(id)}`);
  }
  listMembers(teamId: string, p?: { limit?: number; cursor?: string }) {
    return this.raw<Paged<Membership>>(
      "GET",
      `/teams/${enc(teamId)}/members${qs(p ?? {})}`,
    );
  }
  async removeMember(teamId: string, membershipId: string) {
    await this.raw<void>(
      "DELETE",
      `/teams/${enc(teamId)}/members/${enc(membershipId)}`,
      undefined,
      true,
    );
  }

  // ---- invitations ----
  createInvitation(teamId: string) {
    return this.raw<InvitationCreated>(
      "POST",
      `/teams/${enc(teamId)}/invitations`,
      {},
      true,
    );
  }
  listInvitations(teamId: string, p?: { limit?: number; cursor?: string }) {
    return this.raw<Paged<Invitation>>(
      "GET",
      `/teams/${enc(teamId)}/invitations${qs(p ?? {})}`,
    );
  }
  async revokeInvitation(teamId: string, invitationId: string) {
    await this.raw<void>(
      "DELETE",
      `/teams/${enc(teamId)}/invitations/${enc(invitationId)}`,
      undefined,
      true,
    );
  }
  previewInvitation(token: string) {
    return this.raw<InvitationPreview>("POST", "/invitations/preview", { token });
  }
  acceptInvitation(token: string) {
    return this.raw<InvitationAccepted>("POST", "/invitations/accept", { token }, true);
  }

  // ---- tactics ----
  listTactics(teamId: string, p?: {
    limit?: number;
    cursor?: string;
    q?: string;
    status?: "draft" | "shared";
  }) {
    return this.raw<Paged<Tactic>>(
      "GET",
      `/teams/${enc(teamId)}/tactics${qs(p ?? {})}`,
    );
  }
  createTactic(teamId: string, body: TacticCreateRequest) {
    return this.raw<TacticMutation>(
      "POST",
      `/teams/${enc(teamId)}/tactics`,
      body,
      true,
    );
  }
  getTactic(id: string) {
    return this.raw<Tactic>("GET", `/tactics/${enc(id)}`);
  }
  patchTactic(id: string, body: TacticPatch) {
    return this.raw<TacticMutation>("PATCH", `/tactics/${enc(id)}`, body, true);
  }
  shareTactic(
    id: string,
    body: { base_version: number; client_mutation_id: string },
  ) {
    return this.raw<TacticMutation>("POST", `/tactics/${enc(id)}/share`, body, true);
  }

  // ---- comments ----
  listComments(tacticId: string, p?: { limit?: number; cursor?: string }) {
    return this.raw<Paged<Comment>>(
      "GET",
      `/tactics/${enc(tacticId)}/comments${qs(p ?? {})}`,
    );
  }
  createComment(
    tacticId: string,
    body: { body: string; client_request_id: string },
  ) {
    return this.raw<CommentCreated>(
      "POST",
      `/tactics/${enc(tacticId)}/comments`,
      body,
      true,
    );
  }
  async deleteComment(tacticId: string, commentId: string) {
    await this.raw<void>(
      "DELETE",
      `/tactics/${enc(tacticId)}/comments/${enc(commentId)}`,
      undefined,
      true,
    );
  }

  // The backend does not expose a cross-tactic activity feed yet, so the real
  // transport builds it from per-tactic comment pages. ponytail: N+1 comment
  // fetches; add a `GET /teams/{id}/activity` endpoint in the backend and use
  // it here when available.
  async listRecentComments(teamId: string, limit = 5): Promise<ActivityItem[]> {
    const page = await this.listTactics(teamId, { limit: 50 });
    const results = await Promise.all(
      page.items.map(async (t) => {
        const c = await this.listComments(t.id, { limit: 20 });
        return c.items.map((comment) => ({ comment, tactic: { id: t.id, title: t.title } }));
      }),
    );
    return results
      .flat()
      .sort((a, b) => b.comment.created_at.localeCompare(a.comment.created_at))
      .slice(0, limit);
  }
}

function enc(id: string): string {
  return encodeURIComponent(id);
}
function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
