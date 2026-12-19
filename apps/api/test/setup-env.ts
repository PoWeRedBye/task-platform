// Unit tests never talk to a real database: the URL only has to pass config validation.
process.env.DATABASE_URL ??= 'mongodb://localhost:27017/task-platform-test';
process.env.LOG_LEVEL ??= 'error';
