import { type Frase, IDIOMAS, tr } from '@esquemia/nucleo';
import { Building2, Languages, type LucideIcon, Mail, UsersRound } from 'lucide-react';
import {
  type InputHTMLAttributes,
  type ReactNode,
  useId,
  useState,
  useSyncExternalStore,
} from 'react';
import { Link, useNavigate } from 'react-router';
import { Dialogo } from '../componentes/Dialogo.tsx';
import { Marca } from '../componentes/Marca.tsx';
import { guardarIdioma, useIdioma } from '../idioma.tsx';
import { useUsuario } from '../sesion.tsx';
import { guardarTema, leerTema } from '../tema.ts';
import { TEMAS } from './Perfil.tsx';

// PROTOTIPO: esto vive en memoria. Al programarlo, cada paso se guarda en el servidor.
const inicial = {
  paso: 0,
  hechos: [] as number[],
  registro: false,
  directorio: 'no' as 'no' | 'ad' | 'openldap',
  correo: false,
  confirmar: true,
  datos: {} as Record<string, string>,
};
type Estado = typeof inicial;
let estado = inicial;
const oyentes = new Set<() => void>();
export const cambiar = (c: Partial<Estado>) => {
  estado = { ...estado, ...c };
  for (const avisar of oyentes) avisar();
};
export const reiniciar = () => cambiar(inicial);
export const leerEstado = () => estado;
const useEstado = () =>
  useSyncExternalStore(
    (f) => {
      oyentes.add(f);
      return () => oyentes.delete(f);
    },
    () => estado,
  );

type Errores = Record<string, string>;

const CLAVES = { directorio: 'ldapClave', correo: 'smtpClave' };
const NOMBRE_DIRECTORIO = { ad: 'Active Directory', openldap: 'OpenLDAP' };

function revisar(cual: 'directorio' | 'correo', guardada = false): Errores {
  const faltan: Errores = {};
  const pedidos =
    cual === 'directorio'
      ? ['ldapUrl', 'ldapBase', 'ldapUsuario', 'ldapClave']
      : ['smtpServidor', 'smtpPuerto', 'smtpRemitente', 'direccion'];
  for (const k of pedidos) if (!estado.datos[k]?.trim()) faltan[k] = tr('Falta este dato.');
  if (guardada) delete faltan.ldapClave;
  const url = estado.datos.ldapUrl ?? '';
  if (cual === 'directorio' && !faltan.ldapUrl) {
    if (!/^ldaps?:\/\/./.test(url)) faltan.ldapUrl = tr('Debe empezar con ldaps:// o ldap://.');
    else if (/^ldaps?:\/\/[\d.]+(:|\/|$)/.test(url))
      faltan.ldapUrl = tr(
        'El certificado no corresponde a una IP. Escribe el nombre del servidor.',
      );
  }
  return faltan;
}

interface PropsDato extends InputHTMLAttributes<HTMLInputElement> {
  k: string;
  etiqueta: string;
  ayuda?: string | undefined;
  errores?: Errores;
}

function Dato({ k, etiqueta, ayuda, errores, ...input }: PropsDato) {
  const { datos } = useEstado();
  const id = useId();
  const nota = errores?.[k] ?? ayuda;
  return (
    <div className="campo">
      <label htmlFor={id}>{etiqueta}</label>
      <input
        id={id}
        autoComplete="off"
        spellCheck={false}
        {...input}
        value={datos[k] ?? ''}
        aria-invalid={errores?.[k] ? true : undefined}
        aria-describedby={nota ? `${id}-nota` : undefined}
        onChange={(e) => cambiar({ datos: { ...estado.datos, [k]: e.target.value } })}
      />
      {nota && (
        <small id={`${id}-nota`} className={errores?.[k] ? 'error' : undefined}>
          {nota}
        </small>
      )}
    </div>
  );
}

function Segmentos<T extends string>(props: {
  titulo: string;
  valor: T;
  opciones: [T, string][];
  elegir: (v: T) => void;
}) {
  const nombre = useId();
  return (
    <fieldset className="segmentos-campo">
      <legend>{props.titulo}</legend>
      <div className="modos">
        {props.opciones.map(([v, texto]) => (
          <label key={v}>
            <input
              type="radio"
              name={nombre}
              checked={v === props.valor}
              onChange={() => props.elegir(v)}
            />
            {texto}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function PasoAspecto() {
  const actual = useIdioma();
  const [tema, setTema] = useState(leerTema);
  return (
    <>
      <fieldset className="elegir elegir-idioma">
        <legend>{tr('Idioma')}</legend>
        {IDIOMAS.map((i) => (
          <label key={i.id} lang={i.id}>
            <input
              type="radio"
              name="idioma"
              checked={i.id === actual}
              onChange={() => guardarIdioma(i.id)}
            />
            {i.nombre}
          </label>
        ))}
      </fieldset>
      <fieldset className="segmentos-campo">
        <legend>{tr('Tema')}</legend>
        <div className="segmentos" style={{ width: 'fit-content' }}>
          {TEMAS.map(({ id, nombre, Icono }) => (
            <label key={id}>
              <input
                type="radio"
                name="tema"
                checked={tema === id}
                onChange={() => {
                  guardarTema(id);
                  setTema(id);
                }}
              />
              <Icono />
              {tr(nombre)}
            </label>
          ))}
        </div>
      </fieldset>
    </>
  );
}

function PasoAcceso() {
  const { registro } = useEstado();
  const opciones: [boolean, Frase, Frase][] = [
    [
      false,
      'Nadie más, por ahora',
      'Solo entra tu cuenta, y las de tu organización si la conectas en el paso siguiente.',
    ],
    [
      true,
      'Cualquiera que abra esta dirección',
      'Podrá crear su cuenta. No verá tus proyectos si no los compartes.',
    ],
  ];
  return (
    <fieldset className="elegir">
      <legend>{tr('Cuentas nuevas')}</legend>
      {opciones.map(([v, titulo, nota]) => (
        <label key={titulo}>
          <input
            type="radio"
            name="registro"
            checked={registro === v}
            onChange={() => cambiar({ registro: v })}
          />
          <span>
            <strong>{tr(titulo)}</strong>
            <small>{tr(nota)}</small>
          </span>
        </label>
      ))}
    </fieldset>
  );
}

interface PropsFormulario {
  errores: Errores;
  setErrores: (e: Errores) => void;
  /** Ya se guardó antes: la contraseña no se vuelve a mostrar. */
  guardada?: boolean;
}

function Probar(props: {
  guardada?: boolean | undefined;
  cual: 'directorio' | 'correo';
  boton: Frase;
  bien: string;
  setErrores: (e: Errores) => void;
  children?: ReactNode;
}) {
  const [va, setVa] = useState<'' | 'probando' | 'bien'>('');
  return (
    <div className="probar-conexion">
      {props.children}
      <button
        type="button"
        className="boton"
        aria-busy={va === 'probando'}
        disabled={va === 'probando'}
        onClick={() => {
          const errores = revisar(props.cual, props.guardada);
          props.setErrores(errores);
          if (Object.keys(errores).length) return setVa('');
          setVa('probando');
          setTimeout(() => setVa('bien'), 700);
        }}
      >
        {tr(props.boton)}
      </button>
      <span role="status" className="exito">
        {va === 'bien' && props.bien}
      </span>
    </div>
  );
}

function FormularioDirectorio({ errores, setErrores, guardada }: PropsFormulario) {
  const { directorio, datos } = useEstado();
  const ad = directorio === 'ad';
  const quien = (datos.ldapPrueba || 'ana').toLowerCase();
  return (
    <>
      <Segmentos
        titulo={tr('Directorio')}
        valor={directorio}
        opciones={[
          ['no', tr('No usar')],
          ['ad', 'Active Directory'],
          ['openldap', 'OpenLDAP'],
        ]}
        elegir={(v) => {
          setErrores({});
          cambiar({ directorio: v });
        }}
      />
      {directorio === 'no' ? (
        <p className="tenue">
          {tr(
            'Sin directorio, cada persona entra con una cuenta de Esquemia. Tu cuenta siempre conserva su contraseña, aunque conectes uno.',
          )}
        </p>
      ) : (
        <>
          <div className="dos-columnas">
            <Dato
              k="ldapUrl"
              etiqueta={tr('Servidor')}
              placeholder="ldaps://dc.ejemplo.com"
              errores={errores}
            />
            <Dato
              k="ldapBase"
              etiqueta={tr('Dónde buscar a las personas')}
              placeholder="DC=ejemplo,DC=com"
              errores={errores}
            />
            <Dato
              k="ldapUsuario"
              etiqueta={tr('Cuenta para buscar')}
              placeholder={ad ? 'esquemia@ejemplo.com' : 'cn=esquemia,dc=ejemplo,dc=com'}
              ayuda={tr('Una cuenta normal, sin permisos especiales.')}
              errores={errores}
            />
            <Dato
              k="ldapClave"
              type="password"
              autoComplete="new-password"
              etiqueta={tr('Contraseña')}
              ayuda={
                guardada
                  ? tr('Guardada. Escríbela solo para cambiarla.')
                  : tr('Se guarda cifrada y no se vuelve a mostrar.')
              }
              errores={errores}
            />
          </div>
          <Probar
            cual="directorio"
            boton="Probar conexión"
            setErrores={setErrores}
            guardada={guardada}
            bien={tr('Funciona. Encontró a {nombre} ({correo}).', {
              nombre: `${quien.charAt(0).toUpperCase()}${quien.slice(1)}`,
              correo: `${quien}@ejemplo.com`,
            })}
          >
            <Dato
              k="ldapPrueba"
              etiqueta={tr('Usuario de alguien, para probar')}
              placeholder="ana"
            />
          </Probar>
          <details className="desplegable">
            <summary>{tr('Grupos, filtro y certificado')}</summary>
            <div className="dos-columnas">
              <Dato
                k="ldapAdmin"
                etiqueta={tr('Grupo que administra Esquemia')}
                placeholder="CN=Admins de Esquemia,OU=Grupos,DC=ejemplo,DC=com"
              />
              <Dato
                k="ldapConecta"
                etiqueta={tr('Grupo que conecta bases')}
                placeholder="CN=DBA,OU=Grupos,DC=ejemplo,DC=com"
              />
              <Dato
                k="ldapFiltro"
                etiqueta={tr('Condición para entrar')}
                placeholder="(memberOf=CN=Equipo,OU=Grupos,DC=ejemplo,DC=com)"
              />
              <label className="campo">
                <span>{tr('Certificado de tu autoridad, si es interna')}</span>
                <textarea rows={3} placeholder="-----BEGIN CERTIFICATE-----" />
              </label>
            </div>
          </details>
        </>
      )}
    </>
  );
}

function FormularioCorreo({ errores, setErrores, guardada }: PropsFormulario) {
  const { correo, confirmar } = useEstado();
  const usuario = useUsuario();
  return (
    <>
      <Segmentos
        titulo={tr('Envío de correos')}
        valor={correo ? 'si' : 'no'}
        opciones={[
          ['no', tr('No enviar')],
          ['si', tr('Con mi servidor SMTP')],
        ]}
        elegir={(v) => {
          setErrores({});
          cambiar({ correo: v === 'si' });
        }}
      />
      {!correo ? (
        <p className="tenue">
          {tr('Sin correo, tú creas en Administración el enlace para quien olvide su contraseña.')}
        </p>
      ) : (
        <>
          <div className="dos-columnas">
            <div className="con-puerto">
              <Dato
                k="smtpServidor"
                etiqueta={tr('Servidor SMTP')}
                placeholder="smtp.ejemplo.com"
                errores={errores}
              />
              <Dato
                k="smtpPuerto"
                etiqueta={tr('Puerto')}
                placeholder="587"
                inputMode="numeric"
                errores={errores}
              />
            </div>
            <Dato
              k="smtpRemitente"
              etiqueta={tr('Correo que lo envía')}
              placeholder="esquemia@ejemplo.com"
              errores={errores}
            />
            <Dato k="smtpUsuario" etiqueta={tr('Usuario')} placeholder="esquemia@ejemplo.com" />
            <Dato
              k="smtpClave"
              type="password"
              autoComplete="new-password"
              etiqueta={tr('Contraseña')}
              ayuda={
                guardada
                  ? tr('Guardada. Escríbela solo para cambiarla.')
                  : tr('Se guarda cifrada y no se vuelve a mostrar.')
              }
            />
            <Dato
              k="direccion"
              etiqueta={tr('Dirección de Esquemia')}
              placeholder="https://esquemia.ejemplo.com"
              ayuda={tr('La que llevan los enlaces.')}
              errores={errores}
            />
            <Probar
              cual="correo"
              boton="Enviarme una prueba"
              setErrores={setErrores}
              guardada={guardada}
              bien={tr('Enviado a {correo}.', { correo: usuario.correo })}
            />
          </div>
          <label className="opcion opcion-con-nota">
            <input
              type="checkbox"
              checked={confirmar}
              onChange={(e) => cambiar({ confirmar: e.target.checked })}
            />
            <span>
              {tr('Pedir que confirmen su correo')}
              <small>{tr('Reciben un enlace antes de poder entrar.')}</small>
            </span>
          </label>
        </>
      )}
    </>
  );
}

const PASOS: { titulo: Frase; nota: Frase | null; Icono: LucideIcon }[] = [
  {
    titulo: 'Idioma y apariencia',
    nota: 'Solo para ti, en este navegador. Cada persona elige los suyos.',
    Icono: Languages,
  },
  { titulo: 'Quién puede entrar', nota: null, Icono: UsersRound },
  {
    titulo: 'Usuarios de tu organización',
    nota: 'Para entrar a Esquemia con el usuario de siempre, en lugar de crear otra cuenta.',
    Icono: Building2,
  },
  {
    titulo: 'Correo de Esquemia',
    nota: 'Para recuperar contraseñas y confirmar correos.',
    Icono: Mail,
  },
];

/** Una sola vez, justo después de crear la primera cuenta. */
export function Preparar() {
  const e = useEstado();
  const idioma = useIdioma();
  const ir = useNavigate();
  const [errores, setErrores] = useState<Errores>({});
  const { titulo, nota } = PASOS[e.paso] as (typeof PASOS)[number];
  const ultimo = e.paso === PASOS.length - 1;
  const tema = TEMAS.find((t) => t.id === leerTema())?.nombre ?? 'Automático';
  const elegido = [
    `${IDIOMAS.find((i) => i.id === idioma)?.nombre}, ${tr(tema)}`,
    tr(e.registro ? 'Abierto' : 'Cerrado'),
    e.directorio === 'no' ? tr('No usar') : NOMBRE_DIRECTORIO[e.directorio],
    e.correo ? e.datos.smtpServidor || 'SMTP' : tr('No enviar'),
  ];

  const irA = (paso: number) => {
    setErrores({});
    scrollTo(0, 0);
    cambiar({ paso });
  };
  const continuar = () => {
    const faltan =
      e.paso === 2 && e.directorio !== 'no'
        ? revisar('directorio')
        : e.paso === 3 && e.correo
          ? revisar('correo')
          : {};
    setErrores(faltan);
    if (Object.keys(faltan).length) return;
    scrollTo(0, 0);
    cambiar({
      hechos: [...new Set([...e.hechos, e.paso])],
      paso: ultimo ? e.paso : e.paso + 1,
    });
    if (ultimo) ir('/');
  };

  return (
    <>
      <header className="barra">
        <span className="marca">
          <Marca />
          Esquemia
        </span>
        <Link className="boton boton-suave" to="/">
          {tr('Configurar después')}
        </Link>
      </header>
      <main className="preparar">
        <div className="preparar-titulo">
          <h1>{tr('Prepara Esquemia')}</h1>
          <p className="tenue">
            {tr('Todo es opcional, y luego se cambia en Administración o en Tu cuenta.')}
          </p>
        </div>
        <div className="preparar-hoja">
          <ol className="preparar-pasos" aria-label={tr('Pasos')}>
            {PASOS.map(({ titulo: t, Icono }, i) => (
              <li key={t}>
                <button
                  type="button"
                  title={tr(t)}
                  aria-current={i === e.paso ? 'step' : undefined}
                  data-hecho={e.hechos.includes(i) || undefined}
                  onClick={() => irA(i)}
                >
                  <Icono />
                  <span>
                    {tr(t)}
                    {(i === 0 || e.hechos.includes(i) || i === e.paso) && (
                      <small>{elegido[i]}</small>
                    )}
                  </span>
                </button>
              </li>
            ))}
          </ol>
          <form
            className="preparar-paso"
            noValidate
            onSubmit={(ev) => {
              ev.preventDefault();
              continuar();
            }}
          >
            <div className="preparar-cuerpo" key={e.paso}>
              <div>
                <h2>{tr(titulo)}</h2>
                {nota && <p className="tenue">{tr(nota)}</p>}
              </div>
              {e.paso === 0 && <PasoAspecto />}
              {e.paso === 1 && <PasoAcceso />}
              {e.paso === 2 && <FormularioDirectorio errores={errores} setErrores={setErrores} />}
              {e.paso === 3 && <FormularioCorreo errores={errores} setErrores={setErrores} />}
            </div>
            <div className="preparar-botones">
              {e.paso > 0 && (
                <button type="button" className="boton boton-suave" onClick={() => irA(e.paso - 1)}>
                  {tr('Atrás')}
                </button>
              )}
              <button type="submit" className="boton boton-principal">
                {tr(ultimo ? 'Terminar y entrar' : 'Continuar')}
              </button>
            </div>
          </form>
        </div>
      </main>
    </>
  );
}

/** Lo mismo, para cambiarlo después en Administración. */
export function AjustesOpcionales() {
  const e = useEstado();
  const [abierto, setAbierto] = useState<'directorio' | 'correo' | null>(null);
  const [antes, setAntes] = useState(estado);
  const [errores, setErrores] = useState<Errores>({});
  const filas = [
    {
      cual: 'directorio' as const,
      titulo: tr('Usuarios de tu organización'),
      valor: e.directorio === 'no' ? '' : `${NOMBRE_DIRECTORIO[e.directorio]}, ${e.datos.ldapUrl}`,
    },
    {
      cual: 'correo' as const,
      titulo: tr('Correo de Esquemia'),
      valor: e.correo ? `${e.datos.smtpServidor}, ${e.datos.smtpRemitente}` : '',
    },
  ];
  const cancelar = () => {
    cambiar(antes);
    setAbierto(null);
  };
  const Cuerpo = abierto === 'correo' ? FormularioCorreo : FormularioDirectorio;
  const activo = abierto === 'correo' ? e.correo : e.directorio !== 'no';
  return (
    <section className="seccion">
      <h2>{tr('Directorio y correo')}</h2>
      {filas.map((f) => (
        <div className="ajuste" key={f.cual}>
          <span>
            <strong>{f.titulo}</strong>
            <small>{f.valor || tr('Sin configurar')}</small>
          </span>
          <button
            type="button"
            className="boton"
            onClick={() => {
              setAntes(estado);
              setErrores({});
              // La contraseña guardada no vuelve a la pantalla.
              cambiar({ datos: { ...estado.datos, [CLAVES[f.cual]]: '' } });
              setAbierto(f.cual);
            }}
          >
            {tr(f.valor ? 'Cambiar' : 'Configurar')}
          </button>
        </div>
      ))}
      {abierto && (
        <Dialogo
          ancho
          titulo={filas.find((f) => f.cual === abierto)?.titulo ?? ''}
          cerrar={cancelar}
        >
          <form
            className="formulario"
            noValidate
            onSubmit={(ev) => {
              ev.preventDefault();
              const clave = CLAVES[abierto];
              const guardada = antes.datos[clave];
              const faltan = activo ? revisar(abierto) : {};
              if (guardada) delete faltan[clave];
              setErrores(faltan);
              if (Object.keys(faltan).length) return;
              if (guardada && !estado.datos[clave])
                cambiar({ datos: { ...estado.datos, [clave]: guardada } });
              setAbierto(null);
            }}
          >
            <Cuerpo
              errores={errores}
              setErrores={setErrores}
              guardada={!!antes.datos[CLAVES[abierto]]}
            />
            <div className="acciones">
              <button type="submit" className="boton boton-principal">
                {tr('Guardar')}
              </button>
              <button type="button" className="boton" onClick={cancelar}>
                {tr('Cancelar')}
              </button>
            </div>
          </form>
        </Dialogo>
      )}
    </section>
  );
}
