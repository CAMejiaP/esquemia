import { VALIDOS } from '../../nucleo/test/casos-mongo.ts';
import { plantillasDe } from '../../nucleo/test/plantillas-prueba.ts';
import { direccionesDe, probarConexion, probarLectura } from './probar-base-real.ts';

probarLectura('mongodb', direccionesDe('MONGO_URLS'), {
  ...VALIDOS,
  ...Object.fromEntries(plantillasDe('mongodb')),
});

probarConexion('mongodb', direccionesDe('MONGO_URLS'));
