import { Hono } from "hono";
import { z } from "zod";
import { createHold, getHold, releaseHold } from "../services/holds";
import { validate } from "./validate";

const newHold = z.object({
  seatId: z.number().int().min(1).max(100),
  name: z.string().trim().min(1, "Name is required").max(100),
});
const holdParam = z.object({ id: z.uuid() });

export const holdRoutes = new Hono()
  .post("/", validate("json", newHold), async (c) => {
    const { seatId, name } = c.req.valid("json");
    return c.json(await createHold(seatId, name), 201);
  })
  .get("/:id", validate("param", holdParam), async (c) => c.json(await getHold(c.req.valid("param").id)))
  .delete("/:id", validate("param", holdParam), async (c) => {
    await releaseHold(c.req.valid("param").id);
    return c.body(null, 204);
  });
