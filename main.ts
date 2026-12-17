// Fastest Top-10 Word Frequency Sprint in Node.
// Reads the single /input/<id>.in file and writes /output/<id>.out
// (falls back to stdin -> stdout when /input has no .in file, for the
// listing's sample check). Standard library only.
//
// How it is fast: the whole input (a few MB at most) is read in one
// readFileSync, then scanned once over the raw Buffer. Words are runs of
// bytes a-z; everything else is a separator. Counting uses a custom
// open-addressing hash table over the bytes themselves: the rolling hash
// is accumulated while scanning a word, each slot stores the word's first
// offset, length, hash and count, and a hit is only counted after the
// stored bytes compare equal to the scanned bytes in full (so hash
// collisions can never merge two different words). No string is allocated
// per occurrence; only the <=10 answer words (and tie candidates) are
// materialised at the end, where the best ten are kept by insertion
// instead of sorting every distinct word.
import { readFileSync, writeFileSync, readdirSync, mkdirSync } from 'node:fs';

let buf;
let outPath = null;
const inDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
try {
  const name = readdirSync(inDir).find((n) => n.endsWith('.in'));
  if (name !== undefined) {
    buf = readFileSync(inDir + '/' + name);
    outPath = outDir + '/' + name.slice(0, -3) + '.out';
  }
} catch {
  // No input directory: fall through to stdin.
}
if (buf === undefined) buf = readFileSync(0);

// Hash table sized from the input length, grown at 70% load. The cap
// ceiling keeps tiny inputs from over-allocating typed arrays.
let cap = 4096;
while (cap < 262144 && cap * 16 < buf.length) cap *= 2;
let mask = cap - 1;
let size = 0;
let tStart = new Int32Array(cap).fill(-1); // first offset of the word, -1 = empty
let tLen = new Int32Array(cap);
let tHash = new Int32Array(cap);
let tCount = new Uint32Array(cap);

function grow() {
  const oStart = tStart, oLen = tLen, oHash = tHash, oCount = tCount;
  cap *= 2;
  mask = cap - 1;
  tStart = new Int32Array(cap).fill(-1);
  tLen = new Int32Array(cap);
  tHash = new Int32Array(cap);
  tCount = new Uint32Array(cap);
  for (let j = 0; j < oStart.length; j++) {
    const s = oStart[j];
    if (s < 0) continue;
    let p = oHash[j] & mask;
    while (tStart[p] >= 0) p = (p + 1) & mask;
    tStart[p] = s;
    tLen[p] = oLen[j];
    tHash[p] = oHash[j];
    tCount[p] = oCount[j];
  }
}

let start = -1; // offset of the word being scanned, -1 between words
let h = 0; // rolling hash of the word being scanned
const n = buf.length;
for (let i = 0; i <= n; i++) {
  const c = i < n ? buf[i] : 32; // sentinel separator flushes a trailing word
  if (c >= 97 && c <= 122) {
    if (start < 0) {
      start = i;
      h = 0;
    }
    h = (Math.imul(h, 131) + c) | 0;
  } else if (start >= 0) {
    const len = i - start;
    // Finaliser so similar words scatter across the table.
    let hh = h ^ Math.imul(len, 2654435761);
    hh ^= hh >>> 16;
    hh = Math.imul(hh, 2246822519);
    hh ^= hh >>> 13;
    let p = hh & mask;
    for (;;) {
      const s0 = tStart[p];
      if (s0 < 0) {
        tStart[p] = start;
        tLen[p] = len;
        tHash[p] = hh;
        tCount[p] = 1;
        if (++size > cap * 0.7) grow();
        break;
      }
      if (tHash[p] === hh && tLen[p] === len) {
        let eq = true;
        for (let k = 0; k < len; k++) {
          if (buf[s0 + k] !== buf[start + k]) {
            eq = false;
            break;
          }
        }
        if (eq) {
          tCount[p]++;
          break;
        }
      }
      p = (p + 1) & mask;
    }
    start = -1;
  }
}

// Keep the best ten by insertion: count descending, word ascending.
// A candidate below the current 10th count is rejected without ever
// materialising its string.
const best = []; // [word, count], sorted best-first, at most 10
for (let j = 0; j < cap; j++) {
  const s = tStart[j];
  if (s < 0) continue;
  const count = tCount[j];
  if (best.length === 10 && count < best[9][1]) continue;
  const word = buf.toString('latin1', s, s + tLen[j]);
  if (best.length === 10 && count === best[9][1] && word > best[9][0]) continue;
  let i = best.length < 10 ? best.length : 9;
  while (
    i > 0 &&
    (best[i - 1][1] < count || (best[i - 1][1] === count && best[i - 1][0] > word))
  ) {
    best[i] = best[i - 1];
    i--;
  }
  best[i] = [word, count];
  if (best.length > 10) best.length = 10;
}

let out = '';
for (let i = 0; i < best.length; i++) out += best[i][0] + ' ' + best[i][1] + '\n';
if (outPath !== null) {
  mkdirSync(outDir, { recursive: true });
  writeFileSync(outPath, out);
} else process.stdout.write(out);
