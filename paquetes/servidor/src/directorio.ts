import { correo as esquemaCorreo, tr } from '@esquemia/nucleo';
import {
  AndFilter,
  Client,
  type Entry,
  EqualityFilter,
  ExtensibleFilter,
  type Filter,
  FilterParser,
  GreaterThanEqualsFilter,
  InvalidCredentialsError,
  NoSuchObjectError,
  NotFilter,
  OrFilter,
  PresenceFilter,
  SizeLimitExceededError,
} from 'ldapts';

export interface ConfigLdap {
  url: string;
  tipo: 'ad' | 'openldap';
  base: string;
  /** Cuenta con la que Esquemia busca a las personas. */
  usuario: string;
  clave: string;
  /** DN del grupo que da el rol de administración. */
  grupoAdmin: string | null;
  /** DN del grupo que permite crear conexiones a bases. */
  grupoConexiones: string | null;
  /** Condición que además debe cumplir quien entra. */
  filtro: string | null;
  /** Certificado, en PEM, de la autoridad que firmó el del directorio. */
  ca: string | null;
  sinCifrar: boolean;
}

export interface Persona {
  id: string;
  dn: string;
  nombre: string;
  /** `null` si el directorio no tiene uno válido. */
  correo: string | null;
  administra: boolean;
  conecta: boolean;
}

export interface Directorio {
  /** Busca por nombre de usuario o correo. `null` si no hay nadie, o si no se sabe a quién se refiere. */
  buscar(nombre: string): Promise<Persona | null>;
  /** Busca por identificador. `null` si ya no está, o si ya no puede entrar. */
  buscarPorId(id: string): Promise<Persona | null>;
  /** Sin persona también pregunta, para que la demora no revele si existe. */
  comprobar(persona: Persona | null, contrasena: string): Promise<boolean>;
}

const CUENTA_DESACTIVADA = '2';
const BITS_Y = '1.2.840.113556.1.4.803';
const EN_CADENA = '1.2.840.113556.1.4.1941';

const igual = (attribute: string, value: string | Buffer) =>
  new EqualityFilter({ attribute, value });
const todos = (...filters: Filter[]) => new AndFilter({ filters });
const alguno = (...filters: Filter[]) => new OrFilter({ filters });

/** Active Directory cuenta el tiempo en décimas de microsegundo desde 1601. Cero es que no vence. */
const vigente = () =>
  alguno(
    igual('accountExpires', '0'),
    new GreaterThanEqualsFilter({
      attribute: 'accountExpires',
      value: String((BigInt(Date.now()) + 11_644_473_600_000n) * 10_000n),
    }),
    new NotFilter({ filter: new PresenceFilter({ attribute: 'accountExpires' }) }),
  );

const TIPOS = {
  ad: {
    id: 'objectGUID',
    personas: [
      igual('objectCategory', 'person'),
      igual('objectClass', 'user'),
      new NotFilter({
        filter: new ExtensibleFilter({
          matchType: 'userAccountControl',
          rule: BITS_Y,
          value: CUENTA_DESACTIVADA,
        }),
      }),
    ],
    nombres: ['sAMAccountName', 'userPrincipalName', 'mail'],
    correos: ['mail', 'userPrincipalName'],
  },
  openldap: {
    id: 'entryUUID',
    personas: [igual('objectClass', 'person')],
    nombres: ['uid', 'mail'],
    correos: ['mail'],
  },
};

function texto(entrada: Entry, atributo: string): string {
  const valor = entrada[atributo];
  const primero = Array.isArray(valor) ? valor[0] : valor;
  return typeof primero === 'string' ? primero.trim() : '';
}

export function crearDirectorio(config: ConfigLdap): Directorio {
  const tipo = TIPOS[config.tipo];
  // También vale el certificado del propio servidor, sin el de quien lo firmó.
  const tls = config.ca ? { ca: config.ca, allowPartialTrustChain: true } : {};
  const extra = config.filtro ? [FilterParser.parseString(config.filtro)] : [];

  /** Cada consulta usa su propia conexión: son pocas, y así ninguna queda abierta con otra cuenta. */
  const conectado = async <T>(hacer: (cliente: Client) => Promise<T>): Promise<T> => {
    const cifrada = config.url.startsWith('ldaps:');
    const cliente = new Client({
      url: config.url,
      connectTimeout: 5000,
      timeout: 10_000,
      ...(cifrada && { tlsOptions: tls }),
    });
    try {
      if (!cifrada && !config.sinCifrar) await cliente.startTLS(tls);
      return await hacer(cliente);
    } finally {
      await cliente.unbind().catch(() => {});
    }
  };

  const enGrupo = async (cliente: Client, dn: string, grupo: string): Promise<boolean> => {
    // Active Directory también resuelve los grupos que están dentro de otros.
    const [base, filter] =
      config.tipo === 'ad'
        ? [dn, new ExtensibleFilter({ matchType: 'memberOf', rule: EN_CADENA, value: grupo })]
        : [grupo, alguno(igual('member', dn), igual('uniqueMember', dn))];
    try {
      const { searchEntries } = await cliente.search(base, {
        scope: 'base',
        filter,
        attributes: ['1.1'],
      });
      return searchEntries.length > 0;
    } catch (error) {
      if (error instanceof NoSuchObjectError) return false;
      throw error;
    }
  };

  const buscarUna = (condicion: Filter) =>
    conectado(async (cliente): Promise<Persona | null> => {
      await cliente.bind(config.usuario, config.clave);
      let entradas: Entry[];
      try {
        const resultado = await cliente.search(config.base, {
          filter: todos(
            ...tipo.personas,
            ...(config.tipo === 'ad' ? [vigente()] : []),
            condicion,
            ...extra,
          ),
          attributes: [tipo.id, 'displayName', 'cn', ...tipo.correos],
          explicitBufferAttributes: ['objectGUID'],
          sizeLimit: 2,
        });
        entradas = resultado.searchEntries;
      } catch (error) {
        if (error instanceof SizeLimitExceededError) return null;
        throw error;
      }
      const [entrada, otra] = entradas;
      if (!entrada || otra) return null;

      const crudo = entrada[tipo.id];
      const id = Buffer.isBuffer(crudo) ? crudo.toString('hex') : texto(entrada, tipo.id);
      if (!id) throw new Error(tr('El directorio no devolvió {id}.', { id: tipo.id }));
      const correos = tipo.correos.map((a) => esquemaCorreo.safeParse(texto(entrada, a)));
      return {
        id,
        dn: entrada.dn,
        nombre: (texto(entrada, 'displayName') || texto(entrada, 'cn')).slice(0, 100),
        correo: correos.find((c) => c.success)?.data ?? null,
        administra:
          config.grupoAdmin !== null && (await enGrupo(cliente, entrada.dn, config.grupoAdmin)),
        conecta:
          config.grupoConexiones !== null &&
          (await enGrupo(cliente, entrada.dn, config.grupoConexiones)),
      };
    });

  return {
    buscar: (nombre) => {
      // DOMINIO\usuario es la forma antigua de Windows.
      const corto = config.tipo === 'ad' ? nombre.replace(/^[^\\]*\\/, '') : nombre;
      return buscarUna(alguno(...tipo.nombres.map((a) => igual(a, corto))));
    },
    buscarPorId: (id) =>
      buscarUna(igual(tipo.id, config.tipo === 'ad' ? Buffer.from(id, 'hex') : id)),
    comprobar: async (persona, contrasena) => {
      // Sin contraseña, un directorio responde bien a cualquier nombre.
      if (!contrasena) return false;
      return conectado(async (cliente) => {
        try {
          await cliente.bind(persona?.dn ?? `cn=nadie,${config.base}`, contrasena);
          return persona !== null;
        } catch (error) {
          if (error instanceof InvalidCredentialsError) return false;
          throw error;
        }
      });
    },
  };
}
