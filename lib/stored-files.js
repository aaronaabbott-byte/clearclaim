// Download files that are already in Supabase Storage so they can be flattened
// into a packet. Each download is retried with a short backoff, because a single
// transient storage/network error used to drop a file from the packet silently.
// Order is preserved. Anything that still fails is returned in `missing` so the
// caller can tell the parent exactly which file couldn't be included.

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function downloadOnce(supabase, path) {
  const { data, error } = await supabase.storage.from("documents").download(path);
  if (error || !data) throw error || new Error("Empty download");
  if (typeof data.size === "number" && data.size === 0) throw new Error("Empty file");
  return data;
}

export async function downloadWithRetry(supabase, path, { retries = 3, baseDelay = 400 } = {}) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try { return await downloadOnce(supabase, path); }
    catch (e) {
      lastErr = e;
      if (attempt < retries) await sleep(baseDelay * 2 ** attempt);
    }
  }
  throw lastErr;
}

// entries: [{ path, kind, name }]
// Returns { images: [{ kind, blob, name }], missing: [{ kind, name, path, reason }] }
export async function fetchStoredFiles(supabase, entries, { concurrency = 4, retries = 3, baseDelay = 400 } = {}) {
  const list = (entries || []).filter(e => e?.path);
  const results = new Array(list.length);
  let next = 0;
  async function worker() {
    while (next < list.length) {
      const i = next++;
      const e = list[i];
      try {
        const blob = await downloadWithRetry(supabase, e.path, { retries, baseDelay });
        results[i] = { ok: true, image: { kind: e.kind, blob, name: e.name } };
      } catch (err) {
        results[i] = { ok: false, missing: { kind: e.kind, name: e.name, path: e.path, reason: err?.message || String(err) } };
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, list.length) }, worker));
  return {
    images: results.filter(r => r.ok).map(r => r.image),
    missing: results.filter(r => !r.ok).map(r => r.missing),
  };
}
