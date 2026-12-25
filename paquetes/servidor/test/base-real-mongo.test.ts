import { VALIDOS } from '../../nucleo/test/casos-mongo.ts';
import { vistasMongo } from '../../nucleo/test/casos-objetos.ts';
import { plantillasDe } from '../../nucleo/test/plantillas-prueba.ts';
import { direccionesDe, probarConexion, probarCuenta, probarLectura } from './probar-base-real.ts';

const direcciones = direccionesDe('MONGO_URLS');

probarLectura('mongodb', direcciones, {
  ...VALIDOS,
  vistas: vistasMongo(),
  ...Object.fromEntries(plantillasDe('mongodb')),
});

probarConexion('mongodb', direcciones);

const [[, tienda] = []] = plantillasDe('mongodb');
if (tienda) probarCuenta('mongodb', direcciones, tienda);
probarCuenta('mongodb', direcciones, vistasMongo());
