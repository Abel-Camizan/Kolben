const { describe, before, after, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { iniciar } = require('./helpers');

// PNG de 1 × 1 píxel
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const CARPETA = path.join(__dirname, '..', 'uploads', 'repuestos');

describe('Imagen y proveedor habitual del repuesto (RF13)', () => {
    let t, admin, vend, A, prov;
    const subidas = [];

    before(async () => {
        t = await iniciar();
        await t.crearUsuario('Admin', 'admin', 'clave-admin', 'administrador');
        await t.crearUsuario('Vend', 'v1', 'clave-v1', 'vendedor');
        admin = await t.login('admin', 'clave-admin');
        vend = await t.login('v1', 'clave-v1');
        prov = (await t.api('POST', '/proveedores', admin, { nombre: 'Proveedor Uno', ruc: '20111111111' })).datos.id;
        A = (await t.api('POST', '/repuestos', admin, { codigo: 'A', nombre: 'Zapata', precio: 28, stock: 5, proveedor_id: prov })).datos;
    });
    after(async () => {
        for (const ruta of subidas) fs.rmSync(path.join(CARPETA, path.basename(ruta)), { force: true });
        await t.cerrar();
    });

    test('el repuesto guarda su proveedor habitual y lo devuelve con el nombre', async () => {
        assert.equal(A.proveedor_id, prov);
        assert.equal(A.proveedor, 'Proveedor Uno');
    });

    test('el proveedor habitual se puede quitar enviando null', async () => {
        const r = await t.api('PATCH', `/repuestos/${A.id}`, admin, { proveedor_id: null });
        assert.equal(r.status, 200);
        assert.equal(r.datos.proveedor_id, null);
        const r2 = await t.api('PATCH', `/repuestos/${A.id}`, admin, { proveedor_id: prov });
        assert.equal(r2.datos.proveedor, 'Proveedor Uno');
    });

    test('un proveedor inexistente se rechaza', async () => {
        const r = await t.api('PATCH', `/repuestos/${A.id}`, admin, { proveedor_id: 9999 });
        assert.equal(r.status, 400);
    });

    test('el administrador sube una imagen PNG: se guarda, se sirve y aparece en el catálogo público', async () => {
        const r = await t.api('PUT', `/repuestos/${A.id}/imagen`, admin, { imagen: PNG });
        assert.equal(r.status, 200);
        subidas.push(r.datos.imagen);
        assert.match(r.datos.imagen, /^\/uploads\/repuestos\/\d+-\d+\.png$/);
        assert.ok(fs.existsSync(path.join(CARPETA, path.basename(r.datos.imagen))));
        const catalogo = await t.api('GET', '/catalogo', null);
        assert.equal(catalogo.datos.find((x) => x.id === A.id).imagen, r.datos.imagen);
    });

    test('al reemplazar la imagen se borra el archivo anterior', async () => {
        const antes = (await t.api('GET', `/repuestos/${A.id}`, admin)).datos.imagen;
        const r = await t.api('PUT', `/repuestos/${A.id}/imagen`, admin, { imagen: PNG });
        subidas.push(r.datos.imagen);
        assert.notEqual(r.datos.imagen, antes);
        await new Promise((ok) => setTimeout(ok, 100));
        assert.ok(!fs.existsSync(path.join(CARPETA, path.basename(antes))));
    });

    test('se rechaza un archivo que no es imagen y uno de más de 1 MB', async () => {
        const texto = await t.api('PUT', `/repuestos/${A.id}/imagen`, admin, { imagen: 'data:text/plain;base64,aG9sYQ==' });
        assert.equal(texto.status, 400);
        const grande = 'data:image/png;base64,' + Buffer.alloc(1024 * 1024 + 10).toString('base64');
        const r = await t.api('PUT', `/repuestos/${A.id}/imagen`, admin, { imagen: grande });
        assert.equal(r.status, 413);
    });

    test('el vendedor no puede subir imágenes', async () => {
        const r = await t.api('PUT', `/repuestos/${A.id}/imagen`, vend, { imagen: PNG });
        assert.equal(r.status, 403);
    });

    test('el administrador quita la imagen', async () => {
        const r = await t.api('DELETE', `/repuestos/${A.id}/imagen`, admin);
        assert.equal(r.status, 204);
        assert.equal((await t.api('GET', `/repuestos/${A.id}`, admin)).datos.imagen, null);
    });
});
