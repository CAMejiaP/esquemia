import { abrirOracle } from './analizar-oracle.ts';
import { atender } from './atender.ts';

atender(async () => abrirOracle());
