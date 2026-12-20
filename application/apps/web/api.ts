export async function api<T>(url: string, method = "GET", data?: unknown): Promise<T> {
  const response = await fetch("/api/" + url, {
    method,
    headers: data ? { "Content-Type": "application/json" } : {},
    body: data ? JSON.stringify(data) : undefined,
  }).catch(() => {
    throw new Error("Connexion perdue. Vérifiez le serveur et réessayez.");
  });
  if (!response.ok) {
    const error = await response.json().catch(() => null);
    throw new Error(
      response.status < 500 || response.status === 502
        ? error?.message || "Réglages refusés."
        : "Serveur indisponible. Réessayez dans un instant.",
    );
  }
  return response.json();
}
