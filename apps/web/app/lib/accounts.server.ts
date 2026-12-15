// The account rules of @kandlink/core run on node:crypto and must never reach the browser.
// Route modules import them only through this `.server` module: React Router and Vite refuse
// to bundle a `.server` module into client code, so a mistake fails loudly at build time
// instead of breaking the page in the browser.
export {
  checkEmail,
  defaultMaxActiveApiKeys,
  defaultPasswordResetPolicy,
  isDomainError,
  isSecretToken,
  isValidationError,
  parseLoginIdentifier,
  passwordMinLength,
  passwordResetMinutes,
} from '@kandlink/core';
