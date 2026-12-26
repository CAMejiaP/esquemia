import { type ClaveCreada, type ClaveMcp, type ClavesMcp, DIAS_CLAVE, tr } from '@esquemia/nucleo';
import { Check, Copy, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { pedir } from '../api.ts';
import { Dialogo } from '../componentes/Dialogo.tsx';
import { ErrorCarga } from '../componentes/ErrorCarga.tsx';
import { Campo, Formulario } from '../componentes/Formulario.tsx';
import { Seccion } from '../componentes/Seccion.tsx';
import { copiar } from '../editor/copiar.ts';
import { fecha, haceCuanto, momento } from '../fecha.ts';
import { useDatos } from '../useDatos.ts';

type Abierto = { que: 'crear' } | { que: 'borrar'; clave: ClaveMcp } | null;

/** Las claves con las que otros programas entran como esta persona. */
export function ConexionesMcp() {
  const { datos, error, recargar } = useDatos<ClavesMcp>('/mcp/claves');
  const [abierto, setAbierto] = useState<Abierto>(null);
  const [creada, setCreada] = useState<string | null>(null);
  const cerrar = () => setAbierto(null);

  return (
    <Seccion
      titulo={tr('Conexiones MCP')}
      detalle={tr(
        'Deja que otro programa lea tus diagramas o proponga cambios, con el estándar MCP. Lo que propone queda en una propuesta: solo se aplica si una persona la acepta.',
      )}
    >
      {error && <ErrorCarga error={error} reintentar={recargar} />}
      {!!datos?.claves.length && (
        <ul className="claves" aria-label={tr('Claves')}>
          {datos.claves.map((c) => (
            <li key={c.id}>
              <div>
                <strong>{c.nombre}</strong>
                <small>
                  {[
                    c.propone ? tr('Lee y propone') : tr('Solo lee'),
                    c.proyectos.map((p) => p.nombre).join(', ') || tr('Sin proyectos'),
                  ].join(' · ')}
                </small>
                <small title={c.ultimoUso ? momento(c.ultimoUso) : undefined}>
                  {[
                    tr('Vence el {fecha}', { fecha: fecha(c.fechaExpiracion) }),
                    c.ultimoUso
                      ? tr('Último uso: {cuando}', { cuando: haceCuanto(c.ultimoUso) })
                      : tr('Sin usar'),
                  ].join(' · ')}
                </small>
              </div>
              <button
                type="button"
                className="boton-icono"
                aria-label={tr('Borrar la clave {nombre}', { nombre: c.nombre })}
                title={tr('Borrar')}
                onClick={() => setAbierto({ que: 'borrar', clave: c })}
              >
                <Trash2 />
              </button>
            </li>
          ))}
        </ul>
      )}
      {datos && (
        <button type="button" className="boton" onClick={() => setAbierto({ que: 'crear' })}>
          {tr('Crear clave')}
        </button>
      )}

      {abierto?.que === 'crear' && datos && (
        <CrearClave
          proyectos={datos.proyectos}
          cerrar={cerrar}
          alCrear={async (clave) => {
            cerrar();
            setCreada(clave);
            await recargar();
          }}
        />
      )}
      {creada && <ClaveLista clave={creada} cerrar={() => setCreada(null)} />}
      {abierto?.que === 'borrar' && (
        <Dialogo
          titulo={tr('¿Borrar la clave {nombre}?', { nombre: abierto.clave.nombre })}
          cerrar={cerrar}
        >
          <p>{tr('El programa que la usa deja de entrar enseguida. Lo que propuso se queda.')}</p>
          <Formulario
            boton={tr('Borrar clave')}
            peligro
            cancelar={cerrar}
            enviar={async () => {
              await pedir('DELETE', `/mcp/claves/${abierto.clave.id}`);
              cerrar();
              await recargar();
            }}
          />
        </Dialogo>
      )}
    </Seccion>
  );
}

interface PropsCrear {
  proyectos: ClavesMcp['proyectos'];
  cerrar: () => void;
  alCrear: (clave: string) => Promise<void>;
}

function CrearClave({ proyectos, cerrar, alCrear }: PropsCrear) {
  const [propone, setPropone] = useState(false);
  const [elegidos, setElegidos] = useState<number[]>([]);
  const abiertos = proyectos.filter((p) => p.abierto);
  const todos = abiertos.length > 0 && elegidos.length === abiertos.length;
  const niveles = [
    {
      valor: false,
      nombre: tr('Solo leer'),
      detalle: tr('Ve las tablas, los scripts y los consejos de diseño.'),
    },
    {
      valor: true,
      nombre: tr('Leer y proponer'),
      detalle: tr('También deja cambios en propuestas, y crea diagramas nuevos.'),
    },
  ];
  return (
    <Dialogo titulo={tr('Crear clave')} cerrar={cerrar}>
      <Formulario
        boton={tr('Crear clave')}
        cancelar={cerrar}
        enviar={async ({ nombre, dias }) => {
          const { clave } = await pedir<ClaveCreada>('POST', '/mcp/claves', {
            nombre,
            dias: Number(dias),
            propone,
            proyectos: elegidos,
          });
          await alCrear(clave);
        }}
      >
        <Campo
          name="nombre"
          etiqueta={tr('Nombre')}
          ayuda={tr('El del programa o el equipo donde la vas a usar.')}
          autoComplete="off"
          maxLength={60}
          autoFocus
        />
        <fieldset className="elegir">
          <legend>{tr('Qué puede hacer')}</legend>
          {niveles.map((n) => (
            <label key={String(n.valor)} className="opcion opcion-con-nota">
              <input
                type="radio"
                name="nivel"
                checked={propone === n.valor}
                onChange={() => setPropone(n.valor)}
              />
              <span>
                {n.nombre}
                <small>{n.detalle}</small>
              </span>
            </label>
          ))}
        </fieldset>
        <fieldset className="elegir">
          <legend>{tr('En qué proyectos')}</legend>
          {abiertos.length > 1 && (
            <label className="opcion">
              <input
                type="checkbox"
                checked={todos}
                onChange={() => setElegidos(todos ? [] : abiertos.map((p) => p.id))}
              />
              {tr('Todos los de ahora')}
            </label>
          )}
          <div className="elegir-lista">
            {proyectos.map((p) => (
              <label key={p.id} className="opcion">
                <input
                  type="checkbox"
                  disabled={!p.abierto}
                  checked={elegidos.includes(p.id)}
                  onChange={(e) =>
                    setElegidos(
                      e.target.checked ? [...elegidos, p.id] : elegidos.filter((x) => x !== p.id),
                    )
                  }
                />
                <span>
                  {p.nombre}
                  {!p.abierto ? (
                    <small>{tr('Cerrado a MCP')}</small>
                  ) : (
                    propone && !p.edita && <small>{tr('Ahí solo puedes leer')}</small>
                  )}
                </span>
              </label>
            ))}
          </div>
          {!proyectos.length && <p className="nota">{tr('Todavía no tienes proyectos.')}</p>}
        </fieldset>
        <label className="campo">
          <strong>{tr('Vence en')}</strong>
          <select name="dias" defaultValue={90}>
            {DIAS_CLAVE.map((n) => (
              <option key={n} value={n}>
                {tr('{n} días', { n })}
              </option>
            ))}
          </select>
        </label>
      </Formulario>
    </Dialogo>
  );
}

/** La clave recién creada, con lo que pide cualquier programa para conectarse. */
function ClaveLista({ clave, cerrar }: { clave: string; cerrar: () => void }) {
  const url = `${location.origin}/mcp`;
  const ejemplo = {
    mcpServers: { esquemia: { type: 'http', url, headers: { Authorization: `Bearer ${clave}` } } },
  };
  return (
    <Dialogo titulo={tr('Clave creada')} ancho cerrar={cerrar}>
      <p>
        {tr(
          'Cópiala ahora: no se vuelve a mostrar. Quien la tenga llega a esos proyectos con tus permisos.',
        )}
      </p>
      <ParaCopiar titulo={tr('Dirección')} texto={url} />
      <ParaCopiar titulo={tr('Clave')} texto={clave} />
      <details className="desplegable">
        <summary>{tr('Ejemplo de configuración')}</summary>
        <p className="nota">
          {tr(
            'Así la piden muchos programas. El archivo cambia de uno a otro, pero siempre van la dirección y la clave, en la cabecera Authorization.',
          )}
        </p>
        <ParaCopiar titulo={tr('Configuración')} texto={JSON.stringify(ejemplo, null, 2)} />
      </details>
      <div className="acciones">
        <button type="button" className="boton boton-principal" onClick={cerrar}>
          {tr('Listo')}
        </button>
      </div>
    </Dialogo>
  );
}

function ParaCopiar({ titulo, texto }: { titulo: string; texto: string }) {
  const caja = useRef<HTMLElement>(null);
  const [copiado, setCopiado] = useState(false);
  useEffect(() => {
    if (!copiado) return;
    const reloj = setTimeout(() => setCopiado(false), 2000);
    return () => clearTimeout(reloj);
  }, [copiado]);
  return (
    <div className="para-copiar">
      <strong>{titulo}</strong>
      <button
        type="button"
        className="boton"
        aria-label={tr('Copiar: {que}', { que: titulo })}
        onClick={async () => {
          await copiar(texto, caja.current);
          setCopiado(true);
        }}
      >
        {copiado ? <Check /> : <Copy />}
        {copiado ? tr('Copiado') : tr('Copiar')}
      </button>
      <pre>
        <code ref={caja}>{texto}</code>
      </pre>
    </div>
  );
}
