import { describe, expect, it } from 'vitest';
import {
  avisosDelRecorrido,
  buscarPorNombre,
  coincideLugar,
  describir,
  describirRecorrido,
  elegirLugarConocido,
  hoyEnArgentina,
  type Listas,
  mismoLugar,
  nombreDelLugar,
  normalizar,
  palabrasDelLugar,
  type Propuesta,
  type PuntoRecorrido,
  validarPropuesta,
} from '../src/modulos/consultas/calculo.js';
import { esquemaFiltros } from '../src/modulos/incidentes/esquemas.js';

const listas: Listas = {
  categorias: [
    { id: 1, nombre: 'Pozo en la calzada' },
    { id: 2, nombre: 'Cordón sin rampa' },
  ],
  barrios: ['Área Centro Este', 'Villa Ceferino'],
};

/** Una propuesta sin filtros, salvo lo que se pise. */
const propuesta = (datos: Partial<Propuesta> = {}): Propuesta => ({
  categoria: null,
  estado: null,
  barrio: null,
  desde: null,
  hasta: null,
  ...datos,
});

describe('normalizar', () => {
  it('ignora mayúsculas, tildes y espacios de más', () => {
    expect(normalizar('  ÁREA   Centro  este ')).toBe('area centro este');
    expect(normalizar('Cordón sin rampa')).toBe(normalizar('cordon SIN rampa'));
  });
});

describe('validarPropuesta', () => {
  it('con todo de las listas arma los filtros sin avisos', () => {
    const resultado = validarPropuesta(
      propuesta({
        categoria: 'Pozo en la calzada',
        estado: 'EN_EJECUCION',
        barrio: 'Área Centro Este',
        desde: '2026-11-01',
        hasta: '2026-11-13',
      }),
      listas,
    );

    expect(resultado).toEqual({
      filtros: {
        categoriaId: 1,
        estado: 'EN_EJECUCION',
        desde: '2026-11-01',
        hasta: '2026-11-13',
        barrio: 'Área Centro Este',
      },
      categoriaNombre: 'Pozo en la calzada',
      avisos: [],
    });
  });

  it('encuentra la categoría y el barrio aunque cambien mayúsculas o tildes, y devuelve el nombre de la lista', () => {
    const { filtros, categoriaNombre, avisos } = validarPropuesta(
      propuesta({ categoria: 'cordon sin RAMPA', barrio: 'area centro este' }),
      listas,
    );

    expect(filtros.categoriaId).toBe(2);
    expect(categoriaNombre).toBe('Cordón sin rampa');
    expect(filtros.barrio).toBe('Área Centro Este');
    expect(avisos).toEqual([]);
  });

  it('sin nada propuesto no filtra por nada', () => {
    expect(validarPropuesta(propuesta(), listas)).toEqual({
      filtros: { categoriaId: null, estado: null, desde: null, hasta: null, barrio: null },
      categoriaNombre: null,
      avisos: [],
    });
  });

  it('descarta una categoría que no está en la lista y lo avisa con lo que se pidió', () => {
    const { filtros, categoriaNombre, avisos } = validarPropuesta(
      propuesta({ categoria: 'semáforos', barrio: 'Villa Ceferino' }),
      listas,
    );

    expect(filtros.categoriaId).toBeNull();
    expect(categoriaNombre).toBeNull();
    expect(filtros.barrio).toBe('Villa Ceferino');
    expect(avisos).toEqual(['No hay una categoría «semáforos»: no se filtra por categoría.']);
  });

  it('descarta un barrio que no está en la lista y lo avisa con lo que se pidió', () => {
    const { filtros, avisos } = validarPropuesta(
      propuesta({ barrio: 'Palermo', categoria: 'Pozo en la calzada' }),
      listas,
    );

    expect(filtros.barrio).toBeNull();
    expect(filtros.categoriaId).toBe(1);
    expect(avisos).toEqual(['No hay un barrio «Palermo» con problemas en el mapa: no se filtra por barrio.']);
  });

  it('un nombre que solo se parece no alcanza', () => {
    const { filtros, avisos } = validarPropuesta(propuesta({ categoria: 'Pozo', barrio: 'Centro' }), listas);

    expect(filtros.categoriaId).toBeNull();
    expect(filtros.barrio).toBeNull();
    expect(avisos).toHaveLength(2);
  });

  it('con listas vacías descarta todo lo que se pidió', () => {
    const { filtros, avisos } = validarPropuesta(
      propuesta({ categoria: 'Pozo en la calzada', barrio: 'Villa Ceferino' }),
      { categorias: [], barrios: [] },
    );

    expect(filtros.categoriaId).toBeNull();
    expect(filtros.barrio).toBeNull();
    expect(avisos).toHaveLength(2);
  });

  it('un texto vacío cuenta como no pedido: no avisa', () => {
    const { filtros, avisos } = validarPropuesta(
      propuesta({ categoria: '  ', barrio: '', estado: '' }),
      listas,
    );

    expect(filtros).toMatchObject({ categoriaId: null, barrio: null, estado: null });
    expect(avisos).toEqual([]);
  });

  it('acepta los estados del mapa y descarta los demás', () => {
    expect(validarPropuesta(propuesta({ estado: 'resuelto' }), listas).filtros.estado).toBe('RESUELTO');

    const { filtros, avisos } = validarPropuesta(propuesta({ estado: 'DESESTIMADO' }), listas);
    expect(filtros.estado).toBeNull();
    expect(avisos).toEqual(['El estado «DESESTIMADO» no se muestra en el mapa: no se filtra por estado.']);
  });

  it('reconoce un estado por cómo se lo llama en el mapa, sin tildes ni mayúsculas', () => {
    expect(validarPropuesta(propuesta({ estado: 'En ejecución' }), listas).filtros.estado).toBe(
      'EN_EJECUCION',
    );
    expect(validarPropuesta(propuesta({ estado: 'EN EJECUCION' }), listas).filtros.estado).toBe(
      'EN_EJECUCION',
    );
    expect(validarPropuesta(propuesta({ estado: 'en revisión' }), listas).filtros.estado).toBe('REGISTRADO');
  });

  it('acota en el aviso el texto largo que la IA devolvió', () => {
    const largo = 'x'.repeat(300);
    const { avisos } = validarPropuesta(
      propuesta({ categoria: largo, barrio: largo, estado: largo }),
      listas,
    );
    expect(avisos).toHaveLength(3);
    for (const aviso of avisos) expect(aviso.length).toBeLessThan(160);
    expect(avisos[0]).toContain(`${'x'.repeat(60)}…`);
  });

  it('un período que termina antes de empezar se descarta entero', () => {
    const { filtros, avisos } = validarPropuesta(
      propuesta({ desde: '2026-11-13', hasta: '2026-11-01', categoria: 'Pozo en la calzada' }),
      listas,
    );

    expect(filtros).toMatchObject({ desde: null, hasta: null, categoriaId: 1 });
    expect(avisos).toEqual(['El período termina antes de empezar: no se filtra por fecha.']);
  });

  it('acepta un período de un solo día y uno abierto de un lado', () => {
    expect(
      validarPropuesta(propuesta({ desde: '2026-11-13', hasta: '2026-11-13' }), listas).filtros,
    ).toMatchObject({
      desde: '2026-11-13',
      hasta: '2026-11-13',
    });
    expect(validarPropuesta(propuesta({ desde: '2026-11-01' }), listas).filtros).toMatchObject({
      desde: '2026-11-01',
      hasta: null,
    });
    expect(validarPropuesta(propuesta({ hasta: '2026-10-31' }), listas).filtros).toMatchObject({
      desde: null,
      hasta: '2026-10-31',
    });
  });

  it.each([
    propuesta({
      categoria: 'Pozo en la calzada',
      estado: 'RESUELTO',
      barrio: 'Villa Ceferino',
      desde: '2026-10-01',
      hasta: '2026-10-31',
    }),
    propuesta({
      categoria: 'inventada',
      estado: 'OTRO',
      barrio: 'inventado',
      desde: '2026-12-01',
      hasta: '2026-01-01',
    }),
    propuesta({ desde: '2026-02-28' }),
    propuesta(),
  ])('los filtros que devuelve siempre los acepta GET /api/incidentes (%#)', (entrada) => {
    const { filtros } = validarPropuesta(entrada, listas);
    // El cliente manda solo los que no son null.
    const consulta = Object.fromEntries(Object.entries(filtros).filter(([, valor]) => valor !== null));

    expect(esquemaFiltros.safeParse(consulta).success).toBe(true);
  });
});

describe('describir', () => {
  it('nombra cada filtro con palabras', () => {
    const texto = describir(
      validarPropuesta(
        propuesta({
          categoria: 'Pozo en la calzada',
          estado: 'EN_EJECUCION',
          barrio: 'Área Centro Este',
          desde: '2026-11-01',
          hasta: '2026-11-13',
        }),
        listas,
      ),
    );

    expect(texto).toBe(
      'Entendí: categoría Pozo en la calzada, estado en ejecución, barrio Área Centro Este, reportados del 01/11/2026 al 13/11/2026.',
    );
  });

  it('sin filtros dice que se buscan todos', () => {
    expect(describir(validarPropuesta(propuesta(), listas))).toBe('Entendí: todos los problemas del mapa.');
  });

  it('describe un período de un día y uno abierto de un lado', () => {
    expect(describir(validarPropuesta(propuesta({ desde: '2026-11-13', hasta: '2026-11-13' }), listas))).toBe(
      'Entendí: reportados el 13/11/2026.',
    );
    expect(describir(validarPropuesta(propuesta({ desde: '2026-11-01' }), listas))).toBe(
      'Entendí: reportados desde el 01/11/2026.',
    );
    expect(describir(validarPropuesta(propuesta({ hasta: '2026-10-31' }), listas))).toBe(
      'Entendí: reportados hasta el 31/10/2026.',
    );
  });

  it('suma los avisos y no nombra lo descartado como filtro', () => {
    const texto = describir(
      validarPropuesta(propuesta({ categoria: 'semáforos', barrio: 'Villa Ceferino' }), listas),
    );

    expect(texto).toBe(
      'Entendí: barrio Villa Ceferino. No hay una categoría «semáforos»: no se filtra por categoría.',
    );
  });

  it('si se descartó todo, busca todos y lo avisa', () => {
    const texto = describir(
      validarPropuesta(propuesta({ categoria: 'semáforos', barrio: 'Palermo' }), listas),
    );

    expect(texto).toBe(
      'Entendí: todos los problemas del mapa. No hay una categoría «semáforos»: no se filtra por categoría. ' +
        'No hay un barrio «Palermo» con problemas en el mapa: no se filtra por barrio.',
    );
  });
});

describe('hoyEnArgentina', () => {
  it('devuelve la fecha y el día de la semana en hora de Argentina', () => {
    expect(hoyEnArgentina(new Date('2026-11-13T15:00:00Z'))).toEqual({ fecha: '2026-11-13', dia: 'viernes' });
  });

  it('a la 01:00 UTC en Argentina todavía es el día anterior', () => {
    expect(hoyEnArgentina(new Date('2026-11-14T01:00:00Z'))).toEqual({ fecha: '2026-11-13', dia: 'viernes' });
    // Justo a la medianoche de acá ya es el día siguiente.
    expect(hoyEnArgentina(new Date('2026-11-14T03:00:00Z')).fecha).toBe('2026-11-14');
  });
});

describe('describir con un lugar', () => {
  it('nombra dónde se centra el mapa', () => {
    const texto = describir(
      validarPropuesta(propuesta({ categoria: 'Pozo en la calzada', desde: '2026-12-01' }), listas),
      'Escuela Especial N° 6',
    );

    expect(texto).toBe(
      'Entendí: categoría Pozo en la calzada, cerca de Escuela Especial N° 6, reportados desde el 01/12/2026.',
    );
  });
});

describe('palabrasDelLugar y coincideLugar', () => {
  it('deja afuera tildes, signos, artículos y la marca de número', () => {
    expect(palabrasDelLugar('la Escuela Primaria N° 132 "Ceferino Namuncurá"')).toEqual([
      'escuela',
      'primaria',
      '132',
      'ceferino',
      'namuncura',
    ]);
    expect(palabrasDelLugar('  del  ')).toEqual([]);
  });

  it('coincide si el nombre tiene todas las palabras pedidas, en cualquier orden', () => {
    const nombre = 'Escuela Primaria N° 132 "Ceferino Namuncurá"';
    expect(coincideLugar('escuela 132', nombre)).toBe(true);
    expect(coincideLugar('la Namuncura', nombre)).toBe(true);
    expect(coincideLugar('escuela 13', nombre)).toBe(false);
    expect(coincideLugar('jardín 132', nombre)).toBe(false);
  });

  it('un pedido sin palabras no coincide con nada', () => {
    expect(coincideLugar('el', 'El Hospital')).toBe(false);
    expect(coincideLugar('', 'Escuela')).toBe(false);
  });
});

describe('elegirLugarConocido', () => {
  const lugares = [
    { nombre: 'Escuela Especial N° 6' },
    { nombre: 'Escuela Especial N° 16' },
    { nombre: 'Hospital de Área Programa Neuquén "Bouquet Roldán"' },
  ];

  it('prefiere el de nombre igual aunque haya otro antes con las mismas palabras', () => {
    const conRepetido = [{ nombre: 'Escuela Especial N° 6 anexo' }, ...lugares];

    expect(elegirLugarConocido('escuela especial n° 6', conRepetido)).toBe(conRepetido[1]);
  });

  it('si no hay uno igual, el primero que tiene todas las palabras', () => {
    expect(elegirLugarConocido('el hospital', lugares)).toBe(lugares[2]);
    expect(elegirLugarConocido('escuela 16', lugares)).toBe(lugares[1]);
  });

  it('sin coincidencias devuelve undefined', () => {
    expect(elegirLugarConocido('Casa de Gobierno', lugares)).toBeUndefined();
  });
});

describe('nombreDelLugar', () => {
  it('a una parada con nombre de calle le agrega «Parada»', () => {
    expect(nombreDelLugar({ nombre: 'Anaya', tipo: 'PARADA_TRANSPORTE' })).toBe('Parada Anaya');
  });

  it('no repite «Parada» si el nombre ya lo dice', () => {
    expect(nombreDelLugar({ nombre: 'Parada de colectivo', tipo: 'PARADA_TRANSPORTE' })).toBe(
      'Parada de colectivo',
    );
    expect(nombreDelLugar({ nombre: 'PARADA Terminal', tipo: 'PARADA_TRANSPORTE' })).toBe('PARADA Terminal');
  });

  it('los demás lugares quedan como están', () => {
    expect(nombreDelLugar({ nombre: 'Escuela Especial N° 6', tipo: 'ESCUELA' })).toBe(
      'Escuela Especial N° 6',
    );
  });
});

describe('buscarPorNombre', () => {
  const perfiles = [
    { id: 1, nombre: 'Silla de ruedas' },
    { id: 2, nombre: 'Coche de bebé' },
  ];

  it('encuentra sin mirar mayúsculas ni tildes', () => {
    expect(buscarPorNombre(perfiles, 'COCHE DE BEBE')).toBe(perfiles[1]);
  });

  it('con null, vacío o un nombre que no está devuelve undefined', () => {
    expect(buscarPorNombre(perfiles, null)).toBeUndefined();
    expect(buscarPorNombre(perfiles, '  ')).toBeUndefined();
    expect(buscarPorNombre(perfiles, 'Monopatín')).toBeUndefined();
  });
});

const punto = (datos: Partial<PuntoRecorrido> = {}): PuntoRecorrido => ({
  nombre: 'Escuela Especial N° 6',
  lat: -38.95,
  lon: -68.08,
  ubicacionActual: false,
  enZona: true,
  ...datos,
});
const aqui = punto({ nombre: 'Tu ubicación', ubicacionActual: true, lat: -38.951, lon: -68.081 });

describe('mismoLugar', () => {
  it('compara las coordenadas, no los nombres', () => {
    expect(mismoLugar(punto(), punto({ nombre: 'Otro nombre' }))).toBe(true);
    expect(mismoLugar(punto(), aqui)).toBe(false);
  });

  it('sin coordenadas no se puede saber: no es el mismo', () => {
    expect(mismoLugar(punto({ lat: null, lon: null }), punto({ lat: null, lon: null }))).toBe(false);
    expect(mismoLugar(null, punto())).toBe(false);
  });
});

describe('avisosDelRecorrido', () => {
  it('sin problemas no avisa nada', () => {
    expect(avisosDelRecorrido(aqui, punto())).toEqual([]);
  });

  it('avisa cada punto fuera de la zona piloto', () => {
    expect(avisosDelRecorrido(aqui, punto({ nombre: 'Hospital Castro Rendón', enZona: false }))).toEqual([
      'Hospital Castro Rendón queda fuera de la zona piloto: los recorridos se calculan solo dentro de ella.',
    ]);
    expect(avisosDelRecorrido({ ...aqui, enZona: false }, null)).toEqual([
      'Tu ubicación queda fuera de la zona piloto: los recorridos se calculan solo dentro de ella.',
    ]);
  });

  it('una ubicación que todavía no se conoce no se da por fuera de la zona', () => {
    expect(avisosDelRecorrido({ ...aqui, lat: null, lon: null, enZona: null }, punto())).toEqual([]);
  });

  it('avisa si el origen y el destino son el mismo lugar', () => {
    expect(avisosDelRecorrido(punto(), punto())).toEqual(['El origen y el destino son el mismo lugar.']);
  });
});

describe('describirRecorrido', () => {
  it('nombra el origen, el destino y el perfil pedido', () => {
    expect(
      describirRecorrido({
        origen: aqui,
        destino: punto(),
        perfil: { nombre: 'Coche de bebé' },
        perfilDelUsuario: false,
        avisos: [],
      }),
    ).toBe('Entendí: un recorrido a pie desde tu ubicación hasta Escuela Especial N° 6, para coche de bebé.');
  });

  it('aclara cuando usa el perfil de la persona y suma los avisos', () => {
    expect(
      describirRecorrido({
        origen: aqui,
        destino: null,
        perfil: { nombre: 'Silla de ruedas' },
        perfilDelUsuario: true,
        avisos: ['Falta a dónde vas: elegilo en la pantalla.'],
      }),
    ).toBe(
      'Entendí: un recorrido a pie desde tu ubicación, con tu perfil de movilidad (silla de ruedas). ' +
        'Falta a dónde vas: elegilo en la pantalla.',
    );
  });

  it('sin origen, destino ni perfil queda la frase sola', () => {
    expect(
      describirRecorrido({ origen: null, destino: null, perfil: null, perfilDelUsuario: false, avisos: [] }),
    ).toBe('Entendí: un recorrido a pie.');
  });
});
