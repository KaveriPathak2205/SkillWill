import "server-only";

const pathname = "skillloop.db";
const api = "https://vercel.com/api/blob";

type BlobMeta = {
  url?: string;
  downloadUrl?: string;
  etag?: string;
};

export function usesRemoteDb() {
  return Boolean(process.env.VERCEL && process.env.BLOB_READ_WRITE_TOKEN);
}

function token() {
  return process.env.BLOB_READ_WRITE_TOKEN || "";
}

function storeId() {
  return token().split("_")[3] || "";
}

function headers(access = false) {
  return {
    authorization: `Bearer ${token()}`,
    "x-api-version": "13",
    "x-vercel-blob-store-id": storeId(),
    ...(access ? { "x-vercel-blob-access": "private" } : {}),
  };
}

export async function readRemoteDatabase(): Promise<{ etag: string; bytes: Buffer } | null> {
  const metaResponse = await fetch(`${api}/?url=${encodeURIComponent(pathname)}`, { headers: headers() });
  if (metaResponse.status === 404) return null;
  if (!metaResponse.ok) {
    const detail = await metaResponse.text();
    if (metaResponse.status === 400 && detail.includes("not_found")) return null;
    throw new Error(`blob_head_${metaResponse.status}`);
  }
  const meta = (await metaResponse.json()) as BlobMeta;
  const fileUrl = meta.downloadUrl || meta.url;
  if (!fileUrl) return null;
  const downloadUrl = new URL(fileUrl);
  downloadUrl.searchParams.set("cache", "0");
  const fileResponse = await fetch(downloadUrl, { headers: { authorization: headers().authorization } });
  if (fileResponse.status === 404) return null;
  if (!fileResponse.ok) throw new Error(`blob_get_${fileResponse.status}`);
  const bytes = Buffer.from(await fileResponse.arrayBuffer());
  return { etag: meta.etag || fileResponse.headers.get("etag") || `size-${bytes.length}`, bytes };
}

export async function uploadDatabase(bytes: Buffer) {
  const response = await fetch(`${api}/?pathname=${encodeURIComponent(pathname)}`, {
    method: "PUT",
    headers: {
      ...headers(true),
      "x-content-type": "application/octet-stream",
      "x-add-random-suffix": "0",
      "x-allow-overwrite": "1",
    },
    body: new Uint8Array(bytes),
  });
  if (!response.ok) throw new Error(`blob_put_${response.status}`);
  const meta = (await response.json()) as BlobMeta;
  if (meta.etag) return meta.etag;
  const checked = await readRemoteDatabase();
  return checked?.etag || `uploaded-${Date.now()}`;
}
