import type {
  ApiErrorBody,
  VersionConflictBody,
  ErrorCode,
} from "@/types";

/** Thrown for any non-2xx API response. Carries the structured error contract. */
export class ApiRequestError extends Error {
  readonly status: number;
  readonly code: ErrorCode;
  readonly fields?: ApiErrorBody["error"]["fields"];
  readonly requestId: string;
  readonly retryAfter?: number;
  readonly conflict?: VersionConflictBody["error"]["details"];
  readonly isConflict: boolean;

  constructor(input: {
    status: number;
    code: ErrorCode;
    message: string;
    requestId: string;
    fields?: ApiErrorBody["error"]["fields"];
    details?: ApiErrorBody["error"]["details"];
    retryAfter?: number;
  }) {
    super(input.message);
    this.name = "ApiRequestError";
    this.status = input.status;
    this.code = input.code;
    this.requestId = input.requestId;
    this.fields = input.fields;
    this.retryAfter = input.retryAfter;
    this.isConflict = input.code === "version_conflict";
    if (input.details && "current_tactic" in input.details) {
      const d = input.details as VersionConflictBody["error"]["details"];
      this.conflict = {
        base_version: d.base_version,
        current_version: d.current_version,
        current_tactic: d.current_tactic,
      };
    }
  }

  get currentTactic() {
    return this.conflict?.current_tactic;
  }

  /** True when the session is missing/expired (should force re-login). */
  get isUnauthorized() {
    return this.status === 401;
  }
  get isForbidden() {
    return this.status === 403;
  }
  get isGone() {
    return this.status === 410;
  }
}

/** Network/transport-level failure (offline, server unreachable). */
export class NetworkError extends Error {
  constructor(message = "Jaringan tidak dapat dihubungi") {
    super(message);
    this.name = "NetworkError";
  }
}

/** Parse a JSON error body into an ApiRequestError, tolerating both envelopes. */
export function fromErrorBody(
  status: number,
  body: unknown,
  retryAfter?: number,
): ApiRequestError {
  if (body && typeof body === "object") {
    const b = body as Partial<ApiErrorBody> & Partial<VersionConflictBody>;
    const err = b.error;
    const code =
      (err?.code as ErrorCode | undefined) ??
      (status === 409 ? "version_conflict" : "internal_error");
    return new ApiRequestError({
      status,
      code,
      message: err?.message ?? "Terjadi kesalahan.",
      requestId: b.request_id ?? "",
      fields: err?.fields,
      details: err?.details,
      retryAfter,
    });
  }
  return new ApiRequestError({
    status,
    code: status === 401 ? "unauthenticated" : "internal_error",
    message: "Terjadi kesalahan.",
    requestId: "",
    retryAfter,
  });
}
