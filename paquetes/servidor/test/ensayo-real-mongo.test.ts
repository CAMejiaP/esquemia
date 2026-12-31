import { CAMBIOS_MONGO } from '../../nucleo/test/casos-cambios-mongo.ts';
import { direccionesDe } from './probar-base-real.ts';
import { enLaboratorio, probarEnsayos, probarScriptCompleto } from './probar-ensayo.ts';

probarEnsayos('mongodb', direccionesDe('MONGO_URLS'), CAMBIOS_MONGO, enLaboratorio('mongodb'));

probarScriptCompleto('mongodb');
