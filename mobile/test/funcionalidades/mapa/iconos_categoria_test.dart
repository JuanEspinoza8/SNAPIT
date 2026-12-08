import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:snapit/funcionalidades/mapa/iconos_categoria.dart';

void main() {
  final casos = <String, IconData>{
    'Pozo en la calzada': Icons.report,
    'Vereda rota': Icons.do_not_step,
    'Cordón sin rampa': Icons.not_accessible,
    'Desnivel o escalón en la vereda': Icons.do_not_step,
    'Luminaria apagada': Icons.lightbulb,
    'Obra que interrumpe el paso': Icons.construction,
    'Tapa de cámara o alcantarilla': Icons.grid_on,
    'Obstáculo en la vereda': Icons.block,
    'Poste dañado o cables colgando': Icons.bolt,
    'Árbol o rama caída': Icons.park,
    'Raíces que levantan la vereda': Icons.park,
    'Desagüe tapado o calle anegada': Icons.water_drop,
    'Basura o escombros': Icons.delete,
    'Semáforo que no funciona': Icons.traffic,
    'Señal de tránsito caída o faltante': Icons.signpost,
    'Senda peatonal despintada': Icons.directions_walk,
    // Las que crea un administrador para enterarse de lo que pasa.
    'Incendio': Icons.local_fire_department,
    'Choque o accidente': Icons.car_crash,
    'Otro problema en la vía pública': Icons.warning_amber_rounded,
  };

  for (final MapEntry(key: categoria, value: icono) in casos.entries) {
    test('«$categoria» lleva su ícono', () {
      expect(iconoDeCategoria(categoria), icono);
    });
  }
}
