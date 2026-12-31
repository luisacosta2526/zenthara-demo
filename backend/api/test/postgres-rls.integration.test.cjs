const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Pool } = require('pg');

const enabled = Boolean(process.env.TEST_DATABASE_URL);

test('PostgreSQL RLS impide el cruce entre empresas con un rol de aplicación', {
  skip: !enabled,
}, async (t) => {
  const admin = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
  const app = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
  const client = await app.connect();
  const roleName = 'zenthara_rls_test';
  const userA = '11111111-1111-4111-8111-111111111111';
  const userB = '22222222-2222-4222-8222-222222222222';
  const tenantA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const tenantB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const eventA = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  const sellerA = '33333333-3333-4333-8333-333333333333';
  const secretaryA = '44444444-4444-4444-8444-444444444444';
  const developmentA = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  const developmentB = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
  const lotAvailableA = 'f1111111-1111-4111-8111-111111111111';
  const lotPartnerA = 'f2222222-2222-4222-8222-222222222222';
  const lotB = 'f3333333-3333-4333-8333-333333333333';
  const lotConcurrentA = 'f4444444-4444-4444-8444-444444444444';
  const buyerA = 'a1111111-1111-4111-8111-111111111111';
  const buyerB = 'a2222222-2222-4222-8222-222222222222';
  const reservationA = 'b1111111-1111-4111-8111-111111111111';
  const extensionRequestA = 'b2222222-2222-4222-8222-222222222222';
  const paymentCashA = 'c1111111-1111-4111-8111-111111111111';
  const paymentTransferA = 'c2222222-2222-4222-8222-222222222222';
  const paymentB = 'c3333333-3333-4333-8333-333333333333';
  const paymentOverpay = 'c4444444-4444-4444-8444-444444444444';

  try {
    const migration001 = fs.readFileSync(
      path.resolve(__dirname, '../../database/migrations/001_identity_multitenant.sql'),
      'utf8',
    );
    const migration006 = fs.readFileSync(
      path.resolve(__dirname, '../../database/migrations/006_audit_integrity.sql'),
      'utf8',
    );

    const migration007 = fs.readFileSync(
      path.resolve(__dirname, '../../database/migrations/007_developments_lots.sql'),
      'utf8',
    );
    const migration008 = fs.readFileSync(
      path.resolve(__dirname, '../../database/migrations/008_buyers.sql'),
      'utf8',
    );
    const migration009 = fs.readFileSync(
      path.resolve(__dirname, '../../database/migrations/009_lot_reservations.sql'),
      'utf8',
    );
    const migration010 = fs.readFileSync(
      path.resolve(__dirname, '../../database/migrations/010_payments.sql'),
      'utf8',
    );

    await admin.query(migration001);
    await admin.query(migration006);
    await admin.query(migration007);
    await admin.query(migration008);
    await admin.query(migration009);
    await admin.query(migration010);
    await admin.query(`DROP ROLE IF EXISTS ${roleName}`);
    await admin.query(`CREATE ROLE ${roleName} NOLOGIN NOSUPERUSER NOBYPASSRLS`);
    await admin.query(`GRANT USAGE ON SCHEMA public TO ${roleName}`);
    await admin.query(`GRANT SELECT ON tenants, app_users, tenant_memberships TO ${roleName}`);
    await admin.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON audit_events TO ${roleName}`);
    await admin.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON developments, lots, buyers, lot_reservations, reservation_extension_requests, payments TO ${roleName}`);

    await admin.query(
      `INSERT INTO tenants (id, legal_name, display_name) VALUES
       ($1, 'Empresa A SA', 'Empresa A'),
       ($2, 'Empresa B SA', 'Empresa B')
       ON CONFLICT (id) DO NOTHING`,
      [tenantA, tenantB],
    );
    await admin.query(
      `INSERT INTO app_users (id, email, full_name, status) VALUES
       ($1, 'usuario-a@pruebas.invalid', 'Usuario A', 'active'),
       ($2, 'usuario-b@pruebas.invalid', 'Usuario B', 'active'),
       ($3, 'vendedor-a@pruebas.invalid', 'Vendedor A', 'active'),
       ($4, 'secretaria-a@pruebas.invalid', 'Secretaria A', 'active')
       ON CONFLICT (id) DO NOTHING`,
      [userA, userB, sellerA, secretaryA],
    );
    await admin.query(
      `INSERT INTO tenant_memberships (tenant_id, user_id, role, status) VALUES
       ($1, $2, 'owner_admin', 'active'),
       ($3, $4, 'owner_admin', 'active'),
       ($1, $5, 'seller', 'active'),
       ($1, $6, 'secretary', 'active')
       ON CONFLICT (tenant_id, user_id) DO NOTHING`,
      [tenantA, userA, tenantB, userB, sellerA, secretaryA],
    );
    await admin.query(
      `INSERT INTO audit_events (id, tenant_id, actor_user_id, action, resource_type)
       VALUES ($1, $2, $3, 'test.seed', 'test')
       ON CONFLICT (id) DO NOTHING`,
      [eventA, tenantA, userA],
    );

    await admin.query(
      `INSERT INTO developments (id, tenant_id, code, name, status) VALUES
       ($1, $3, 'DES-A', 'Desarrollo A', 'active'),
       ($2, $4, 'DES-B', 'Desarrollo B', 'active')
       ON CONFLICT (id) DO NOTHING`,
      [developmentA, developmentB, tenantA, tenantB],
    );
    await admin.query(
      `INSERT INTO lots (id, tenant_id, development_id, block, lot_number, area_m2, price_mxn, status) VALUES
       ($1, $3, $5, 'A', '1', 120, 600000, 'available'),
       ($2, $3, $5, 'A', '2', 120, 610000, 'partner_only'),
       ($4, $6, $7, 'B', '1', 120, 620000, 'available'),
       ($8, $3, $5, 'A', '3', 120, 630000, 'available')
       ON CONFLICT (id) DO NOTHING`,
      [lotAvailableA, lotPartnerA, tenantA, lotB, developmentA, tenantB, developmentB, lotConcurrentA],
    );
    await admin.query(
      `INSERT INTO buyers
        (id, tenant_id, development_id, seller_user_id, primary_name, phone_e164)
       VALUES
        ($1, $3, $5, $6, 'Comprador Empresa A', '+523312345601'),
        ($2, $4, $7, NULL, 'Comprador Empresa B', '+523312345602')
       ON CONFLICT (id) DO NOTHING`,
      [buyerA, buyerB, tenantA, tenantB, developmentA, sellerA, developmentB],
    );
    await admin.query(
      `INSERT INTO lot_reservations
        (id, tenant_id, lot_id, buyer_id, seller_user_id, deposit_required_mxn, status, expires_at, created_by)
       VALUES ($1, $2, $3, $4, $5, 10000, 'active', now() + interval '15 days', $6)
       ON CONFLICT (id) DO NOTHING`,
      [reservationA, tenantA, lotAvailableA, buyerA, sellerA, userA],
    );
    await admin.query(
      `INSERT INTO payments
        (id, tenant_id, buyer_id, development_id, idempotency_key, amount_mxn, method, status,
         captured_by, validated_by, validated_at)
       VALUES ($1, $2, $3, $4, $1, 2500, 'cash', 'validated', $5, $5, now())
       ON CONFLICT (id) DO NOTHING`,
      [paymentB, tenantB, buyerB, developmentB, userB],
    );

    await client.query(`SET ROLE ${roleName}`);
    await client.query('SELECT set_config($1, $2, false)', ['app.user_id', userA]);
    await client.query('SELECT set_config($1, $2, false)', ['app.tenant_id', tenantA]);

    const visibleTenants = await client.query('SELECT id FROM tenants ORDER BY id');
    assert.deepEqual(visibleTenants.rows.map((row) => row.id), [tenantA]);

    const visibleUsers = await client.query('SELECT id FROM app_users ORDER BY id');
    assert.deepEqual(visibleUsers.rows.map((row) => row.id), [userA]);

    const visibleMemberships = await client.query(
      'SELECT tenant_id, user_id FROM tenant_memberships ORDER BY tenant_id',
    );
    assert.deepEqual(visibleMemberships.rows, [{ tenant_id: tenantA, user_id: userA }]);

    const visibleEvents = await client.query('SELECT id FROM audit_events');
    assert.deepEqual(visibleEvents.rows.map((row) => row.id), [eventA]);

    const visibleDevelopments = await client.query('SELECT id FROM developments ORDER BY id');
    assert.deepEqual(visibleDevelopments.rows.map((row) => row.id), [developmentA]);
    const visibleLots = await client.query('SELECT id FROM lots ORDER BY id');
    assert.deepEqual(visibleLots.rows.map((row) => row.id).sort(), [lotAvailableA, lotPartnerA, lotConcurrentA].sort());
    const visibleBuyers = await client.query('SELECT id FROM buyers ORDER BY id');
    assert.deepEqual(visibleBuyers.rows.map((row) => row.id), [buyerA]);
    const visibleReservations = await client.query('SELECT id FROM lot_reservations');
    assert.deepEqual(visibleReservations.rows.map((row) => row.id), [reservationA]);
    const visiblePaymentsBeforeCapture = await client.query('SELECT id FROM payments');
    assert.deepEqual(visiblePaymentsBeforeCapture.rows, []);
    const crossTenantBuyers = await client.query('SELECT id FROM buyers WHERE tenant_id = $1', [tenantB]);
    assert.equal(crossTenantBuyers.rowCount, 0);

    const crossTenantLots = await client.query('SELECT id FROM lots WHERE tenant_id = $1', [tenantB]);
    assert.equal(crossTenantLots.rowCount, 0);

    await client.query('SELECT set_config($1, $2, false)', ['app.user_id', sellerA]);
    const sellerDevelopments = await client.query('SELECT id FROM developments');
    assert.deepEqual(sellerDevelopments.rows.map((row) => row.id), [developmentA]);
    const sellerLots = await client.query('SELECT id, status FROM lots ORDER BY id');
    assert.deepEqual(sellerLots.rows, [
      { id: lotAvailableA, status: 'reserved' },
      { id: lotConcurrentA, status: 'available' },
    ]);
    const sellerBuyers = await client.query('SELECT id FROM buyers ORDER BY id');
    assert.deepEqual(sellerBuyers.rows.map((row) => row.id), [buyerA]);
    const sellerReservations = await client.query('SELECT id FROM lot_reservations');
    assert.deepEqual(sellerReservations.rows.map((row) => row.id), [reservationA]);
    await assert.rejects(
      client.query(
        `INSERT INTO payments
          (tenant_id, buyer_id, amount_mxn, method, status, captured_by)
         VALUES ($1, $2, 100, 'cash', 'validated', $3)`,
        [tenantA, buyerA, sellerA],
      ),
      (error) => error.code === '42501',
    );
    const sellerPaymentsBeforeCapture = await client.query('SELECT id FROM payments');
    assert.deepEqual(sellerPaymentsBeforeCapture.rows, []);
    await assert.rejects(
      client.query(
        `INSERT INTO developments (tenant_id, code, name) VALUES ($1, 'NO-AUTORIZADO', 'No autorizado')`,
        [tenantA],
      ),
      (error) => error.code === '42501',
    );
    await assert.rejects(
      client.query(
        `INSERT INTO lots (tenant_id, development_id, lot_number, area_m2, price_mxn)
         VALUES ($1, $2, '99', 100, 500000)`,
        [tenantA, developmentA],
      ),
      (error) => error.code === '42501',
    );
    const extensionRequest = await client.query(
      `INSERT INTO reservation_extension_requests
        (id, tenant_id, reservation_id, requested_by, requested_days, reason)
       VALUES ($1, $2, $3, $4, 5, 'El comprador solicita unos días adicionales')
       RETURNING id, status`,
      [extensionRequestA, tenantA, reservationA, sellerA],
    );
    assert.equal(extensionRequest.rows[0].status, 'pending');
    const pendingExtensionReservation = await client.query(
      'SELECT status FROM lot_reservations WHERE id = $1',
      [reservationA],
    );
    assert.equal(pendingExtensionReservation.rows[0].status, 'extension_requested');

    await client.query('SELECT set_config($1, $2, false)', ['app.user_id', userA]);
    const approvedExtension = await client.query(
      `UPDATE reservation_extension_requests
       SET status = 'approved', decided_by = $1, decided_at = now()
       WHERE id = $2
       RETURNING status`,
      [userA, extensionRequestA],
    );
    assert.equal(approvedExtension.rows[0].status, 'approved');
    const resolvedExtensionReservation = await client.query(
      'SELECT status FROM lot_reservations WHERE id = $1',
      [reservationA],
    );
    assert.equal(resolvedExtensionReservation.rows[0].status, 'active');

    await client.query('SELECT set_config($1, $2, false)', ['app.user_id', secretaryA]);
    const cashPayment = await client.query(
      `INSERT INTO payments
        (id, tenant_id, buyer_id, development_id, reservation_id, idempotency_key,
         amount_mxn, method, status, captured_by, validated_by, validated_at)
       VALUES ($1, $2, $3, $4, $5, $1, 4000, 'cash', 'validated', $6, $6, now())
       RETURNING id, status`,
      [paymentCashA, tenantA, buyerA, developmentA, reservationA, secretaryA],
    );
    assert.equal(cashPayment.rows[0].status, 'validated');
    const transferPayment = await client.query(
      `INSERT INTO payments
        (id, tenant_id, buyer_id, development_id, reservation_id, idempotency_key,
         amount_mxn, method, status, reference, captured_by)
       VALUES ($1, $2, $3, $4, $5, $1, 6000, 'bank_transfer', 'pending_validation',
               'REF-PRUEBA-001', $6)
       RETURNING id, status`,
      [paymentTransferA, tenantA, buyerA, developmentA, reservationA, secretaryA],
    );
    assert.equal(transferPayment.rows[0].status, 'pending_validation');
    const secretaryCannotValidateTransfer = await client.query(
      `UPDATE payments
       SET status = 'validated', validated_by = $1, validated_at = now()
       WHERE id = $2`,
      [secretaryA, paymentTransferA],
    );
    assert.equal(secretaryCannotValidateTransfer.rowCount, 0);
    await client.query('SELECT set_config($1, $2, false)', ['app.user_id', userA]);
    const pendingDeposit = await client.query(
      'SELECT deposit_status FROM lot_reservations WHERE id = $1',
      [reservationA],
    );
    assert.equal(pendingDeposit.rows[0].deposit_status, 'pending');

    const validatedTransfer = await client.query(
      `UPDATE payments
       SET status = 'validated', validated_by = $1, validated_at = now()
       WHERE id = $2
       RETURNING status`,
      [userA, paymentTransferA],
    );
    assert.equal(validatedTransfer.rows[0].status, 'validated');
    await assert.rejects(
      client.query('UPDATE payments SET amount_mxn = 1 WHERE id = $1', [paymentTransferA]),
      (error) => error.code === '42501',
    );
    const verifiedDeposit = await client.query(
      'SELECT deposit_status FROM lot_reservations WHERE id = $1',
      [reservationA],
    );
    assert.equal(verifiedDeposit.rows[0].deposit_status, 'verified');
    await assert.rejects(
      client.query(
        `INSERT INTO payments
          (id, tenant_id, buyer_id, development_id, reservation_id, idempotency_key,
           amount_mxn, method, status, captured_by, validated_by, validated_at)
         VALUES ($1, $2, $3, $4, $5, $1, 100, 'cash', 'validated', $6, $6, now())`,
        [paymentOverpay, tenantA, buyerA, developmentA, reservationA, userA],
      ),
      (error) => error.code === '23514',
    );

    const visiblePayments = await client.query('SELECT id FROM payments ORDER BY id');
    assert.deepEqual(visiblePayments.rows.map((row) => row.id), [paymentCashA, paymentTransferA].sort());

    await client.query('SELECT set_config($1, $2, false)', ['app.user_id', sellerA]);
    const sellerPayments = await client.query('SELECT id FROM payments ORDER BY id');
    assert.deepEqual(sellerPayments.rows.map((row) => row.id), [paymentCashA, paymentTransferA].sort());

    const crossTenantEvents = await client.query(
      'SELECT id FROM audit_events WHERE tenant_id = $1',
      [tenantB],
    );
    assert.equal(crossTenantEvents.rowCount, 0);

    await assert.rejects(
      client.query(
        `INSERT INTO audit_events (tenant_id, actor_user_id, action, resource_type)
         VALUES ($1, $2, 'test.cross_tenant', 'test')`,
        [tenantB, userA],
      ),
      (error) => error.code === '42501',
    );

    const blockedUpdate = await client.query(
      'UPDATE audit_events SET action = $1 WHERE id = $2',
      ['tampered', eventA],
    );
    assert.equal(blockedUpdate.rowCount, 0);
    const blockedDelete = await client.query('DELETE FROM audit_events WHERE id = $1', [eventA]);
    assert.equal(blockedDelete.rowCount, 0);

    // Incluso el propietario (que normalmente omite RLS) queda protegido por el trigger.
    await assert.rejects(
      admin.query('UPDATE audit_events SET action = $1 WHERE id = $2', ['tampered', eventA]),
      (error) => error.code === '42501',
    );
    await assert.rejects(
      admin.query('DELETE FROM audit_events WHERE id = $1', [eventA]),
      (error) => error.code === '42501',
    );

    await t.test('dos solicitudes simultáneas no pueden apartar el mismo lote', async () => {
      const clients = [await app.connect(), await app.connect()];
      try {
        for (const concurrentClient of clients) {
          await concurrentClient.query(`SET ROLE ${roleName}`);
          await concurrentClient.query('SELECT set_config($1, $2, false)', ['app.user_id', userA]);
          await concurrentClient.query('SELECT set_config($1, $2, false)', ['app.tenant_id', tenantA]);
        }
        const insert = (concurrentClient) => concurrentClient.query(
          `INSERT INTO lot_reservations
            (tenant_id, lot_id, buyer_id, seller_user_id, deposit_required_mxn,
             status, expires_at, created_by)
           VALUES ($1, $2, $3, $4, 10000, 'active', now() + interval '15 days', $5)`,
          [tenantA, lotConcurrentA, buyerA, sellerA, userA],
        );
        const outcomes = await Promise.allSettled(clients.map(insert));
        assert.equal(outcomes.filter((item) => item.status === 'fulfilled').length, 1);
        const rejected = outcomes.find((item) => item.status === 'rejected');
        assert.ok(rejected);
        assert.equal(rejected.reason.code, '23505');
        const count = await admin.query(
          `SELECT count(*)::int AS total FROM lot_reservations
           WHERE tenant_id = $1 AND lot_id = $2
             AND status IN ('active', 'extension_requested')`,
          [tenantA, lotConcurrentA],
        );
        assert.equal(count.rows[0].total, 1);
      } finally {
        for (const concurrentClient of clients) {
          await concurrentClient.query('RESET ROLE').catch(() => undefined);
          concurrentClient.release();
        }
      }
    });

    await t.test('el usuario B no ve la empresa ni la bitácora de A', async () => {
      await client.query('SELECT set_config($1, $2, false)', ['app.user_id', userB]);
      await client.query('SELECT set_config($1, $2, false)', ['app.tenant_id', tenantB]);
      const bTenants = await client.query('SELECT id FROM tenants ORDER BY id');
      assert.deepEqual(bTenants.rows.map((row) => row.id), [tenantB]);
      const bUsers = await client.query('SELECT id FROM app_users ORDER BY id');
      assert.deepEqual(bUsers.rows.map((row) => row.id), [userB]);
      const bMemberships = await client.query(
        'SELECT tenant_id, user_id FROM tenant_memberships ORDER BY tenant_id',
      );
      assert.deepEqual(bMemberships.rows, [{ tenant_id: tenantB, user_id: userB }]);
      const bEvents = await client.query(
        'SELECT id FROM audit_events WHERE tenant_id = $1',
        [tenantA],
      );
      assert.equal(bEvents.rowCount, 0);
      const bDevelopments = await client.query('SELECT id FROM developments');
      assert.deepEqual(bDevelopments.rows.map((row) => row.id), [developmentB]);
      const bLots = await client.query('SELECT id FROM lots');
      assert.deepEqual(bLots.rows.map((row) => row.id), [lotB]);
      const bBuyers = await client.query('SELECT id FROM buyers');
      assert.deepEqual(bBuyers.rows.map((row) => row.id), [buyerB]);
      const bReservations = await client.query('SELECT id FROM lot_reservations');
      assert.deepEqual(bReservations.rows, []);
    });
  } finally {
    await client.query('RESET ROLE').catch(() => undefined);
    client.release();
    await app.end();
    await admin.query(`REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM ${roleName}`).catch(() => undefined);
    await admin.query(`REVOKE USAGE ON SCHEMA public FROM ${roleName}`).catch(() => undefined);
    await admin.query(`DROP ROLE IF EXISTS ${roleName}`).catch(() => undefined);
    await admin.end();
  }
});
