import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, ApiError, type Hold } from "../api";

interface LogEntry {
  id: number;
  label: string;
  result: string;
  ok: boolean;
}

export function CheckoutPage() {
  const { holdId = "" } = useParams();
  const navigate = useNavigate();
  const [hold, setHold] = useState<Hold | null>(null);
  const [deadline, setDeadline] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [log, setLog] = useState<LogEntry[]>([]);
  const [paySent, setPaySent] = useState(false);
  const [error, setError] = useState("");
  // The server no longer knows this hold (for example the data was cleared).
  const [gone, setGone] = useState(false);

  const load = useCallback(async () => {
    try {
      const h = await api.hold(holdId);
      setHold(h);
      setDeadline(Date.now() + h.expiresInSeconds * 1000);
      setNow(Date.now());
    } catch (err) {
      if ((err as ApiError).status === 404) setGone(true);
      else setError((err as ApiError).message);
    }
  }, [holdId]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, []);

  /** Both buttons run this: the exact same request, with no client-side de-duplication. */
  async function sendPayment(label: string) {
    if (!hold) return;
    setPaySent(true);
    setError("");
    const id = Date.now() + Math.random();
    try {
      const { payment, httpStatus, replayed } = await api.pay(hold.holdId, hold.amount);
      const reason = payment.failureReason ? ` (${payment.failureReason})` : "";
      setLog((l) => [
        ...l,
        {
          id,
          label,
          ok: payment.status === "succeeded",
          result: `HTTP ${httpStatus} · ${payment.status}${reason} · transaction ${payment.transactionId} · ${
            replayed ? "replayed, nothing charged again" : "newly processed"
          }`,
        },
      ]);
    } catch (err) {
      if ((err as ApiError).status === 404) {
        setGone(true);
        return;
      }
      setLog((l) => [...l, { id, label, ok: false, result: (err as ApiError).message }]);
    }
    await load();
  }

  async function release() {
    try {
      await api.releaseHold(holdId);
      navigate("/");
    } catch (err) {
      setError((err as ApiError).message);
      await load();
    }
  }

  if (gone) {
    return (
      <div className="layout checkout">
        <section className="panel stage" aria-label="Booking not found">
          <div className="panel-head">
            <h1>Booking not found</h1>
          </div>
          <p className="alert" role="alert">
            This booking no longer exists, so it can't be paid. Please choose a seat again.
          </p>
        </section>
        <div className="panel summary">
          <h2>Your ticket</h2>
          <div className="ticket empty">
            <p className="ticket-label">Seat</p>
            <p className="ticket-seat">-</p>
          </div>
          <div className="spacer" />
          <button type="button" className="primary" onClick={() => navigate("/")}>
            Choose a seat again
          </button>
        </div>
      </div>
    );
  }

  // Same outer layout as the loaded page, so there is no jump when the hold arrives.
  if (!hold) {
    return (
      <div className="layout checkout">
        <section className="panel stage" aria-label="Payment results">
          <div className="panel-head">
            <h1>Complete your booking</h1>
            <Link to="/" className="back">
              ← Back to seats
            </Link>
          </div>
          {error ? (
            <p className="alert" role="alert">
              {error}
            </p>
          ) : (
            <p className="hint loading-note" aria-live="polite">
              Reserving your seat<span className="dots" aria-hidden="true" />
            </p>
          )}
        </section>
        <div className="panel summary" aria-hidden="true">
          <h2>Your ticket</h2>
          <div className="ticket empty">
            <p className="ticket-label">Seat</p>
            <p className="ticket-seat">-</p>
          </div>
          <div className="spacer" />
          <button type="button" className="primary" disabled>
            Pay
          </button>
        </div>
      </div>
    );
  }

  const secondsLeft = Math.max(0, Math.ceil((deadline - now) / 1000));
  const status = hold.status === "active" && secondsLeft === 0 ? "expired" : hold.status;
  const clock = `${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, "0")}`;

  return (
    <div className="layout checkout">
      <section className="panel stage" aria-label="Payment results">
        <div className="panel-head">
          <h1>Complete your booking</h1>
          <Link to="/" className="back">
            ← Back to seats
          </Link>
        </div>

        {status === "active" && (
          <p className="timer">
            Pay within <strong>{clock}</strong>
          </p>
        )}
        {status === "paid" && <p className="success">Payment complete. Seat {hold.seatId} is booked.</p>}
        {status === "expired" && <p className="alert">This hold has expired and the seat is free again.</p>}
        {status === "released" && <p className="alert">This hold was released.</p>}
        {error && (
          <p className="alert" role="alert">
            {error}
          </p>
        )}

        {log.length > 0 ? (
          <ol className="log" aria-live="polite">
            {log.map((entry) => (
              <li key={entry.id} className={entry.ok ? "ok" : "bad"}>
                <strong>{entry.label}</strong>: {entry.result}
              </li>
            ))}
          </ol>
        ) : (
          <p className="hint">Payment results will appear here.</p>
        )}
      </section>

      <div className="panel summary">
        <h2>Your ticket</h2>
        <div className="ticket">
          <p className="ticket-label">Seat</p>
          <p className="ticket-seat">{hold.seatId}</p>
          <p className="ticket-hint">{hold.name}</p>
        </div>
        <dl className="rows">
          <div>
            <dt>Ticket</dt>
            <dd>₹{hold.amount}</dd>
          </div>
          <div className="total">
            <dt>Total</dt>
            <dd>₹{hold.amount}</dd>
          </div>
        </dl>

        <div className="spacer" />
        {/* Pay stays enabled after expiry so the server's refusal can be seen. */}
        <button type="button" className="primary" onClick={() => sendPayment("Pay")}>
          Pay ₹{hold.amount}
        </button>
        <button type="button" className="secondary" disabled={!paySent && status !== "paid"} onClick={() => sendPayment("Send duplicate")}>
          Send duplicate
        </button>
        {status === "active" && (
          <button type="button" className="link" onClick={release}>
            Release seat
          </button>
        )}
      </div>
    </div>
  );
}
