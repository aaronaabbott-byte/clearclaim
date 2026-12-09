import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { zipStore, crc32 } from "./zip.js";
import { fetchStoredFiles, downloadWithRetry } from "./stored-files.js";

// Fake Supabase client: each path fails `failures[path]` times, then succeeds.
function fakeSupabase(failures = {}, calls = {}) {
  return {
    storage: {
      from: () => ({
        download: async (path) => {
          calls[path] = (calls[path] || 0) + 1;
          if ((failures[path] || 0) >= calls[path]) return { data: null, error: new Error("Gateway timeout") };
          return { data: new Blob([`bytes of ${path}`]), error: null };
        },
      }),
    },
  };
}

const entries = Array.from({ length: 18 }, (_, i) => ({
  path: `u/c/${i}-${i % 2 ? "IMG_10" + i + ".jpeg" : "Screenshot_2026-12-02_1356" + i + ".png"}`,
  kind: i === 0 ? "Receipt" : i === 1 ? "Bank charge" : "Supporting doc",
  name: i % 2 ? `IMG_10${i}.jpeg` : `Screenshot 2026-12-02 1356${i}.png`,
}));

test("crc32 matches the reference value", () => {
  assert.equal(crc32(new TextEncoder().encode("123456789")), 0xcbf43926);
});

test("transient storage failures are retried and every file is kept, in order", async () => {
  const failures = { [entries[3].path]: 2, [entries[7].path]: 1, [entries[15].path]: 3 };
  const calls = {};
  const { images, missing } = await fetchStoredFiles(fakeSupabase(failures, calls), entries, { baseDelay: 1 });
  assert.equal(missing.length, 0);
  assert.equal(images.length, 18);
  assert.deepEqual(images.map(i => i.name), entries.map(e => e.name));
  assert.equal(calls[entries[15].path], 4);
});

test("a file that keeps failing is reported by name, not dropped silently", async () => {
  const failures = { [entries[5].path]: 99 };
  const { images, missing } = await fetchStoredFiles(fakeSupabase(failures), entries, { baseDelay: 1 });
  assert.equal(images.length, 17);
  assert.equal(missing.length, 1);
  assert.equal(missing[0].name, entries[5].name);
  assert.equal(missing[0].kind, "Supporting doc");
  // remaining order intact
  assert.deepEqual(images.map(i => i.name), entries.filter((_, i) => i !== 5).map(e => e.name));
});

test("downloadWithRetry gives up after the retry budget", async () => {
  const calls = {};
  await assert.rejects(downloadWithRetry(fakeSupabase({ p: 99 }, calls), "p", { retries: 2, baseDelay: 1 }));
  assert.equal(calls.p, 3);
});

test("zipStore output unzips to the exact original files (checked with system unzip)", () => {
  const files = [1, 2, 3, 4].map(n => ({
    name: `ClearClaim-Target-Ava-2026-12-02-file${n}of4.pdf`,
    data: new Uint8Array(Array.from({ length: 5000 + n * 777 }, (_, i) => (i * n * 31) & 0xff)),
  }));
  const dir = mkdtempSync(join(tmpdir(), "cczip-"));
  writeFileSync(join(dir, "p.zip"), zipStore(files));
  execFileSync("unzip", ["-t", "-q", join(dir, "p.zip")]);
  execFileSync("unzip", ["-q", join(dir, "p.zip"), "-d", join(dir, "out")]);
  assert.deepEqual(readdirSync(join(dir, "out")).sort(), files.map(f => f.name).sort());
  for (const f of files) assert.deepEqual(new Uint8Array(readFileSync(join(dir, "out", f.name))), f.data);
});
