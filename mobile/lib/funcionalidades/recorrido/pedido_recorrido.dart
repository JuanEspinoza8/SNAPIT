import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../mapa/consulta_interpretada.dart';

/// Un recorrido que se pidió con palabras desde la consulta del mapa. La
/// pantalla de recorrido lo carga (origen, destino y perfil) y lo vuelve a
/// null, como el foco del mapa.
final pedidoRecorridoProvider =
    NotifierProvider<PedidoRecorrido, RecorridoInterpretado?>(
      PedidoRecorrido.new,
    );

class PedidoRecorrido extends Notifier<RecorridoInterpretado?> {
  @override
  RecorridoInterpretado? build() => null;

  void pedir(RecorridoInterpretado consulta) => state = consulta;

  void limpiar() => state = null;
}
