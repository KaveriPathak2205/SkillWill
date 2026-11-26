export class ApiError extends Error {
  status: number;
  code: string;
  constructor(message: string, status: number, code: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function csrfToken() {
  const match = document.cookie.match(/(?:^|; )sl_csrf=([^;]*)/);
  return match ? decodeURIComponent(match[1]!) : "";
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (init?.body && !headers.has("content-type")) headers.set("content-type", "application/json");
  if (init?.method && init.method !== "GET" && init.method !== "HEAD") headers.set("x-csrf-token", csrfToken());
  const response = await fetch(path, { ...init, headers });
  if (response.status === 204) return null as T;
  const contentType = response.headers.get("content-type") || "";
  if (!response.ok) {
    if (contentType.includes("application/json")) {
      const data = (await response.json()) as { error?: { message?: string; code?: string } };
      throw new ApiError(data.error?.message || "Request failed.", response.status, data.error?.code || "internal");
    }
    throw new ApiError("Request failed.", response.status, "internal");
  }
  if (contentType.includes("application/json")) return (await response.json()) as T;
  return response as T;
}

export async function readSse(response: Response, onEvent: (event: string, data: unknown) => void | Promise<void>) {
  if (!response.ok || !response.body) {
    let message = "Request failed.";
    let code = "internal";
    try {
      const data = (await response.json()) as { error?: { message?: string; code?: string } };
      message = data.error?.message || message;
      code = data.error?.code || code;
    } catch {
      // The body was not JSON.
    }
    throw new ApiError(message, response.status, code);
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let split = buffer.indexOf("\n\n");
    while (split >= 0) {
      const raw = buffer.slice(0, split);
      buffer = buffer.slice(split + 2);
      let event = "message";
      let data = "";
      for (const line of raw.split("\n")) {
        if (line.startsWith("event:")) event = line.slice(6).trim();
        if (line.startsWith("data:")) data += line.slice(5).trim();
      }
      if (data) {
        const result = onEvent(event, JSON.parse(data) as unknown);
        if (result) await result;
      }
      split = buffer.indexOf("\n\n");
    }
  }
}
