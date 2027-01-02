import {
  type Ajustes,
  type EstadoAdministracion,
  type EstadoServicios,
  type Frase,
  IDIOMAS,
  tr,
} from '@esquemia/nucleo';
import { Building2, Languages, type LucideIcon, Mail, UsersRound } from 'lucide-react';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { pedir } from '../api.ts';
import { ErrorCarga } from '../componentes/ErrorCarga.tsx';
import { Marca } from '../componentes/Marca.tsx';
import { guardarIdioma, useIdioma } from '../idioma.tsx';
import { useSesion } from '../sesion.tsx';
import { leerTema } from '../tema.ts';
import { useDatos } from '../useDatos.ts';
import { ElegirTema, TEMAS } from './Perfil.tsx';
import {
  aFallo,
  borradorDe,
  CamposServicio,
  type Fallo,
  FalloGeneral,
  guardarServicio,
  NOMBRES_DIRECTORIO,
} from './Servicios.tsx';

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
const ACCESO = 1;
const DIRECTORIO = 2;
const CORREO = 3;

/** Se ve una sola vez, después de crear la primera cuenta de una instalación. */
export function Preparar() {
  const administracion = useDatos<EstadoAdministracion>('/administracion');
  const servicios = useDatos<EstadoServicios>('/administracion/servicios');
  const error = administracion.error ?? servicios.error;
  const { datos } = administracion;
  if (datos && servicios.datos) {
    return (
      <Asistente ajustes={datos.ajustes} estado={servicios.datos} recargar={servicios.recargar} />
    );
  }
  if (!error) return null;
  return (
    <ErrorCarga
      error={error}
      reintentar={async () => {
        await Promise.all([administracion.recargar(), servicios.recargar()]);
      }}
    />
  );
}

interface Props {
  ajustes: Ajustes;
  estado: EstadoServicios;
  recargar: () => Promise<void>;
}

function Asistente({ ajustes, estado, recargar }: Props) {
  const { actualizar } = useSesion();
  const idioma = useIdioma();
  const [paso, setPaso] = useState(0);
  const [hechos, setHechos] = useState<number[]>([]);
  const [tema, setTema] = useState(leerTema);
  const [abierto, setAbierto] = useState(ajustes.registroAbierto);
  const [directorio, setDirectorio] = useState(() => borradorDe('directorio', estado, true));
  const [correo, setCorreo] = useState(() => borradorDe('correo', estado, ajustes.verificarCorreo));
  const [fallo, setFallo] = useState<Fallo | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const titulo = useRef<HTMLHeadingElement>(null);
  const anterior = useRef(paso);

  // Al cambiar de paso se empieza a leer por su título.
  useEffect(() => {
    if (anterior.current === paso) return;
    anterior.current = paso;
    window.scrollTo(0, 0);
    titulo.current?.focus({ preventScroll: true });
  }, [paso]);

  const irA = (n: number) => {
    setFallo(null);
    setPaso(n);
  };
  const intentar = async (hacer: () => Promise<unknown>) => {
    setOcupado(true);
    setFallo(null);
    try {
      await hacer();
    } catch (e) {
      setFallo(aFallo(e));
    }
    setOcupado(false);
  };
  /** La sesión deja de decir que falta preparar, y con eso se ven los proyectos. */
  const terminar = async () => {
    await pedir('DELETE', '/administracion/preparar');
    await actualizar();
  };
  const guardarAcceso = () =>
    pedir('PUT', '/administracion/ajustes', {
      registroAbierto: abierto,
      verificarCorreo: correo.verificarCorreo,
    });
  const guardarDirectorio = async () => {
    await guardarServicio('directorio', estado, directorio);
    // La contraseña ya está guardada: no hace falta tenerla aquí.
    setDirectorio(({ datos: { clave: _, ...datos }, ...b }) => ({ ...b, datos }));
    setHechos((h) => [...new Set([...h, DIRECTORIO])]);
    await recargar();
  };
  /** Lo que se cambia después de guardarlo vuelve a estar sin guardar. */
  const sinHacer = (n: number) => setHechos((h) => h.filter((x) => x !== n));
  const continuar = (e: FormEvent) => {
    e.preventDefault();
    return intentar(async () => {
      if (paso === ACCESO) {
        await guardarAcceso();
      } else if (paso === DIRECTORIO) {
        await guardarDirectorio();
      } else if (paso === CORREO) {
        // Se puede llegar por la lista de pasos: lo elegido en los otros también cuenta.
        if (!hechos.includes(ACCESO)) await guardarAcceso();
        if (!hechos.includes(DIRECTORIO)) {
          try {
            await guardarDirectorio();
          } catch (e) {
            setPaso(DIRECTORIO);
            throw e;
          }
        }
        await guardarServicio('correo', estado, correo);
        return terminar();
      }
      setHechos((h) => [...new Set([...h, paso])]);
      setPaso(paso + 1);
    });
  };

  const actual = PASOS[paso] as (typeof PASOS)[number];
  const enEntorno = tr('Configurado en .env');
  const elegido = [
    `${IDIOMAS.find((i) => i.id === idioma)?.nombre}, ${tr(TEMAS.find((t) => t.id === tema)?.nombre ?? 'Automático')}`,
    abierto ? tr('Registro abierto') : tr('Registro cerrado'),
    estado.directorio.origen === 'entorno'
      ? enEntorno
      : directorio.usar
        ? NOMBRES_DIRECTORIO[directorio.datos.tipo as 'ad' | 'openldap']
        : tr('No usar'),
    estado.correo.origen === 'entorno'
      ? enEntorno
      : correo.usar
        ? correo.datos.servidor || 'SMTP'
        : tr('No enviar'),
  ];

  return (
    <>
      <header className="barra">
        <span className="marca">
          <Marca />
          Esquemia
        </span>
        <button
          type="button"
          className="boton boton-suave"
          disabled={ocupado}
          onClick={() => intentar(terminar)}
        >
          {tr('Configurar después')}
        </button>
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
            {PASOS.map(({ titulo, Icono }, i) => (
              <li key={titulo}>
                <button
                  type="button"
                  title={tr(titulo)}
                  aria-current={i === paso ? 'step' : undefined}
                  data-hecho={hechos.includes(i) || undefined}
                  disabled={ocupado}
                  onClick={() => irA(i)}
                >
                  <Icono />
                  <span>
                    {tr(titulo)}
                    {(i === 0 || i === paso || hechos.includes(i)) && <small>{elegido[i]}</small>}
                  </span>
                </button>
              </li>
            ))}
          </ol>
          <form className="preparar-paso" noValidate onSubmit={continuar}>
            <div className="preparar-cuerpo" key={paso}>
              <div>
                <h2 ref={titulo} tabIndex={-1}>
                  {tr(actual.titulo)}
                </h2>
                {actual.nota && <p className="tenue">{tr(actual.nota)}</p>}
              </div>
              {paso === 0 && (
                <>
                  <ElegirIdioma />
                  <div className="segmentos-campo">
                    <strong>{tr('Tema')}</strong>
                    <ElegirTema tema={tema} alElegir={setTema} />
                  </div>
                </>
              )}
              {paso === ACCESO && (
                <ElegirAcceso
                  abierto={abierto}
                  elegir={(x) => {
                    sinHacer(ACCESO);
                    setAbierto(x);
                  }}
                />
              )}
              {paso === DIRECTORIO && (
                <CamposServicio
                  cual="directorio"
                  estado={estado}
                  borrador={directorio}
                  cambiar={(b) => {
                    sinHacer(DIRECTORIO);
                    setDirectorio(b);
                  }}
                  fallo={fallo}
                  setFallo={setFallo}
                />
              )}
              {paso === CORREO && (
                <CamposServicio
                  cual="correo"
                  estado={estado}
                  borrador={correo}
                  cambiar={setCorreo}
                  fallo={fallo}
                  setFallo={setFallo}
                />
              )}
              <FalloGeneral fallo={fallo} />
            </div>
            <div className="preparar-botones">
              {paso > 0 && (
                <button
                  type="button"
                  className="boton boton-suave"
                  disabled={ocupado}
                  onClick={() => irA(paso - 1)}
                >
                  {tr('Atrás')}
                </button>
              )}
              <button
                type="submit"
                className="boton boton-principal"
                aria-busy={ocupado}
                disabled={ocupado}
              >
                {paso === CORREO ? tr('Terminar y entrar') : tr('Continuar')}
              </button>
            </div>
          </form>
        </div>
      </main>
    </>
  );
}

function ElegirIdioma() {
  const actual = useIdioma();
  return (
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
  );
}

const ACCESOS: { abierto: boolean; titulo: Frase; nota: Frase }[] = [
  {
    abierto: false,
    titulo: 'Nadie más, por ahora',
    nota: 'Solo entra tu cuenta, y las de tu organización si la conectas en el paso siguiente.',
  },
  {
    abierto: true,
    titulo: 'Cualquiera que abra esta dirección',
    nota: 'Podrá crear su cuenta. No verá tus proyectos si no los compartes.',
  },
];

function ElegirAcceso(props: { abierto: boolean; elegir: (abierto: boolean) => void }) {
  return (
    <fieldset className="elegir">
      <legend>{tr('Cuentas nuevas')}</legend>
      {ACCESOS.map(({ abierto, titulo, nota }) => (
        <label key={titulo}>
          <input
            type="radio"
            name="registro"
            checked={props.abierto === abierto}
            onChange={() => props.elegir(abierto)}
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
