/**
 * Keeps only the newest of several overlapping requests: `begin()` starts a request and
 * returns a check that stays true until the next `begin()`. The release page uses it so a
 * slow answer for the version the person just left never replaces the current view.
 */
export function createLatestGuard() {
  let latest = 0;
  return {
    begin(): () => boolean {
      const id = ++latest;
      return () => id === latest;
    }
  };
}
