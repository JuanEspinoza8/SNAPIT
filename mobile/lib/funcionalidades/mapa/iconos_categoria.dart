import 'package:flutter/material.dart';

/// El ícono de cada categoría en el mapa: qué pasó, de un vistazo (un fuego,
/// un auto chocado, un árbol caído). El color del punto sigue diciendo el
/// estado. Se elige por palabras del nombre de la categoría, así una
/// categoría que crea un administrador (por ejemplo, «Incendio») toma su ícono
/// sin tocar código; la que no coincide con ninguna lleva un signo de
/// atención. Mismas reglas que web/src/funcionalidades/mapa/iconosCategoria.ts.
IconData iconoDeCategoria(String nombreCategoria) {
  final nombre = _normalizar(nombreCategoria);
  for (final (regla, icono) in _reglas) {
    if (regla.hasMatch(nombre)) return icono;
  }
  return Icons.warning_amber_rounded;
}

/// De la regla más específica a la más general: «Rama baja» es un árbol, no
/// una señal; «Obstáculo en la vereda», un obstáculo.
final _reglas = <(RegExp, IconData)>[
  (RegExp('incendi|fuego|humo|quema'), Icons.local_fire_department),
  (RegExp('choque|accidente|siniestro|colisi|vuelco'), Icons.car_crash),
  (RegExp('arbol|rama|raices'), Icons.park),
  (RegExp('semaforo'), Icons.traffic),
  (RegExp('luminaria|luz|alumbrado|farol'), Icons.lightbulb),
  (RegExp('cable|poste|electric'), Icons.bolt),
  (RegExp('desague|anegad|inunda|agua|perdida'), Icons.water_drop),
  (RegExp('basura|escombro|residuo|microbasural'), Icons.delete),
  (RegExp('obra'), Icons.construction),
  (RegExp('tapa|alcantarilla|camara'), Icons.grid_on),
  (RegExp('senda|cebra'), Icons.directions_walk),
  (RegExp('senal|cartel'), Icons.signpost),
  // La silla tachada: que ahí no se pasa en silla se entiende de un vistazo.
  (RegExp('rampa|cordon'), Icons.not_accessible),
  (RegExp('obstaculo|bloque'), Icons.block),
  (RegExp('pozo|bache|hundimiento'), Icons.report),
  // El pie tachado, «cuidado dónde pisás»: más claro que unas baldosas.
  (RegExp('vereda|baldosa|desnivel|escalon'), Icons.do_not_step),
];

/// Sin tildes ni mayúsculas, para comparar palabras: «Árbol» → «arbol».
String _normalizar(String texto) {
  const conTilde = 'áéíóúüñ';
  const sinTilde = 'aeiouun';
  final minusculas = texto.toLowerCase();
  final salida = StringBuffer();
  for (final letra in minusculas.split('')) {
    final i = conTilde.indexOf(letra);
    salida.write(i < 0 ? letra : sinTilde[i]);
  }
  return salida.toString();
}
