import { createRoot } from "react-dom/client";
import "../src/app/globals.css";
import { TrackerApp } from "../src/components/TrackerApp";

createRoot(document.getElementById("root")!).render(<TrackerApp />);
