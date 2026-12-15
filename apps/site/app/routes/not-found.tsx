import { data } from 'react-router';

/**
 * Catch-all route. Without it an unknown URL matches no route, so the root middleware would
 * not run and the response would have no security headers. Every miss becomes a 404.
 */
export function loader() {
  throw data(null, { status: 404 });
}

/** Never rendered: the loader always throws, and the root error boundary shows the 404. */
export default function NotFound() {
  return null;
}
