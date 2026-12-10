const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { User, RefreshToken } = require('../models');
const { signAccess, signRefresh, hashToken } = require('../utils/tokens');

const publicUser = (u) => ({ id: u.id, name: u.name, email: u.email, role: u.role });

async function issueTokens(user) {
  const accessToken = signAccess(user);
  const refreshToken = signRefresh(user);
  const { exp } = jwt.decode(refreshToken);
  await RefreshToken.create({
    user_id: user.id,
    token_hash: hashToken(refreshToken),
    expires_at: new Date(exp * 1000),
  });
  return { accessToken, refreshToken };
}

exports.register = async (req, res, next) => {
  try {
    const { name, email, password, role = 'student', instructorCode } = req.body;

    if (!name || !email || !password) {
      return res.status(400).json({ message: 'name, email and password are required' });
    }
    if (!/^\S+@\S+\.\S+$/.test(email)) return res.status(400).json({ message: 'Invalid email' });
    if (password.length < 8) return res.status(400).json({ message: 'Password must be at least 8 characters' });
    if (!['student', 'instructor'].includes(role)) return res.status(400).json({ message: 'Invalid role' });

    // Without this, anyone could sign up as an instructor and read every student's report.
    if (role === 'instructor') {
      const expected = process.env.INSTRUCTOR_SIGNUP_CODE;
      if (!expected || instructorCode !== expected) {
        return res.status(403).json({ message: 'Invalid instructor signup code' });
      }
    }

    const normalizedEmail = email.toLowerCase();
    if (await User.findOne({ where: { email: normalizedEmail } })) {
      return res.status(409).json({ message: 'Email already registered' });
    }

    const password_hash = await bcrypt.hash(password, 12);
    const user = await User.create({ name, email: normalizedEmail, password_hash, role });
    const tokens = await issueTokens(user);
    res.status(201).json({ user: publicUser(user), ...tokens });
  } catch (err) {
    next(err);
  }
};

exports.login = async (req, res, next) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) return res.status(400).json({ message: 'email and password are required' });

    const user = await User.findOne({ where: { email: email.toLowerCase() } });
    // Same message for "no such user" and "wrong password" so emails can't be probed
    if (!user || !(await bcrypt.compare(password, user.password_hash))) {
      return res.status(401).json({ message: 'Invalid credentials' });
    }

    const tokens = await issueTokens(user);
    res.json({ user: publicUser(user), ...tokens });
  } catch (err) {
    next(err);
  }
};

// Refresh-token rotation: each refresh token works once. Presenting an already-used one
// means it was probably stolen, so we revoke all of that user's refresh tokens.
exports.refresh = async (req, res, next) => {
  try {
    const { refreshToken } = req.body;
    if (!refreshToken) return res.status(400).json({ message: 'refreshToken is required' });

    let payload;
    try {
      payload = jwt.verify(refreshToken, process.env.JWT_REFRESH_SECRET);
    } catch {
      return res.status(401).json({ message: 'Invalid refresh token' });
    }

    const stored = await RefreshToken.findOne({ where: { token_hash: hashToken(refreshToken) } });
    if (!stored) return res.status(401).json({ message: 'Invalid refresh token' });

    if (stored.revoked) {
      await RefreshToken.update({ revoked: true }, { where: { user_id: stored.user_id } });
      return res.status(401).json({ message: 'Refresh token reuse detected. Please log in again.' });
    }
    if (stored.expires_at < new Date()) return res.status(401).json({ message: 'Refresh token expired' });

    const user = await User.findByPk(payload.id);
    if (!user) return res.status(401).json({ message: 'User no longer exists' });

    stored.revoked = true;
    await stored.save();

    const tokens = await issueTokens(user);
    res.json({ user: publicUser(user), ...tokens });
  } catch (err) {
    next(err);
  }
};

exports.logout = async (req, res, next) => {
  try {
    const { refreshToken } = req.body;
    if (refreshToken) {
      await RefreshToken.update({ revoked: true }, { where: { token_hash: hashToken(refreshToken) } });
    }
    res.status(204).end();
  } catch (err) {
    next(err);
  }
};

exports.me = (req, res) => res.json({ user: req.user });