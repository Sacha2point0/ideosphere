import { createRoot } from "react-dom/client";
import { Planner } from "./editor";
import type { AgendaState } from "../../../packages/contracts/agenda";
import { api } from "../api";
import "@fontsource/anton/latin-400.css";
import "@fontsource-variable/dm-sans";
import "./style.css";
const qs = new URLSearchParams(location.search);
const id = qs.get("id") || "";
const root = createRoot(document.getElementById("root")!);
root.render(<p className="loading">Ouverture du déroulé…</p>);
api<AgendaState>("workshops/" + encodeURIComponent(id) + "/agenda")
  .then((initial) => root.render(<Planner session={{ id, initial, focus: qs.get("activity") }} />))
  .catch(() =>
    root.render(
      <div className="loading">
        <h2>Déroulé indisponible</h2>
        <p>Vérifiez que l’atelier existe et que l’application est à jour.</p>
        <a href="/#ateliers">Retour aux ateliers</a>
      </div>,
    ),
  );
