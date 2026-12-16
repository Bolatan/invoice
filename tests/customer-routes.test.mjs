import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import mongoose from 'mongoose';

registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('@/')) {
      return next(new URL('../src/' + specifier.slice(2) + '.ts', import.meta.url).href, context);
    }
    if (specifier === 'next/server') return next('next/server.js', context);
    try {
      return next(specifier, context);
    } catch (error) {
      if (specifier.startsWith('.') && !specifier.endsWith('.ts')) return next(specifier + '.ts', context);
      throw error;
    }
  },
});

const { default: Organization } = await import('../src/models/Organization.ts');
const { default: Customer } = await import('../src/models/Customer.ts');
const { POST, PUT, GET } = await import('../src/app/[tenant]/api/customers/route.ts');
const { migrateCustomerEmailIndex } = await import('../src/lib/customer-indexes.ts');

const organizationId = '507f1f77bcf86cd799439010';
const ctx = { params: Promise.resolve({ tenant: 'test' }) };
const valid = { name: ' Example Customer ', email: ' Test+Sales@Example.com ', phone: ' ', company: ' Example Ltd ' };
const request = body => new Request('http://localhost/test/api/customers', {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
});

function mockTenant(t) {
  global.mongoose.conn = mongoose;
  t.mock.method(Organization, 'findOne', async ({ slug }) => {
    assert.equal(slug, 'test');
    return { _id: organizationId };
  });
}

test('valid input creates a tenant-scoped customer with normalized contact details', async t => {
  mockTenant(t);
  t.mock.method(Customer, 'exists', async query => {
    assert.equal(query.organizationId, organizationId);
    assert.equal(query.email.$regex, '^test\\+sales@example\\.com$');
    return null;
  });
  const create = t.mock.method(Customer, 'create', async fields => {
    assert.deepEqual(fields, {
      name: 'Example Customer', email: 'test+sales@example.com', phone: '',
      company: 'Example Ltd', organizationId,
    });
    return { _id: 'new-customer', ...fields };
  });
  const response = await POST(request({ ...valid, organizationId: 'other', _id: 'injected' }), ctx);
  assert.equal(response.status, 201);
  assert.equal((await response.json()).email, 'test+sales@example.com');
  assert.equal(create.mock.callCount(), 1);
});

const customerId = '507f1f77bcf86cd799439011';

test('editing a customer preserves its ID, scope and unedited fields, even with the same email', async t => {
  mockTenant(t);
  t.mock.method(Customer, 'exists', async query => {
    assert.equal(query.organizationId, organizationId);
    if (query._id === customerId) return { _id: customerId };
    assert.deepEqual(query._id, { $ne: customerId });
    assert.equal(query.email.$regex, '^test\\+sales@example\\.com$');
    return null;
  });
  const update = t.mock.method(Customer, 'findOneAndUpdate', async (scope, changes, options) => {
    assert.deepEqual(scope, { _id: customerId, organizationId });
    assert.equal(options.runValidators, true);
    assert.equal(options.new, true);
    assert.equal(changes.$set.name, 'Example Customer');
    assert.equal(changes.$set.email, 'test+sales@example.com');
    assert.equal(changes.$set.organizationId, undefined);
    assert.equal(changes.$set._id, undefined);
    assert.equal(changes.$set.address, undefined);
    return { _id: customerId, ...changes.$set, address: { city: 'Existing address' } };
  });
  const response = await PUT(request({ ...valid, id: customerId, organizationId: 'other', _id: 'injected' }), ctx);
  assert.equal(response.status, 200);
  assert.equal((await response.json())._id, customerId);
  assert.equal(update.mock.callCount(), 1);
});

test('editing rejects a duplicate email belonging to a different customer in the same organization', async t => {
  mockTenant(t);
  t.mock.method(Customer, 'exists', async query => query._id === customerId
    ? { _id: customerId } : { _id: 'another-customer' });
  const update = t.mock.method(Customer, 'findOneAndUpdate', async () => assert.fail('Unexpected write'));
  const response = await PUT(request({ ...valid, id: customerId }), ctx);
  assert.equal(response.status, 409);
  assert.equal((await response.json()).field, 'email');
  assert.equal(update.mock.callCount(), 0);
});

test('editing refuses invalid and out-of-tenant customer IDs', async t => {
  mockTenant(t);
  t.mock.method(Customer, 'exists', async query => {
    assert.deepEqual(query, { _id: customerId, organizationId });
    return null;
  });
  const update = t.mock.method(Customer, 'findOneAndUpdate', async () => assert.fail('Unexpected write'));
  assert.equal((await PUT(request({ ...valid, id: 'bad-id' }), ctx)).status, 400);
  assert.equal((await PUT(request({ ...valid, id: customerId }), ctx)).status, 404);
  assert.equal(update.mock.callCount(), 0);
});

test('invalid input is rejected with a field-level message before database writes', async t => {
  const create = t.mock.method(Customer, 'create', async () => { throw new Error('Unexpected write'); });
  const response = await POST(request({ name: '  ', email: 'invalid' }), ctx);
  assert.equal(response.status, 400);
  assert.equal((await response.json()).field, 'name');
  assert.equal(create.mock.callCount(), 0);
});

test('same-tenant duplicate emails return a 409 and prevent another write', async t => {
  mockTenant(t);
  t.mock.method(Customer, 'exists', async () => ({ _id: 'existing' }));
  const create = t.mock.method(Customer, 'create', async () => { throw new Error('Unexpected write'); });
  const response = await POST(request(valid), ctx);
  assert.equal(response.status, 409);
  assert.equal((await response.json()).field, 'email');
  assert.equal(create.mock.callCount(), 0);
});

function mockIndexCollection(t, initialIndexes, options = {}) {
  const indexes = [...initialIndexes];
  const calls = [];
  t.mock.method(Customer.collection, 'indexes', async () => [...indexes]);
  t.mock.method(Customer.collection, 'createIndex', async (key, config) => {
    calls.push('create');
    assert.deepEqual(key, scopedIndex.key);
    assert.equal(config.unique, true);
    if (options.createError) throw options.createError;
    indexes.push(scopedIndex);
    return scopedIndex.name;
  });
  t.mock.method(Customer.collection, 'dropIndex', async name => {
    calls.push('drop');
    assert.equal(name, 'email_1');
    assert.ok(indexes.some(index => index.name === scopedIndex.name));
    indexes.splice(indexes.findIndex(index => index.name === name), 1);
  });
  return { indexes, calls };
}

function enableAutoRepair(t, enabled = true) {
  const original = process.env.CUSTOMER_EMAIL_INDEX_AUTO_REPAIR;
  process.env.CUSTOMER_EMAIL_INDEX_AUTO_REPAIR = String(enabled);
  t.after(() => {
    if (original === undefined) delete process.env.CUSTOMER_EMAIL_INDEX_AUTO_REPAIR;
    else process.env.CUSTOMER_EMAIL_INDEX_AUTO_REPAIR = original;
  });
}

const legacyConflict = () => Object.assign(new Error('private duplicate key value'), {
  code: 11000, keyPattern: { email: 1 },
});

test('confirmed legacy email index is repaired and registration is retried successfully', async t => {
  enableAutoRepair(t);
  mockTenant(t);
  t.mock.method(Customer, 'exists', async () => null);
  const { indexes, calls } = mockIndexCollection(t, [globalIndex, otherIndex]);
  let attempts = 0;
  const create = t.mock.method(Customer, 'create', async fields => {
    attempts++;
    assert.equal(fields.organizationId, organizationId);
    if (attempts === 1) throw legacyConflict();
    return { _id: 'new-customer', ...fields };
  });
  const response = await POST(request(valid), ctx);
  assert.equal(response.status, 201);
  assert.equal((await response.json()).email, 'test+sales@example.com');
  assert.equal(create.mock.callCount(), 2);
  assert.deepEqual(calls, ['create', 'drop']);
  assert.deepEqual(indexes, [otherIndex, scopedIndex]);
});

test('repair uses the existing scoped unique index if already built', async t => {
  enableAutoRepair(t);
  mockTenant(t);
  t.mock.method(Customer, 'exists', async () => null);
  const { calls } = mockIndexCollection(t, [globalIndex, scopedIndex]);
  let attempts = 0;
  t.mock.method(Customer, 'create', async fields => {
    if (++attempts === 1) throw legacyConflict();
    return fields;
  });
  assert.equal((await POST(request(valid), ctx)).status, 201);
  assert.deepEqual(calls, ['drop']);
});

test('repair fails safely when database permissions prevent building a replacement', async t => {
  enableAutoRepair(t);
  mockTenant(t);
  t.mock.method(Customer, 'exists', async () => null);
  const { indexes, calls } = mockIndexCollection(t, [globalIndex], {
    createError: Object.assign(new Error('private database error'), { code: 13 }),
  });
  const create = t.mock.method(Customer, 'create', async () => { throw legacyConflict(); });
  t.mock.method(console, 'error', () => {});
  const response = await POST(request(valid), ctx);
  assert.equal(response.status, 503);
  const result = await response.json();
  assert.equal(result.code, 'LEGACY_CUSTOMER_EMAIL_INDEX');
  assert.doesNotMatch(result.error, /private duplicate key value|private database error/);
  assert.deepEqual(calls, ['create']);
  assert.deepEqual(indexes, [globalIndex]);
  assert.equal(create.mock.callCount(), 1);
});

test('an unrelated global email constraint is never removed or repeatedly retried', async t => {
  enableAutoRepair(t);
  mockTenant(t);
  t.mock.method(Customer, 'exists', async () => null);
  const unrelated = { ...globalIndex, name: 'custom_email_unique' };
  const { indexes, calls } = mockIndexCollection(t, [unrelated, scopedIndex]);
  const create = t.mock.method(Customer, 'create', async () => { throw legacyConflict(); });
  const response = await POST(request(valid), ctx);
  assert.equal(response.status, 409);
  assert.equal(create.mock.callCount(), 2);
  assert.deepEqual(calls, []);
  assert.deepEqual(indexes, [unrelated, scopedIndex]);
});

test('shared-database opt-out never inspects or modifies indexes', async t => {
  enableAutoRepair(t, false);
  mockTenant(t);
  t.mock.method(Customer, 'exists', async () => null);
  const inspect = t.mock.method(Customer.collection, 'indexes', async () => { assert.fail('Unexpected migration'); });
  const create = t.mock.method(Customer, 'create', async () => { throw legacyConflict(); });
  assert.equal((await POST(request(valid), ctx)).status, 409);
  assert.equal(inspect.mock.callCount(), 0);
  assert.equal(create.mock.callCount(), 1);
});

test('a same-tenant duplicate discovered during the failed insert does not trigger index repair', async t => {
  enableAutoRepair(t);
  mockTenant(t);
  let checks = 0;
  t.mock.method(Customer, 'exists', async () => ++checks === 1 ? null : { _id: 'existing' });
  const inspect = t.mock.method(Customer.collection, 'indexes', async () => { assert.fail('Unexpected migration'); });
  t.mock.method(Customer, 'create', async () => { throw legacyConflict(); });
  const response = await POST(request(valid), ctx);
  assert.equal(response.status, 409);
  assert.equal((await response.json()).field, 'email');
  assert.equal(inspect.mock.callCount(), 0);
});

test('conflicting concurrent insertion is caught by the scoped unique index', async t => {
  mockTenant(t);
  t.mock.method(Customer, 'exists', async () => null);
  t.mock.method(Customer, 'create', async () => {
    throw Object.assign(new Error('private duplicate key'), { code: 11000, keyPattern: { organizationId: 1, email: 1 } });
  });
  const response = await POST(request(valid), ctx);
  assert.equal(response.status, 409);
  assert.equal((await response.json()).field, 'email');
});

test('database permission failures are not mislabeled as invalid customer input', async t => {
  mockTenant(t);
  t.mock.method(Customer, 'exists', async () => null);
  t.mock.method(Customer, 'create', async () => {
    throw Object.assign(new Error('private database details'), { code: 13 });
  });
  t.mock.method(console, 'error', () => {});
  const response = await POST(request(valid), ctx);
  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /permission/);
});

test('customer list catches database connection errors and returns a safe response', async t => {
  global.mongoose.conn = mongoose;
  t.mock.method(Organization, 'findOne', async () => { throw new Error('private database details'); });
  t.mock.method(console, 'error', () => {});
  const response = await GET(new Request('http://localhost/test/api/customers'), ctx);
  assert.equal(response.status, 500);
  assert.doesNotMatch((await response.json()).error, /private database details/);
});

const globalIndex = { name: 'email_1', key: { email: 1 }, unique: true };
const scopedIndex = { name: 'organizationId_1_email_1', key: { organizationId: 1, email: 1 }, unique: true };
const otherIndex = { name: 'other_1', key: { other: 1 }, unique: true };

test('legacy index migration previews first, builds tenant index, then drops only the old index', async () => {
  const indexes = [globalIndex, otherIndex];
  const calls = [];
  const collection = {
    indexes: async () => [...indexes],
    createIndex: async (key, options) => {
      assert.deepEqual(key, scopedIndex.key);
      assert.equal(options.unique, true);
      calls.push('create');
      indexes.push(scopedIndex);
      return scopedIndex.name;
    },
    dropIndex: async name => {
      assert.equal(name, 'email_1');
      assert.ok(indexes.includes(scopedIndex));
      calls.push('drop');
      indexes.splice(indexes.findIndex(index => index.name === name), 1);
    },
  };
  assert.deepEqual(await migrateCustomerEmailIndex(collection), { legacyFound: true, scopedFound: false, applied: false });
  assert.deepEqual(calls, []);
  assert.deepEqual(await migrateCustomerEmailIndex(collection, true), { legacyFound: true, scopedFound: true, applied: true });
  assert.deepEqual(calls, ['create', 'drop']);
  assert.deepEqual(indexes, [otherIndex, scopedIndex]);
  assert.deepEqual(await migrateCustomerEmailIndex(collection, true), { legacyFound: false, scopedFound: true, applied: false });
});

test('legacy index migration keeps the old constraint if building a new index fails', async () => {
  const collection = {
    indexes: async () => [globalIndex],
    createIndex: async () => { throw new Error('duplicate existing records'); },
    dropIndex: async () => { assert.fail('Cannot drop the index on failed creation'); },
  };
  await assert.rejects(migrateCustomerEmailIndex(collection, true), /duplicate existing records/);
});

test('migration refuses to remove a filtered index with the same name', async () => {
  const collection = {
    indexes: async () => [{ ...globalIndex, partialFilterExpression: { archived: false } }],
    createIndex: async () => { assert.fail('Do not alter unrelated indexes'); },
    dropIndex: async () => { assert.fail('Do not alter unrelated indexes'); },
  };
  assert.equal((await migrateCustomerEmailIndex(collection, true)).applied, false);
});

test('concurrent migration tolerates index-not-found only after verifying final constraints', async () => {
  let indexes = [globalIndex, scopedIndex];
  const collection = {
    indexes: async () => [...indexes],
    createIndex: async () => assert.fail('Already built'),
    dropIndex: async () => {
      indexes = [scopedIndex];
      throw Object.assign(new Error('Already dropped'), { code: 27 });
    },
  };
  assert.deepEqual(await migrateCustomerEmailIndex(collection, true), { legacyFound: true, scopedFound: true, applied: true });
});

test('migration refuses success when the legacy index remains after attempted removal', async () => {
  const collection = {
    indexes: async () => [globalIndex, scopedIndex],
    createIndex: async () => assert.fail('Already built'),
    dropIndex: async () => { throw Object.assign(new Error('Not found'), { code: 27 }); },
  };
  await assert.rejects(migrateCustomerEmailIndex(collection, true), /could not be verified/);
});
