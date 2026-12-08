import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:snapit/funcionalidades/recorrido/modelos.dart';
import 'package:snapit/funcionalidades/recorrido/presentacion_recorrido.dart';

void main() {
  group('nombre corto de cada categoría para la etiqueta del mapa', () {
    // Las 19 categorías de la semilla.
    const casos = {
      'Pozo en la calzada': 'Pozo',
      'Vereda rota': 'Vereda rota',
      'Cordón sin rampa': 'Sin rampa',
      'Luminaria apagada': 'Sin luz',
      'Obra que interrumpe el paso': 'Obra',
      'Tapa de cámara o alcantarilla': 'Tapa abierta',
      'Desnivel o escalón en la vereda': 'Desnivel',
      'Obstáculo en la vereda': 'Obstáculo',
      'Poste dañado o cables colgando': 'Cables',
      'Árbol o rama caída': 'Árbol caído',
      'Rama baja sobre la vereda': 'Rama baja',
      'Raíces que levantan la vereda': 'Raíces',
      'Desagüe tapado o calle anegada': 'Anegado',
      'Pérdida de agua': 'Pérdida de agua',
      'Basura o escombros': 'Basura',
      'Semáforo que no funciona': 'Semáforo',
      'Señal de tránsito caída o faltante': 'Señal caída',
      'Senda peatonal despintada': 'Senda despintada',
      'Otro problema en la vía pública': 'Otro problema en la vía pública',
    };

    for (final MapEntry(key: categoria, value: corto) in casos.entries) {
      test('«$categoria» → «$corto»', () {
        expect(etiquetaDeCategoria(categoria), corto);
      });
    }

    test('una categoría que crea el administrador va con su nombre', () {
      expect(etiquetaDeCategoria('Incendio'), 'Incendio');
    });
  });

  test('los atributos del tramo tienen nombre corto e ícono propio', () {
    ProblemaCamino atributo(String regla) => ProblemaCamino(
      efecto: EfectoProblema.encarece,
      cuadras: 1,
      metros: 100,
      trazas: const [],
      regla: regla,
    );

    expect(atributo('sin_rampa').etiquetaCorta, 'Sin rampa');
    expect(atributo('sin_pavimentar').etiquetaCorta, 'Tierra');
    // El camino de tierra de Material Symbols, que Flutter no trae.
    expect(atributo('sin_pavimentar').icono.fontFamily, 'SimbolosSnapIt');
    expect(atributo('escalera').icono, Icons.stairs);
  });

  test('cada perfil tiene un ícono que lo representa', () {
    expect(iconoDePerfil('Silla de ruedas'), Icons.accessible);
    expect(iconoDePerfil('Bastón o andador'), Icons.assist_walker);
    expect(iconoDePerfil('Coche de bebé'), Icons.child_friendly);
    expect(iconoDePerfil('Baja visión'), Icons.blind);
    expect(iconoDePerfil('Muletas'), Icons.directions_walk);
  });
}
