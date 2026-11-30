# IA CAD local

## Probar desde tu consola

Desde `C:\IA-CAD`, ejecuta:

```powershell
.\probar-ia-local.cmd
```

El lanzador usa Windows PowerShell 5.1 y aplica RemoteSigned solo al proceso que ejecuta esta prueba. No requiere PowerShell 7 ni modifica la configuración del equipo. La prueba usa los archivos de esta carpeta. Durante la ejecución, llama.cpp escucha en `127.0.0.1` y el script lo cierra al terminar.

## Qué hace la prueba

1. Carga Qwen3 1.7B en la CPU y le pide que responda a un saludo.
2. Le pide una línea desde el origen, 100 unidades a la derecha.
3. Le pasa su propia respuesta y la corrección «Mejor que sean 120».
4. Convierte los puntos que devuelve el modelo en un DXF.
5. Comprueba que haya una sola línea de (0, 0, 0) a (120, 0, 0).

## Dónde mirar

- `outputs\probar-ia-local.ps1` contiene las instrucciones al modelo y el generador DXF.
- `outputs\verificar-primer-ejercicio.ps1` comprueba la geometría y muestra APROBADO o RECHAZADO.
- `outputs\primer-ejercicio-autocad.dxf` es el dibujo de referencia.
- `outputs\resultado-ia-local.dxf` es una copia del resultado aprobado. Se puede abrir en AutoCAD LT para inspección.
- `work\resultado-ia-local.dxf` y `work\respuesta-ia-local.txt` guardan el dibujo generado y la propuesta del modelo en la última ejecución.
- `work\llama-error.log` y `work\llama-output.log` guardan los registros del motor.
- `work\llama` contiene el motor portátil y sus bibliotecas. El archivo GGUF de Qwen está en `work`.

Este piloto usa el modelo base con instrucciones de ejemplo. Los pesos del modelo todavía no se han ajustado para AutoCAD.

## Evaluar órdenes nuevas

Desde `C:\IA-CAD` ejecuta `.\evaluar-lineas.cmd`. Lee los casos de `outputs\ejercicios-lineas.json` y guarda un informe por ejecución en `outputs\evaluaciones`. La prueba consulta al modelo en cada turno y compara sus coordenadas con las esperadas. Puedes ver ambas y el motivo de cada fallo en el informe. Los turnos de corrección reciben la respuesta previa real del modelo, incluso si fue incorrecta. Este lote mide interpretación de órdenes 2D. La prueba original sigue validando el archivo DXF.

## Probar el catálogo de herramientas

Ejecuta `.\probar-herramientas.cmd`. Qwen lee el catálogo `outputs\herramientas-cad.json` y elige qué herramienta usar para cambiar la línea de 100 a 120. El script valida el nombre y el argumento y ejecuta únicamente las herramientas registradas en su código. La solicitud se guarda en `work\solicitud-herramienta.txt` y el dibujo en `work\resultado-con-herramienta.dxf`.

Ejecuta `.\evaluar-herramientas.cmd` para repetir el lote con el catálogo disponible en los turnos de corrección. Los informes indican qué herramienta pidió Qwen, sus argumentos, las coordenadas calculadas y el motivo de cada fallo. El primer turno de cada caso conserva el método directo para que la comparación mida el cambio en las correcciones.
