import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Link, Route, Routes } from "react-router-dom";
import { CheckoutPage } from "./pages/CheckoutPage";
import { SeatsPage } from "./pages/SeatsPage";
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <header>
        <Link to="/">Seat Booking</Link>
      </header>
      <main>
        <Routes>
          <Route path="/" element={<SeatsPage />} />
          <Route path="/checkout/:holdId" element={<CheckoutPage />} />
          <Route
            path="*"
            element={
              <p>
                Page not found. <Link to="/">Back to seats</Link>
              </p>
            }
          />
        </Routes>
      </main>
    </BrowserRouter>
  </StrictMode>,
);
