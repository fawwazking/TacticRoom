import {
  ApiRequestError,
} from "@/api/api-error";
import type {
  TacticApi,
  Paged,
  TacticPatch,
  ActivityItem,
} from "@/api/http-api";
import { presetPlayers, newTacticPlayers, MAX_ARROWS } from "@/lib/preset";
import type {
  Comment,
  CommentCreated,
  ErrorCode,
  Invitation,
  InvitationAccepted,
  InvitationCreated,
  InvitationPreview,
  Membership,
  Phase,
  PlayerMarker,
  Role,
  Session,
  Tactic,
  TacticCreateRequest,
  TacticMutation,
  Team,
  User,
} from "@/types";

// Explicit in-memory mock transport. It mirrors the real contract (rules in
// decisions.md D01–D10) so every UI state — conflict, 409, 410, draft
// visibility, idempotent comments — behaves like production. It is NOT a
// fallback: it is only used when the app is explicitly launched in mock mode.

let idc = 0;
const uid = (p: string) => `${p}_${Date.now().toString(36)}_${(idc++).toString(36)}`;
const now = () => new Date().toISOString();
const delay = (ms = 120) => new Promise((r) => setTimeout(r, ms));

const PHASES: Phase[] = ["attacking", "defending", "transition", "set_piece"];
const FORMATIONS = ["4-3-3", "4-4-2"] as const;

class MockApi implements TacticApi {
  private readonly users: User[] = [
    { id: "usr_owner", name: "Pelatih Arif", email: "pelatih@tactic.test" },
    { id: "usr_player", name: "Rizky Pratama", email: "rizky@tactic.test" },
  ];
  private readonly sessions = new Map<string, { user: User; csrf: string }>();
  private readonly teams = new Map<string, Team>();
  private readonly members = new Map<string, Membership>();
  private readonly invitations = new Map<string, Invitation>();
  private readonly invToken = new Map<string, string>(); // token -> invitation id
  private readonly tactics = new Map<string, Tactic>();
  private readonly comments = new Map<string, Comment[]>();

  constructor(private anonCsrf: string = "mock-anon-csrf") {
    this.restoreSession();
  }

  private session() {
    for (const s of this.sessions.values()) {
      if (s.csrf === this.anonCsrf) return s;
    }
    return null;
  }

  // Keep the in-memory session across a hard reload so the mock behaves like a
  // real cookie-authed SPA (a refresh must not log you out). Guarded for
  // non-browser/test environments where sessionStorage is unavailable.
  private ssKey() {
    return "tacticroom-mock-session";
  }
  private restoreSession() {
    try {
      const raw = window?.sessionStorage?.getItem(this.ssKey());
      if (!raw) return;
      const { csrf, user } = JSON.parse(raw) as { csrf: string; user: User };
      this.sessions.set(csrf, { user, csrf });
      this.anonCsrf = csrf;
    } catch {
      /* sessionStorage unavailable — run stateless */
    }
  }
  private persistSession() {
    try {
      const s = this.session();
      if (!s) return;
      window?.sessionStorage?.setItem(
        this.ssKey(),
        JSON.stringify({ csrf: s.csrf, user: s.user }),
      );
    } catch {
      /* noop */
    }
  }

  // ---------------- auth ----------------
  async csrf() {
    await delay(60);
    return { csrf_token: this.anonCsrf };
  }

  async register(i: { name: string; email: string; password: string }) {
    await delay();
    this.assertText(i.name, 2, 60, "/name");
    if (this.users.some((u) => u.email.toLowerCase() === i.email.toLowerCase())) {
      throw this.err(409, "email_in_use", "Email sudah digunakan.", {
        fields: [{ path: "/email", code: "duplicate", message: "Email sudah terdaftar." }],
      });
    }
    if (!this.okPassword(i.password)) throw this.err(422, "validation_failed", "Password tidak valid.", {
      fields: [{ path: "/password", code: "invalid", message: "Password 12–128 karakter." }],
    });
    const user: User = {
      id: uid("usr"),
      name: i.name.trim(),
      email: i.email.trim().toLowerCase(),
    };
    this.users.push(user);
    return this.newSession(user);
  }

  async login(i: { email: string; password: string }) {
    await delay();
    const user = this.users.find(
      (u) => u.email.toLowerCase() === i.email.trim().toLowerCase(),
    );
    // The in-memory mock keeps no stored credentials (a security boundary in the
    // real backend, not the mock). It accepts any password of the valid length
    // for any registered email, so demo flows work offline. ponytail: length-only
    // check; a real backend must verify the actual password hash.
    if (!user || !this.okPassword(i.password)) {
      throw this.err(401, "invalid_credentials", "Email atau password salah.");
    }
    return this.newSession(user);
  }

  async me() {
    await delay(60);
    const s = this.session();
    if (!s) throw this.err(401, "unauthenticated", "Sesi tidak valid.");
    return this.sessionResponse(s.user);
  }

  async logout() {
    await delay(60);
    this.session(); // presence only; mock keeps state
    this.sessions.clear();
    this.anonCsrf = uid("csrf");
    try {
      window?.sessionStorage?.removeItem(this.ssKey());
    } catch {
      /* noop */
    }
  }

  // ---------------- teams ----------------
  async listTeams() {
    await delay();
    const s = this.session();
    if (!s) throw this.err(401, "unauthenticated", "Sesi tidak valid.");
    const items = [...this.members.values()].filter((m) => m.user.id === s.user.id);
    return {
      items: items.map((m) => ({
        team: this.teams.get(m.team_id)!,
        membership: m,
      })),
      next_cursor: null,
      has_more: false,
    };
  }

  async createTeam(name: string) {
    await delay();
    const s = this.session();
    if (!s) throw this.err(401, "unauthenticated", "Sesi tidak valid.");
    this.assertText(name, 2, 60, "/name");
    const team: Team = {
      id: uid("team"),
      name: name.trim(),
      owner_id: s.user.id,
      created_at: now(),
    };
    this.teams.set(team.id, team);
    const membership: Membership = {
      id: uid("mem"),
      team_id: team.id,
      user: { id: s.user.id, name: s.user.name },
      role: "owner",
      joined_at: now(),
    };
    this.members.set(membership.id, membership);
    return { team, membership };
  }

  async getTeam(id: string) {
    await delay(60);
    const s = this.session();
    if (!s) throw this.err(401, "unauthenticated", "Sesi tidak valid.");
    const m = [...this.members.values()].find(
      (x) => x.team_id === id && x.user.id === s.user.id,
    );
    if (!m) throw this.err(404, "not_found", "Tim tidak ditemukan.");
    return { team: this.teams.get(id)!, membership: m };
  }

  async listMembers(teamId: string) {
    await delay(60);
    const s = this.session();
    if (!s) throw this.err(401, "unauthenticated", "Sesi tidak valid.");
    this.team(teamId, s.user.id);
    const items = [...this.members.values()].filter((m) => m.team_id === teamId);
    return { items, next_cursor: null, has_more: false };
  }

  async removeMember(teamId: string, membershipId: string) {
    await delay();
    const s = this.session();
    if (!s) throw this.err(401, "unauthenticated", "Sesi tidak valid.");
    const team = this.team(teamId, s.user.id);
    if (team.membership.role !== "owner") {
      throw this.err(403, "forbidden", "Hanya pemilik tim yang dapat menghapus anggota.");
    }
    const target = this.members.get(membershipId);
    if (!target || target.team_id !== teamId) {
      throw this.err(404, "not_found", "Anggota tidak ditemukan.");
    }
    if (target.user.id === team.membership.user.id) {
      throw this.err(403, "forbidden", "Pemilik tidak dapat menghapus dirinya sendiri.");
    }
    this.members.delete(membershipId);
  }

  // ---------------- invitations ----------------
  async createInvitation(teamId: string) {
    await delay();
    const s = this.session();
    if (!s) throw this.err(401, "unauthenticated", "Sesi tidak valid.");
    const team = this.team(teamId, s.user.id);
    if (team.membership.role !== "owner") {
      throw this.err(403, "forbidden", "Hanya pemilik tim yang dapat mengundang.");
    }
    const memberCount = [...this.members.values()].filter((m) => m.team_id === teamId).length;
    if (memberCount >= 30) throw this.err(409, "team_full", "Kapasitas tim penuh.");
    const id = uid("inv");
    const created = now();
    const expires = new Date(new Date(created).getTime() + 7 * 864e5).toISOString();
    const invitation: Invitation = {
      id,
      team_id: teamId,
      role: "player",
      status: "pending",
      created_at: created,
      expires_at: expires,
      accepted_by: null,
      accepted_at: null,
      revoked_at: null,
    };
    this.invitations.set(id, invitation);
    const token = uid("tok");
    this.invToken.set(token, id);
    const body: InvitationCreated = { invitation, token };
    return body;
  }

  async listInvitations(teamId: string) {
    await delay(60);
    const s = this.session();
    if (!s) throw this.err(401, "unauthenticated", "Sesi tidak valid.");
    const team = this.team(teamId, s.user.id);
    if (team.membership.role !== "owner") {
      throw this.err(403, "forbidden", "Hanya pemilik tim yang dapat melihat undangan.");
    }
    const items = [...this.invitations.values()].filter((i) => i.team_id === teamId);
    return { items, next_cursor: null, has_more: false };
  }

  async revokeInvitation(teamId: string, invitationId: string) {
    await delay(60);
    const s = this.session();
    if (!s) throw this.err(401, "unauthenticated", "Sesi tidak valid.");
    const team = this.team(teamId, s.user.id);
    if (team.membership.role !== "owner") {
      throw this.err(403, "forbidden", "Hanya pemilik tim yang dapat mencabut undangan.");
    }
    const inv = this.invitations.get(invitationId);
    if (!inv || inv.team_id !== teamId) {
      throw this.err(404, "not_found", "Undangan tidak ditemukan.");
    }
    if (inv.status === "accepted") {
      throw this.err(410, "invitation_used", "Undangan sudah diterima dan tidak dapat dicabut.");
    }
    inv.status = "revoked";
    inv.revoked_at = now();
  }

  async previewInvitation(token: string): Promise<InvitationPreview> {
    await delay(60);
    const s = this.session();
    if (!s) throw this.err(401, "unauthenticated", "Sesi tidak valid.");
    const invId = this.invToken.get(token);
    const inv = invId ? this.invitations.get(invId) : undefined;
    if (!inv) throw this.err(404, "not_found", "Undangan tidak dikenal.");
    const team = this.team(inv.team_id, null);
    return {
      team: { id: team.team.id, name: team.team.name },
      role: "player",
      expires_at: inv.expires_at,
    };
  }

  async acceptInvitation(token: string): Promise<InvitationAccepted> {
    await delay();
    const s = this.session();
    if (!s) throw this.err(401, "unauthenticated", "Sesi tidak valid.");
    const invId = this.invToken.get(token);
    const inv = invId ? this.invitations.get(invId) : undefined;
    if (!inv) throw this.err(404, "not_found", "Undangan tidak dikenal.");
    if (inv.status === "accepted") {
      throw this.err(410, "invitation_used", "Undangan sudah digunakan.");
    }
    if (inv.status === "revoked") throw this.err(410, "invitation_revoked", "Undangan dicabut.");
    if (inv.status === "expired" || new Date() >= new Date(inv.expires_at)) {
      throw this.err(410, "invitation_expired", "Undangan kedaluwarsa.");
    }
    const existing = [...this.members.values()].find(
      (m) => m.team_id === inv.team_id && m.user.id === s.user.id,
    );
    if (existing) throw this.err(409, "already_member", "Anda sudah anggota tim ini.");
    const memberCount = [...this.members.values()].filter((m) => m.team_id === inv.team_id).length;
    if (memberCount >= 30) throw this.err(409, "team_full", "Kapasitas tim penuh.");

    const team = this.teams.get(inv.team_id)!;
    const membership: Membership = {
      id: uid("mem"),
      team_id: inv.team_id,
      user: { id: s.user.id, name: s.user.name },
      role: "player",
      joined_at: now(),
    };
    this.members.set(membership.id, membership);
    inv.status = "accepted";
    inv.accepted_by = s.user.id;
    inv.accepted_at = now();
    this.invToken.delete(token);
    return { invitation_id: inv.id, team, membership };
  }

  // ---------------- tactics ----------------
  async listTactics(teamId: string, p?: { q?: string; status?: "draft" | "shared" }) {
    await delay();
    const s = this.session();
    if (!s) throw this.err(401, "unauthenticated", "Sesi tidak valid.");
    const team = this.team(teamId, s.user.id);
    let items = [...this.tactics.values()].filter((t) => t.team_id === teamId);
    if (team.membership.role === "player") {
      items = items.filter((t) => t.status === "shared");
    }
    if (p?.status === "shared") items = items.filter((t) => t.status === "shared");
    if (p?.status === "draft") items = items.filter((t) => t.status === "draft");
    if (p?.q) {
      const q = p.q.trim().toLowerCase();
      if (q) items = items.filter((t) => t.title.toLowerCase().includes(q));
    }
    items.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
    return { items, next_cursor: null, has_more: false };
  }

  async createTactic(teamId: string, body: TacticCreateRequest): Promise<TacticMutation> {
    await delay();
    const s = this.session();
    if (!s) throw this.err(401, "unauthenticated", "Sesi tidak valid.");
    const team = this.team(teamId, s.user.id);
    if (team.membership.role !== "owner") {
      throw this.err(403, "forbidden", "Hanya pelatih pemilik yang dapat membuat taktik.");
    }
    this.assertText(body.title, 2, 120, "/title");
    if (!PHASES.includes(body.phase)) throw this.err(422, "validation_failed", "Fase tidak valid.");
    if (!FORMATIONS.includes(body.formation)) {
      throw this.err(422, "validation_failed", "Formasi tidak valid.");
    }
    const id = uid("tac");
    const ts = now();
    const tactic: Tactic = {
      id,
      team_id: teamId,
      title: body.title.trim(),
      phase: body.phase,
      formation: body.formation,
      instructions: body.instructions ?? "",
      status: "draft",
      version: 1,
      players: newTacticPlayers(body.formation),
      arrows: [],
      created_at: ts,
      updated_at: ts,
      updated_by: s.user.id,
      shared_at: null,
      last_mutation_id: body.client_mutation_id,
    };
    this.tactics.set(id, tactic);
    this.comments.set(id, []);
    return { tactic, client_mutation_id: body.client_mutation_id };
  }

  async getTactic(id: string): Promise<Tactic> {
    await delay(60);
    const s = this.session();
    if (!s) throw this.err(401, "unauthenticated", "Sesi tidak valid.");
    const t = this.tactics.get(id);
    if (!t) throw this.err(404, "not_found", "Taktik tidak ditemukan.");
    const team = this.team(t.team_id, s.user.id);
    if (team.membership.role === "player" && t.status === "draft") {
      throw this.err(404, "not_found", "Taktik tidak ditemukan.");
    }
    return t;
  }

  async patchTactic(id: string, body: TacticPatch): Promise<TacticMutation> {
    await delay();
    const s = this.session();
    if (!s) throw this.err(401, "unauthenticated", "Sesi tidak valid.");
    const t = this.tactics.get(id);
    if (!t) throw this.err(404, "not_found", "Taktik tidak ditemukan.");
    const team = this.team(t.team_id, s.user.id);
    if (team.membership.role !== "owner") {
      throw this.err(403, "forbidden", "Hanya pelatih pemilik yang dapat mengubah taktik.");
    }
    if (body.base_version !== t.version) {
      throw this.conflict(t, body.base_version);
    }
    this.applyPatch(t, body);
    t.version += 1;
    t.updated_at = now();
    t.updated_by = s.user.id;
    t.last_mutation_id = body.client_mutation_id;
    return { tactic: structuredClone(t), client_mutation_id: body.client_mutation_id };
  }

  async shareTactic(
    id: string,
    body: { base_version: number; client_mutation_id: string },
  ): Promise<TacticMutation> {
    await delay();
    const s = this.session();
    if (!s) throw this.err(401, "unauthenticated", "Sesi tidak valid.");
    const t = this.tactics.get(id);
    if (!t) throw this.err(404, "not_found", "Taktik tidak ditemukan.");
    const team = this.team(t.team_id, s.user.id);
    if (team.membership.role !== "owner") {
      throw this.err(403, "forbidden", "Hanya pelatih pemilik yang dapat membagikan taktik.");
    }
    if (body.base_version !== t.version) {
      throw this.conflict(t, body.base_version);
    }
    if (t.status === "shared") {
      // No-op: already shared at the right version.
      return { tactic: structuredClone(t), client_mutation_id: body.client_mutation_id };
    }
    t.status = "shared";
    t.shared_at = now();
    t.version += 1;
    t.updated_at = now();
    t.updated_by = s.user.id;
    t.last_mutation_id = body.client_mutation_id;
    return { tactic: structuredClone(t), client_mutation_id: body.client_mutation_id };
  }

  private applyPatch(t: Tactic, body: TacticPatch) {
    if (body.title !== undefined) {
      this.assertText(body.title, 2, 120, "/title");
      t.title = body.title.trim();
    }
    if (body.phase !== undefined) {
      if (!PHASES.includes(body.phase)) throw this.err(422, "validation_failed", "Fase tidak valid.");
      t.phase = body.phase;
    }
    if (body.instructions !== undefined) {
      if (body.instructions.length > 5000) {
        throw this.err(422, "validation_failed", "Instruksi terlalu panjang.");
      }
      t.instructions = body.instructions;
    }
    if (body.formation !== undefined) {
      if (!FORMATIONS.includes(body.formation)) {
        throw this.err(422, "validation_failed", "Formasi tidak valid.");
      }
      t.formation = body.formation;
      const players = body.players ?? presetPlayers(body.formation, t.players);
      this.assertPlayers(players, "/players");
      t.players = players.map((p) => ({ ...p }));
    } else if (body.players !== undefined) {
      this.assertPlayers(body.players, "/players");
      t.players = body.players.map((p) => ({ ...p }));
    }
    if (body.arrows !== undefined) {
      if (body.arrows.length > MAX_ARROWS) {
        throw this.err(422, "validation_failed", "Maksimal 20 panah.");
      }
      const ids = new Set<string>();
      for (const a of body.arrows) {
        if (a.start_x === a.end_x && a.start_y === a.end_y) {
          throw this.err(422, "validation_failed", "Titik awal dan akhir panah harus berbeda.");
        }
        if (ids.has(a.arrow_id)) throw this.err(422, "validation_failed", "arrow_id harus unik.");
        ids.add(a.arrow_id);
        this.assertCoord(a.start_x, a.start_y, "/arrows");
        this.assertCoord(a.end_x, a.end_y, "/arrows");
      }
      t.arrows = body.arrows.map((a) => ({ ...a }));
    }
  }

  private assertPlayers(players: PlayerMarker[], path: string) {
    if (players.length !== 11) throw this.err(422, "validation_failed", "Tepat 11 penanda.", {
      fields: [{ path: `${path} (length)`, code: "out_of_range", message: "Tepat 11 penanda." }],
    });
    const ids = new Set<string>();
    const nums = new Set<number>();
    for (const p of players) {
      if (ids.has(p.marker_id)) throw this.err(422, "validation_failed", "marker_id harus unik.");
      ids.add(p.marker_id);
      if (nums.has(p.shirt_number)) throw this.err(422, "validation_failed", "Nomor harus unik.");
      nums.add(p.shirt_number);
      this.assertCoord(p.x, p.y, path);
      if (p.label.length < 1 || p.label.length > 40) {
        throw this.err(422, "validation_failed", "Label 1–40 karakter.", {
          fields: [{ path: `${path}/label`, code: "too_short", message: "Label 1–40 karakter." }],
        });
      }
    }
  }

  // ---------------- comments ----------------
  async listComments(tacticId: string): Promise<Paged<Comment>> {
    await delay(60);
    const s = this.session();
    if (!s) throw this.err(401, "unauthenticated", "Sesi tidak valid.");
    const t = this.tactics.get(tacticId);
    if (!t) throw this.err(404, "not_found", "Taktik tidak ditemukan.");
    const team = this.team(t.team_id, s.user.id);
    if (team.membership.role === "player" && t.status === "draft") {
      throw this.err(404, "not_found", "Taktik tidak ditemukan.");
    }
    const items = (this.comments.get(tacticId) ?? []).slice().sort((a, b) =>
      b.created_at.localeCompare(a.created_at),
    );
    return { items, next_cursor: null, has_more: false };
  }

  // Dashboard feed (mock): most recent comments across the team's tactics.
  async listRecentComments(teamId: string, limit = 5): Promise<ActivityItem[]> {
    await delay(60);
    const s = this.session();
    if (!s) throw this.err(401, "unauthenticated", "Sesi tidak valid.");
    const team = this.team(teamId, s.user.id);
    const visible = team.membership.role === "player"
      ? [...this.tactics.values()].filter((t) => t.team_id === teamId && t.status === "shared")
      : [...this.tactics.values()].filter((t) => t.team_id === teamId);
    const rows: ActivityItem[] = [];
    for (const t of visible) {
      for (const c of this.comments.get(t.id) ?? []) {
        rows.push({ comment: c, tactic: { id: t.id, title: t.title } });
      }
    }
    return rows
      .sort((a, b) => b.comment.created_at.localeCompare(a.comment.created_at))
      .slice(0, limit);
  }

  async createComment(
    tacticId: string,
    body: { body: string; client_request_id: string },
  ): Promise<CommentCreated> {
    await delay();
    const s = this.session();
    if (!s) throw this.err(401, "unauthenticated", "Sesi tidak valid.");
    const t = this.tactics.get(tacticId);
    if (!t) throw this.err(404, "not_found", "Taktik tidak ditemukan.");
    const team = this.team(t.team_id, s.user.id);
    const role: Role = team.membership.role;
    if (role === "player" && t.status === "draft") {
      throw this.err(404, "not_found", "Taktik tidak ditemukan.");
    }
    const trimmed = body.body.trim();
    if (!trimmed) throw this.err(422, "validation_failed", "Komentar tidak boleh kosong.", {
      fields: [{ path: "/body", code: "too_short", message: "Komentar tidak boleh kosong." }],
    });
    if (trimmed.length > 1000) {
      throw this.err(422, "validation_failed", "Komentar maksimal 1000 karakter.", {
        fields: [{ path: "/body", code: "too_long", message: "Maksimal 1000 karakter." }],
      });
    }
    const list = (this.comments.get(tacticId) ?? []) as (Comment & { deleted_at?: "deleted" })[];
    const existing = list.find(
      (c) =>
        c.client_request_id === body.client_request_id &&
        c.author.id === s.user.id,
    );
    if (existing) {
      if (existing.deleted_at === "deleted") {
        throw this.err(409, "comment_deleted", "Komentar sudah dihapus.");
      }
      if (existing.body !== trimmed) {
        throw this.err(409, "idempotency_key_reused", "Isi komentar berbeda untuk ID yang sama.");
      }
      return { comment: existing, replayed: true };
    }
    const comment: Comment & { deleted_at?: "deleted" } = {
      id: uid("com"),
      tactic_id: tacticId,
      author: { id: s.user.id, name: s.user.name },
      body: trimmed,
      client_request_id: body.client_request_id,
      created_at: now(),
    };
    list.push(comment);
    this.comments.set(tacticId, list);
    return { comment, replayed: false };
  }

  async deleteComment(tacticId: string, commentId: string) {
    await delay(60);
    const s = this.session();
    if (!s) throw this.err(401, "unauthenticated", "Sesi tidak valid.");
    const t = this.tactics.get(tacticId);
    if (!t) throw this.err(404, "not_found", "Taktik tidak ditemukan.");
    this.team(t.team_id, s.user.id);
    const list = this.comments.get(tacticId) ?? [];
    const c = list.find((x) => x.id === commentId) as
      | (Comment & { deleted_at?: "deleted" })
      | undefined;
    if (!c) throw this.err(404, "not_found", "Komentar tidak ditemukan.");
    if (c.author.id !== s.user.id) {
      throw this.err(403, "forbidden", "Anda hanya dapat menghapus komentar sendiri.");
    }
    if (c.deleted_at !== "deleted") (c as Comment & { deleted_at?: "deleted" }).deleted_at = "deleted";
  }

  // ---------------- helpers ----------------
  private sessionResponse(user: User): Session {
    const csrf = uid("csrf");
    this.sessions.set(csrf, { user, csrf });
    this.anonCsrf = csrf;
    return {
      user,
      csrf_token: csrf,
      session_expires_at: new Date(Date.now() + 7 * 864e5).toISOString(),
    };
  }
  private newSession(user: User): Session {
    const csrf = uid("csrf");
    this.sessions.set(csrf, { user, csrf });
    this.anonCsrf = csrf;
    this.persistSession();
    return {
      user,
      csrf_token: csrf,
      session_expires_at: new Date(Date.now() + 7 * 864e5).toISOString(),
    };
  }

  private team(teamId: string, userId: string | null) {
    const team = this.teams.get(teamId);
    if (!team) throw this.err(404, "not_found", "Tim tidak ditemukan.");
    if (userId) {
      const m = [...this.members.values()].find(
        (x) => x.team_id === teamId && x.user.id === userId,
      );
      if (!m) throw this.err(404, "not_found", "Tim tidak ditemukan.");
      return { team, membership: m };
    }
    const m = [...this.members.values()].find((x) => x.team_id === teamId && x.role === "owner");
    return { team, membership: m! };
  }

  private okPassword(p: string) {
    return p.length >= 12 && p.length <= 128;
  }
  private assertText(v: string, min: number, max: number, path: string) {
    const n = v.trim().length;
    if (n < min || n > max) {
      throw this.err(422, "validation_failed", "Teks tidak valid.", {
        fields: [{ path, code: "too_short", message: `Panjang ${min}–${max}.` }],
      });
    }
  }
  private assertCoord(x: number, y: number, path: string) {
    if (x < 0 || x > 100 || y < 0 || y > 100 || Number.isNaN(x) || Number.isNaN(y)) {
      throw this.err(422, "validation_failed", "Koordinat di luar 0–100.", {
        fields: [{ path, code: "out_of_range", message: "Koordinat harus antara 0 dan 100." }],
      });
    }
  }
  private err(
    status: number,
    code: ErrorCode,
    message: string,
    extra?: { fields?: import("@/types").ErrorField[] },
  ) {
    return new ApiRequestError({
      status,
      code,
      message,
      requestId: uid("req"),
      fields: extra?.fields,
    });
  }
  private conflict(t: Tactic, baseVersion: number) {
    return new ApiRequestError({
      status: 409,
      code: "version_conflict",
      message: "Versi server lebih baru. Perubahan lokal belum disimpan.",
      requestId: uid("req"),
      details: {
        base_version: baseVersion,
        current_version: t.version,
        current_tactic: structuredClone(t),
      },
    });
  }
}

export function createMockApi(): MockApi {
  const api = new MockApi();
  // Seed one shared demo team so the app opens with content.
  seedDemo(api);
  return api;
}

function seedDemo(api: MockApi) {
  // Directly populate internal state through the public API is messy; use the
  // public methods by forging a session. Simpler: build fixtures inline.
  const owner = { id: "usr_owner", name: "Pelatih Arif", email: "pelatih@tactic.test" };
  const player = { id: "usr_player", name: "Rizky Pratama", email: "rizky@tactic.test" };
  // Seed through private fields via structural access.
  const a = api as unknown as {
    users: import("@/types").User[];
    teams: Map<string, import("@/types").Team>;
    members: Map<string, import("@/types").Membership>;
    tactics: Map<string, import("@/types").Tactic>;
    comments: Map<string, import("@/types").Comment[]>;
  };

  if (!a.users.some((u) => u.id === owner.id)) a.users.push(owner);
  if (!a.users.some((u) => u.id === player.id)) a.users.push(player);

  const team: import("@/types").Team = {
    id: "team_demo",
    name: "Garuda Muda FC",
    owner_id: owner.id,
    created_at: "2026-11-20T08:00:00.000Z",
  };
  a.teams.set(team.id, team);

  const mOwner: import("@/types").Membership = {
    id: "mem_owner",
    team_id: team.id,
    user: { id: owner.id, name: owner.name },
    role: "owner",
    joined_at: "2026-11-20T08:00:00.000Z",
  };
  const mPlayer: import("@/types").Membership = {
    id: "mem_player",
    team_id: team.id,
    user: { id: player.id, name: player.name },
    role: "player",
    joined_at: "2026-11-21T09:30:00.000Z",
  };
  a.members.set(mOwner.id, mOwner);
  a.members.set(mPlayer.id, mPlayer);

  const tactic: import("@/types").Tactic = {
    id: "tac_demo",
    team_id: team.id,
    title: "Build up dari belakang",
    phase: "attacking",
    formation: "4-3-3",
    instructions: "Tarik lawan ke kanan. Cari umpan diagonal ke Yoga.",
    status: "shared",
    version: 2,
    players: [
      { marker_id: "mk_1", shirt_number: 1, label: "Aditya", x: 10, y: 50 },
      { marker_id: "mk_2", shirt_number: 3, label: "Bagas", x: 25, y: 18 },
      { marker_id: "mk_3", shirt_number: 4, label: "Dimas", x: 25, y: 39 },
      { marker_id: "mk_4", shirt_number: 5, label: "Farhan", x: 25, y: 61 },
      { marker_id: "mk_5", shirt_number: 2, label: "Ilham", x: 25, y: 82 },
      { marker_id: "mk_6", shirt_number: 8, label: "Naufal", x: 47, y: 27 },
      { marker_id: "mk_7", shirt_number: 6, label: "Rizky", x: 43, y: 50 },
      { marker_id: "mk_8", shirt_number: 10, label: "Reza", x: 47, y: 73 },
      { marker_id: "mk_9", shirt_number: 11, label: "Yoga", x: 72, y: 18 },
      { marker_id: "mk_10", shirt_number: 9, label: "Bima", x: 78, y: 50 },
      { marker_id: "mk_11", shirt_number: 7, label: "Fajar", x: 72, y: 82 },
    ],
    arrows: [
      { arrow_id: "ar_1", start_x: 43, start_y: 50, end_x: 72, end_y: 18 },
    ],
    created_at: "2026-12-01T15:00:00.000Z",
    updated_at: "2026-12-01T15:11:00.000Z",
    updated_by: owner.id,
    shared_at: "2026-12-01T15:05:00.000Z",
    last_mutation_id: "11111111-1111-4111-8111-111111111111",
  };
  a.tactics.set(tactic.id, tactic);

  const second: import("@/types").Tactic = {
    ...tactic,
    id: "tac_second",
    title: "Pressing tinggi",
    phase: "defending",
    formation: "4-4-2",
    instructions: "",
    status: "draft",
    version: 1,
    players: newTacticPlayers("4-4-2"),
    arrows: [],
    created_at: "2026-12-01T14:00:00.000Z",
    updated_at: "2026-12-01T14:00:00.000Z",
    shared_at: null,
    last_mutation_id: "22222222-2222-4222-8222-222222222222",
  };
  a.tactics.set(second.id, second);

  a.comments.set(tactic.id, [
    {
      id: "com_demo",
      tactic_id: tactic.id,
      author: { id: player.id, name: player.name },
      body: "Apakah saya turun lebih dekat ke bek?",
      client_request_id: "33333333-3333-4333-8333-333333333333",
      created_at: "2026-12-01T15:10:00.000Z",
    },
  ]);
  a.comments.set(second.id, []);
}
