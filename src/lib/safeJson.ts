export async function safeReadJson<T = Record<string, any>>(res: Response): Promise<T> {
  const text = await res.text();
  if (!text.trim()) {
    throw new Error(`Server returned an empty response (HTTP ${res.status}).`);
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(`Unexpected response format from server (HTTP ${res.status}).`);
  }
}

export async function safeReadJsonOrNull<T = Record<string, any>>(res: Response): Promise<T | null> {
  if (!res.ok) return null;
  const text = await res.text().catch(() => '');
  if (!text.trim()) return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}
