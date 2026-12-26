import { MaskedValue } from '../../components/index.js';
import { getStaffRevealApi } from '../../services/staffServices.js';

/**
 * A customer's username on a staff page: the server sends it masked, and the eye button asks the server for the full one, which writes an audit record.
 * Keyed by the user, because two people can have the same masked name.
 * @param {{ user: { userId: number, username: string }, source: string, sourceId: number, label: string }} props `source` and `sourceId`: the page and its record (services/staffRevealApi.js)
 */
export function RevealableUsername({ user, source, sourceId, label }) {
  return <MaskedValue key={user.userId} value={user.username} label={label} onReveal={() => getStaffRevealApi().revealUsername({ source, sourceId, userId: user.userId })} />;
}
