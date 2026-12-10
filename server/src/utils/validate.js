// Turns "12" into 12, and anything that is not a positive whole number into null.
const parseId = (value) => {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
};

module.exports = { parseId };