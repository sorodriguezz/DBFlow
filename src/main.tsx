import "@fontsource-variable/onest";
import "@fontsource-variable/jetbrains-mono";
import "./index.css";
import { createRoot } from "react-dom/client";
import { App } from "./components/shell/App";

createRoot(document.getElementById("root")!).render(<App />);
