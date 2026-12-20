// Changing administrator order never transfers ownership.
const OWNER_AUTH = require('../server.config').loadServerSettings().ownerAuth;

function isTestOwnerAuth(auth) {
  return typeof auth === 'string' && Boolean(OWNER_AUTH) && auth === OWNER_AUTH;
}

module.exports = { OWNER_AUTH, isTestOwnerAuth };
