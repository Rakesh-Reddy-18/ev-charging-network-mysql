function message(detail: unknown, fallback: string): string {
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) {
    return detail
      .map((d: { loc?: (string | number)[]; msg?: string }) => `${(d.loc ?? []).slice(1).join(".")}: ${d.msg ?? "invalid"}`)
      .join("; ");
  }
  return fallback;
}

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, { headers: { "Content-Type": "application/json" }, ...init });
  if (!res.ok) {
    let detail: unknown;
    try { detail = (await res.json()).detail; } catch { /* non-JSON error body */ }
    throw new Error(message(detail, `${res.status} ${res.statusText}`));
  }
  return res.json() as Promise<T>;
}

const body = (b?: unknown) => (b === undefined ? undefined : JSON.stringify(b));

export const api = {
  get: <T,>(p: string) => req<T>(p),
  post: <T,>(p: string, b?: unknown) => req<T>(p, { method: "POST", body: body(b) }),
  put: <T,>(p: string, b?: unknown) => req<T>(p, { method: "PUT", body: body(b) }),
  patch: <T,>(p: string, b?: unknown) => req<T>(p, { method: "PATCH", body: body(b) }),
  del: <T,>(p: string) => req<T>(p, { method: "DELETE" }),
};
