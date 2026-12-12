import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, ApiError, type SeatList } from "../api";

const POLL_MS = 3000;

export function SeatsPage() {
  const navigate = useNavigate();
  const [data, setData] = useState<SeatList | null>(null);
  const [name, setName] = useState("");
  const [selected, setSelected] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [holdError, setHoldError] = useState("");

  const refresh = useCallback(async () => {
    try {
      setData(await api.seats());
      setLoadError("");
    } catch (err) {
      setLoadError((err as ApiError).message);
    }
  }, []);

  // The Refresh button gives visible feedback: animated dots while loading, then "Updated".
  const [refreshState, setRefreshState] = useState<"idle" | "loading" | "done">("idle");
  const doneTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  async function manualRefresh() {
    if (refreshState === "loading") return;
    clearTimeout(doneTimer.current);
    setRefreshState("loading");
    // Keep the loading state visible long enough to be noticed, even on a fast response.
    await Promise.all([refresh(), new Promise((r) => setTimeout(r, 600))]);
    setRefreshState("done");
    doneTimer.current = setTimeout(() => setRefreshState("idle"), 1500);
  }
  useEffect(() => () => clearTimeout(doneTimer.current), []);

  // Poll, but not while the tab is hidden, to avoid pointless load on the server.
  useEffect(() => {
    refresh();
    const timer = setInterval(() => {
      if (!document.hidden) refresh();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [refresh]);

  // If someone else takes the selected seat, drop the selection.
  const selectedSeat = data?.seats.find((s) => s.id === selected);
  const chosen = selectedSeat?.status === "free" ? selectedSeat.id : null;

  async function holdSeat(e: FormEvent) {
    e.preventDefault();
    if (chosen === null || !name.trim()) return;
    setSubmitting(true);
    setHoldError("");
    try {
      const hold = await api.createHold(chosen, name.trim());
      navigate(`/checkout/${hold.holdId}`);
    } catch (err) {
      setHoldError((err as ApiError).message);
      setSelected(null);
      await refresh();
    } finally {
      setSubmitting(false);
    }
  }

  const count = (status: string) => data?.seats.filter((s) => s.status === status).length ?? 0;

  return (
    <div className="layout">
      <section className="panel stage" aria-label="Seat map">
        <div className="panel-head">
          <h1>Choose your seat</h1>
          <button
            type="button"
            className={`secondary small refresh ${refreshState}`}
            onClick={manualRefresh}
            disabled={refreshState === "loading"}
            aria-live="polite"
          >
            {refreshState === "loading" ? (
              <>
                Refreshing<span className="dots" aria-hidden="true" />
              </>
            ) : refreshState === "done" ? (
              "✓ Updated"
            ) : (
              "Refresh"
            )}
          </button>
        </div>

        <div className="screen" aria-hidden="true">
          <span>SCREEN</span>
        </div>

        {loadError && (
          <p className="alert" role="alert">
            {loadError}
          </p>
        )}
        {!data && !loadError && <p className="hint">Loading seats…</p>}

        {data && (
          <div className="grid-wrap">
            <div className="grid">
              {data.seats.map((seat) => (
                <button
                  key={seat.id}
                  type="button"
                  className={`seat ${seat.status}${seat.id === chosen ? " selected" : ""}`}
                  disabled={seat.status !== "free"}
                  aria-pressed={seat.id === chosen}
                  aria-label={`Seat ${seat.id}, ${seat.status}`}
                  onClick={() => {
                    setSelected(seat.id);
                    setHoldError("");
                  }}
                >
                  {seat.id}
                </button>
              ))}
            </div>
          </div>
        )}

        <ul className="legend">
          <li>
            <span className="swatch free" /> Available {count("free")}
          </li>
          <li>
            <span className="swatch selected" /> Your seat
          </li>
          <li>
            <span className="swatch held" /> Being booked {count("held")}
          </li>
          <li>
            <span className="swatch booked" /> Sold {count("booked")}
          </li>
        </ul>
      </section>

      <form className="panel summary" onSubmit={holdSeat}>
        <h2>Book your seat</h2>

        <div className={`ticket${chosen === null ? " empty" : ""}`}>
          <p className="ticket-label">Your seat</p>
          <p className="ticket-seat">{chosen ?? "-"}</p>
          <p className="ticket-hint">{chosen === null ? "Tap a seat on the map" : "Standard seat"}</p>
        </div>

        <dl className="rows">
          <div>
            <dt>Ticket</dt>
            <dd>{data && chosen !== null ? `₹${data.price}` : "-"}</dd>
          </div>
          <div className="total">
            <dt>Total</dt>
            <dd>{data && chosen !== null ? `₹${data.price}` : "-"}</dd>
          </div>
        </dl>

        <label>
          Name on the ticket
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={100} autoComplete="name" placeholder="Your name" />
        </label>

        <div className="spacer" />
        {holdError && (
          <p className="alert" role="alert">
            {holdError}
          </p>
        )}
        <button type="submit" className="primary" disabled={chosen === null || !name.trim() || submitting}>
          {submitting ? (
            <>
              Reserving<span className="dots" aria-hidden="true" />
            </>
          ) : chosen === null ? (
            "Select a seat"
          ) : !name.trim() ? (
            "Enter your name to continue"
          ) : (
            "Continue to payment"
          )}
        </button>
        <p className="hint">{data ? `Your seat is reserved for ${Math.round(data.holdTtlSeconds / 60)} minutes while you pay.` : ""}</p>
      </form>
    </div>
  );
}
