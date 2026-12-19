// Coloured tag of a network. The logo and the name say which one: the colour only helps to scan.
import { NetworkIcon } from "./network-icon.jsx";

export const NetworkMark = ({ network }) => <span className="mark" data-network={network}><NetworkIcon network={network} size={12} /></span>;
export const NetworkTag = ({ network, children }) => <span className="tag" data-network={network}><NetworkIcon network={network} size={12} />{children}</span>;
