import type { Handle } from "@sveltejs/kit/hooks";

// Static pages are prerendered per locale, so the document language is decided by the path.
export const handle: Handle = ({ event, resolve }) =>
  resolve(event, {
    transformPageChunk: ({ html }) =>
      html.replace(
        "%lang%",
        event.url.pathname.startsWith("/fr") ? "fr" : "en"
      ),
  });
