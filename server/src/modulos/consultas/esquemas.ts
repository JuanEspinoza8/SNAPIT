import { z } from 'zod';

const coordenada = (minimo: number, maximo: number) =>
  z
    .number({ error: 'Tiene que ser un número' })
    .min(minimo, { error: `Tiene que estar entre ${minimo} y ${maximo}` })
    .max(maximo, { error: `Tiene que estar entre ${minimo} y ${maximo}` });

// Una pregunta vacía no es un error de forma: la decide el servicio (422), como una que no se entiende.
export const esquemaConsulta = z.object({
  texto: z
    .string({
      error: (problema) => (problema.input === undefined ? 'Es obligatorio' : 'Tiene que ser un texto'),
    })
    .trim()
    .max(500, { error: 'Tiene que tener hasta 500 caracteres' }),
  // Dónde está el teléfono, si la persona dio permiso: para «acá» y «el más cercano». No se le pasa a la IA.
  ubicacion: z.object({ lat: coordenada(-90, 90), lon: coordenada(-180, 180) }).optional(),
});
