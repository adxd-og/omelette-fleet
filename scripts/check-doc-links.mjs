#!/usr/bin/env node
/**
 * omelette-fleet :: scripts/check-doc-links.mjs
 * Relative links and anchors in the docs, for the release gate (not part of
 * `npm test`). Dev-only: `scripts/` is not in the npm package.
 *
 *   node scripts/check-doc-links.mjs [root]
 *
 * Reads <root>/README.md, <root>/docs/*.md (not recursive) and
 * <root>/evals/README.md; root defaults to this repository. For every inline
 * link `[text](target)`, image `![alt](target)`, `<a href>` and `<img src>`
 * whose target is relative, the file must exist and, when the target is a
 * `.md` with a fragment, a heading of it or an `<a id>` / `<a name>` in it
 * must yield that fragment. A bare `#fragment` is looked up
 * in the file that holds it. Skipped: absolute URLs (`scheme:`), protocol-
 * relative links, reference-style definitions, and anything inside a fenced
 * block or a code span. A target that leaves the root is never opened.
 *
 * Headings are slugged by GitHub's rule: the heading's text (a code span keeps
 * its content, `<unit>`-style tags outside one are dropped, a link keeps its
 * text, `_` emphasis its content), lowercased, everything but letters, digits,
 * spaces, hyphens and underscores removed, each space a hyphen; a repeated
 * slug gets `-1`, `-2`.
 *
 * Prints one `file:line · link · reason` per break (reasons: `no such file`,
 * `no such anchor`, `outside the root`), sorted by file then line, and a line
 * with the counts. Exit 1 on any break, 0 otherwise, 2 on a usage error.
 */
import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const USAGE = 'usage: node scripts/check-doc-links.mjs [root]';

const FENCE = /^\s*(`{3,}|~{3,})/;
const ATX_HEADING = /^ {0,3}#{1,6}(?:[ \t]+(.*?))?[ \t]*$/;
/** The destination of an inline link or image: `](dest)`, `](<dest>)`, `](dest "title")`. */
const LINK_DEST = /\]\(\s*(?:<([^<>\n]*)>|((?:[^\s()\\]|\\.|\((?:[^\s()\\]|\\.)*\))*))(?:\s+(?:"[^"]*"|'[^']*'|\([^()]*\)))?\s*\)/g;
/** An `<a>` or `<img>` tag, its attributes in group 2; a quoted value may hold a `>`. */
const LINK_TAG = /(?<!\\)<(a|img)(?=[\s/>])((?:[^"'>]|"[^"]*"|'[^']*')*)>/gi;
const ATTRIBUTE = /([^\s"'=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
const HTML_ANCHOR = /<a\s(?:[^>]*?\s)?(?:id|name)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
const HTML_TAG = /<\/?[A-Za-z][A-Za-z0-9-]*(?:\s[^<>]*)?\/?>/g;
const SCHEME = /^[A-Za-z][A-Za-z0-9+.-]*:/;

/**
 * A line cut into code spans and the text between them: `[{ code, text }]`,
 * where a code span's text is its content. A backtick run with no closing run
 * of the same length is plain text; `\`` outside a span is no opener.
 */
function segments(line) {
  const out = [];
  let plain = '';
  let i = 0;
  while (i < line.length) {
    if (line[i] === '\\' && i + 1 < line.length) { plain += line.slice(i, i + 2); i += 2; continue; }
    if (line[i] !== '`') { plain += line[i]; i += 1; continue; }
    let j = i;
    while (line[j] === '`') j += 1;
    const run = j - i;
    let close = -1;
    for (let k = j; k < line.length;) {
      if (line[k] !== '`') { k += 1; continue; }
      let m = k;
      while (line[m] === '`') m += 1;
      if (m - k === run) { close = k; break; }
      k = m;
    }
    if (close === -1) { plain += line.slice(i, j); i = j; continue; }
    if (plain) out.push({ code: false, text: plain });
    plain = '';
    out.push({ code: true, text: line.slice(j, close) });
    i = close + run;
  }
  if (plain) out.push({ code: false, text: plain });
  return out;
}

/** The lines of a markdown file outside fenced blocks, as `{ n, line }` with n 1-based. */
function proseLines(markdown) {
  const out = [];
  let fence = null;
  markdown.split(/\r?\n/).forEach((line, idx) => {
    const m = FENCE.exec(line);
    if (fence) {
      if (m && m[1][0] === fence[0] && m[1].length >= fence.length && line.trim() === m[1]) fence = null;
      return;
    }
    if (m && !(m[1][0] === '`' && line.slice(line.indexOf(m[1]) + m[1].length).includes('`'))) { fence = m[1]; return; }
    out.push({ n: idx + 1, line });
  });
  return out;
}

/** The text GitHub reads out of a heading's markdown, before slugging. */
function headingText(markdown) {
  return segments(markdown).map(({ code, text }) => {
    if (code) return text;
    return text
      .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(HTML_TAG, '')
      .replace(/\\_/g, '\u0000')
      .replace(/(?<![\p{L}\p{N}_])(_{1,3})(?=[^\s_])(.+?)(?<=[^\s_])\1(?![\p{L}\p{N}_])/gu, '$2')
      .replace(/\\([!-/:-@[-`{-~])/g, '$1')
      .replace(/\u0000/g, '_');
  }).join('');
}

/** GitHub's anchor for a heading's text: lowercase, word characters, hyphens and spaces kept, spaces to hyphens. */
function slug(text) {
  return text.toLowerCase().replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, '').replace(/ /g, '-');
}

/** Every fragment a markdown file answers to: its headings' slugs (repeats numbered) and its `<a id>` / `<a name>`. */
function anchorsOf(markdown) {
  const anchors = new Set();
  const seen = new Map();
  for (const { line } of proseLines(markdown)) {
    const h = ATX_HEADING.exec(line);
    if (h) {
      const content = (h[1] || '').replace(/(?:^|[ \t]+)#+$/, '').trim();
      const base = slug(headingText(content));
      if (base) {
        const count = seen.get(base) || 0;
        seen.set(base, count + 1);
        anchors.add(count ? `${base}-${count}` : base);
      }
    }
    const plain = segments(line).filter((s) => !s.code).map((s) => s.text).join(' ');
    for (const a of plain.matchAll(HTML_ANCHOR)) anchors.add(a[1] ?? a[2]);
  }
  return anchors;
}

/**
 * The `href` of every `<a>` and the `src` of every `<img>` in `lines` (`{ n, plain }`),
 * as `{ line, target }` with the line the tag opens on. A tag may run over several
 * lines, never over a blank one or a fence, so an unclosed quote hides one paragraph at most.
 */
function htmlLinksOf(lines) {
  const links = [];
  let from = 0;
  lines.forEach(({ n }, i) => {
    const next = lines[i + 1];
    if (next && next.n === n + 1 && next.plain.trim()) return;
    const text = lines.slice(from, i + 1).map((l) => l.plain).join('\n');
    for (const tag of text.matchAll(LINK_TAG)) {
      const wanted = tag[1].toLowerCase() === 'a' ? 'href' : 'src';
      const attribute = [...tag[2].matchAll(ATTRIBUTE)].find((a) => a[1].toLowerCase() === wanted);
      if (!attribute) continue;
      const opensOn = from + text.slice(0, tag.index).split('\n').length - 1;
      links.push({ line: lines[opensOn].n, target: attribute[2] ?? attribute[3] ?? attribute[4] });
    }
    from = i + 1;
  });
  return links;
}

/** Every link or image destination of a markdown file, inline or HTML, outside fences and code spans: `{ line, target }`. */
function linksOf(markdown) {
  const links = [];
  const lines = proseLines(markdown).map(({ n, line }) => ({ n, plain: segments(line).map((s) => (s.code ? ' ' : s.text)).join('') }));
  for (const { n, plain } of lines) {
    for (const m of plain.matchAll(LINK_DEST)) {
      if (m.index > 0 && plain[m.index - 1] === '\\') continue;
      links.push({ line: n, target: m[1] ?? m[2] });
    }
  }
  return [...links, ...htmlLinksOf(lines)];
}

const decode = (s) => { try { return decodeURIComponent(s); } catch { return s; } };
const isFile = (p) => { try { return statSync(p).isFile(); } catch { return false; } };
const isDir = (p) => { try { return statSync(p).isDirectory(); } catch { return false; } };
const toPosix = (p) => p.split(sep).join('/');

/**
 * Check the relative links of <root>/README.md, <root>/docs/*.md and <root>/evals/README.md. Returns
 * `{ files, links, breaks }`: the number of files read, the number of links
 * checked (skipped ones not counted), and one `{ file, line, link, reason }`
 * per break, file relative to root, sorted by file then line.
 */
export function checkDocLinks(root) {
  const top = resolve(root);
  const sources = [];
  if (isFile(join(top, 'README.md'))) sources.push(join(top, 'README.md'));
  if (isDir(join(top, 'docs'))) {
    for (const name of readdirSync(join(top, 'docs')).sort()) {
      if (name.endsWith('.md') && isFile(join(top, 'docs', name))) sources.push(join(top, 'docs', name));
    }
  }
  if (isFile(join(top, 'evals', 'README.md'))) sources.push(join(top, 'evals', 'README.md'));
  const anchorCache = new Map();
  const anchorsAt = (path) => {
    if (!anchorCache.has(path)) anchorCache.set(path, anchorsOf(readFileSync(path, 'utf8')));
    return anchorCache.get(path);
  };
  const breaks = [];
  let links = 0;
  for (const source of sources) {
    const file = toPosix(relative(top, source));
    for (const { line, target } of linksOf(readFileSync(source, 'utf8'))) {
      if (!target || SCHEME.test(target) || target.startsWith('//')) continue;
      links += 1;
      const hash = target.indexOf('#');
      const pathPart = (hash === -1 ? target : target.slice(0, hash)).replace(/\?.*$/, '');
      const fragment = hash === -1 ? '' : decode(target.slice(hash + 1));
      let path = source;
      if (pathPart) {
        const decoded = decode(pathPart);
        path = decoded.startsWith('/') ? join(top, decoded) : resolve(dirname(source), decoded);
        const rel = relative(top, path);
        if (rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
          breaks.push({ file, line, link: target, reason: 'outside the root' });
          continue;
        }
        if (!existsSync(path)) {
          breaks.push({ file, line, link: target, reason: 'no such file' });
          continue;
        }
      }
      if (fragment && /\.md$/i.test(path) && isFile(path) && !anchorsAt(path).has(fragment)) {
        breaks.push({ file, line, link: target, reason: 'no such anchor' });
      }
    }
  }
  breaks.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : a.line - b.line));
  return { files: sources.length, links, breaks };
}

const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** The CLI without the process: `args` as after `node script`, returns `{ code, stdout, stderr }`. */
export function run(args) {
  if (args.length > 1) return { code: 2, stdout: '', stderr: `check-doc-links: one root at most\n${USAGE}\n` };
  const root = resolve(args[0] ?? DEFAULT_ROOT);
  if (!isFile(join(root, 'README.md')) && !isDir(join(root, 'docs'))) {
    return { code: 2, stdout: '', stderr: `check-doc-links: ${root} holds neither README.md nor docs/\n${USAGE}\n` };
  }
  const { files, links, breaks } = checkDocLinks(root);
  const lines = breaks.map((b) => `${b.file}:${b.line} · ${b.link} · ${b.reason}`);
  lines.push(`check-doc-links: ${count(files, 'file')}, ${count(links, 'link')}, ${breaks.length} broken`);
  return { code: breaks.length ? 1 : 0, stdout: `${lines.join('\n')}\n`, stderr: '' };
}

// Node resolves import.meta.url through symlinks and leaves argv[1] as typed: compare real paths, or a run
// through a linked path would check nothing and exit 0.
const invoked = () => { try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } };
if (invoked()) {
  const { code, stdout, stderr } = run(process.argv.slice(2));
  process.stdout.write(stdout);
  process.stderr.write(stderr);
  process.exitCode = code;
}
