import { useLocation } from 'react-router';

/** Prints the current address, so a test can check where a redirect went; the page a sign-in returns to is in the navigation state (`data-next`). */
export function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location" data-next={location.state?.next}>{`${location.pathname}${location.search}`}</output>;
}
