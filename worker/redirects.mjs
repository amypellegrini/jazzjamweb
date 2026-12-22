// Permanent redirects for retired pages. Shared by the Worker (production) and the Eleventy dev
// server (`npm start`), so a retired URL behaves the same locally as on jazzjam.app.
// The block chords article was superseded by the course; its source stays in
// src/articles/block-chords/ because the narration and the jazzjam-videos pipeline read it, but
// it is no longer built.
export const REDIRECTS = {
  "/articles/block-chords/": "/courses/block-chords/",
  "/articles/block-chords": "/courses/block-chords/",
};

export function redirectFor(url) {
  const to = REDIRECTS[url.pathname];
  if (!to) return null;
  return new Response(null, { status: 301, headers: { Location: to + url.search } });
}
