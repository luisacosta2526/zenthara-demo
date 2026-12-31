const test = require('node:test');
const assert = require('node:assert/strict');

const { TenantAccessService } = require('../dist/authorization/tenant-access.service.js');
const { AuditService } = require('../dist/authorization/audit.service.js');

function databaseWith(results) {
  const calls = [];
  const client = {
    query: async (sql, params = []) => {
      calls.push({ sql, params });
      if (/^(BEGIN|COMMIT|ROLLBACK)$/i.test(sql.trim())) return { rows: [], rowCount: 0 };
      if (/set_config\(/i.test(sql)) return { rows: [], rowCount: 1 };
      const next = results.shift();
      return next ?? { rows: [], rowCount: 0 };
    },
  };
  return {
    calls,
    withTransaction: async (callback) => callback(client),
  };
}

const userA = '11111111-1111-4111-8111-111111111111';
const tenantA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const tenantB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

test('membership lookup scopes the request to authenticated user and selected tenant', async () => {
  const db = databaseWith([
    { rows: [{ tenant_id: tenantA, role: 'owner_admin' }] },
  ]);
  const service = new TenantAccessService(db);
  const membership = await service.findActiveMembership(userA, tenantA);

  assert.deepEqual(membership, { tenantId: tenantA, role: 'owner_admin' });
  assert.match(db.calls[0].sql, /set_config\('app\.user_id'/);
  assert.match(db.calls[0].sql, /set_config\('app\.tenant_id'/);
  assert.match(db.calls[1].sql, /m\.user_id = \$1/);
  assert.match(db.calls[1].sql, /m\.tenant_id = \$2/);
  assert.deepEqual(db.calls[1].params, [userA, tenantA]);
});

test('membership lookup denies a tenant with no active membership', async () => {
  const db = databaseWith([{ rows: [] }]);
  const service = new TenantAccessService(db);
  assert.equal(await service.findActiveMembership(userA, tenantB), null);
  assert.match(db.calls[0].sql, /set_config\('app\.tenant_id'/);
  assert.deepEqual(db.calls[0].params, [userA, tenantB]);
  assert.deepEqual(db.calls[1].params, [userA, tenantB]);
});

test('membership lookup rejects an unknown role instead of granting access', async () => {
  const db = databaseWith([
    { rows: [{ tenant_id: tenantA, role: 'superuser' }] },
  ]);
  const service = new TenantAccessService(db);
  assert.equal(await service.findActiveMembership(userA, tenantA), null);
});

test('audit query is bound to the authenticated tenant and paginated', async () => {
  const createdAt = new Date('2026-12-30T12:00:00.000Z');
  const db = databaseWith([
    { rows: [{
      id: 'event-1',
      actor_user_id: userA,
      action: 'buyer.updated',
      resource_type: 'buyer',
      resource_id: 'buyer-1',
      details: { changed: ['phone'] },
      created_at: createdAt,
    }] },
  ]);
  const service = new AuditService(db);
  const events = await service.listTenantEvents(userA, tenantA, 25);

  assert.equal(events.length, 1);
  assert.equal(events[0].createdAt, createdAt.toISOString());
  assert.deepEqual(db.calls[0].params, [userA, tenantA]);
  assert.match(db.calls[1].sql, /WHERE tenant_id = \$1/);
  assert.match(db.calls[1].sql, /LIMIT \$3/);
  assert.deepEqual(db.calls[1].params, [tenantA, null, 25]);
});

test('audit query never substitutes a caller-controlled tenant into SQL text', async () => {
  const db = databaseWith([{ rows: [] }]);
  const service = new AuditService(db);
  await service.listTenantEvents(userA, tenantB, 10, '2026-12-30T00:00:00.000Z');

  assert.equal(db.calls[1].sql.includes(tenantB), false);
  assert.deepEqual(db.calls[1].params, [tenantB, '2026-12-30T00:00:00.000Z', 10]);
});
