const jwt = require('jsonwebtoken');
const crypto = require('crypto');

// Short-lived access token: sent on every API call in the Authorization header.
const signAccess = (user) =>
  jwt.sign({ id: user.id, role: user.role }, process.env.JWT_ACCESS_SECRET, {
    expiresIn: process.env.ACCESS_TOKEN_TTL || '15m',
  });

// Long-lived refresh token: only used to get a new access token. jti makes every token unique.
const signRefresh = (user) =>
  jwt.sign({ id: user.id, jti: crypto.randomUUID() }, process.env.JWT_REFRESH_SECRET, {
    expiresIn: process.env.REFRESH_TOKEN_TTL || '7d',
  });

const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');

module.exports = { signAccess, signRefresh, hashToken };