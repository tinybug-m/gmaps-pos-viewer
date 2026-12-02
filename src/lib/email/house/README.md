# House email design (vendored)

These files are the Chinvat Bridge house emails from the separate
`email-template-studio` project, copied so GMaps POS Viewer sends exactly the
same design:

| Here | Studio |
|---|---|
| `render.ts` | `src/house/render.ts` (the current design, as used for the Nov 2026 emails) |
| `schema.ts` | `src/house/schema.ts` (minus the studio-only `z.config({ jitless: true })`) |
| `html.ts`, `url.ts` | `src/email/html.ts`, `src/email/url.ts` |
| `templates/helpers.ts` | `src/house/templates/helpers.ts` |
| `templates/homepage-redesign.ts` | `src/house/templates/homepage-redesign.ts`, unchanged, kept as the reference |
| `templates/seo-redesign-offer.ts` | new: `homepage-redesign` with the SEO package / free redesign offer |

Local deviation: `render.ts`'s `MARK` logo URL uses the canonical
`https://www.chinvatbridge.com` (the old `.uk` URL only redirects there, and the
app's CSP `img-src` in `next.config.ts` allows `.com`). Keep it when re-copying.
`templates/helpers.ts` and `templates/homepage-redesign.ts` still say `.uk` as
the studio does; the outreach email uses neither of those links.

Apart from that, the provenance header and `render.ts`'s two import paths, `render.ts`,
`html.ts` and `url.ts` are
byte-for-byte the studio's files. Don't edit the design here: change it in the
studio, then copy the files across again (and run `pnpm vitest related
src/lib/email/house/render.ts`). `tests/unit/outreach.test.ts` checks that
the outreach email keeps the reference template's structure.
