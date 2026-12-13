require('dotenv').config({ quiet: true });
const path = require('path');
const express = require('express');
const cors = require('cors');
const pool = require('./db');
const authRoutes = require('./routes/auth');
const usuariosRoutes = require('./routes/usuarios');
const catalogosRoutes = require('./routes/catalogos');
const repuestosRoutes = require('./routes/repuestos');
const ventasRoutes = require('./routes/ventas');
const catalogoRoutes = require('./routes/catalogo');
const pedidosRoutes = require('./routes/pedidos');
const proveedoresRoutes = require('./routes/proveedores');
const ingresosRoutes = require('./routes/ingresos');
const reportesRoutes = require('./routes/reportes');
const clientesRoutes = require('./routes/clientes');
const app = express();
const PORT = process.env.PORT || 3000;

// Solo los orígenes permitidos (por defecto, la interfaz en desarrollo) pueden llamar a la API
const ORIGENES = (process.env.CORS_ORIGIN || 'http://localhost:4200').split(',').map((o) => o.trim());
app.use(cors({ origin: ORIGENES }));
app.use(express.json({ limit: '2mb' })); // las imágenes de repuestos llegan en base64
app.use('/uploads', express.static(path.join(__dirname, 'uploads'), { maxAge: '7d' }));

app.get('/api/saludo', (req, res) => {
    res.json({
        mensaje: "¡Hola Mundo desde el Backend de Node.js + Express!"
    });
});

// Comprueba la conexión con PostgreSQL
app.get('/api/db', async (req, res) => {
    try {
        const { rows } = await pool.query('SELECT NOW() AS hora');
        res.json({ conectado: true, hora: rows[0].hora });
    } catch (err) {
        // No se devuelve el mensaje del error: esta ruta es pública
        res.status(500).json({ conectado: false });
    }
});

app.use('/api/auth', authRoutes);
app.use('/api/catalogo', catalogoRoutes); // público
app.use('/api/pedidos', pedidosRoutes);
app.use('/api/usuarios', usuariosRoutes);
app.use('/api/repuestos', repuestosRoutes);
app.use('/api/ventas', ventasRoutes);
app.use('/api/proveedores', proveedoresRoutes);
app.use('/api/ingresos', ingresosRoutes);
app.use('/api/reportes', reportesRoutes);
app.use('/api/clientes', clientesRoutes);
app.use('/api', catalogosRoutes); // marcas, categorías y modelos (personal)

// Solo se pone a escuchar al ejecutar `node server.js`; las pruebas importan `app` sin abrir el puerto
if (require.main === module) {
    app.listen(PORT, () => {
        console.log("Servidor backend corriendo en el puerto " + PORT);
    });
}

module.exports = app;
