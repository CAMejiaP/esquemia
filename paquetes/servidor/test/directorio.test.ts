import { connect } from 'node:tls';
import { beforeAll, describe, expect, test } from 'vitest';
import { leerConfig } from '../src/config.ts';
import { type ConfigLdap, crearDirectorio } from '../src/directorio.ts';

const { AD_URL, AD_URL_STARTTLS, OPENLDAP_URL } = process.env;

const comun = {
  base: 'dc=prueba,dc=test',
  clave: 'Clave-Servicio-1',
  filtro: null,
  ca: null,
  sinCifrar: false,
};
const openldap: ConfigLdap = {
  ...comun,
  url: OPENLDAP_URL ?? '',
  tipo: 'openldap',
  usuario: 'uid=servicio,dc=prueba,dc=test',
  grupoAdmin: 'cn=Admins de Esquemia,dc=prueba,dc=test',
  grupoConexiones: 'cn=Admins de Esquemia,dc=prueba,dc=test',
  sinCifrar: true,
};
const ad: ConfigLdap = {
  ...comun,
  url: AD_URL ?? '',
  tipo: 'ad',
  usuario: 'servicio@prueba.test',
  grupoAdmin: 'CN=Admins de Esquemia,CN=Users,DC=prueba,DC=test',
  grupoConexiones: 'CN=Admins de Esquemia,CN=Users,DC=prueba,DC=test',
};

describe.skipIf(!AD_URL)('Active Directory', () => {
  beforeAll(async () => {
    const { hostname, port } = new URL(AD_URL as string);
    ad.ca = await new Promise<string>((listo, falla) => {
      const conexion = connect(
        { host: hostname, port: Number(port), rejectUnauthorized: false },
        () => {
          const der = conexion.getPeerCertificate().raw.toString('base64');
          conexion.destroy();
          listo(`-----BEGIN CERTIFICATE-----\n${der}\n-----END CERTIFICATE-----`);
        },
      ).on('error', falla);
    });
  });

  test('encuentra a una persona por cualquiera de sus nombres y comprueba su contraseña', async () => {
    const directorio = crearDirectorio(ad);
    const ana = await directorio.buscar('ana');
    expect(ana).toMatchObject({
      nombre: 'Ana Núñez (TI)',
      correo: 'ana@prueba.test',
      // Está en un grupo que está dentro del que da el rol.
      administra: true,
      conecta: true,
    });
    expect(ana?.id).toMatch(/^[0-9a-f]{32}$/);
    for (const nombre of ['ANA', 'ana@prueba.test', 'PRUEBA\\ana']) {
      expect(await directorio.buscar(nombre)).toEqual(ana);
    }
    expect(await directorio.buscarPorId(ana?.id ?? '')).toEqual(ana);
    expect(await directorio.comprobar(ana, 'Clave-Ana-1')).toBe(true);
    expect(await directorio.comprobar(ana, 'mala')).toBe(false);
    expect(await directorio.comprobar(ana, '')).toBe(false);
    expect(await directorio.comprobar(null, 'Clave-Ana-1')).toBe(false);
  });

  test('sin correo usa el nombre principal, y no está en el grupo', async () => {
    expect(await crearDirectorio(ad).buscar('beto')).toMatchObject({
      correo: 'beto@prueba.test',
      administra: false,
      conecta: false,
    });
  });

  test('no encuentra cuentas desactivadas o vencidas, ni interpreta comodines', async () => {
    const directorio = crearDirectorio(ad);
    for (const nombre of ['carla', 'dora', '*', 'an*', 'ana)(cn=*', 'nadie']) {
      expect(await directorio.buscar(nombre)).toBeNull();
    }
  });

  test('LDAP_FILTRO limita quién entra', async () => {
    const filtro = '(memberOf=CN=Sistemas,CN=Users,DC=prueba,DC=test)';
    const directorio = crearDirectorio({ ...ad, filtro });
    expect(await directorio.buscar('ana')).not.toBeNull();
    expect(await directorio.buscar('beto')).toBeNull();
  });

  test('exige un certificado de confianza', async () => {
    await expect(crearDirectorio({ ...ad, ca: null }).buscar('ana')).rejects.toThrow(/certificate/);
  });

  test.skipIf(!AD_URL_STARTTLS)('cifra también con ldap://', async () => {
    const url = AD_URL_STARTTLS as string;
    expect(await crearDirectorio({ ...ad, url }).buscar('ana')).not.toBeNull();
    await expect(crearDirectorio({ ...ad, url, ca: null }).buscar('ana')).rejects.toThrow(
      /certificate/,
    );
  });
});

describe.skipIf(!OPENLDAP_URL)('OpenLDAP', () => {
  test('encuentra a una persona, su grupo y su contraseña', async () => {
    const directorio = crearDirectorio(openldap);
    const ana = await directorio.buscar('ana');
    expect(ana).toMatchObject({
      nombre: 'Ana Nunez (TI)',
      correo: 'ana@prueba.test',
      administra: true,
      conecta: true,
    });
    expect(await directorio.buscar('ana@prueba.test')).toEqual(ana);
    expect(await directorio.buscarPorId(ana?.id ?? '')).toEqual(ana);
    expect(await directorio.comprobar(ana, 'Clave-Ana-1')).toBe(true);
    expect(await directorio.comprobar(ana, 'mala')).toBe(false);
    expect(await directorio.comprobar(ana, '')).toBe(false);
    expect(await directorio.buscar('beto')).toMatchObject({ correo: null, administra: false });
    expect(await directorio.buscar('*')).toBeNull();
  });

  test('un grupo que no existe no da el rol', async () => {
    const directorio = crearDirectorio({ ...openldap, grupoAdmin: 'cn=x,dc=prueba,dc=test' });
    expect(await directorio.buscar('ana')).toMatchObject({ administra: false });
  });

  test('no envía contraseñas sin cifrar si no se pide', async () => {
    await expect(
      crearDirectorio({ ...openldap, sinCifrar: false }).buscar('ana'),
    ).rejects.toThrow();
  });
});

test('la configuración del directorio avisa de lo que falta o está mal', () => {
  const completa = {
    LDAP_URL: 'ldaps://dc.x.com',
    LDAP_BASE: 'DC=x,DC=com',
    LDAP_USUARIO: 'esquemia@x.com',
    LDAP_CLAVE: ' con espacios ',
  };
  expect(leerConfig({}).ldap).toBeNull();
  expect(leerConfig(completa).ldap).toMatchObject({
    tipo: 'ad',
    clave: ' con espacios ',
    grupoAdmin: null,
    grupoConexiones: null,
    sinCifrar: false,
  });
  expect(() => leerConfig({ ...completa, LDAP_CLAVE: '' })).toThrow('LDAP_CLAVE');
  expect(() => leerConfig({ ...completa, LDAP_URL: 'dc.x.com' })).toThrow('LDAP_URL');
  expect(() => leerConfig({ ...completa, LDAP_TIPO: 'otro' })).toThrow('LDAP_TIPO');
  expect(() => leerConfig({ ...completa, LDAP_FILTRO: '(memberOf=' })).toThrow('LDAP_FILTRO');
  expect(() => leerConfig({ ...completa, LDAP_CA: '/ruta.pem' })).toThrow('LDAP_CA');
});
