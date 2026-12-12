export type SeatState = "free" | "held" | "booked";

export interface SeatList {
  seats: { id: number; status: SeatState }[];
  price: number;
  holdTtlSeconds: number;
}

export interface Hold {
  holdId: string;
  seatId: number;
  name: string;
  status: "active" | "paid" | "expired" | "released";
  expiresAt: string;
  expiresInSeconds: number;
  amount: number;
}

export interface Payment {
  transactionId: string;
  holdId: string;
  seatId: number;
  amount: number;
  status: "succeeded" | "failed";
  failureReason: string | null;
  createdAt: string;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function send(path: string, init?: RequestInit) {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, { ...init, signal: AbortSignal.timeout(10_000) });
  } catch {
    throw new ApiError(0, "Could not reach the server. Please try again.");
  }
  const body = res.status === 204 ? null : await res.json().catch(() => null);
  return { res, body };
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const { res, body } = await send(path, init);
  if (!res.ok) throw new ApiError(res.status, body?.message ?? `Request failed (${res.status})`);
  return body as T;
}

const json = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export const api = {
  seats: () => request<SeatList>("/seats"),
  createHold: (seatId: number, name: string) => request<Hold>("/holds", json({ seatId, name })),
  hold: (holdId: string) => request<Hold>(`/holds/${encodeURIComponent(holdId)}`),
  releaseHold: (holdId: string) => request<null>(`/holds/${encodeURIComponent(holdId)}`, { method: "DELETE" }),

  /** A "failed" payment comes back as HTTP 409 but is still a transaction result, not an error. */
  async pay(holdId: string, amount: number) {
    const { res, body } = await send("/payments", json({ holdId, amount }));
    if (!body?.transactionId) throw new ApiError(res.status, body?.message ?? "Payment request failed");
    return {
      payment: body as Payment,
      httpStatus: res.status,
      replayed: res.headers.get("Idempotent-Replayed") === "true",
    };
  },
};
