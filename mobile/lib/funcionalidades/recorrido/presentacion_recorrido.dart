import 'package:flutter/material.dart';

import '../../compartido/tema/tema_app.dart';
import '../mapa/iconos_categoria.dart';
import 'modelos.dart';

// Cómo se muestra cada problema del camino y cada perfil. Como los estados,
// cada cosa lleva texto e ícono además del color.

/// El ícono de un perfil de movilidad, por su nombre. Un perfil que crea el
/// administrador con otro nombre lleva el de caminar.
IconData iconoDePerfil(String nombre) {
  final texto = nombre.toLowerCase();
  if (texto.contains('silla')) return Icons.accessible;
  if (texto.contains('bast') || texto.contains('andador')) {
    return Icons.assist_walker;
  }
  if (texto.contains('coche') || texto.contains('beb')) {
    return Icons.child_friendly;
  }
  if (texto.contains('visi') || texto.contains('ciego')) {
    return Icons.blind;
  }
  return Icons.directions_walk;
}

/// `unpaved_road` de Material Symbols: un camino de tierra. Flutter no lo
/// trae; va en assets/fuentes/simbolos.ttf, solo ese glifo.
const _caminoDeTierra = IconData(0xf46d, fontFamily: 'SimbolosSnapIt');

/// Los atributos del tramo (docs/calculos.md, «Atributos del tramo por
/// perfil»): nombre en singular y en plural, e ícono.
const _reglas = {
  'escalera': ('Escalera', 'Escaleras', Icons.stairs),
  'sin_rampa': (
    'Cuadra sin rampa confirmada',
    'Cuadras sin rampa confirmada',
    Icons.not_accessible,
  ),
  'pendiente': ('Cuadra empinada', 'Cuadras empinadas', Icons.trending_up),
  'sin_pavimentar': (
    'Cuadra sin pavimentar',
    'Cuadras sin pavimentar',
    _caminoDeTierra,
  ),
  'angosto': ('Vereda angosta', 'Veredas angostas', Icons.compress),
  'cruce_sin_senal': (
    'Cruce sin semáforo sonoro',
    'Cruces sin semáforo sonoro',
    Icons.traffic,
  ),
};

extension PresentacionProblema on ProblemaCamino {
  String get titulo {
    if (incidente case final incidente?) return incidente.categoria;
    final (singular, plural, _) =
        _reglas[regla] ?? ('Tramo complicado', 'Tramos complicados', null);
    return cuadras == 1 ? singular : plural;
  }

  IconData get icono {
    if (incidente case final incidente?) {
      return iconoDeCategoria(incidente.categoria);
    }
    return _reglas[regla]?.$3 ?? Icons.warning_amber_rounded;
  }

  /// Dos o tres palabras para la etiqueta sobre el mapa: «Vereda rota»,
  /// «Sin rampa», «Obra». Una categoría que no se reconoce va con su nombre.
  String get etiquetaCorta {
    if (incidente case final incidente?) {
      return etiquetaDeCategoria(incidente.categoria);
    }
    return switch (regla) {
      'escalera' => 'Escalera',
      'sin_rampa' => 'Sin rampa',
      'pendiente' => 'Empinada',
      'sin_pavimentar' => 'Tierra',
      'angosto' => 'Angosta',
      'cruce_sin_senal' => 'Cruce sin señal',
      _ => titulo,
    };
  }

  /// Dónde está y, si es un incidente sin verificar, que está en revisión.
  String get detalle {
    if (incidente case final incidente?) {
      return [
        incidente.direccion ?? 'Sin dirección',
        if (incidente.enRevision) 'En revisión',
      ].join(' · ');
    }
    final cuadrasTexto = cuadras == 1 ? '1 cuadra' : '$cuadras cuadras';
    return '$cuadrasTexto · ${formatoDistancia(metros)}';
  }

  /// "No se puede pasar" o "Cuesta más", para el perfil elegido.
  String get efectoTexto => bloquea ? 'No se puede pasar' : 'Cuesta más';

  IconData get efectoIcono =>
      bloquea ? Icons.block : Icons.warning_amber_rounded;

  /// Rojo si bloquea, naranja si encarece: los colores de la gravedad.
  Color color(BuildContext context) {
    final gravedad = Theme.of(context).extension<ColoresGravedad>()!;
    return bloquea ? gravedad.grave : gravedad.moderada;
  }
}

/// "1 problema" o "3 problemas".
String cantidad(int n, String singular, String plural) =>
    '$n ${n == 1 ? singular : plural}';

/// Las palabras que identifican una categoría y su nombre corto. Mismo
/// criterio que los íconos de categoría: por palabras, sin tildes.
const _etiquetas = [
  ('vereda rota', 'Vereda rota'),
  ('rampa', 'Sin rampa'),
  ('obra', 'Obra'),
  ('desnivel', 'Desnivel'),
  ('escalon', 'Escalón'),
  ('obstaculo', 'Obstáculo'),
  ('cable', 'Cables'),
  ('rama baja', 'Rama baja'),
  ('raices', 'Raíces'),
  ('arbol', 'Árbol caído'),
  ('anegad', 'Anegado'),
  ('perdida', 'Pérdida de agua'),
  ('basura', 'Basura'),
  ('semaforo', 'Semáforo'),
  ('senal', 'Señal caída'),
  ('senda', 'Senda despintada'),
  ('pozo', 'Pozo'),
  ('tapa', 'Tapa abierta'),
  ('luminaria', 'Sin luz'),
];

String etiquetaDeCategoria(String categoria) {
  const conTilde = 'áéíóúüñ';
  const sinTilde = 'aeiouun';
  final nombre = String.fromCharCodes(
    categoria.toLowerCase().runes.map((letra) {
      final i = conTilde.runes.toList().indexOf(letra);
      return i < 0 ? letra : sinTilde.codeUnitAt(i);
    }),
  );
  for (final (palabras, etiqueta) in _etiquetas) {
    if (nombre.contains(palabras)) return etiqueta;
  }
  return categoria;
}
