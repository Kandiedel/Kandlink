import { Link } from 'react-router';

import type { LinkProps } from '@kandlink/ui';

/**
 * The router's link for components of `@kandlink/ui`, which take `href` (see
 * `LinkComponent`). Navigates on the client once the app is hydrated; before that, and
 * without JavaScript, it is a plain link.
 */
export function RouterLink({ href, ...props }: LinkProps) {
  return <Link to={href} {...props} />;
}

/** For links that only change the state of the same page, such as filters and pages. */
export function StayingLink({ href, ...props }: LinkProps) {
  return <Link to={href} preventScrollReset {...props} />;
}
