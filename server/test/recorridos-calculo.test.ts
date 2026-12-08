import { describe, expect, it } from 'vitest';
import {
  type CaminoParaComparar,
  COSTO_BLOQUEO_M,
  claveRegla,
  compararCaminos,
  costoAunqueBloquee,
  costoDelTramo,
  type EfectoEnTramo,
  efectosDelTramo,
  leerEfecto,
  minutosCaminando,
  type PasoDelCamino,
  problemasDelCamino,
  problemasEvitados,
  reglasDelTramo,
  type ReglasPerfil,
  type TramoParaCosto,
} from '../src/modulos/recorridos/calculo.js';

// Los umbrales de partida de la semilla.
const UMBRALES = { pendienteMaxPorcentaje: 8, anchoMinM: 0.9 };

/** Una vereda de 100 m sin nada que le estorbe a nadie. */
const vereda = (cambios: Partial<TramoParaCosto> = {}): TramoParaCosto => ({
  costoBase: 100,
  tipo: 'VEREDA',
  tieneRampa: true,
  pendientePorcentaje: null,
  anchoEstimado: null,
  superficie: null,
  extremoConSenal: false,
  incidentes: [],
  ...cambios,
});

// La fila de Silla de ruedas de «Atributos del tramo por perfil» (docs/calculos.md).
const SILLA: ReglasPerfil = {
  escalera: 'intransitable',
  sin_rampa: 3,
  pendiente: 3,
  sin_pavimentar: 2,
  angosto: 'intransitable',
  cruce_sin_senal: 1,
};

describe('qué reglas de atributos se activan en un tramo', () => {
  it('una vereda con rampa y sin datos de pendiente, ancho ni superficie no activa ninguna', () => {
    expect(reglasDelTramo(vereda(), UMBRALES)).toEqual([]);
  });

  it('una escalera activa la suya', () => {
    expect(reglasDelTramo(vereda({ tipo: 'ESCALERA' }), UMBRALES)).toEqual(['escalera']);
  });

  it('sin rampa activa la suya: false también es "nadie la relevó"', () => {
    expect(reglasDelTramo(vereda({ tieneRampa: false }), UMBRALES)).toEqual(['sin_rampa']);
  });

  it('la pendiente cuenta desde más del umbral, subiendo o bajando', () => {
    expect(reglasDelTramo(vereda({ pendientePorcentaje: 8 }), UMBRALES)).toEqual([]);
    expect(reglasDelTramo(vereda({ pendientePorcentaje: 8.01 }), UMBRALES)).toEqual(['pendiente']);
    expect(reglasDelTramo(vereda({ pendientePorcentaje: -9 }), UMBRALES)).toEqual(['pendiente']);
  });

  it('el ancho cuenta por debajo del umbral, no en el umbral', () => {
    expect(reglasDelTramo(vereda({ anchoEstimado: 0.9 }), UMBRALES)).toEqual([]);
    expect(reglasDelTramo(vereda({ anchoEstimado: 0.89 }), UMBRALES)).toEqual(['angosto']);
  });

  it('sin pavimentar son las superficies de tierra, ripio, pasto y parecidas de OSM', () => {
    for (const superficie of ['unpaved', 'dirt', 'gravel', 'grass', 'ground', 'sand']) {
      expect(reglasDelTramo(vereda({ superficie }), UMBRALES)).toEqual(['sin_pavimentar']);
    }
    for (const superficie of ['concrete', 'paving_stones', 'sett', 'paved', 'asphalt']) {
      expect(reglasDelTramo(vereda({ superficie }), UMBRALES)).toEqual([]);
    }
  });

  it('un cruce sin señal en sus extremos activa la suya; con semáforo sonoro o piso podotáctil, no', () => {
    expect(reglasDelTramo(vereda({ tipo: 'CRUCE' }), UMBRALES)).toEqual(['cruce_sin_senal']);
    expect(reglasDelTramo(vereda({ tipo: 'CRUCE', extremoConSenal: true }), UMBRALES)).toEqual([]);
  });

  it('una vereda sin señal en sus extremos no es un cruce: no activa la regla del cruce', () => {
    expect(reglasDelTramo(vereda({ extremoConSenal: false }), UMBRALES)).not.toContain('cruce_sin_senal');
  });

  it('un tramo puede activar varias a la vez', () => {
    const tramo = vereda({
      tieneRampa: false,
      pendientePorcentaje: 12,
      superficie: 'dirt',
      anchoEstimado: 0.6,
    });

    expect(reglasDelTramo(tramo, UMBRALES)).toEqual(['sin_rampa', 'pendiente', 'sin_pavimentar', 'angosto']);
  });
});

describe('costo de un tramo cuando hay que pasar igual por lo que lo bloquea', () => {
  it('sin bloqueos es igual que el costo del perfil', () => {
    const tramo = vereda({ tieneRampa: false, incidentes: [{ id: 1, efecto: 2 }] });

    expect(costoAunqueBloquee(tramo, SILLA, UMBRALES)).toBe(costoDelTramo(tramo, SILLA, UMBRALES));
  });

  it('cada bloqueo suma COSTO_BLOQUEO_M y lo que encarece se sigue aplicando', () => {
    const tramo = vereda({
      tieneRampa: false,
      anchoEstimado: 0.5,
      incidentes: [{ id: 1, efecto: 'intransitable' }],
    });

    // Sin rampa ×3; el ancho y el incidente son dos bloqueos para la silla.
    expect(costoAunqueBloquee(tramo, SILLA, UMBRALES)).toBe(100 * 3 + 2 * COSTO_BLOQUEO_M);
  });

  it('un tramo con un bloqueo cuesta más que cualquier vuelta sin bloqueos dentro de una zona', () => {
    const bloqueado = costoAunqueBloquee(
      vereda({ costoBase: 1, incidentes: [{ id: 1, efecto: 'intransitable' }] }),
      SILLA,
      UMBRALES,
    );
    // 20 km de cuadras sin rampa y de tierra (×6): mucho más de lo que se camina en una zona piloto.
    const vuelta = costoAunqueBloquee(
      vereda({ costoBase: 20_000, tieneRampa: false, superficie: 'dirt' }),
      SILLA,
      UMBRALES,
    );

    expect(bloqueado).toBeGreaterThan(vuelta);
  });
});

describe('costo de un tramo para un perfil', () => {
  it('sin reglas ni incidentes, es el costo base', () => {
    expect(costoDelTramo(vereda(), SILLA, UMBRALES)).toBe(100);
  });

  it('multiplica los factores de los atributos entre sí', () => {
    const tramo = vereda({ tieneRampa: false, superficie: 'dirt' });

    expect(costoDelTramo(tramo, SILLA, UMBRALES)).toBe(100 * 3 * 2);
  });

  it('multiplica también los factores de los incidentes vigentes', () => {
    const tramo = vereda({
      tieneRampa: false,
      incidentes: [
        { id: 1, efecto: 1.5 },
        { id: 2, efecto: 2 },
      ],
    });

    expect(costoDelTramo(tramo, SILLA, UMBRALES)).toBe(100 * 3 * 1.5 * 2);
  });

  it('un atributo intransitable para el perfil lo bloquea, aunque lo demás lo encarezca', () => {
    expect(costoDelTramo(vereda({ tipo: 'ESCALERA', tieneRampa: false }), SILLA, UMBRALES)).toBeNull();
    expect(costoDelTramo(vereda({ anchoEstimado: 0.5 }), SILLA, UMBRALES)).toBeNull();
  });

  it('un incidente intransitable para el perfil lo bloquea', () => {
    expect(
      costoDelTramo(
        vereda({
          incidentes: [
            { id: 1, efecto: 2 },
            { id: 2, efecto: 'intransitable' },
          ],
        }),
        SILLA,
        UMBRALES,
      ),
    ).toBeNull();
  });

  it('la misma escalera bloquea a un perfil y solo encarece a otro', () => {
    const escalera = vereda({ tipo: 'ESCALERA' });

    expect(costoDelTramo(escalera, SILLA, UMBRALES)).toBeNull();
    expect(costoDelTramo(escalera, { escalera: 2 }, UMBRALES)).toBe(200);
  });

  it('una regla que el perfil no tiene cargada no le cambia el costo (un perfil nuevo)', () => {
    const tramo = vereda({ tipo: 'ESCALERA', tieneRampa: false, superficie: 'dirt' });

    expect(costoDelTramo(tramo, {}, UMBRALES)).toBe(100);
  });

  it('un factor 1 no cambia nada: la regla del cruce no le pesa a la silla', () => {
    expect(costoDelTramo(vereda({ tipo: 'CRUCE' }), SILLA, UMBRALES)).toBe(100);
  });

  it('los umbrales salen de los parámetros', () => {
    const tramo = vereda({ pendientePorcentaje: 6 });

    expect(costoDelTramo(tramo, SILLA, UMBRALES)).toBe(100);
    expect(costoDelTramo(tramo, SILLA, { ...UMBRALES, pendienteMaxPorcentaje: 5 })).toBe(300);
  });
});

describe('valor de una regla en parametro_sistema', () => {
  it('acepta un factor mayor que 0 o "intransitable"', () => {
    expect(leerEfecto('intransitable')).toBe('intransitable');
    expect(leerEfecto(' 2.5 ')).toBe(2.5);
    expect(leerEfecto('1')).toBe(1);
    expect(leerEfecto('0.5')).toBe(0.5);
  });

  it('rechaza cero, negativos, vacíos y cualquier otro texto', () => {
    for (const valor of ['0', '-1', '', '  ', 'Intransitable', 'bloquea', 'Infinity', 'NaN', '2,5']) {
      expect(leerEfecto(valor)).toBeNull();
    }
  });

  it('la clave lleva la regla y el id del perfil', () => {
    expect(claveRegla('sin_rampa', 3)).toBe('ruteo.sin_rampa.perfil_3');
  });
});

describe('qué le pesa a un tramo para un perfil', () => {
  it('lista cada atributo que se activa y cada incidente, con su efecto', () => {
    const tramo = vereda({ tieneRampa: false, incidentes: [{ id: 7, efecto: 'intransitable' }] });

    expect(efectosDelTramo(tramo, SILLA, UMBRALES)).toEqual([
      { causa: { tipo: 'ATRIBUTO', regla: 'sin_rampa' }, efecto: 3 },
      { causa: { tipo: 'INCIDENTE', incidenteId: 7 }, efecto: 'intransitable' },
    ]);
  });

  it('una regla que el perfil no tiene cargada vale 1', () => {
    expect(efectosDelTramo(vereda({ tipo: 'ESCALERA' }), {}, UMBRALES)).toEqual([
      { causa: { tipo: 'ATRIBUTO', regla: 'escalera' }, efecto: 1 },
    ]);
  });
});

/** Un paso de 100 m por el tramo `id`, con esos efectos. */
const paso = (id: string, efectos: EfectoEnTramo[] = [], metros = 100): PasoDelCamino => ({
  tramoId: id,
  metros,
  efectos,
});
const sinRampa = (efecto: number): EfectoEnTramo => ({
  causa: { tipo: 'ATRIBUTO', regla: 'sin_rampa' },
  efecto,
});
const incidente = (id: number, efecto: number | 'intransitable'): EfectoEnTramo => ({
  causa: { tipo: 'INCIDENTE', incidenteId: id },
  efecto,
});

describe('problemas de un camino', () => {
  it('sin nada que le estorbe al perfil, no tiene problemas', () => {
    expect(problemasDelCamino([paso('1'), paso('2')])).toEqual([]);
  });

  it('un factor 1 o menor no es un problema: al perfil no le estorba', () => {
    expect(problemasDelCamino([paso('1', [sinRampa(1)]), paso('2', [incidente(5, 0.8)])])).toEqual([]);
  });

  it('junta las cuadras de un mismo atributo, con sus metros', () => {
    const problemas = problemasDelCamino([
      paso('1', [sinRampa(3)], 90),
      paso('2'),
      paso('3', [sinRampa(3)], 110),
    ]);

    expect(problemas).toEqual([
      {
        causa: { tipo: 'ATRIBUTO', regla: 'sin_rampa' },
        efecto: 'ENCARECE',
        cuadras: 2,
        metros: 200,
        tramoIds: ['1', '3'],
      },
    ]);
  });

  it('un incidente en una esquina toca las dos cuadras que pasan por ella y aparece una sola vez', () => {
    const problemas = problemasDelCamino([paso('1', [incidente(9, 2.5)]), paso('2', [incidente(9, 2.5)])]);

    expect(problemas).toHaveLength(1);
    expect(problemas[0]).toMatchObject({ causa: { incidenteId: 9 }, cuadras: 2, tramoIds: ['1', '2'] });
  });

  it('distingue lo que bloquea de lo que solo encarece', () => {
    const problemas = problemasDelCamino([paso('1', [incidente(1, 'intransitable'), incidente(2, 1.5)])]);

    expect(problemas.map(({ causa, efecto }) => [causa, efecto])).toEqual([
      [{ tipo: 'INCIDENTE', incidenteId: 1 }, 'INTRANSITABLE'],
      [{ tipo: 'INCIDENTE', incidenteId: 2 }, 'ENCARECE'],
    ]);
  });

  it('van en el orden en que aparecen al caminar', () => {
    const problemas = problemasDelCamino([
      paso('1', [incidente(4, 2)]),
      paso('2', [sinRampa(3)]),
      paso('3', [incidente(1, 2)]),
    ]);

    expect(problemas.map(({ tramoIds }) => tramoIds[0])).toEqual(['1', '2', '3']);
  });
});

describe('lo que el recomendado evita', () => {
  it('son los problemas del más corto que el recomendado no tiene', () => {
    const masCorto = problemasDelCamino([
      paso('1', [incidente(1, 'intransitable')]),
      paso('2', [sinRampa(3)]),
    ]);
    const recomendado = problemasDelCamino([paso('3', [sinRampa(3)])]);

    expect(problemasEvitados(masCorto, recomendado).map(({ causa }) => causa)).toEqual([
      { tipo: 'INCIDENTE', incidenteId: 1 },
    ]);
  });

  it('un incidente de esquina que está en los dos caminos no se evitó, aunque lo toquen por cuadras distintas', () => {
    const masCorto = problemasDelCamino([paso('1', [incidente(8, 2)])]);
    const recomendado = problemasDelCamino([paso('2', [incidente(8, 2)])]);

    expect(problemasEvitados(masCorto, recomendado)).toEqual([]);
  });
});

describe('si se muestra el camino más corto', () => {
  const camino = (distanciaMetros: number, ids: string[]): CaminoParaComparar => ({
    distanciaMetros,
    pasos: ids.map((id) => paso(id)),
  });
  const costos = new Map<string, number | null>([
    ['a', 100],
    ['b', 100],
    ['c', 100],
    ['d', 100],
    ['x', null],
    ['y', 150],
  ]);

  it('se muestra cuando es más corto y para el perfil cuesta más', () => {
    const recomendado = camino(400, ['a', 'b', 'c', 'd']);
    const masCorto = camino(200, ['a', 'x']);

    expect(compararCaminos(recomendado, masCorto, costos)).toEqual({ recomendado, masCorto });
  });

  it('no, si es el mismo camino', () => {
    const recomendado = camino(200, ['a', 'b']);

    expect(compararCaminos(recomendado, camino(200, ['a', 'b']), costos).masCorto).toBeNull();
  });

  it('no, si en metros enteros mide lo mismo (otro camino igual de largo)', () => {
    const recomendado = camino(200.4, ['a', 'b']);

    expect(compararCaminos(recomendado, camino(199.6, ['c', 'd']), costos).masCorto).toBeNull();
  });

  it('si para el perfil cuesta lo mismo que el recomendado, el más corto pasa a ser el recomendado', () => {
    // Los dos cuestan 250 para el perfil: pgRouting eligió uno entre dos empatados, y conviene el que se camina
    // menos.
    const elegidoPorPgRouting = camino(300, ['a', 'b']);
    const masCorto = camino(250, ['a', 'y']);
    const empatados = new Map([...costos, ['b', 150]]);

    expect(compararCaminos(elegidoPorPgRouting, masCorto, empatados)).toEqual({
      recomendado: masCorto,
      masCorto: null,
    });
  });

  it('sin más corto, queda solo el recomendado', () => {
    const recomendado = camino(200, ['a', 'b']);

    expect(compararCaminos(recomendado, null, costos)).toEqual({ recomendado, masCorto: null });
  });
});

describe('minutos caminando', () => {
  it('redondea hacia arriba', () => {
    expect(minutosCaminando(200, 50)).toBe(4);
    expect(minutosCaminando(201, 50)).toBe(5);
    expect(minutosCaminando(10, 50)).toBe(1);
  });

  it('sin distancia, cero', () => {
    expect(minutosCaminando(0, 50)).toBe(0);
  });
});
