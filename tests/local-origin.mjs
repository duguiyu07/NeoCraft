import assert from 'node:assert/strict';

// These suites create accounts or change data. Require an explicit local target.
const target = process.env.TEST_BASE_URL;
assert(target, 'Set TEST_BASE_URL to an isolated local instance');
const url = new URL(target);
assert(['http:', 'https:'].includes(url.protocol) && ['127.0.0.1', 'localhost'].includes(url.hostname),
  'TEST_BASE_URL must use localhost or 127.0.0.1');
export const baseURL = url.origin;
