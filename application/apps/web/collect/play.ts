import { api } from "../api";
import type { AgendaState } from "../../../packages/contracts/agenda";

// Opening a collection is an explicit facilitator action, never a side effect of loading a URL.
export async function playWorkshop(id: string, target?: string, expectedRevision?: number) {
  const path = "workshops/" + id + "/agenda";
  const state = await api<AgendaState>(path);
  if (expectedRevision !== undefined && state.revision !== expectedRevision)
    throw Error("Le déroulé a changé. Actualisez la page avant de continuer.");
  const open = state.sessions.find((s) => s.status === "open");
  const items = state.plan.items;
  const item = target
    ? items.find((a) => a.id === target)
    : (items.find(
        (a) =>
          a.id === open?.activity ||
          ((a.kind === "ice" || a.kind === "vote" || a.kind === "sheet") && a.id === state.active),
      ) ?? items[0]);
  if (!item) throw Error("Ajoutez une activité au déroulé avant de jouer l’atelier.");
  const nav = "&jouer=" + id + "&sequence=" + encodeURIComponent(item.id);
  if (state.voting && state.voting !== item.id)
    throw Error("Clôturez le vote avant de changer d’activité.");
  if (item.kind === "ice" || item.kind === "vote" || item.kind === "sheet") {
    location.assign("/?" + nav.slice(1));
    return;
  }
  if (
    open &&
    open.activity !== item.id &&
    !confirm(
      "Clôturer la collecte en cours et passer à « " +
        item.title +
        " » ? Les contributions seront conservées.",
    )
  )
    return;
  if (item.kind !== "collect" || (!item.text && item.audio === "off")) {
    if (open) await api("workshops/" + open.id + "/commands", "POST", { type: "status", open: false });
    location.assign("/?" + nav.slice(1));
    return;
  }
  if (!state.revision && !target && open) {
    location.assign("/?atelier=" + open.id);
    return;
  }
  const session = await api<{ id: string }>(path + "/open", "POST", {
    activity: item.id,
    revision: state.revision,
    replace: open?.id,
  });
  location.assign("/?atelier=" + session.id + (items.length > 1 ? nav : ""));
}
