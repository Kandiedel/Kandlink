import type { AnchorHTMLAttributes, ComponentType } from 'react';

/**
 * Props a link component must accept. Components that render links take an optional
 * `linkComponent`, so an app can pass its router's link (wrapped to map `href`) while the
 * default stays a plain `<a>` that works without JavaScript.
 *
 * A plain `<a>` reloads the page, so the browser scrolls to the top. For links that only change
 * state on the same page (time range, filters, sorting), the app's wrapper should navigate on
 * the client and keep the scroll position, for example with React Router:
 * `({ href, ...props }) => <Link to={href} preventScrollReset {...props} />`.
 */
export type LinkProps = AnchorHTMLAttributes<HTMLAnchorElement> & { readonly href: string };

export type LinkComponent = ComponentType<LinkProps>;

/** Default link: a native anchor. */
export function PlainLink({ children, ...props }: LinkProps) {
  return <a {...props}>{children}</a>;
}
