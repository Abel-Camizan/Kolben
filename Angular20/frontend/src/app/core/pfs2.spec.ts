import { urlImagen } from './api';
import { API_URL } from './auth';
import { METODOS_PAGO, textoMetodo } from './models';

describe('Medio de pago e imagen del repuesto', () => {
  it('ofrece los cuatro medios de pago del encargo', () => {
    expect(METODOS_PAGO.map((m) => m.valor)).toEqual(['efectivo', 'yape', 'plin', 'transferencia']);
  });

  it('muestra el nombre legible del medio de pago', () => {
    expect(textoMetodo('yape')).toBe('Yape');
    expect(textoMetodo('transferencia')).toBe('Transferencia');
  });

  it('arma la dirección de la imagen con el servidor de la API', () => {
    const servidor = API_URL.replace(/\/api$/, '');
    expect(urlImagen('/uploads/repuestos/1-1.png')).toBe(`${servidor}/uploads/repuestos/1-1.png`);
    expect(urlImagen(null)).toBeNull();
  });
});
