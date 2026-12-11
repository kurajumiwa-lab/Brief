import "@fontsource-variable/plus-jakarta-sans";
import "@fontsource/fraunces/600.css";
import "@fontsource/fraunces/700.css";
import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App";
import { ToastProvider } from "@/components/ui/Toast";
import "./index.css";

// The pre-boot screen's watchdog: the app is up, so the "still opening"
// message must never appear.
clearTimeout(window.__wastaBootWatchdog);

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
      <ToastProvider />
    </BrowserRouter>
  </React.StrictMode>
);
