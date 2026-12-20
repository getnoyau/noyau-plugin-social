// The filter of a page: one button per network, then one per account for a network that has several.
import { at } from "./format.js";
import { NetworkIcon } from "./network-icon.jsx";
import { NetworkMark } from "./network-tag.jsx";

// Networks with several accounts: their accounts have to be told apart.
export const severalOf = (accounts) => new Set(accounts.map(({ network }) => network).filter((network, index, all) => all.indexOf(network) !== index));

// `networks`: [{ id, label }]. `accounts`: [{ id, network, label, handle }]. The value is the id of one or the other. `tagged`: in the colours of the networks.
export function NetworkFilter({ networks, accounts, value, onChange, tagged = false }) {
  const several = severalOf(accounts);
  const options = networks.flatMap(({ id, label }) => [{ id, network: id, text: label }, ...(several.has(id) ? accounts.filter(({ network }) => network === id).map((account) => ({ id: account.id, network: id, text: at(account.handle), name: `${at(account.handle)} on ${label}` })) : [])]);
  return <div className="chips" role="group" aria-label="Network">
    <button type="button" className="chip" aria-pressed={!value} onClick={() => onChange(null)}>All</button>
    {options.map(({ id, network, text, name }) => <button key={id} type="button" className={`chip${tagged ? " chip--network" : ""}`} data-network={tagged ? network : undefined} aria-pressed={value === id} aria-label={name} onClick={() => onChange(id)}>{tagged ? <NetworkMark network={network} /> : <NetworkIcon network={network} size={14} />}{text}</button>)}
  </div>;
}
