import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { Swiper as InstanciaSwiper } from 'swiper';
import { A11y, EffectCoverflow, Keyboard, Pagination } from 'swiper/modules';
import { Swiper, SwiperSlide } from 'swiper/react';
import 'swiper/css';
import 'swiper/css/effect-coverflow';
import 'swiper/css/pagination';
import { AvisoError } from '../../compartido/componentes/AvisoError.js';
import { IconoComentario } from '../../compartido/componentes/Iconos.js';
import { Modal } from '../../compartido/componentes/Modal.js';
import { haceCuanto } from '../../compartido/formato/fechas.js';
import { aErrorApi } from '../../compartido/red/error.js';
import { apiUrl } from '../../config/entorno.js';
import { useReportesDeIncidente } from '../feed/consultas.js';
import type { ReportePublico } from '../feed/tipos.js';
import { AvisoYaPaso } from './AvisoYaPaso.js';
import { useFicha } from './consultas.js';

const hora = new Intl.DateTimeFormat('es-AR', {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'America/Argentina/Buenos_Aires',
});

interface Props {
  id: number;
  /** Desde el pin de una foto: el carrusel arranca en esa publicación. */
  reporteInicial?: number;
  alCerrar: () => void;
  /** No tiene ninguna publicación verificada con foto: el mapa muestra la ficha en su lugar. */
  alNoHaberPublicaciones: () => void;
}

/**
 * Lo que se abre al tocar un punto del mapa que ya tiene publicaciones: el problema visto por cada vecino, en un
 * carrusel de sus publicaciones, de la primera a la última. Tocar la del centro abre esa publicación; tocar una
 * de los costados la trae al centro.
 */
export function ModalIncidente({ id, reporteInicial, alCerrar, alNoHaberPublicaciones }: Props) {
  // La ficha solo pone el nombre de la ventana para los lectores de pantalla: «Incendio».
  const ficha = useFicha(id);
  const reportes = useReportesDeIncidente(id);
  const titulo = ficha.data?.categoria.nombre ?? 'Publicaciones del problema';
  const sinPublicaciones = reportes.data !== undefined && !reportes.data.some((r) => r.fotos.length > 0);

  useEffect(() => {
    if (sinPublicaciones) alNoHaberPublicaciones();
  }, [sinPublicaciones, alNoHaberPublicaciones]);

  return (
    <Modal titulo={titulo} ancho="max-w-[min(96vw,110rem)]" sinMarco alCerrar={alCerrar}>
      {/* Sin marco: solo las fotos. Tocar el espacio vacío alrededor también cierra. */}
      <div
        className="relative flex flex-col gap-3 pt-10"
        onClick={(evento) => {
          if (evento.target === evento.currentTarget) alCerrar();
        }}
      >
        <button
          type="button"
          onClick={alCerrar}
          aria-label="Cerrar"
          className="absolute right-0 top-0 rounded-full px-3 py-1 text-2xl leading-none text-sobre-velo/70 hover:bg-sobre-velo/10 hover:text-sobre-velo"
        >
          ×
        </button>

        {ficha.data?.vigente === false && (
          <div className="mx-auto w-full max-w-xl">
            <AvisoYaPaso />
          </div>
        )}

        {reportes.isError && (
          <AvisoError
            error={aErrorApi(reportes.error)}
            alReintentar={() => void reportes.refetch()}
            reintentando={reportes.isFetching}
          />
        )}

        {reportes.isPending && (
          <div role="status" aria-label="Cargando las publicaciones" className="flex justify-center">
            <div className="aspect-video w-full max-w-xl animate-pulse rounded-2xl bg-sobre-velo/10" />
          </div>
        )}

        {reportes.data && !sinPublicaciones && <Carrusel reportes={reportes.data} inicial={reporteInicial} />}
      </div>
    </Modal>
  );
}

/** Las publicaciones apiladas: la del centro grande, las de los costados más chicas y detrás. */
function Carrusel({ reportes, inicial }: { reportes: ReportePublico[]; inicial?: number }) {
  const swiper = useRef<InstanciaSwiper | null>(null);
  const conFoto = reportes.filter((r) => r.fotos.length > 0);
  const ultimo = conFoto.length - 1;
  const desde = Math.max(
    0,
    conFoto.findIndex((r) => r.id === inicial),
  );
  const [actual, setActual] = useState(desde);

  return (
    <div className="carrusel-incidente flex flex-col items-center gap-3">
      <Swiper
        modules={[EffectCoverflow, Pagination, Keyboard, A11y]}
        effect="coverflow"
        initialSlide={desde}
        centeredSlides
        slidesPerView="auto"
        grabCursor
        keyboard={{ enabled: true }}
        // Sin rotar: las de los costados quedan más chicas y detrás, encimadas, como un mazo.
        coverflowEffect={{ rotate: 0, stretch: '57%', depth: 260, modifier: 1, slideShadows: false }}
        pagination={{ el: '.carrusel-incidente__puntos', clickable: true }}
        a11y={{
          prevSlideMessage: 'Publicación anterior',
          nextSlideMessage: 'Publicación siguiente',
          paginationBulletMessage: 'Ir a la publicación {{index}}',
          slideLabelMessage: 'Publicación {{index}} de {{slidesLength}}',
        }}
        onSwiper={(instancia) => {
          swiper.current = instancia;
        }}
        onSlideChange={(instancia) => setActual(instancia.activeIndex)}
        className="w-full py-2"
      >
        {conFoto.map((reporte, indice) => (
          <SwiperSlide key={reporte.id} className="carrusel-incidente__tarjeta">
            <Tarjeta
              reporte={reporte}
              activa={indice === actual}
              alTraerAlCentro={() => swiper.current?.slideTo(indice)}
            />
          </SwiperSlide>
        ))}
      </Swiper>

      {/* Con una sola foto no hay a dónde ir. */}
      <div className={`flex items-center gap-3 ${ultimo === 0 ? 'hidden' : ''}`}>
        <button
          type="button"
          onClick={() => swiper.current?.slidePrev()}
          disabled={actual === 0}
          aria-label="Publicación anterior"
          className="rounded-full px-2 py-1 text-lg text-sobre-velo/80 hover:bg-sobre-velo/10 hover:text-sobre-velo disabled:opacity-30"
        >
          ←
        </button>
        <div className="carrusel-incidente__puntos flex items-center" />
        <button
          type="button"
          onClick={() => swiper.current?.slideNext()}
          disabled={actual === ultimo}
          aria-label="Publicación siguiente"
          className="rounded-full px-2 py-1 text-lg text-sobre-velo/80 hover:bg-sobre-velo/10 hover:text-sobre-velo disabled:opacity-30"
        >
          →
        </button>
      </div>
    </div>
  );
}

function Tarjeta({
  reporte,
  activa,
  alTraerAlCentro,
}: {
  reporte: ReportePublico;
  activa: boolean;
  alTraerAlCentro: () => void;
}) {
  return (
    <Link
      to={`/reporte/${reporte.id}`}
      // La de un costado primero viene al centro: así nadie abre una publicación que casi no ve.
      onClick={(evento) => {
        if (activa) return;
        evento.preventDefault();
        alTraerAlCentro();
      }}
      tabIndex={activa ? 0 : -1}
      aria-label={`Ver la publicación de ${reporte.autor.nombre}, ${haceCuanto(reporte.creadoEn)}`}
      className="group relative block aspect-[4/3] overflow-hidden md:aspect-video rounded-2xl bg-superficie-alterna shadow-lg"
    >
      <img
        src={`${apiUrl}/fotos/${reporte.fotos[0]!.id}`}
        alt=""
        loading="lazy"
        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
      />
      {/* Quién y cuándo, sobre la foto: un degradé abajo para que se lea sobre cualquier imagen. */}
      <div
        className={`absolute inset-x-0 bottom-0 flex flex-col gap-1 bg-gradient-to-t from-velo via-velo/50 to-transparent p-4 pt-10 text-left text-sobre-velo transition-opacity ${
          activa ? 'opacity-100' : 'opacity-0'
        }`}
      >
        <p className="text-sm font-semibold">
          {reporte.autor.nombre}
          <span className="font-normal text-sobre-velo/80">
            {' '}
            · {hora.format(new Date(reporte.creadoEn))} · {haceCuanto(reporte.creadoEn)}
          </span>
        </p>
        {reporte.descripcion && (
          <p className="line-clamp-2 text-sm text-sobre-velo/90">{reporte.descripcion}</p>
        )}
        <p className="flex items-center gap-3 text-xs text-sobre-velo/80">
          <span className="inline-flex items-center gap-1">
            <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4 fill-current">
              <path d="M12 21s-7.5-4.6-9.6-9.2C.9 8.4 3 4.5 6.9 4.5c2 0 3.4 1.1 4.1 2.3.7-1.2 2.1-2.3 4.1-2.3 3.9 0 6 3.9 4.5 7.3C19.5 16.4 12 21 12 21z" />
            </svg>
            {reporte.cantidadMeGusta}
            <span className="sr-only">me gusta</span>
          </span>
          <span className="inline-flex items-center gap-1">
            <IconoComentario className="h-4 w-4" />
            {reporte.cantidadComentarios}
            <span className="sr-only">comentarios</span>
          </span>
          <span className="ml-auto font-semibold text-sobre-velo">Ver publicación →</span>
        </p>
      </div>
    </Link>
  );
}
