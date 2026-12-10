/**
 * omelette-fleet :: units/mistral/profile.mjs
 * The repro profile, which is gemini_test's profile B too: units/mistral/repro.sb
 * read ONCE, when this module loads — the server's start, every import on the
 * way static — into REPRO_PROFILE. mistral_security_repro renders its home's
 * repro.sb from it (home.mjs, ensureHome) and gemini_test hands it to
 * sandbox-exec with `-p` (units/gemini/test-run.mjs, profileBArgs). One text,
 * the same bytes for both tools, never edited or appended to. What changes on
 * disk after the start — the package updated under a running session — reaches
 * neither tool until the server restarts, so the parameters a server passes and
 * the profile that reads them are of one age (spec
 * git show 376fc0a:docs/superpowers/specs/2026-11-28-cannot-start-design.md, A). A repro.sb that
 * cannot be read stops the module, and the server, from loading.
 *
 * Zero deps.
 */
import { readFileSync } from 'node:fs';

/** units/mistral/repro.sb as it was when this module loaded, as text (it is UTF-8: Buffer.from(REPRO_PROFILE) gives its bytes back). */
export const REPRO_PROFILE = readFileSync(new URL('./repro.sb', import.meta.url), 'utf8');
