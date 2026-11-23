const SPECIAL_CHARS = '@$%-_*';

function validatePassword(password) {
  const p = String(password || '');
  const errors = [];
  if (p.length < 5) errors.push('Minimum password length is 5');
  if (!/[A-Z]/.test(p)) errors.push('At least one uppercase letter');
  if (!/[a-z]/.test(p)) errors.push('At least one lowercase letter');
  if (!/[0-9]/.test(p)) errors.push('At least one number (0-9)');
  if (!/[@$%\-_*]/.test(p)) errors.push(`At least one special character (${SPECIAL_CHARS})`);
  return { valid: errors.length === 0, errors };
}

const PASSWORD_REQUIREMENTS = [
  'Minimum password length is 5',
  'At least one uppercase letter, one lowercase letter, one number (0-9), and one special character',
  `Special characters allowed: ${SPECIAL_CHARS}`
];

module.exports = { validatePassword, PASSWORD_REQUIREMENTS, SPECIAL_CHARS };
