import type { Campo } from '../diagrama.ts';
import { tr } from '../idioma.ts';
import { defectoSqlserver, FUNCIONES_CON_ZONA, FUNCIONES_SQLSERVER } from '../sqlserver.ts';
import { largoLista, TIPOS_SQLSERVER } from '../tipos-sqlserver.ts';
import {
  ATRIBUTOS,
  comoLista,
  leerDefectoComun,
  nombreDisparador,
  pasarALista,
  sinCitar,
} from './comun.ts';
import type { Lector } from './lector.ts';
import type { Dialecto, Mesa } from './sql.ts';

/** Tipos con otro nombre, o más antiguos, que guardan lo mismo. */
const IGUALES: Record<string, Partial<Campo>> = {
  integer: { tipo: 'int' },
  dec: { tipo: 'decimal' },
  numeric: { tipo: 'decimal' },
  character: { tipo: 'char' },
  sysname: { tipo: 'nvarchar', parametros: '128' },
  ntext: { tipo: 'nvarchar', parametros: '' },
  text: { tipo: 'varchar', parametros: '' },
  image: { tipo: 'varbinary', parametros: '' },
};
/** Y los que cambian un poco: de estos se avisa. */
const PARECIDOS: Record<string, Partial<Campo>> = {
  smallmoney: { tipo: 'money' },
  smalldatetime: { tipo: 'datetime2', parametros: '0' },
  // Su valor más largo.
  hierarchyid: { tipo: 'varbinary', parametros: '892' },
  rowversion: { tipo: 'binary', parametros: '8' },
  timestamp: { tipo: 'binary', parametros: '8' },
};
const SIN_LARGO_ES_UNO = ['char', 'nchar', 'varchar', 'nvarchar', 'binary', 'varbinary'];

const conParametros = ({ tipo, parametros }: Partial<Campo>) =>
  `${tipo}${parametros ? `(${parametros})` : ''}`;

type Propios = Map<string, Partial<Campo>>;

function leerTipo(l: Lector, avisar: (mensaje: string) => void, propios: Propios): Partial<Campo> {
  // Un campo calculado no dice su tipo: `total AS (precio * cantidad)`.
  if (l.palabra() === 'AS') return { tipo: 'nvarchar', parametros: '255' };
  const nombre = l.nombreTabla().toLowerCase();
  if (nombre === 'double') l.tomar('PRECISION');
  const variable = (nombre === 'character' || nombre === 'char') && l.tomar('VARYING');
  const escrito = l.esSigno('(') ? l.grupo().expresion().replace(/\s+/g, '').toLowerCase() : null;
  const propio = propios.get(nombre);
  if (propio) return propio;
  const igual = IGUALES[nombre];
  const tipo = variable ? 'varchar' : nombre === 'double' ? 'float' : (igual?.tipo ?? nombre);
  if (tipo === 'float' && escrito && Number(escrito) <= 24) return { tipo: 'real' };
  if (TIPOS_SQLSERVER.some((t) => t.nombre === tipo && t.nombre !== 'enum')) {
    // `nvarchar` sin nada es de una letra, y `nvarchar(max)` no tiene límite.
    const omitido = SIN_LARGO_ES_UNO.includes(nombre) || variable ? '1' : '';
    const parametros = tipo === 'float' || escrito === 'max' ? '' : (escrito ?? omitido);
    return { tipo, parametros: igual?.parametros ?? parametros };
  }
  const queda = PARECIDOS[nombre] ?? { tipo: 'nvarchar', parametros: '' };
  avisar(
    tr('el tipo {escrito} no está en Esquemia, y queda como {queda}', {
      escrito: nombre,
      queda: PARECIDOS[nombre] ? conParametros(queda) : 'nvarchar(max)',
    }),
  );
  return queda;
}

/** Lee `EXEC sp_addextendedproperty`, con los valores en orden o por su nombre. */
function leerComentario(l: Lector, mesa: Mesa): void {
  const nombres = ['name', 'value', 'level0type', 'level0name', 'level1type', 'level1name'];
  nombres.push('level2type', 'level2name');
  const datos: Record<string, string> = {};
  l.partes().forEach((parte, i) => {
    let cual = nombres[i] ?? '';
    if (parte.esSigno('=', 1)) {
      cual = parte.avanzar().valor.replace('@', '').toLowerCase();
      parte.signo('=');
    }
    if (parte.palabra() === 'N' && parte.ver(1)?.clase === 'texto') parte.avanzar();
    datos[cual] = parte.avanzar().valor;
  });
  if (datos.name !== 'MS_Description' || !/^table$/i.test(datos.level1type ?? '')) return;
  const t = mesa.buscar(datos.level1name ?? '');
  const texto = (datos.value ?? '').slice(0, 2000);
  if (!t) return;
  if (!datos.level2type) t.comentario = texto;
  else if (/^column$/i.test(datos.level2type)) {
    const cual = (datos.level2name ?? '').toLowerCase();
    const campo = t.campos.find((c) => c.nombre.toLowerCase() === cual);
    if (campo) campo.comentario = texto;
  }
}

/** Un disparador que solo pone la fecha al cambiar la fila es un atributo del campo. */
function leerDisparador(l: Lector, mesa: Mesa): boolean {
  const nombre = String.raw`(\[(?:[^\]]|\]\])+\]|[\p{L}_][\p{L}\p{N}_]*)`;
  const m = new RegExp(
    String.raw`^CREATE\s+TRIGGER\s.*\sON\s+${nombre}\s+AFTER\s+UPDATE\s+AS\s+BEGIN\s+SET\s+NOCOUNT\s+ON;\s+IF\s+UPDATE\(${nombre}\)\s+RETURN;\s+UPDATE\s+t\s+SET\s+${nombre}\s*=\s*(?:CURRENT_TIMESTAMP|GETDATE\(\)|SYSDATETIMEOFFSET\(\))\s+FROM\s.*;\s*END;?$`,
    'isu',
  ).exec(l.expresion());
  const cual = sinCitar(m?.[2] ?? '').toLowerCase();
  const campo = mesa
    .buscar(sinCitar(m?.[1] ?? ''))
    ?.campos.find((c) => c.nombre.toLowerCase() === cual);
  if (!campo || !TIPOS_SQLSERVER.find((x) => x.nombre === campo.tipo)?.fecha) return false;
  campo.postgres = { lista: false, actualizar: true };
  mesa.nombrar(`tr:${campo.id}`, nombreDisparador(l));
  return true;
}

export function dialectoSqlserver(): Dialecto {
  /** Tipos que el script crea con CREATE TYPE. */
  const propios: Propios = new Map();
  return {
    lexico: {
      comillaNombre: '"',
      corchetes: true,
      escapes: false,
      barraUneLineas: true,
      comentariosMysql: false,
      psql: false,
      separador: 'GO',
      sinPuntoYComa: true,
      rutina: /CREATE\s+(?:OR\s+ALTER\s+)?(?:TRIGGER|PROC|PROCEDURE|FUNCTION|VIEW)\b/iy,
    },
    parciales: true,
    restricciones: [
      'CONSTRAINT',
      'PRIMARY',
      'UNIQUE',
      'CHECK',
      'FOREIGN',
      'INDEX',
      'DEFAULT',
      'PERIOD',
    ],
    sinAccion: 'NO ACTION',
    indicesConLargo: false,
    clave: (nombre) => nombre.toLowerCase(),
    tipo: (l, avisar) => leerTipo(l, avisar, propios),

    defecto(l, campo) {
      return leerDefectoComun(l.hasta([...ATRIBUTOS, 'IDENTITY', 'FOR', 'ROWGUIDCOL']), campo, {
        tipo: TIPOS_SQLSERVER.find((t) => t.nombre === campo.tipo),
        defecto: defectoSqlserver,
        funciones: campo.tipo === 'datetimeoffset' ? FUNCIONES_CON_ZONA : FUNCIONES_SQLSERVER,
      });
    },

    atributo(l, campo, t, mesa) {
      if (l.tomar('IDENTITY')) {
        campo.autoincremento = true;
        if (l.esSigno('(')) {
          const inicio = l.grupo().expresion().replace(/\s+/g, '');
          if (inicio !== '1,1') {
            mesa.agrupar(
              tr('su numeración empieza en 1, y no en IDENTITY({inicio})', { inicio }),
              t,
            );
          }
        }
      } else if (l.tomar('NOT', 'FOR', 'REPLICATION')) {
      } else if (l.tomar('COLLATE')) {
        const nombre = l.nombre();
        mesa.agrupar(tr('sus campos quedan sin COLLATE {nombre}', { nombre }), t);
      } else if (l.tomar('AS')) {
        if (l.esSigno('(')) l.grupo();
        else l.hasta(['PERSISTED', 'NOT', 'PRIMARY', 'UNIQUE', 'CONSTRAINT', 'CHECK']);
        l.tomar('PERSISTED');
        mesa.avisar(
          `${t.nombre}.${campo.nombre}: ${tr('es un campo calculado, y queda como uno normal')}.`,
          l.posicion,
        );
      } else if (l.tomar('GENERATED', 'ALWAYS', 'AS')) {
        l.una('ROW', 'TRANSACTION_ID', 'SEQUENCE_NUMBER');
        l.una('START', 'END');
        l.tomar('HIDDEN');
      } else if (l.tomar('MASKED', 'WITH')) {
        l.grupo();
        mesa.agrupar(tr('sus campos quedan sin {nombre}', { nombre: 'MASKED' }), t);
      } else if (l.tomar('WITH')) l.grupo();
      else if (l.tomar('ON')) l.nombre();
      else return !!l.una('CLUSTERED', 'NONCLUSTERED', 'ROWGUIDCOL', 'SPARSE');
      return true;
    },

    // La barra al final de una línea la une con la siguiente.
    expresion: (texto) => texto.replace(/\\\r?\n/g, ''),

    condicion(expresion, tabla) {
      const lista = comoLista(expresion, tabla, (c) => c.tipo === 'nvarchar');
      if (lista && String(largoLista(lista.valores)) === lista.campo.parametros) {
        pasarALista(lista.campo, 'enum', lista.valores);
        return true;
      }
      const [, escrito = ''] =
        /^isjson\s*\(\s*(\[(?:[^\]]|\]\])+\]|[\p{L}\p{N}_]+)\s*\)\s*(?:=\s*\(?\s*1|>\s*\(?\s*0)\s*\)?$/iu.exec(
          expresion,
        ) ?? [];
      const nombre = sinCitar(escrito).toLowerCase();
      const campo = tabla.campos.find((c) => c.nombre.toLowerCase() === nombre);
      if (campo?.tipo !== 'nvarchar' || campo.parametros) return false;
      campo.tipo = 'json';
      return true;
    },

    opcion(l, t, mesa) {
      if (l.palabra() !== 'SYSTEM_VERSIONING') return false;
      l.avanzar();
      l.signo('=');
      if (l.tomar('ON')) mesa.agrupar(tr('no se importa que guarde su historial'), t);
      return true;
    },

    sentencia(l, mesa) {
      if (l.una('EXEC', 'EXECUTE')) {
        if (/^sp_addextendedproperty$/i.test(l.nombreTabla())) leerComentario(l, mesa);
        return true;
      }
      if (l.palabra() === 'CREATE' && l.palabra(1) === 'TYPE') {
        l.tomar('CREATE', 'TYPE');
        const nombre = l.nombreTabla().toLowerCase();
        if (l.tomar('FROM'))
          propios.set(
            nombre,
            leerTipo(l, () => {}, propios),
          );
        return true;
      }
      return (
        l.palabra() === 'CREATE' && l.palabra(1) === 'TRIGGER' && leerDisparador(l.copia(), mesa)
      );
    },
  };
}
