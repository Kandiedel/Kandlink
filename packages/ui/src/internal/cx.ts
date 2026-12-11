/** Joins class names and drops empty values, so optional classes need no template logic. */
export function cx(...classNames: readonly (string | false | null | undefined)[]): string {
  return classNames.filter(Boolean).join(' ');
}
