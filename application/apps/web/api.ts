export async function api<T>(
  url: string,
  method = "GET",
  data?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const response = await fetch("/api/" + url, {
    method,
    signal:
      signal ??
      (url.endsWith("/themes")
        ? AbortSignal.timeout(200000)
        : url.endsWith("/proximity") || url.endsWith("/keywords")
          ? AbortSignal.timeout(120000)
          : /^(workshops|participate)(\/|$)/.test(url)
            ? AbortSignal.timeout(15000)
            : undefined),
    headers: data ? { "Content-Type": "application/json" } : {},
    body: data ? JSON.stringify(data) : undefined,
  }).catch(() => {
    throw new Error("Connexion perdue. Vérifiez le serveur et réessayez.");
  });
  if (!response.ok) {
    const error = await response.json().catch(() => null);
    throw Object.assign(
      new Error(
        response.status < 500 || response.status === 502
          ? error?.message || "Opération refusée."
          : "Serveur indisponible. Réessayez dans un instant.",
      ),
      {
        status: response.status,
        ...(error?.code === "archive_themes" ? { archive: error.archive } : {}),
      },
    );
  }
  return response.json();
}
