// Downloads the public requirement documents that Rulesmith's translation
// check reads sentences from. They go into corpora/ (repo root), which is
// gitignored on purpose:
//   - OpenPCA is CC BY-SA 3.0. Committing it would make the repo carry a
//     share-alike obligation it does not need.
//   - The Generic Infusion Pump report (UPenn MS-CIS-08-31) states no license
//     at all, so we have no right to redistribute it.
// Anyone who wants to repeat the evaluation runs this script and gets the same
// bytes: each file is pinned to a sha256 below, and a mismatch is an error.
//
//   node --no-warnings host/eval/fetch_corpora.ts [--force]
//
// Uses only Node's built-in fetch. Skips files that already exist unless
// --force is given. Exit code 0 if every file is in place and matches its
// pinned hash, 1 otherwise.
import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export type FetchFn = typeof fetch;

export interface Corpus {
  id: string;
  /** Direct download URL. */
  url: string;
  /** Path under the corpora folder. */
  dest: string;
  /** Pinned sha256 (lowercase hex) of the exact bytes this script expects. */
  sha256: string;
  /** Where a person can get the document by hand if the direct URL breaks. */
  landing: string;
  license: string;
}

export const CORPORA: readonly Corpus[] = [
  {
    id: 'openpca',
    url: 'https://ovasicek.github.io/pca-pump-ec-artifacts/Open-PCA-Pump-Requirements.pdf',
    dest: 'openpca/Open-PCA-Pump-Requirements.pdf',
    sha256: '05a963a4c728782036c5165cb548315945f8cbf3364866625a88eddf58cdd153',
    landing: 'https://ovasicek.github.io/pca-pump-ec-artifacts/',
    license: 'CC BY-SA 3.0',
  },
  {
    // Generic Infusion Pump Hazard Analysis and Safety Requirements v1.0 (2009).
    // The old landing page now redirects to a DSpace item; the file itself is
    // the item's single ORIGINAL bitstream, served as application/pdf by the
    // DSpace API (the /bitstreams/<id>/download page is an HTML shell).
    id: 'gip',
    url: 'https://repository.upenn.edu/server/api/core/bitstreams/8bc150bd-6d0c-422d-86e6-2caa7c1e4e5d/content',
    dest: 'gip/GIP-Hazard-Analysis-and-Safety-Requirements-v1.0.pdf',
    sha256: 'c9828361ca09c02c3066259b5ab2243ed312512dc30dc5244119a4bf66db320f',
    landing: 'https://repository.upenn.edu/cis_reports/893',
    license: 'none stated',
  },
];

export interface Result {
  id: string;
  file: string;
  status: 'written' | 'skipped';
  sha256: string;
  bytes: number;
}

/** A failure with a message fit to print as one plain line. */
export class FetchError extends Error {}

const sha256Hex = (buf: Uint8Array): string => createHash('sha256').update(buf).digest('hex');
const isPdf = (buf: Uint8Array): boolean => buf.length >= 4 && buf[0] === 0x25 && buf[1] === 0x50 && buf[2] === 0x44 && buf[3] === 0x46;

async function exists(file: string): Promise<boolean> {
  try {
    await stat(file);
    return true;
  } catch {
    return false;
  }
}

export interface Options {
  /** The corpora folder. */
  root: string;
  fetchFn: FetchFn;
  force: boolean;
}

export async function fetchCorpus(c: Corpus, o: Options): Promise<Result> {
  const file = path.join(o.root, c.dest);

  if (!o.force && (await exists(file))) {
    const have = await readFile(file);
    const sha = sha256Hex(have);
    if (sha !== c.sha256) {
      throw new FetchError(`${c.id}: existing ${file} has sha256 ${sha}, expected ${c.sha256}; rerun with --force to replace it`);
    }
    return { id: c.id, file, status: 'skipped', sha256: sha, bytes: have.length };
  }

  let body: Uint8Array;
  try {
    const res = await o.fetchFn(c.url, {
      redirect: 'follow',
      headers: { 'user-agent': 'rulesmith-fetch/1' },
      signal: AbortSignal.timeout(60_000),
    });
    if (!res.ok) throw new FetchError(`${c.id}: ${c.url} answered HTTP ${res.status}; get the document from ${c.landing} and place it at ${file}`);
    body = new Uint8Array(await res.arrayBuffer());
  } catch (e) {
    if (e instanceof FetchError) throw e;
    const why = e instanceof Error ? e.message : String(e);
    throw new FetchError(`${c.id}: could not download ${c.url} (${why})`);
  }

  if (!isPdf(body)) throw new FetchError(`${c.id}: ${c.url} did not return a PDF (no %PDF header); get the document from ${c.landing}`);
  const sha = sha256Hex(body);
  if (sha !== c.sha256) throw new FetchError(`${c.id}: downloaded sha256 ${sha} does not match the pinned ${c.sha256}; the source file changed, nothing was written`);

  await mkdir(path.dirname(file), { recursive: true });
  const tmp = path.join(path.dirname(file), `.${path.basename(file)}.${process.pid}.tmp`);
  try {
    await writeFile(tmp, body);
    await rename(tmp, file);
  } catch (e) {
    await rm(tmp, { force: true });
    throw e;
  }
  return { id: c.id, file, status: 'written', sha256: sha, bytes: body.length };
}

/** Runs every corpus; returns the process exit code. */
export async function run(argv: readonly string[], o: Omit<Options, 'force'>, corpora: readonly Corpus[], out: (line: string) => void): Promise<number> {
  const force = argv.includes('--force');
  let failed = 0;
  for (const c of corpora) {
    try {
      const r = await fetchCorpus(c, { ...o, force });
      out(`${r.status.padEnd(7)} ${r.id}  ${r.bytes} bytes  sha256 ${r.sha256}  ${r.file}`);
    } catch (e) {
      failed++;
      out(`FAILED  ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return failed === 0 ? 0 : 1;
}

const entry = process.argv[1];
if (entry !== undefined && path.resolve(entry) === fileURLToPath(import.meta.url)) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'corpora');
  process.exitCode = await run(process.argv.slice(2), { root, fetchFn: fetch }, CORPORA, (l) => console.log(l));
}
