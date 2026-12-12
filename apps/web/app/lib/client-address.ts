import { createContext } from 'react-router';

/**
 * The visitor's IP address as determined by the app server (`server/client-address.ts`),
 * for rate limiting and anonymized logs. `null` when it is unknown: the app runs without that
 * server (tests that call the request handler directly) or no trustworthy address was found.
 */
export const clientAddressContext = createContext<string | null>(null);
