// Runs before every test file. It forces an in-memory SQLite database so the tests
// can never read or change the data in your real MySQL database.
process.env.DB_DIALECT = 'sqlite';
process.env.DB_STORAGE = ':memory:';
process.env.JWT_ACCESS_SECRET = 'test-access-secret';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret';
process.env.INSTRUCTOR_SIGNUP_CODE = 'test-code';
process.env.EXECUTION_ENABLED = 'false';
process.env.GROQ_API_KEY = 'test-key';
process.env.DOTENV_CONFIG_QUIET = 'true';