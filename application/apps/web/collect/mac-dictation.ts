export type MacMicrophone = {
  postMessage(body: { id: string; action: "start" | "stop" | "cancel" | "level" }): Promise<unknown>;
};

export function macMicrophone(): MacMicrophone | undefined {
  return (window as Window & { webkit?: { messageHandlers?: { ideosphereDictation?: MacMicrophone } } })
    .webkit?.messageHandlers?.ideosphereDictation;
}

export function recordOnMac(
  mic: MacMicrophone,
  callbacks: {
    ready: () => void;
    progress: (db: number, seconds: number) => void;
    transcribing: () => void;
    receive: (text: string) => void;
    error: (error: string) => void;
  },
) {
  const id = crypto.randomUUID();
  const send = (action: Parameters<MacMicrophone["postMessage"]>[0]["action"]) =>
    mic.postMessage({ id, action });
  const controller = new AbortController();
  let active = true,
    stopping = false,
    reading = false,
    peak = -160;
  let meter: ReturnType<typeof setInterval> | undefined;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  function clear() {
    clearInterval(meter);
    clearTimeout(timeout);
  }
  function abort() {
    if (!active) return;
    active = false;
    clear();
    controller.abort();
    void send("cancel").catch(() => {});
  }
  function fail(e: unknown) {
    if (!active) return;
    abort();
    callbacks.error(e instanceof Error ? e.message : "Dictée interrompue. Vérifiez le microphone.");
  }
  async function stop() {
    if (!active || stopping) return;
    stopping = true;
    clear();
    callbacks.transcribing();
    try {
      const data = await send("stop");
      if (!active) return;
      if (typeof data !== "string" || !data) throw Error("Aucun son enregistré. Réessayez.");
      if (peak <= -70)
        throw Error("Aucune voix détectée. Vérifiez l’entrée du micro dans Réglages Système → Son.");
      const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
      const response = await fetch("/api/dictation", {
        method: "POST",
        headers: { "Content-Type": "application/octet-stream" },
        body: bytes,
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(90000)]),
      });
      const result = await response.json();
      if (!response.ok || !result.text) throw Error(result.message || "Aucun texte reconnu. Réessayez.");
      if (!active) return;
      active = false;
      callbacks.receive(result.text);
    } catch (e) {
      fail(e);
    }
  }
  void send("start")
    .then(() => {
      if (!active) return;
      callbacks.ready();
      const began = Date.now();
      meter = setInterval(async () => {
        if (reading || !active || stopping) return;
        reading = true;
        try {
          const db = await send("level");
          if (active && !stopping && typeof db === "number") {
            peak = Math.max(peak, db);
            callbacks.progress(db, Math.floor((Date.now() - began) / 1000));
          }
        } catch (e) {
          if (!stopping) fail(e);
        } finally {
          reading = false;
        }
      }, 120);
      timeout = setTimeout(() => void stop(), 60000);
    })
    .catch(fail);
  return { abort, stop };
}
