const { describe, before, after, test } = require('node:test');
const assert = require('node:assert/strict');
const { iniciar } = require('./helpers');

describe('Medio de pago (RF09 del encargo)', () => {
    let t, admin, v1, A, cliente;

    before(async () => {
        t = await iniciar();
        await t.crearUsuario('Admin', 'admin', 'clave-admin', 'administrador');
        await t.crearUsuario('Vend Uno', 'v1', 'clave-v1', 'vendedor');
        admin = await t.login('admin', 'clave-admin');
        v1 = await t.login('v1', 'clave-v1');
        A = (await t.api('POST', '/repuestos', admin, { codigo: 'A', nombre: 'Filtro', precio: 10, stock: 50 })).datos.id;
        await t.api('POST', '/auth/registro', null, { nombre: 'Cliente Web', usuario: 'cweb', password: 'clave-cweb' });
        cliente = await t.login('cweb', 'clave-cweb');
    });
    after(() => t.cerrar());

    test('sin indicar medio de pago la venta queda en efectivo', async () => {
        const r = await t.api('POST', '/ventas', v1, { items: [{ repuesto_id: A, cantidad: 1 }] });
        assert.equal(r.status, 201);
        assert.equal(r.datos.metodo_pago, 'efectivo');
    });

    test('la venta guarda el medio elegido y el comprobante lo muestra', async () => {
        const r = await t.api('POST', '/ventas', v1, { items: [{ repuesto_id: A, cantidad: 2 }], metodo_pago: 'yape' });
        assert.equal(r.status, 201);
        assert.equal(r.datos.metodo_pago, 'yape');
        const c = await t.api('GET', `/ventas/${r.datos.id}`, v1);
        assert.equal(c.datos.metodo_pago, 'yape');
    });

    test('un medio de pago no permitido se rechaza sin registrar la venta', async () => {
        const antes = (await t.pool.query('SELECT COUNT(*)::int n FROM ventas')).rows[0].n;
        const r = await t.api('POST', '/ventas', v1, { items: [{ repuesto_id: A, cantidad: 1 }], metodo_pago: 'tarjeta' });
        assert.equal(r.status, 400);
        assert.equal((await t.pool.query('SELECT COUNT(*)::int n FROM ventas')).rows[0].n, antes);
    });

    test('al confirmar un pedido se registra con qué pagó el cliente', async () => {
        const p = await t.api('POST', '/pedidos', cliente, { items: [{ repuesto_id: A, cantidad: 1 }] });
        const r = await t.api('POST', `/pedidos/${p.datos.id}/confirmar`, v1, { metodo_pago: 'plin' });
        assert.equal(r.status, 200);
        const { rows } = await t.pool.query('SELECT metodo_pago FROM ventas WHERE id = $1', [r.datos.venta_id]);
        assert.equal(rows[0].metodo_pago, 'plin');
    });

    test('el reporte de ventas separa el total por medio de pago', async () => {
        const r = await t.api('GET', '/reportes/ventas', admin);
        assert.equal(r.status, 200);
        const porMedio = Object.fromEntries(r.datos.por_medio.map((m) => [m.metodo_pago, Number(m.total)]));
        assert.deepEqual(porMedio, { efectivo: 10, yape: 20, plin: 10 });
        const suma = r.datos.por_medio.reduce((s, m) => s + Number(m.total), 0);
        assert.equal(suma.toFixed(2), r.datos.resumen.total);
    });
});
