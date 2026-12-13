const express = require('express');
const pool = require('../db');
const { autenticar, soloRoles } = require('../middleware/auth');

const router = express.Router();
// Los reportes los consulta el administrador (el propietario supervisa a través de él)
router.use(autenticar, soloRoles('administrador'));

// Las fechas de los reportes se interpretan en hora de Lima, no en la del servidor:
// una venta de las 8 p. m. no debe contarse en el día siguiente por la zona horaria.
const FECHA_VENTA = `(v.fecha AT TIME ZONE 'America/Lima')::date`;

const FECHA = /^\d{4}-\d{2}-\d{2}$/;

// Lee desde/hasta (YYYY-MM-DD). Si faltan, usa del primer día del mes en curso hasta hoy.
async function leerRango(req, res) {
    let { desde, hasta } = req.query;
    if ((desde && !FECHA.test(desde)) || (hasta && !FECHA.test(hasta))) {
        res.status(400).json({ error: 'Fecha inválida, usa el formato YYYY-MM-DD' });
        return null;
    }
    if (!desde || !hasta) {
        const { rows } = await pool.query(
            `SELECT date_trunc('month', NOW() AT TIME ZONE 'America/Lima')::date::text AS inicio,
                    (NOW() AT TIME ZONE 'America/Lima')::date::text AS hoy`
        );
        desde = desde || rows[0].inicio;
        hasta = hasta || rows[0].hoy;
    }
    if (desde > hasta) {
        res.status(400).json({ error: 'La fecha inicial no puede ser posterior a la final' });
        return null;
    }
    return { desde, hasta };
}

// GET /api/reportes/ventas?desde=&hasta=&agrupar=dia|semana|mes   (RF09, UAT 8)
router.get('/ventas', async (req, res) => {
    const agrupar = req.query.agrupar || 'dia';
    if (!['dia', 'semana', 'mes'].includes(agrupar)) {
        return res.status(400).json({ error: 'agrupar debe ser dia, semana o mes' });
    }
    try {
        const rango = await leerRango(req, res);
        if (!rango) return;
        const unidad = { dia: 'day', semana: 'week', mes: 'month' }[agrupar];
        const { rows } = await pool.query(
            `SELECT date_trunc('${unidad}', ${FECHA_VENTA})::date::text AS periodo,
                    COUNT(*)::int AS ventas,
                    SUM(v.total) AS total
             FROM ventas v
             WHERE ${FECHA_VENTA} BETWEEN $1::date AND $2::date
             GROUP BY 1
             ORDER BY 1`,
            [rango.desde, rango.hasta]
        );
        const resumen = rows.reduce(
            (acc, r) => ({ ventas: acc.ventas + r.ventas, total: acc.total + Math.round(Number(r.total) * 100) }),
            { ventas: 0, total: 0 }
        );
        const { rows: medios } = await pool.query(
            `SELECT v.metodo_pago, COUNT(*)::int AS ventas, SUM(v.total) AS total
             FROM ventas v
             WHERE ${FECHA_VENTA} BETWEEN $1::date AND $2::date
             GROUP BY 1
             ORDER BY 3 DESC`,
            [rango.desde, rango.hasta]
        );
        res.json({
            desde: rango.desde,
            hasta: rango.hasta,
            agrupar,
            por_medio: medios,
            filas: rows.map((r) => ({
                periodo: r.periodo,
                ventas: r.ventas,
                total: r.total,
            })),
            resumen: { ventas: resumen.ventas, total: (resumen.total / 100).toFixed(2) },
        });
    } catch (err) {
        res.status(500).json({ error: 'Error del servidor' });
    }
});

// GET /api/reportes/stock?modelo_id=   (UAT 9: stock actual por modelo de moto)
// Un repuesto compatible con varios modelos aparece en cada uno de ellos.
router.get('/stock', async (req, res) => {
    const params = [];
    let filtro = '';
    if (req.query.modelo_id) {
        params.push(Number(req.query.modelo_id));
        filtro = `AND mm.id = $${params.length}`;
    }
    try {
        const { rows } = await pool.query(
            `SELECT mm.id AS modelo_id, mm.nombre AS modelo,
                    r.id AS repuesto_id, r.codigo, r.nombre,
                    r.stock, r.stock_minimo, r.precio,
                    (r.stock <= r.stock_minimo) AS bajo_minimo
             FROM modelos_moto mm
             JOIN repuesto_modelo rm ON rm.modelo_id = mm.id
             JOIN repuestos r ON r.id = rm.repuesto_id AND r.activo
             WHERE TRUE ${filtro}
             ORDER BY mm.nombre, r.nombre`,
            params
        );
        res.json(rows);
    } catch (err) {
        res.status(500).json({ error: 'Error del servidor' });
    }
});

// GET /api/reportes/mas-vendidos?desde=&hasta=&modelo_id=&limite=10
router.get('/mas-vendidos', async (req, res) => {
    const limite = Math.min(Math.max(parseInt(req.query.limite, 10) || 10, 1), 100);
    try {
        const rango = await leerRango(req, res);
        if (!rango) return;
        const params = [rango.desde, rango.hasta, limite];
        let filtro = '';
        if (req.query.modelo_id) {
            params.push(Number(req.query.modelo_id));
            filtro = `AND EXISTS (SELECT 1 FROM repuesto_modelo x
                                  WHERE x.repuesto_id = r.id AND x.modelo_id = $${params.length})`;
        }
        const { rows } = await pool.query(
            `SELECT r.id AS repuesto_id, r.codigo, r.nombre,
                    SUM(d.cantidad)::int AS unidades,
                    SUM(d.cantidad * d.precio_unitario) AS ingresos
             FROM detalle_venta d
             JOIN ventas v ON v.id = d.venta_id
             JOIN repuestos r ON r.id = d.repuesto_id
             WHERE ${FECHA_VENTA} BETWEEN $1::date AND $2::date ${filtro}
             GROUP BY r.id
             ORDER BY unidades DESC, ingresos DESC, r.nombre
             LIMIT $3`,
            params
        );
        res.json({ desde: rango.desde, hasta: rango.hasta, filas: rows });
    } catch (err) {
        res.status(500).json({ error: 'Error del servidor' });
    }
});

// GET /api/reportes/ganancia?desde=&hasta=   (RF14: ganancia aproximada)
// Ganancia = (precio de venta - último costo registrado en los ingresos) × unidades.
// Los repuestos que nunca tuvieron un ingreso no tienen costo: se informan aparte y no suman ganancia.
router.get('/ganancia', async (req, res) => {
    try {
        const rango = await leerRango(req, res);
        if (!rango) return;
        const { rows } = await pool.query(
            `WITH ultimo_costo AS (
                 SELECT DISTINCT ON (d.repuesto_id) d.repuesto_id, d.costo_unit
                 FROM detalle_ingreso d
                 JOIN ingresos i ON i.id = d.ingreso_id
                 ORDER BY d.repuesto_id, i.fecha DESC, d.id DESC
             )
             SELECT r.id AS repuesto_id, r.codigo, r.nombre,
                    SUM(d.cantidad)::int AS unidades,
                    SUM(d.cantidad * d.precio_unitario) AS ventas,
                    uc.costo_unit,
                    SUM(d.cantidad * uc.costo_unit) AS costo,
                    SUM(d.cantidad * (d.precio_unitario - uc.costo_unit)) AS ganancia
             FROM detalle_venta d
             JOIN ventas v ON v.id = d.venta_id
             JOIN repuestos r ON r.id = d.repuesto_id
             LEFT JOIN ultimo_costo uc ON uc.repuesto_id = r.id
             WHERE ${FECHA_VENTA} BETWEEN $1::date AND $2::date
             GROUP BY r.id, uc.costo_unit
             ORDER BY ganancia DESC NULLS LAST, ventas DESC, r.nombre`,
            [rango.desde, rango.hasta]
        );
        // Totales en céntimos para no arrastrar errores de decimales
        const cent = (x) => Math.round(Number(x || 0) * 100);
        const conCosto = rows.filter((f) => f.costo_unit !== null);
        const sinCosto = rows.filter((f) => f.costo_unit === null);
        const ventas = conCosto.reduce((s, f) => s + cent(f.ventas), 0);
        const costo = conCosto.reduce((s, f) => s + cent(f.costo), 0);
        const ganancia = conCosto.reduce((s, f) => s + cent(f.ganancia), 0);
        res.json({
            desde: rango.desde,
            hasta: rango.hasta,
            resumen: {
                ventas: (ventas / 100).toFixed(2),
                costo: (costo / 100).toFixed(2),
                ganancia: (ganancia / 100).toFixed(2),
                margen: ventas ? Math.round((ganancia / ventas) * 1000) / 10 : 0,
                ventas_sin_costo: (sinCosto.reduce((s, f) => s + cent(f.ventas), 0) / 100).toFixed(2),
                repuestos_sin_costo: sinCosto.length,
            },
            filas: rows,
        });
    } catch (err) {
        res.status(500).json({ error: 'Error del servidor' });
    }
});

module.exports = router;
