import { createContext } from 'react-router';

/**
 * The per-request Content Security Policy nonce. The security middleware creates it and
 * `entry.server.tsx` hands it to React Router, which adds it to every script it renders.
 */
export const cspNonceContext = createContext<string>();
