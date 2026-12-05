// Small, explicit validators for the few inputs the API accepts.

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validateCredentials({ email, password, name }, { isRegistration }) {
  if (typeof email !== "string" || email.length > 254 || !EMAIL_RE.test(email.trim())) {
    return "A valid email address is required.";
  }
  if (typeof password !== "string" || password.length === 0) return "Password is required.";
  if (isRegistration) {
    if (password.length < 8) return "Password must be at least 8 characters.";
    // bcrypt silently ignores everything after 72 bytes, so longer passwords would be truncated.
    if (Buffer.byteLength(password, "utf8") > 72) return "Password must be at most 72 bytes.";
    if (name !== undefined && name !== null && (typeof name !== "string" || name.length > 100)) {
      return "Name must be at most 100 characters.";
    }
  }
  return null;
}

const MAX_QUESTION_CHARS = 1000;

function validateQuestion(question) {
  if (typeof question !== "string" || !question.trim()) return "Question is required.";
  if (question.length > MAX_QUESTION_CHARS) return `Question must be at most ${MAX_QUESTION_CHARS} characters.`;
  return null;
}

module.exports = { validateCredentials, validateQuestion, MAX_QUESTION_CHARS };
