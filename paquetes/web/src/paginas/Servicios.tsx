import {
  type DatosCorreo,
  type DatosDirectorio,
  type EstadoServicio,
  type EstadoServicios,
  type PruebaDirectorio,
  tr,
} from '@esquemia/nucleo';
import { type InputHTMLAttributes, type ReactNode, useEffect, useId, useState } from 'react';
import { ErrorPeticion, pedir } from '../api.ts';
import { Dialogo } from '../componentes/Dialogo.tsx';
import { ErrorCarga } from '../componentes/ErrorCarga.tsx';
import { useIdioma } from '../idioma.tsx';
import { useUsuario } from '../sesion.tsx';
import { useDatos } from '../useDatos.ts';

type Cual = 'directorio' | 'correo';
export interface Fallo {
  campo?: string | undefined;
  mensaje: string;
}

export const aFallo = (e: unknown): Fallo => ({
  campo: e instanceof ErrorPeticion ? e.campo : undefined,
  mensaje: (e as Error).message,
});

/** Lo escrito en el formulario. Con `usar` apagado se quita lo que hubiera. */
export interface Borrador {
  usar: boolean;
  datos: Record<string, string>;
  verificarCorreo: boolean;
}

export const NOMBRES_DIRECTORIO = { ad: 'Active Directory', openldap: 'OpenLDAP' };

/** Lo guardado, listo para cambiarlo. La contraseña no viene: vacía se conserva la que hay. */
export function borradorDe(cual: Cual, e: EstadoServicios, verificarCorreo: boolean): Borrador {
  const guardado: Partial<DatosDirectorio & DatosCorreo> = e[cual].datos ?? {};
  const inicio: Record<string, string> =
    cual === 'directorio'
      ? { tipo: 'ad' }
      : { puerto: '587', direccion: e.urlPublica ?? location.origin };
  const datos = Object.fromEntries(Object.entries(guardado).map(([k, v]) => [k, String(v)]));
  return {
    usar: e[cual].datos !== null,
    datos: { ...inicio, ...datos, ...(e.urlPublica && { direccion: e.urlPublica }) },
    verificarCorreo,
  };
}

export async function guardarServicio(
  cual: Cual,
  estado: EstadoServicios,
  { usar, datos, verificarCorreo }: Borrador,
  contrasena = '',
) {
  const { persona: _, ...propios } = datos;
  if (usar) {
    await pedir('PUT', `/administracion/${cual}`, {
      ...propios,
      contrasena,
      ...(cual === 'correo' && { verificarCorreo }),
    });
  } else if (estado[cual].origen === 'guardado') {
    await pedir('POST', `/administracion/${cual}/quitar`, { contrasena });
  }
}

interface PropsFormulario {
  cual: Cual;
  estado: EstadoServicios;
  borrador: Borrador;
  cambiar: (b: Borrador) => void;
  fallo: Fallo | null;
  setFallo: (f: Fallo | null) => void;
}

interface PropsDato extends InputHTMLAttributes<HTMLInputElement> {
  k: string;
  etiqueta: string;
  ayuda?: string;
  /** Ocupa varias líneas. */
  largo?: boolean;
}

/** Lleva al campo que falló: puede quedar fuera de la vista, en una pantalla baja. */
function useIrAlFallo(id: string | undefined, fallo: Fallo | null) {
  useEffect(() => {
    if (!id || !fallo) return;
    // Después de abrir lo que lo esconda.
    const espera = requestAnimationFrame(() => {
      const campo = document.getElementById(id);
      campo?.scrollIntoView({ block: 'center' });
      campo?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(espera);
  }, [id, fallo]);
}

const AVANZADOS = ['grupoAdmin', 'grupoConexiones', 'filtro', 'ca'];

/** Los campos del directorio o del correo. Van en el asistente y en Administración. */
export function CamposServicio(p: PropsFormulario) {
  const { cual, estado, borrador, fallo } = p;
  const idioma = useIdioma();
  const [avanzado, setAvanzado] = useState(() =>
    AVANZADOS.some((k) => (borrador.datos[k] ?? '') !== ''),
  );
  // Si el error está adentro, se abre para que se vea.
  useEffect(() => {
    if (cual === 'directorio' && AVANZADOS.includes(fallo?.campo ?? '')) setAvanzado(true);
  }, [cual, fallo]);
  useIrAlFallo(fallo?.campo && `${cual}-${fallo.campo}`, fallo);
  if (estado[cual].origen === 'entorno') {
    return (
      <p className="tenue">
        {tr('Está configurado en el archivo .env del servidor. Cámbialo allá.')}
      </p>
    );
  }
  /** Como los demás nombres de ejemplo: fuera del español van en inglés. */
  const ejemplo = (enEspanol: string, enIngles: string) => (idioma === 'es' ? enEspanol : enIngles);
  const poner = (k: string, valor: string) =>
    p.cambiar({ ...borrador, datos: { ...borrador.datos, [k]: valor } });

  // Es una función y no un componente: así escribir no vuelve a crear el campo.
  const dato = ({ k, etiqueta, ayuda, largo, ...input }: PropsDato) => {
    const id = `${cual}-${k}`;
    const mensaje = fallo?.campo === k ? fallo.mensaje : undefined;
    const nota = mensaje ?? ayuda;
    const comunes = {
      id,
      name: k,
      value: borrador.datos[k] ?? '',
      spellCheck: false,
      'aria-invalid': mensaje ? true : undefined,
      'aria-describedby': nota ? `${id}-nota` : undefined,
      onChange: (e: { target: { value: string } }) => poner(k, e.target.value),
    };
    return (
      <div className="campo" key={k}>
        <label htmlFor={id}>{etiqueta}</label>
        {largo ? (
          <textarea rows={3} placeholder={input.placeholder} {...comunes} />
        ) : (
          <input autoComplete="off" {...input} {...comunes} />
        )}
        {nota && (
          <small id={`${id}-nota`} className={mensaje ? 'error' : undefined}>
            {nota}
          </small>
        )}
      </div>
    );
  };
  const clave = dato({
    k: 'clave',
    type: 'password',
    autoComplete: 'new-password',
    etiqueta: tr('Contraseña'),
    ayuda: estado[cual].conClave
      ? tr('Guardada. Escríbela solo para cambiarla.')
      : tr('Se guarda cifrada y no se vuelve a mostrar.'),
  });
  const elegir = (usar: boolean, tipo?: string) => {
    p.setFallo(null);
    p.cambiar({
      ...borrador,
      usar,
      datos: tipo ? { ...borrador.datos, tipo } : borrador.datos,
    });
  };

  if (cual === 'directorio') {
    const ad = borrador.datos.tipo !== 'openldap';
    return (
      <>
        <Segmentos
          titulo={tr('Directorio')}
          valor={borrador.usar ? (borrador.datos.tipo ?? 'ad') : 'no'}
          opciones={[['no', tr('No usar')], ...Object.entries(NOMBRES_DIRECTORIO)]}
          elegir={(v) => (v === 'no' ? elegir(false) : elegir(true, v))}
        />
        {!borrador.usar ? (
          <p className="tenue">
            {tr(
              'Sin directorio, cada persona entra con una cuenta de Esquemia. Tu cuenta siempre conserva su contraseña, aunque conectes uno.',
            )}
          </p>
        ) : (
          <>
            <div className="dos-columnas">
              {dato({
                k: 'url',
                etiqueta: tr('Servidor'),
                placeholder: ejemplo('ldaps://dc.ejemplo.com', 'ldaps://dc.example.com'),
              })}
              {dato({
                k: 'base',
                etiqueta: tr('Dónde buscar a las personas'),
                placeholder: ejemplo('DC=ejemplo,DC=com', 'DC=example,DC=com'),
              })}
              {dato({
                k: 'usuario',
                etiqueta: tr('Cuenta para buscar'),
                placeholder: ad
                  ? ejemplo('esquemia@ejemplo.com', 'esquemia@example.com')
                  : ejemplo('cn=esquemia,dc=ejemplo,dc=com', 'cn=esquemia,dc=example,dc=com'),
                ayuda: tr('Una cuenta normal, sin permisos especiales.'),
              })}
              {clave}
            </div>
            <Probar {...p} boton={tr('Probar conexión')}>
              {dato({
                k: 'persona',
                etiqueta: tr('Usuario de alguien, para probar'),
                placeholder: 'ana',
              })}
            </Probar>
            <details
              className="desplegable"
              open={avanzado}
              onToggle={(e) => setAvanzado(e.currentTarget.open)}
            >
              <summary>{tr('Grupos, filtro y certificado')}</summary>
              <div className="dos-columnas">
                {dato({
                  k: 'grupoAdmin',
                  etiqueta: tr('Grupo que administra Esquemia'),
                  placeholder: ejemplo(
                    'CN=Admins de Esquemia,OU=Grupos,DC=ejemplo,DC=com',
                    'CN=Esquemia Admins,OU=Groups,DC=example,DC=com',
                  ),
                })}
                {dato({
                  k: 'grupoConexiones',
                  etiqueta: tr('Grupo que conecta bases'),
                  placeholder: ejemplo(
                    'CN=DBA,OU=Grupos,DC=ejemplo,DC=com',
                    'CN=DBA,OU=Groups,DC=example,DC=com',
                  ),
                })}
                {dato({
                  k: 'filtro',
                  etiqueta: tr('Condición para entrar'),
                  placeholder: ejemplo(
                    '(memberOf=CN=Equipo,OU=Grupos,DC=ejemplo,DC=com)',
                    '(memberOf=CN=Team,OU=Groups,DC=example,DC=com)',
                  ),
                })}
                {dato({
                  k: 'ca',
                  largo: true,
                  etiqueta: tr('Certificado de tu autoridad, si es interna'),
                  placeholder: '-----BEGIN CERTIFICATE-----',
                })}
              </div>
            </details>
          </>
        )}
      </>
    );
  }

  return (
    <>
      <Segmentos
        titulo={tr('Envío de correos')}
        valor={borrador.usar ? 'si' : 'no'}
        opciones={[
          ['no', tr('No enviar')],
          ['si', tr('Con mi servidor SMTP')],
        ]}
        elegir={(v) => elegir(v === 'si')}
      />
      {!borrador.usar ? (
        <p className="tenue">
          {tr('Sin correo, tú creas en Administración el enlace para quien olvide su contraseña.')}
        </p>
      ) : (
        <>
          <div className="dos-columnas">
            <div className="con-puerto">
              {dato({
                k: 'servidor',
                etiqueta: tr('Servidor SMTP'),
                placeholder: ejemplo('smtp.ejemplo.com', 'smtp.example.com'),
              })}
              {dato({ k: 'puerto', etiqueta: tr('Puerto'), inputMode: 'numeric' })}
            </div>
            {dato({
              k: 'remitente',
              etiqueta: tr('Correo que lo envía'),
              placeholder: ejemplo('esquemia@ejemplo.com', 'esquemia@example.com'),
            })}
            {dato({
              k: 'usuario',
              etiqueta: tr('Usuario'),
              placeholder: ejemplo('esquemia@ejemplo.com', 'esquemia@example.com'),
            })}
            {clave}
            {dato({
              k: 'direccion',
              etiqueta: tr('Dirección de Esquemia'),
              ayuda: tr('La que llevan los enlaces.'),
              readOnly: estado.urlPublica !== null,
            })}
            <Probar {...p} boton={tr('Enviarme una prueba')} />
          </div>
          <label className="opcion opcion-con-nota">
            <input
              type="checkbox"
              checked={borrador.verificarCorreo}
              onChange={(e) => p.cambiar({ ...borrador, verificarCorreo: e.target.checked })}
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

function Segmentos(props: {
  titulo: string;
  valor: string;
  opciones: [string, string][];
  elegir: (v: string) => void;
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

function Probar(p: PropsFormulario & { boton: string; children?: ReactNode }) {
  const usuario = useUsuario();
  const [va, setVa] = useState(false);
  const [bien, setBien] = useState<{ de: Borrador; texto: string } | null>(null);

  const probar = async () => {
    setVa(true);
    setBien(null);
    p.setFallo(null);
    try {
      const { verificarCorreo: _, datos } = p.borrador;
      const r = await pedir<PruebaDirectorio | undefined>(
        'POST',
        `/administracion/${p.cual}/probar`,
        datos,
      );
      setBien({
        de: p.borrador,
        texto:
          p.cual === 'correo'
            ? tr('Enviado a {correo}.', { correo: usuario.correo })
            : r?.persona
              ? resumen(r.persona)
              : datos.persona?.trim()
                ? tr('La conexión funciona, pero no hay una sola persona activa con ese nombre.')
                : tr('La conexión funciona.'),
      });
    } catch (e) {
      p.setFallo(aFallo(e));
    }
    setVa(false);
  };

  return (
    <div className="probar-conexion">
      {p.children}
      <button type="button" className="boton" aria-busy={va} disabled={va} onClick={probar}>
        {p.boton}
      </button>
      <span role="status" className="exito">
        {/* Si algo cambió después de probar, ya no dice nada de lo que hay escrito. */}
        {bien?.de === p.borrador && bien.texto}
      </span>
    </div>
  );
}

function resumen(persona: NonNullable<PruebaDirectorio['persona']>) {
  const { nombre, correo, administra, conecta } = persona;
  if (!correo) return tr('Encontró a {nombre}, pero sin correo no puede entrar.', { nombre });
  const texto = tr('Funciona. Encontró a {nombre} ({correo}).', { nombre, correo });
  if (administra) return `${texto} ${tr('Administra por su grupo.')}`;
  return conecta ? `${texto} ${tr('Conecta bases por su grupo.')}` : texto;
}

function detalle(cual: Cual, e: EstadoServicios): string {
  const servicio: EstadoServicio<unknown> = e[cual];
  if (servicio.origen === 'entorno') return tr('Configurado en .env');
  if (!servicio.origen) return tr('Sin configurar');
  const { directorio, correo } = e;
  const falta = cual === 'directorio' || correo.datos?.usuario ? !servicio.conClave : false;
  if (falta) return tr('No funciona: hay que volver a escribir su contraseña.');
  return cual === 'directorio'
    ? directorio.datos
      ? `${NOMBRES_DIRECTORIO[directorio.datos.tipo]}, ${directorio.datos.url}`
      : ''
    : `${correo.datos?.servidor}, ${correo.datos?.remitente}`;
}

/** En Administración. */
export function SeccionServicios(props: {
  verificarCorreo: boolean;
  alGuardar: () => Promise<void>;
}) {
  const { datos: estado, error, recargar } = useDatos<EstadoServicios>('/administracion/servicios');
  const [abierto, setAbierto] = useState<Cual | null>(null);
  if (error && !estado) return <ErrorCarga error={error} reintentar={recargar} />;
  if (!estado) return null;
  const titulos = {
    directorio: tr('Usuarios de tu organización'),
    correo: tr('Correo de Esquemia'),
  };
  return (
    <section className="seccion">
      <h2>{tr('Directorio y correo')}</h2>
      {(['directorio', 'correo'] as const).map((cual) => (
        <div className="ajuste" key={cual}>
          <span>
            <strong>{titulos[cual]}</strong>
            <small>{detalle(cual, estado)}</small>
          </span>
          {estado[cual].origen !== 'entorno' && (
            <button
              type="button"
              className="boton"
              aria-label={`${estado[cual].origen ? tr('Cambiar') : tr('Configurar')}: ${titulos[cual]}`}
              onClick={() => setAbierto(cual)}
            >
              {estado[cual].origen ? tr('Cambiar') : tr('Configurar')}
            </button>
          )}
        </div>
      ))}
      {abierto && (
        <DialogoServicio
          cual={abierto}
          titulo={titulos[abierto]}
          estado={estado}
          verificarCorreo={props.verificarCorreo}
          cerrar={() => setAbierto(null)}
          terminar={async () => {
            setAbierto(null);
            await Promise.all([recargar(), props.alGuardar()]);
          }}
        />
      )}
    </section>
  );
}

function DialogoServicio(props: {
  cual: Cual;
  titulo: string;
  estado: EstadoServicios;
  verificarCorreo: boolean;
  cerrar: () => void;
  terminar: () => Promise<void>;
}) {
  const { cual, estado, cerrar } = props;
  const [borrador, setBorrador] = useState(() => borradorDe(cual, estado, props.verificarCorreo));
  const [contrasena, setContrasena] = useState('');
  const [fallo, setFallo] = useState<Fallo | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const id = useId();
  const deContrasena = fallo?.campo === 'contrasena';
  useIrAlFallo(deContrasena ? id : undefined, fallo);
  const sinCambio = !borrador.usar && !estado[cual].origen;
  return (
    <Dialogo ancho titulo={props.titulo} cerrar={cerrar}>
      <form
        className="formulario"
        noValidate
        onSubmit={async (e) => {
          e.preventDefault();
          if (sinCambio) return cerrar();
          setOcupado(true);
          setFallo(null);
          try {
            await guardarServicio(cual, estado, borrador, contrasena);
            await props.terminar();
          } catch (error) {
            setFallo(aFallo(error));
            setOcupado(false);
          }
        }}
      >
        <CamposServicio
          cual={cual}
          estado={estado}
          borrador={borrador}
          cambiar={setBorrador}
          fallo={fallo}
          setFallo={setFallo}
        />
        {!sinCambio && (
          <div className="campo confirmar-servicio">
            <label htmlFor={id}>{tr('Tu contraseña')}</label>
            <input
              id={id}
              type="password"
              autoComplete="current-password"
              value={contrasena}
              aria-invalid={deContrasena || undefined}
              aria-describedby={`${id}-nota`}
              onChange={(e) => setContrasena(e.target.value)}
            />
            <small id={`${id}-nota`} className={deContrasena ? 'error' : undefined}>
              {deContrasena ? fallo.mensaje : tr('Para guardar, confirma que eres tú.')}
            </small>
          </div>
        )}
        <FalloGeneral fallo={fallo} />
        <div className="acciones">
          <button
            type="submit"
            className="boton boton-principal"
            aria-busy={ocupado}
            disabled={ocupado}
          >
            {tr('Guardar')}
          </button>
          <button type="button" className="boton" onClick={cerrar}>
            {tr('Cancelar')}
          </button>
        </div>
      </form>
    </Dialogo>
  );
}

export const FalloGeneral = ({ fallo }: { fallo: Fallo | null }) =>
  fallo && !fallo.campo ? (
    <p className="error" role="alert">
      {fallo.mensaje}
    </p>
  ) : null;
