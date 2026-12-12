import type { ContentfulStatusCode } from "hono/utils/http-status";

/** An expected failure that maps to a specific HTTP response. */
export class AppError extends Error {
  constructor(
    readonly status: ContentfulStatusCode,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}
