process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? 'postgres://blp:blp@localhost:5432/blp_test?host=/tmp';
process.env.JWT_ACCESS_SECRET = 'test-secret-test-secret-test-secret-123456';
process.env.STORAGE_DIR = '/tmp/blp-test-storage';
