import { zValidator } from "@hono/zod-validator";
import type { ZodType } from "zod";
import { AppError } from "../errors";

/** zValidator with the same error shape as the rest of the API. */
export function validate<T extends ZodType, Target extends "json" | "param">(target: Target, schema: T) {
  return zValidator(target, schema, (result) => {
    if (!result.success) {
      const issue = result.error.issues[0];
      const field = issue?.path.join(".") || "body";
      throw new AppError(400, "invalid_request", `${field}: ${issue?.message ?? "invalid"}`);
    }
  });
}
