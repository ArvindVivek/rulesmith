// fetch_corpora: no network. A fake fetch stands in for the real servers.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { FetchError, fetchCorpus, run, type Corpus, type FetchFn } from '../../host/eval/fetch_corpora.ts';

const PDF = new TextEncoder().encode('%PDF-1.4\nhello corpus\n');
const PDF2 = new TextEncoder().encode('%PDF-1.7\nsecond edition\n');
const sha = (b: Uint8Array): string => createHash('sha256').update(b).digest('hex');

const corpus = (bytes: Uint8Array): Corpus => ({
  id: 'doc',
  url: 'https://example.invalid/doc.pdf',
  dest: 'doc/doc.pdf',
  sha256: sha(bytes),
  landing: 'https://example.invalid/',
  license: 'test',
});

function fakeFetch(bytes: Uint8Array, status = 200): { fn: FetchFn; calls: () => number } {
  let n = 0;
  const fn: FetchFn = async () => {
    n++;
    return new Response(bytes, { status });
  };
  return { fn, calls: () => n };
}

async function withDir(f: (dir: string) => Promise<void>): Promise<void> {
  const dir = await mkdtemp(path.join(tmpdir(), 'fetch-corpora-'));
  try {
    await f(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test('writes the file, records sha256 and size, leaves no temp file', async () => {
  await withDir(async (root) => {
    const r = await fetchCorpus(corpus(PDF), { root, fetchFn: fakeFetch(PDF).fn, force: false });
    assert.equal(r.status, 'written');
    assert.equal(r.sha256, sha(PDF));
    assert.equal(r.bytes, PDF.length);
    assert.deepEqual(new Uint8Array(await readFile(path.join(root, 'doc/doc.pdf'))), PDF);
    assert.deepEqual(await readdir(path.join(root, 'doc')), ['doc.pdf']);
  });
});

test('refuses a response that is not a PDF and writes nothing', async () => {
  await withDir(async (root) => {
    const html = new TextEncoder().encode('<!DOCTYPE html><html></html>');
    const c = { ...corpus(PDF), sha256: sha(html) };
    await assert.rejects(fetchCorpus(c, { root, fetchFn: fakeFetch(html).fn, force: false }), (e: unknown) => e instanceof FetchError && /did not return a PDF/.test(e.message));
    assert.deepEqual(await readdir(root), []);
  });
});

test('detects a sha256 mismatch and writes nothing', async () => {
  await withDir(async (root) => {
    await assert.rejects(fetchCorpus(corpus(PDF), { root, fetchFn: fakeFetch(PDF2).fn, force: false }), (e: unknown) => e instanceof FetchError && /does not match the pinned/.test(e.message));
    assert.deepEqual(await readdir(root), []);
  });
});

test('an HTTP error becomes a plain FetchError', async () => {
  await withDir(async (root) => {
    await assert.rejects(fetchCorpus(corpus(PDF), { root, fetchFn: fakeFetch(PDF, 404).fn, force: false }), (e: unknown) => e instanceof FetchError && /HTTP 404/.test(e.message));
  });
});

test('a network error becomes a plain FetchError', async () => {
  await withDir(async (root) => {
    const fn: FetchFn = async () => {
      throw new TypeError('fetch failed');
    };
    await assert.rejects(fetchCorpus(corpus(PDF), { root, fetchFn: fn, force: false }), (e: unknown) => e instanceof FetchError && /could not download .*fetch failed/.test(e.message));
  });
});

test('skips an existing file without fetching', async () => {
  await withDir(async (root) => {
    await mkdir(path.join(root, 'doc'), { recursive: true });
    await writeFile(path.join(root, 'doc/doc.pdf'), PDF);
    const f = fakeFetch(PDF);
    const r = await fetchCorpus(corpus(PDF), { root, fetchFn: f.fn, force: false });
    assert.equal(r.status, 'skipped');
    assert.equal(r.sha256, sha(PDF));
    assert.equal(f.calls(), 0);
  });
});

test('an existing file with the wrong hash is an error, not silently kept', async () => {
  await withDir(async (root) => {
    await mkdir(path.join(root, 'doc'), { recursive: true });
    await writeFile(path.join(root, 'doc/doc.pdf'), PDF2);
    await assert.rejects(fetchCorpus(corpus(PDF), { root, fetchFn: fakeFetch(PDF).fn, force: false }), (e: unknown) => e instanceof FetchError && /--force/.test(e.message));
  });
});

test('--force overwrites an existing file', async () => {
  await withDir(async (root) => {
    await mkdir(path.join(root, 'doc'), { recursive: true });
    await writeFile(path.join(root, 'doc/doc.pdf'), PDF2);
    const f = fakeFetch(PDF);
    const lines: string[] = [];
    const code = await run(['--force'], { root, fetchFn: f.fn }, [corpus(PDF)], (l) => lines.push(l));
    assert.equal(code, 0);
    assert.equal(f.calls(), 1);
    assert.equal(lines.length, 1);
    assert.match(lines[0] ?? '', /^written /);
    assert.deepEqual(new Uint8Array(await readFile(path.join(root, 'doc/doc.pdf'))), PDF);
  });
});

test('run prints one line per file and exits 1 when any file fails', async () => {
  await withDir(async (root) => {
    const bad: Corpus = { ...corpus(PDF), id: 'bad', dest: 'bad/bad.pdf', sha256: '0'.repeat(64) };
    const lines: string[] = [];
    const code = await run([], { root, fetchFn: fakeFetch(PDF).fn }, [corpus(PDF), bad], (l) => lines.push(l));
    assert.equal(code, 1);
    assert.equal(lines.length, 2);
    assert.match(lines[0] ?? '', /^written /);
    assert.match(lines[1] ?? '', /^FAILED  bad: /);
  });
});
