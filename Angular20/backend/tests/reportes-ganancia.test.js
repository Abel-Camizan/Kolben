const { describe, before, after, test } = require('node:test');
const assert = require('node:assert/strict');
const { iniciar } = require('./helpers');

describe('Ganancia aproximada (RF14)', () => {
    let t, admin, A, B, C, prov;

    before(async () => {
        t = await iniciar();
        await t.crearUsuario('Admin', 'admin', 'clave-admin', 'administrador');
        admin = await t.login('admin', 'clave-admin');
        prov = (await t.api('POST', '/proveedores', admin, { nombre: 'Proveedor Uno' })).datos.id;
        A = (await t.api('POST', '/repuestos', admin, { codigo: 'A', nombre: 'Filtro', precio: 12, stock: 0 })).datos.id;
        B = (await t.api('POST', '/repuestos', admin, { codigo: 'B', nombre: 'Bujía', precio: 10, stock: 0 })).datos.id;
        C = (await t.api('POST', '/repuestos', admin, { codigo: 'C', nombre: 'Sin costo', precio: 5, stock: 10 })).datos.id;
        // Dos ingresos de A: cuenta el último costo (8.00), no el primero (6.00)
        await t.api('POST', '/ingresos', admin, { proveedor_id: prov, items: [{ repuesto_id: A, cantidad: 5, costo_unit: 6 }] });
        await t.api('POST', '/ingresos', admin, { proveedor_id: prov, items: [{ repuesto_id: A, cantidad: 5, costo_unit: 8 }, { repuesto_id: B, cantidad: 4, costo_unit: 7.5 }] });
        await t.api('POST', '/ventas', admin, { items: [{ repuesto_id: A, cantidad: 3 }, { repuesto_id: B, cantidad: 2 }, { repuesto_id: C, cantidad: 1 }] });
    });
    after(() => t.cerrar());

    test('usa el último costo registrado: (12 - 8) × 3 = 12.00 para el filtro', async () => {
        const r = await t.api('GET', '/reportes/ganancia', admin);
        assert.equal(r.status, 200);
        const fila = r.datos.filas.find((f) => f.repuesto_id === A);
        assert.equal(Number(fila.ganancia), 12);
        assert.equal(Number(fila.costo_unit), 8);
    });

    test('el resumen suma ventas, costo y ganancia de los repuestos con costo', async () => {
        const { resumen } = (await t.api('GET', '/reportes/ganancia', admin)).datos;
        // Ventas con costo: 36 + 20 = 56; costo: 24 + 15 = 39; ganancia: 17
        assert.equal(resumen.ventas, '56.00');
        assert.equal(resumen.costo, '39.00');
        assert.equal(resumen.ganancia, '17.00');
        assert.equal(resumen.margen, 30.4);
    });

    test('las ventas de repuestos sin ingresos se informan aparte', async () => {
        const { resumen, filas } = (await t.api('GET', '/reportes/ganancia', admin)).datos;
        assert.equal(resumen.repuestos_sin_costo, 1);
        assert.equal(resumen.ventas_sin_costo, '5.00');
        assert.equal(filas.find((f) => f.repuesto_id === C).ganancia, null);
    });

    test('un rango sin ventas devuelve ceros', async () => {
        const r = await t.api('GET', '/reportes/ganancia?desde=2020-01-01&hasta=2020-01-31', admin);
        assert.equal(r.datos.resumen.ganancia, '0.00');
        assert.equal(r.datos.filas.length, 0);
    });
});
